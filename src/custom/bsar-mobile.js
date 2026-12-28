// Living Stone ↔ Bible Search and Reader / Hymns（移动端桥接）。
// 移动端阅读器是占满屏幕的 Modal：它自己接管左右滑动来翻页，既挡住了 Obsidian
// 划出侧边栏的手势，也挡住了 BSAR/Hymns 通过 revealLeaf 展开的侧栏面板。这里在需要
// 查看圣经上下文或诗歌面板时临时把阅读弹窗让位，并确保目标视图真的出现在前台；手势不改。
// 重要：绝不 detach 抽屉里常驻的侧栏面板，否则侧栏会永久消失。
const BSAR_ID = "bible-search-reader";
const BSAR_VIEW_TYPE = "bible-search-view";
const HYMNS_ID = "hymns";
const HYMNS_VIEW_TYPE = "hymns-view";
const LS_LIBRARY_VIEW_TYPE = "elton-library";
const PILL_CLS = "er-bible-return";
const RETURN_HEADER_CLS = "ls-return-in-header";
// 仅在「为了看外部面板而从阅读器临时开出的全宽标签页」上打标，返回阅读页时关掉它
let _lsTempPanelLeaves = Object.create(null);
let _lsActiveRoute = null;

export function lsBsarInstance(app) {
  try {
    const p = app && app.plugins && app.plugins.plugins;
    return (p && p[BSAR_ID]) || null;
  } catch { return null; }
}

export function lsHymnsInstance(app) {
  try {
    const p = app && app.plugins && app.plugins.plugins;
    return (p && p[HYMNS_ID]) || null;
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

// 降级为主区全宽标签页时收起抽屉，避免抽屉盖在标签页上；不销毁抽屉里的常驻面板
function lsCollapseMobileDrawers(ws) {
  for (const root of lsDrawerRoots(ws)) {
    try { if (typeof root.collapse === "function") root.collapse(); } catch { /* 静默 */ }
  }
  for (const key of ["leftSidebar", "rightSidebar"]) {
    const sb = ws[key];
    try { if (sb && typeof sb.setCollapsed === "function") sb.setCollapsed(true); } catch { /* 静默 */ }
  }
}

function lsRevealLeaf(ws, leaf) {
  try { if (typeof ws.revealLeaf === "function") ws.revealLeaf(leaf); } catch { /* 静默 */ }
  // 不要传 { focus: true }：外部面板的搜索框获得焦点后，强制 focus leaf
  // 会把焦点抢回容器，导致移动端软键盘一闪而过。
  try { if (typeof ws.setActiveLeaf === "function") ws.setActiveLeaf(leaf); } catch { /* 静默 */ }
}

// BSAR / Hymns 的 activate* 都取 getLeavesOfType(viewType)[0]。
// 降级用了全宽标签页时，只在目标插件调用期间把这个可见标签页排到最前，
// 调用结束立刻还原；抽屉里的常驻面板始终保留，不 detach。
async function lsRoutePanelCalls(target, viewType, preferredLeaf, fn) {
  const ws = target && target.app && target.app.workspace;
  if (!ws || typeof ws.getLeavesOfType !== "function" || !preferredLeaf || preferredLeaf.detached) return fn();
  if (_lsActiveRoute && _lsActiveRoute.ws === ws && _lsActiveRoute.viewType === viewType && _lsActiveRoute.preferred === preferredLeaf) return fn();
  const orig = ws.getLeavesOfType;
  const routed = function (type) {
    const res = orig.call(this, type);
    if (type === viewType && Array.isArray(res) && res.includes(preferredLeaf)) {
      return [preferredLeaf, ...res.filter((l) => l !== preferredLeaf)];
    }
    return res;
  };
  _lsActiveRoute = { ws, viewType, orig, preferred: preferredLeaf };
  ws.getLeavesOfType = routed;
  try { return await fn(); }
  finally {
    if (ws.getLeavesOfType === routed) ws.getLeavesOfType = orig;
    if (_lsActiveRoute && _lsActiveRoute.ws === ws && _lsActiveRoute.viewType === viewType) _lsActiveRoute = null;
  }
}

function lsTempLeaf(modal, viewType) {
  const map = (modal && modal._lsTempPanelLeaves) || {};
  let tab = map[viewType] || _lsTempPanelLeaves[viewType];
  if (!tab && viewType === BSAR_VIEW_TYPE && modal && modal._lsTempBsarLeaf) tab = modal._lsTempBsarLeaf;
  return tab && !tab.detached ? tab : null;
}

function lsSetTempLeaf(modal, viewType, tab) {
  if (!modal._lsTempPanelLeaves) modal._lsTempPanelLeaves = Object.create(null);
  modal._lsTempPanelLeaves[viewType] = tab;
  _lsTempPanelLeaves[viewType] = tab;
  if (viewType === BSAR_VIEW_TYPE) modal._lsTempBsarLeaf = tab;
}

function lsClearTempLeaves(modal) {
  const map = (modal && modal._lsTempPanelLeaves) || {};
  const all = Object.assign(Object.create(null), map, _lsTempPanelLeaves);
  if (modal && modal._lsTempBsarLeaf) all[BSAR_VIEW_TYPE] = modal._lsTempBsarLeaf;
  _lsTempPanelLeaves = Object.create(null);
  if (modal) {
    modal._lsTempPanelLeaves = Object.create(null);
    modal._lsTempBsarLeaf = null;
  }
  for (const tab of Object.values(all)) {
    if (tab && !tab.detached) {
      try { tab.detach(); } catch { /* 已被用户关闭 */ }
    }
  }
}

// 补回抽屉里的常驻面板（仅当抽屉里确实没有时）；
// 旧版本曾 detach 掉 BSAR 面板，这里兼作自愈，避免侧栏永久消失。
async function lsRepairDrawerSidebar(target, viewType) {
  const ws = target && target.app && target.app.workspace;
  if (!ws || typeof ws.getLeavesOfType !== "function") return;
  if (typeof target.ensureSidebarView !== "function") return;
  let all = [];
  try { all = ws.getLeavesOfType(viewType) || []; } catch { return; }
  if (all.some((l) => lsIsDrawerLeaf(l, ws))) return;
  try { await target.ensureSidebarView(); } catch { /* 布局尚未就绪时静默跳过 */ }
}

// 让目标视图真正可见。移动端侧边栏是抽屉，某些 Obsidian 版本里 revealLeaf /
// expand() 并不会把抽屉拉到前台，底层仍显示之前打开的「书库」标签页；此时改为
// 在主区开一个全宽的临时标签页，并收起抽屉，抽屉里的常驻面板原样保留。
export async function lsEnsurePanelVisible(target, plugin, viewType) {
  const app = target && target.app;
  const ws = app && app.workspace;
  if (!ws || typeof ws.getLeavesOfType !== "function") return false;
  const leaves = () => {
    try { return ws.getLeavesOfType(viewType) || []; } catch { return []; }
  };
  const modal = plugin && plugin._openReaderModal;
  const existingTab = leaves().find((l) => !lsIsDrawerLeaf(l, ws));
  if (existingTab) {
    // 已有全宽标签页时继续复用它，不再新建，也不动抽屉常驻面板
    lsCollapseMobileDrawers(ws);
    lsRevealLeaf(ws, existingTab);
    return true;
  }

  lsExpandMobileDrawers(ws);
  let all = leaves();
  let drawerLeaf = all.find((l) => lsIsDrawerLeaf(l, ws));
  if (!drawerLeaf && all.length === 0 && typeof target.ensureSidebarView === "function") {
    // 抽屉面板缺失时先补建，保证侧栏不会越用越少
    await lsRepairDrawerSidebar(target, viewType);
    all = leaves();
    drawerLeaf = all.find((l) => lsIsDrawerLeaf(l, ws));
  }

  if (drawerLeaf) {
    lsRevealLeaf(ws, drawerLeaf);
    lsExpandMobileDrawers(ws);
    // 等抽屉动画 / 激活状态落地，再决定是否降级为主区标签页
    await new Promise((r) => window.setTimeout(r, 80));
    const nowActive = ws.activeLeaf === drawerLeaf;
    const root = typeof drawerLeaf.getRoot === "function" ? drawerLeaf.getRoot() : null;
    const expanded = !root || root.collapsed === false;
    if (nowActive && expanded) return true;
  }

  // 抽屉确实拉不出来：保留抽屉常驻面板，只在主区临时开全宽标签页
  try {
    const tab = typeof ws.getLeaf === "function" ? ws.getLeaf("tab") : null;
    if (!tab) return false;
    await tab.setViewState({ type: viewType, active: true });
    lsCollapseMobileDrawers(ws);
    // 只有从阅读器让位过来时开的标签页才算临时页；普通打开不自动关闭
    if (modal && modal._hiddenForBible) lsSetTempLeaf(modal, viewType, tab);
    lsRevealLeaf(ws, tab);
    return true;
  } catch { return false; }
}

export async function lsEnsureBsarVisible(bsar, plugin) {
  return lsEnsurePanelVisible(bsar, plugin, BSAR_VIEW_TYPE);
}

// 打开 BSAR 侧栏（不跳具体经节，用于从阅读器菜单主动进入）
export async function lsOpenBsarSidebar(bsar, plugin) {
  if (!bsar) return;
  lsRememberReturnLeaf(plugin);
  if (typeof bsar.activateSearchView === "function") {
    try { await bsar.activateSearchView(); } catch { /* 静默 */ }
  }
  await lsEnsurePanelVisible(bsar, plugin, BSAR_VIEW_TYPE);
}

// 打开 Hymns 诗歌面板（从移动端阅读器菜单进入）
export async function lsOpenHymnsPanel(hymns, plugin) {
  if (!hymns) return;
  lsRememberReturnLeaf(plugin);
  if (typeof hymns.activateView === "function") {
    try { await hymns.activateView(); } catch { /* 静默 */ }
  }
  await lsEnsurePanelVisible(hymns, plugin, HYMNS_VIEW_TYPE);
}

// 移动端 Obsidian 的顶/底栏是原生绘制的，CSS 碰不到；宿主 nativeChrome 通过
// body 直接子元素上的 data-covers-native-chrome 判断「当前是整屏覆盖层」并收起
// 原生顶/底栏与侧栏开关（BSAR/Hymns 投影也是同一约定）。
// 之前以为该标记会导致键盘弹不出/闪退，后来查明真凶是 Modal 的
// setTabFocusContainerEl 锁死（已在 ReaderModal.onOpen 放宽到 body）。
// 这里放一层透明、不吃事件的 body 直接子元素，只在让位给 BSAR/Hymns 期间生效。
const SHIELD_CLS = "ls-native-chrome-shield";

function lsSetNativeChromeCover(doc, on) {
  const d = doc || document;
  if (!d || !d.body) return;
  const shield = d.body.querySelector(`.${SHIELD_CLS}`);
  if (on) {
    if (!shield) {
      const el = d.createElement("div");
      el.className = SHIELD_CLS;
      el.dataset.coversNativeChrome = "true";
      d.body.appendChild(el);
    }
  } else if (shield) {
    shield.remove();
  }
}

// Obsidian 的 Modal 把 scope.tabFocusContainerEl 锁在自己的 containerEl 上，
// Keymap.onFocusIn 会把容器外聚焦的输入框下一 tick 强制 blur —— 于是阅读弹窗打开时
// BSAR/Hymns 面板的搜索框弹不出软键盘。让位时把当前 scope 的焦点容器放宽到 body，
// 与 ReaderModal.onOpen 中的设置互为兜底。
function lsWidenFocusScope(app, doc) {
  try {
    const body = doc && doc.body;
    const km = app && app.keymap;
    if (!body || !km || typeof km.getWindowStack !== "function") return;
    const stack = km.getWindowStack(doc.defaultView || window);
    const scope = stack && stack.scope;
    if (!scope || scope.tabFocusContainerEl === body) return;
    if (typeof scope.setTabFocusContainerEl === "function") scope.setTabFocusContainerEl(body);
    else scope.tabFocusContainerEl = body;
  } catch { /* 内部 API 缺失时静默 */ }
}

// 键盘弹出时 Obsidian 用 `max-height: calc(100vh - var(--keyboard-height))`
// 收缩 .app-container。它假定 100vh 始终是整屏高度、键盘只是盖在 WebView 上；
// 但部分安卓机键盘弹出时 WebView 自身已缩小到可见区域（此时 100vh 就是键盘上沿），
// 再减一次 --keyboard-height 会把 BSAR 面板压成顶部一条几像素的色条。
// 让位期间改为按 visualViewport 实测可见高度设置 --ls-vv-h，两种键盘模式都能贴合键盘上沿。
let _lsViewportCleanup = null;

function lsSyncExternalViewport(doc) {
  const win = doc && doc.defaultView;
  const root = doc && doc.documentElement;
  if (!win || !root) return;
  const vv = win.visualViewport;
  const visibleH = vv && vv.height > 0 ? vv.height : (win.innerHeight || 0);
  if (visibleH > 0) root.style.setProperty("--ls-vv-h", `${Math.round(visibleH)}px`);
}

function lsStartViewportSync(doc) {
  lsStopViewportSync(doc);
  const win = doc && doc.defaultView;
  if (!win) return;
  lsSyncExternalViewport(doc);
  const vv = win.visualViewport;
  let timer = 0;
  const schedule = () => {
    if (timer) win.clearTimeout(timer);
    timer = win.setTimeout(() => { timer = 0; lsSyncExternalViewport(doc); }, 60);
  };
  const onKey = () => {
    // 键盘动画期间高度逐帧变化，动画结束后再量一次
    schedule();
    if (timer) win.clearTimeout(timer);
    timer = win.setTimeout(() => { timer = 0; lsSyncExternalViewport(doc); }, 320);
  };
  win.addEventListener("resize", schedule);
  win.addEventListener("keyboardWillShow", onKey);
  win.addEventListener("keyboardWillHide", onKey);
  if (vv) {
    vv.addEventListener("resize", schedule);
    vv.addEventListener("scroll", schedule);
  }
  _lsViewportCleanup = () => {
    if (timer) win.clearTimeout(timer);
    win.removeEventListener("resize", schedule);
    win.removeEventListener("keyboardWillShow", onKey);
    win.removeEventListener("keyboardWillHide", onKey);
    if (vv) {
      vv.removeEventListener("resize", schedule);
      vv.removeEventListener("scroll", schedule);
    }
    _lsViewportCleanup = null;
  };
}

function lsStopViewportSync(doc) {
  if (_lsViewportCleanup) _lsViewportCleanup();
  const root = doc && doc.documentElement;
  if (root) root.style.removeProperty("--ls-vv-h");
}

// 返回按钮挂在外部面板顶部的标题栏里，占「圣经检索 / 诗歌 Hymns」标题的位置：
// 既避开状态栏/灵动岛（由 Obsidian 安全区自动排布），也不再遮挡正文和底部播放器。
// 活动标签页在 BSAR / Hymns 之间切换时重新挂载；找不到标题栏时退回顶部安全区下方。
let _lsReturnPillCleanup = null;

function lsLeafType(leaf) {
  try {
    return leaf && leaf.view && typeof leaf.view.getViewType === "function"
      ? leaf.view.getViewType() : "";
  } catch { return ""; }
}

function lsExternalHeader(doc, app) {
  const ws = app && app.workspace;
  if (!ws) return null;
  const types = [BSAR_VIEW_TYPE, HYMNS_VIEW_TYPE];
  let leaf = ws.activeLeaf;
  if (!types.includes(lsLeafType(leaf)) && typeof ws.getLeavesOfType === "function") {
    for (const type of types) {
      let list = [];
      try { list = ws.getLeavesOfType(type) || []; } catch { continue; }
      leaf = list.find((l) => !lsIsDrawerLeaf(l, ws)) || null;
      if (leaf) break;
    }
  }
  if (!types.includes(lsLeafType(leaf))) return null;
  const host = leaf && leaf.view && leaf.view.containerEl;
  if (!host) return null;
  const content = host.closest ? (host.closest(".workspace-leaf-content") || host) : host;
  return content.querySelector ? content.querySelector(".view-header") : null;
}

function lsUnmountReturnPill(doc) {
  if (_lsReturnPillCleanup) {
    try { _lsReturnPillCleanup(); } catch { /* 静默 */ }
    _lsReturnPillCleanup = null;
  }
  if (doc && doc.querySelectorAll) {
    for (const el of doc.querySelectorAll(`.${RETURN_HEADER_CLS}`)) {
      el.classList.remove(RETURN_HEADER_CLS);
    }
  }
}

function lsMountReturnPill(modal) {
  const pill = modal && modal._bibleReturnPill;
  if (!pill) return;
  lsUnmountReturnPill(pill.ownerDocument);
  const doc = pill.ownerDocument;
  const app = modal.app;
  const mount = () => {
    const header = lsExternalHeader(doc, app);
    const title = header && header.querySelector(".view-header-title-container");
    if (title) {
      if (title.classList.contains(RETURN_HEADER_CLS) && pill.parentElement === title) return;
      for (const el of doc.querySelectorAll(`.${RETURN_HEADER_CLS}`)) {
        if (el !== title) el.classList.remove(RETURN_HEADER_CLS);
      }
      title.classList.add(RETURN_HEADER_CLS);
      title.appendChild(pill);
    } else if (pill.parentElement !== doc.body) {
      doc.body.appendChild(pill);
    }
  };
  mount();
  const ws = app && app.workspace;
  if (!ws || typeof ws.on !== "function") return;
  let ref = null;
  let offLayout = null;
  try { ref = ws.on("active-leaf-change", mount); } catch { /* 静默 */ }
  try { if (typeof ws.onLayoutChange === "function") offLayout = ws.onLayoutChange(mount); } catch { /* 静默 */ }
  _lsReturnPillCleanup = () => {
    try { if (ref && typeof ws.offref === "function") ws.offref(ref); } catch { /* 静默 */ }
    try { if (typeof offLayout === "function") offLayout(); } catch { /* 静默 */ }
  };
}


// 隐藏全屏阅读弹窗，让底下展开的圣经/诗歌面板可见
export function lsHideReaderForBible(modal, bookTitle) {
  if (!modal || modal._closing || !modal.containerEl) return false;
  const doc = modal.containerEl.ownerDocument || document;
  lsWidenFocusScope(modal.app, doc);
  // 隐藏前先让阅读器内残留的焦点元素失焦：焦点留在 display:none 子树里会引发
  // focusout → keyboardWillHide，把外部面板刚要弹出的软键盘立刻收掉。
  try {
    const ae = doc.activeElement;
    if (ae && ae !== doc.body && modal.containerEl.contains(ae) && typeof ae.blur === "function") ae.blur();
  } catch { /* 静默 */ }
  // modalEl 是带背景色的最外层遮罩，只藏 containerEl 会留下一层不透明的底色
  for (const el of [modal.modalEl, modal.containerEl]) {
    if (el && typeof el.addClass === "function") el.addClass("er-hidden-for-bible");
    else if (el) el.classList.add("er-hidden-for-bible");
  }
  modal._hiddenForBible = true;
  // 纯 CSS 标记：让位期间收起 Obsidian 原生键盘工具条 / 底部导航栏（它们点不动，
  // 而且键盘弹出时 .mobile-toolbar 会被顶到键盘上沿盖住 BSAR 面板）。
  // 原生顶/底栏按钮则用 lsSetNativeChromeCover 的宿主约定一并收起。
  doc.body.classList.add("ls-external-panel-on");
  lsSetNativeChromeCover(doc, true);
  lsStartViewportSync(doc);
  // 全屏阅读隐藏了安卓状态栏，让位时先恢复，免得外部面板没有系统栏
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
  lsMountReturnPill(modal);
  return true;
}

export function lsRestoreReaderFromBible(modal) {
  if (!modal) return;
  for (const el of [modal.modalEl, modal.containerEl]) {
    if (el && typeof el.removeClass === "function") el.removeClass("er-hidden-for-bible");
    else if (el) el.classList.remove("er-hidden-for-bible");
  }
  modal._hiddenForBible = false;
  const doc = modal.containerEl && (modal.containerEl.ownerDocument || document);
  if (doc) {
    doc.body.classList.remove("ls-external-panel-on");
    lsSetNativeChromeCover(doc, false);
    lsStopViewportSync(doc);
    lsUnmountReturnPill(doc);
  }
  if (modal._bibleReturnPill) {
    modal._bibleReturnPill.remove();
    modal._bibleReturnPill = null;
  }
  // 先让外部面板里的输入框失焦，再 detach 临时标签页，避免焦点随着节点被摘除
  // 而异常跳回 body，把宿主软键盘状态机带乱。
  try {
    const doc = modal.containerEl && (modal.containerEl.ownerDocument || document);
    const ae = doc && doc.activeElement;
    if (ae && ae !== doc.body && typeof ae.blur === "function" && !(modal.containerEl && modal.containerEl.contains(ae))) ae.blur();
  } catch { /* 静默 */ }
  // 关闭为查看上下文临时开出的全宽标签页（抽屉常驻侧栏与用户自己开的标签页不动）
  lsClearTempLeaves(modal);
  // detach 后 Obsidian 会另选活动页，显式把进外部面板前的书库放回前台，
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
  modal._lsReturnLeaf = null;
  // 自愈：若抽屉常驻面板缺失（旧版本误删过），补建回来
  void lsRepairDrawerSidebar(lsBsarInstance(modal.app), BSAR_VIEW_TYPE);
  void lsRepairDrawerSidebar(lsHymnsInstance(modal.app), HYMNS_VIEW_TYPE);
  // 恢复全屏阅读时的系统栏状态
  try { modal._applyFullscreen && modal._applyFullscreen(); } catch { /* 静默 */ }
}

// 记住进外部面板之前工作区停在哪一页（通常是 Living Stone 书库），
// 关掉临时标签页后要把它重新激活，否则退出书时会落到别的空白/默认页。
function lsRememberReturnLeaf(plugin) {
  const ws = plugin && plugin.app && plugin.app.workspace;
  const modal = plugin && plugin._openReaderModal;
  if (!ws || !modal) return;
  let leaf = ws.activeLeaf || null;
  const typeOf = (l) => {
    try { return l && l.view && typeof l.view.getViewType === "function" ? l.view.getViewType() : ""; } catch { return ""; }
  };
  // 若当前活动页恰好已是外部面板，退回书库作为兜底
  if (!leaf || typeOf(leaf) === BSAR_VIEW_TYPE || typeOf(leaf) === HYMNS_VIEW_TYPE) {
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

// 通用包装：仅当从阅读器让位出来时挂接桥接；普通工作区沿用原生逻辑
function lsWrapPanelActivate(target, plugin, viewType, method, wrappedFlag) {
  if (!target || target[wrappedFlag]) return;
  target[wrappedFlag] = true;
  const orig = target[method].bind(target);
  target[method] = async (...args) => {
    const hidden = lsHideForBsar(plugin);
    if (!hidden) return orig(...args);
    await lsEnsurePanelVisible(target, plugin, viewType);
    const modal = plugin && plugin._openReaderModal;
    return lsRoutePanelCalls(target, viewType, lsTempLeaf(modal, viewType), () => orig(...args));
  };
}

export function lsWrapBsarActivate(bsar, plugin) {
  lsWrapPanelActivate(bsar, plugin, BSAR_VIEW_TYPE, "activateSearchView", "_lsMobileActivateWrapped");
}

export function lsWrapHymnsActivate(hymns, plugin) {
  lsWrapPanelActivate(hymns, plugin, HYMNS_VIEW_TYPE, "activateView", "_lsMobileActivateWrapped");
}

// 包一层 BSAR.jumpToBibleReader：从经文弹窗点「查看上下文」时，
// 移动端先让阅读弹窗退到后面，再让 BSAR 展开侧栏并定位到该节。
export function lsWrapBsarJump(bsar, plugin) {
  if (!bsar || bsar._lsMobileJumpWrapped) return;
  bsar._lsMobileJumpWrapped = true;
  lsWrapBsarActivate(bsar, plugin);
  const orig = bsar.jumpToBibleReader.bind(bsar);
  bsar.jumpToBibleReader = async (...args) => {
    const hidden = lsHideForBsar(plugin);
    if (!hidden) return orig(...args);
    const modal = plugin && plugin._openReaderModal;
    try {
      await lsEnsurePanelVisible(bsar, plugin, BSAR_VIEW_TYPE);
      return await lsRoutePanelCalls(bsar, BSAR_VIEW_TYPE, lsTempLeaf(modal, BSAR_VIEW_TYPE), () => orig(...args));
    } catch (e) {
      lsRestoreReaderFromBible(modal);
      throw e;
    }
  };
}

// 移动端收起输入法后，经文识别弹窗的「上一页/下一页」偶尔掉到弹窗边框外：
// Obsidian 在 keyboardWillHide 之后才把 --keyboard-height 归零，并由此改变
// .app-container / .workspace-split.mod-root 的高度；而 BSAR 的 layoutTooltip
// 只监听 visualViewport/window resize 与 body 的 ResizeObserver，恰好漏掉这次
// 高度变化，弹窗便继续沿用「键盘还开着」时的 maxHeight，翻页条溢出到边框下方。
// 点上一页/下一页会重新 clampTooltipIntoView，所以按钮又回到框内。
// 这里在键盘事件后补几拍重新量一次，不改 BSAR 源码。
let _lsTooltipKeyboardFixInstalled = false;

function lsInstallTooltipKeyboardFix(plugin) {
  if (_lsTooltipKeyboardFixInstalled) return;
  _lsTooltipKeyboardFixInstalled = true;
  const doc = document;
  const win = doc && doc.defaultView;
  if (!win) return;
  let timers = [];
  const schedule = () => {
    for (const t of timers) win.clearTimeout(t);
    timers = [];
    const run = () => {
      const bsar = lsBsarInstance(plugin && plugin.app);
      if (!bsar || typeof bsar.clampTooltipIntoView !== "function") return;
      const shell = doc.querySelector(".bible-inline-tooltip-host");
      if (shell && shell.isConnected !== false) {
        try { bsar.clampTooltipIntoView(shell); } catch { /* 静默 */ }
      }
    };
    // --keyboard-height 归零与 visualViewport.resize 的先后因机型而异，补三拍兜底
    for (const delay of [100, 350, 750]) timers.push(win.setTimeout(run, delay));
  };
  win.addEventListener("keyboardWillShow", schedule);
  win.addEventListener("keyboardWillHide", schedule);
}

// 启动时尽早安装桥接；BSAR / Hymns 可能比 Living Stone 晚加载，因此允许重复调用（幂等）
export function lsInstallBsarBridge(plugin) {
  const app = plugin && plugin.app;
  const bsar = lsBsarInstance(app);
  if (bsar) {
    lsWrapBsarJump(bsar, plugin);
    if (app && app.isMobile) {
      void lsRepairDrawerSidebar(bsar, BSAR_VIEW_TYPE);
      lsInstallTooltipKeyboardFix(plugin);
    }
  }
  const hymns = lsHymnsInstance(app);
  if (hymns) {
    lsWrapHymnsActivate(hymns, plugin);
    if (app && app.isMobile) void lsRepairDrawerSidebar(hymns, HYMNS_VIEW_TYPE);
  }
  return !!(bsar || hymns);
}
