// Living Stone ↔ Bible Search and Reader（移动端桥接）。
// 移动端阅读器是占满屏幕的 Modal：它自己接管左右滑动来翻页，既挡住了 Obsidian
// 划出侧边栏的手势，也挡住了 BSAR 通过 revealLeaf 展开的圣经侧栏。这里在需要
// 查看圣经上下文时临时把阅读弹窗让位，并确保 BSAR 视图真的出现在前台；手势不改。
const BSAR_ID = "bible-search-reader";
const BSAR_VIEW_TYPE = "bible-search-view";
const LS_LIBRARY_VIEW_TYPE = "elton-library";
const PILL_CLS = "er-bible-return";
// 仅在「为了看圣经上下文而从阅读器临时开出的全宽标签页」上打标，返回阅读页时关掉它
let _lsTempBsarLeaf = null;

export function lsBsarInstance(app) {
  try {
    const p = app && app.plugins && app.plugins.plugins;
    return (p && p[BSAR_ID]) || null;
  } catch { return null; }
}

function lsDrawerRoots(ws) {
  return [ws.leftSplit, ws.rightSplit].filter(Boolean);
}

function lsIsDrawerLeaf(leaf, ws) {
  try {
    const root = typeof leaf.getRoot === "function" ? leaf.getRoot() : null;
    if (!root) return false;
    if (lsDrawerRoots(ws).includes(root)) return true;
    // 移动端抽屉的直接父节点可能就是 leaf.parent
    if (leaf.parent && lsDrawerRoots(ws).includes(leaf.parent)) return true;
  } catch { /* 结构未知时按非抽屉处理 */ }
  return false;
}

function lsExpandMobileDrawers(ws) {
  for (const root of lsDrawerRoots(ws)) {
    try { if (typeof root.expand === "function") root.expand(); } catch { /* 静默 */ }
  }
  for (const key of ["leftSidebar", "rightSidebar"]) {
    const sb = ws[key];
    try { if (sb && typeof sb.setCollapsed === "function") sb.setCollapsed(false); } catch { /* 静默 */ }
  }
}

function lsRevealLeaf(ws, leaf) {
  try { if (typeof ws.revealLeaf === "function") ws.revealLeaf(leaf); } catch { /* 静默 */ }
  try { if (typeof ws.setActiveLeaf === "function") ws.setActiveLeaf(leaf, { focus: true }); } catch { /* 静默 */ }
}

// 让 BSAR 视图真正可见。移动端侧边栏是抽屉，某些 Obsidian 版本里 revealLeaf /
// expand() 并不会把抽屉拉到前台，底层仍显示之前打开的「书库」标签页；此时改为
// 在主区开一个全宽的圣经标签页，并收起抽屉里的副本，保证 BSAR 的 getLeavesOfType()[0]
// 就是这个可见标签页，跳章/定位都能落到它上面。
export async function lsEnsureBsarVisible(bsar, plugin) {
  const app = bsar && bsar.app;
  const ws = app && app.workspace;
  if (!ws || typeof ws.getLeavesOfType !== "function") return false;
  const leaves = () => {
    try { return ws.getLeavesOfType(BSAR_VIEW_TYPE) || []; } catch { return []; }
  };

  lsExpandMobileDrawers(ws);
  let all = leaves();
  let target = all.find((l) => !lsIsDrawerLeaf(l, ws));

  if (!target && all.length) {
    const drawerLeaf = all[0];
    const root = typeof drawerLeaf.getRoot === "function" ? drawerLeaf.getRoot() : null;
    lsRevealLeaf(ws, drawerLeaf);
    lsExpandMobileDrawers(ws);
    // 等抽屉动画 / 激活状态落地，再决定是否降级为主区标签页
    await new Promise((r) => window.setTimeout(r, 80));
    const nowActive = ws.activeLeaf === drawerLeaf;
    const expanded = !root || root.collapsed === false;
    if (nowActive && expanded) return true;
    target = null;
  }

  if (!target) {
    try {
      const tab = typeof ws.getLeaf === "function" ? ws.getLeaf("tab") : null;
      if (!tab) return false;
      await tab.setViewState({ type: BSAR_VIEW_TYPE, active: true });
      // 抽屉里残留的副本会排在 getLeavesOfType()[0]，让跳转渲染到看不见的抽屉里
      for (const old of leaves()) {
        if (old !== tab && lsIsDrawerLeaf(old, ws)) {
          try { old.detach(); } catch { /* 静默 */ }
        }
      }
      target = tab;
      // 只有从阅读器让位过来时开的标签页才算临时页；普通打开圣经检索不自动关闭
      const modal = plugin && plugin._openReaderModal;
      if (modal && modal._hiddenForBible) {
        _lsTempBsarLeaf = tab;
        modal._lsTempBsarLeaf = tab;
      }
    } catch { return false; }
  }
  lsRevealLeaf(ws, target);
  return true;
}

// 打开 BSAR 侧栏（不跳具体经节，用于从阅读器菜单主动进入）
export async function lsOpenBsarSidebar(bsar, plugin) {
  if (!bsar) return;
  lsRememberReturnLeaf(plugin);
  if (typeof bsar.activateSearchView === "function") {
    try { await bsar.activateSearchView(); } catch { /* 静默 */ }
  }
  await lsEnsureBsarVisible(bsar, plugin);
}

// 隐藏全屏阅读弹窗，让底下展开的圣经侧栏/标签页可见
export function lsHideReaderForBible(modal, bookTitle) {
  if (!modal || modal._closing || !modal.containerEl) return false;
  const doc = modal.containerEl.ownerDocument || document;
  // modalEl 是带背景色的最外层遮罩，只藏 containerEl 会留下一层不透明的底色
  for (const el of [modal.modalEl, modal.containerEl]) {
    if (el && typeof el.addClass === "function") el.addClass("er-hidden-for-bible");
    else if (el) el.classList.add("er-hidden-for-bible");
  }
  modal._hiddenForBible = true;
  // 全屏阅读隐藏了安卓状态栏，让位时先恢复，免得圣经侧栏没有系统栏
  try { modal._systemBar && modal._systemBar(false); } catch { /* 静默 */ }

  let pill = doc.body.querySelector(`.${PILL_CLS}`);
  if (!pill) {
    pill = doc.createElement("div");
    pill.className = PILL_CLS;
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "er-bible-return-btn";
    btn.addEventListener("click", () => lsRestoreReaderFromBible(modal));
    pill.appendChild(btn);
    doc.body.appendChild(pill);
  }
  const btn = pill.querySelector(".er-bible-return-btn");
  if (btn) btn.textContent = `📖 返回《${bookTitle || "书籍"}》`;
  modal._bibleReturnPill = pill;
  return true;
}

export function lsRestoreReaderFromBible(modal) {
  if (!modal) return;
  for (const el of [modal.modalEl, modal.containerEl]) {
    if (el && typeof el.removeClass === "function") el.removeClass("er-hidden-for-bible");
    else if (el) el.classList.remove("er-hidden-for-bible");
  }
  modal._hiddenForBible = false;
  if (modal._bibleReturnPill) {
    modal._bibleReturnPill.remove();
    modal._bibleReturnPill = null;
  }
  // 关闭为查看上下文临时开出的全宽圣经标签页（用户自己开的标签页不动）
  const temp = modal._lsTempBsarLeaf || _lsTempBsarLeaf;
  if (temp) {
    try { temp.detach(); } catch { /* 已被用户关闭 */ }
    modal._lsTempBsarLeaf = null;
    _lsTempBsarLeaf = null;
    // detach 后 Obsidian 会另选活动页，显式把进圣经前的书库放回前台，
    // 否则退出这本书时不再回到书库
    const ws = modal.app && modal.app.workspace;
    const back = modal._lsReturnLeaf;
    if (ws && back) {
      const restoreBack = () => {
        try {
          if (!back.detached && typeof back.getViewState === "function") lsRevealLeaf(ws, back);
        } catch { /* 布局已变则跳过 */ }
      };
      restoreBack();
      window.setTimeout(restoreBack, 40);
    }
  }
  modal._lsReturnLeaf = null;
  // 恢复全屏阅读时的系统栏状态
  try { modal._applyFullscreen && modal._applyFullscreen(); } catch { /* 静默 */ }
}

// 记住进圣经视图之前工作区停在哪一页（通常是 Living Stone 书库），
// 关掉临时圣经标签页后要把它重新激活，否则退出书时会落到别的空白/默认页。
function lsRememberReturnLeaf(plugin) {
  const ws = plugin && plugin.app && plugin.app.workspace;
  const modal = plugin && plugin._openReaderModal;
  if (!ws || !modal) return;
  let leaf = ws.activeLeaf || null;
  const typeOf = (l) => {
    try { return l && l.view && typeof l.view.getViewType === "function" ? l.view.getViewType() : ""; } catch { return ""; }
  };
  // 若当前活动页恰好已是圣经页，退回书库作为兜底
  if (!leaf || typeOf(leaf) === BSAR_VIEW_TYPE) {
    try { leaf = (ws.getLeavesOfType(LS_LIBRARY_VIEW_TYPE) || [])[0] || null; } catch { /* 静默 */ }
  }
  modal._lsReturnLeaf = leaf;
}

function lsHideForBsar(plugin) {
  const app = plugin && plugin.app;
  if (!app || !app.isMobile) return false;
  const modal = plugin && plugin._openReaderModal;
  if (!modal || modal._closing || modal._hiddenForBible) return false;
  lsRememberReturnLeaf(plugin);
  return lsHideReaderForBible(modal, modal.file && modal.titleEl ? modal.titleEl.getText() : "");
}

// 包一层 BSAR.activateSearchView：无论从哪个入口（功能区图标、命令、经文弹窗）
// 打开圣经视图，移动端都先让阅读弹窗退位，并把 BSAR 视图拉到前台。
export function lsWrapBsarActivate(bsar, plugin) {
  if (!bsar || bsar._lsMobileActivateWrapped) return;
  bsar._lsMobileActivateWrapped = true;
  const orig = bsar.activateSearchView.bind(bsar);
  bsar.activateSearchView = async (...args) => {
    const isMobile = !!(plugin && plugin.app && plugin.app.isMobile);
    const res = await orig(...args);
    if (isMobile) {
      lsHideForBsar(plugin);
      await lsEnsureBsarVisible(bsar, plugin);
    }
    return res;
  };
}

// 包一层 BSAR.jumpToBibleReader：从经文弹窗点「查看上下文」时，
// 移动端先让阅读弹窗退到后面，再让 BSAR 展开侧栏并定位到该节。
export function lsWrapBsarJump(bsar, plugin) {
  if (!bsar || bsar._lsMobileJumpWrapped) return;
  bsar._lsMobileJumpWrapped = true;
  lsWrapBsarActivate(bsar, plugin);
  const orig = bsar.jumpToBibleReader.bind(bsar);
  bsar.jumpToBibleReader = async (...args) => {
    const isMobile = !!(plugin && plugin.app && plugin.app.isMobile);
    const hidden = lsHideForBsar(plugin);
    try {
      const res = await orig(...args);
      if (hidden || isMobile) await lsEnsureBsarVisible(bsar, plugin);
      return res;
    } catch (e) {
      const modal = plugin && plugin._openReaderModal;
      if (hidden && modal) lsRestoreReaderFromBible(modal);
      throw e;
    }
  };
}

// 启动时尽早安装桥接；BSAR 可能比 Living Stone 晚加载，因此允许重复调用（幂等）
export function lsInstallBsarBridge(plugin) {
  const bsar = lsBsarInstance(plugin && plugin.app);
  if (!bsar) return false;
  lsWrapBsarJump(bsar, plugin);
  return true;
}
