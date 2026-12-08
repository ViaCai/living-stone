import { Platform } from "obsidian";
import { BookMeta, SearchHit, TreeNode } from "../types";
import { fullTextSearch, parseTerms, snippetParts } from "../search";
import { appendHit, attachClearButton, bindLongPress } from "../ui";
import { setPluginIcon } from "../icons";
import { naturalCompare, rootDisplayName } from "../library";
import { openFloat, FloatPanel } from "../float";
import type LivingStonePlugin from "../main";
import { type SearchIndexStatus } from "../search-index";

type Sort = "rel" | "lib";

/** 默认按书库顺序（左侧书库的目录与书名次序），需要更看重命中密度时再切「相关度」 */
const DEFAULT_SORT: Sort = "lib";

const PAGE_SIZE = 50;
/**
 * 边搜边显时最多铺多少条：这期间不分页（否则滚到底就看不到新结果，只能干等），
 * 但全量铺几千行每次重绘都卡，留一个上限。
 */
const PARTIAL_MAX = 400;
/** 全库检索的输入防抖：太短会边打字边全库扫描 */
const DEBOUNCE_FULL = 350;

/**
 * 检索面板：左侧栏「搜索」子页的内容。
 * 输入框由侧栏持有，这里只负责「拿到关键词之后怎么搜、怎么排、怎么翻页」。
 * 只做全文检索 —— 按书名找书用「书库」子页的筛选框即可。
 */
export class SearchPane {
  sort: Sort = DEFAULT_SORT;
  query = "";
  /** 可多选：空数组 = 全库，否则取并集 */
  private scopes: string[] = [];
  private results: SearchHit[] | null = null;
  private page = 1;
  /** 每次开跑 +1；旧检索发现令牌变了就自己停手，结果也不会被渲染 */
  private token = 0;
  private runTimer = 0;

  private root: HTMLElement | null = null;
  private listEl: HTMLElement | null = null;
  private progressEl: HTMLElement | null = null;
  /** 结果统计 + 翻页：固定在结果列表上方，不随滚动移动 */
  private fixedEl: HTMLElement | null = null;
  /** 顶部索引状态条：只留一句话，详情放设置页 */
  private indexEl: HTMLElement | null = null;
  /** 边搜边显：上一次增量重绘的时间，用来节流（每 8 篇一次回调也不必每次都重画） */
  private partialAt = 0;
  /** 检索尚未结束时手上已有的命中：排序 / 重绘时不能把它当成「没结果」清空 */
  private partialHits: SearchHit[] | null = null;
  private partialInfo: { done: number; total: number } | null = null;
  private indexStatus: SearchIndexStatus = {
    state: "idle",
    done: 0,
    total: 0,
    docs: 0,
    bytes: 0,
    builtAt: 0,
  };
  private unsubIndex: (() => void) | null = null;
  private progressLabel: HTMLElement | null = null;
  private progressFill: HTMLElement | null = null;
  /** 右下角「↓ 还有 N 条」：检索中列表还在长，用它代替自动跟随 */
  private moreEl: HTMLElement | null = null;

  // 范围选择：按钮在侧栏搜索框右边（视图创建后交进来），面板是挂 body 的浮窗
  private scopeAnchorEl: HTMLElement | null = null;
  private scopeBadgeEl: HTMLElement | null = null;
  private scopeChipsEl: HTMLElement | null = null;
  private scopePanelEl: HTMLElement | null = null;
  private scopeFilterEl: HTMLInputElement | null = null;
  private scopeListEl: HTMLElement | null = null;
  private scopeSumEl: HTMLElement | null = null;
  private scopeResetEl: HTMLButtonElement | null = null;
  private scopeRows = new Map<string, { row: HTMLElement; box: HTMLElement }>();
  /** 书库分组头的三态勾选框：一点全选 / 取消整个书库 */
  private scopeGroupBoxes: { head: HTMLElement; box: HTMLElement; rels: string[] }[] = [];
  /** 打开面板时取一次目录树：每敲一个字都重建整棵树太浪费 */
  private scopeNodeCache: TreeNode[] = [];
  /** 目录树按书库切开后的分组（顺序即设置里的书库顺序） */
  private scopeGroupsCache: { name: string; nodes: TreeNode[] }[] = [];
  /** 目录树的父子索引，跟着 scopeNodeCache 一起失效 */
  private scopeTree: { kids: Map<string, TreeNode[]>; parent: Map<string, string> } | null = null;
  private scopeOpen = false;
  private scopeFilter = "";
  /** 展开过的目录；每次打开面板都清空，从一级重新收起 */
  private scopeExpanded = new Set<string>();
  /** 浮窗由 float.ts 统一管理（定位 / 点外面关闭 / 矮窗口撑满） */
  private scopeFloat: FloatPanel | null = null;

  constructor(private plugin: LivingStonePlugin) {
    const saved = plugin.settings.searchScopes;
    this.scopes = Array.isArray(saved) ? saved.slice() : [];
  }

  // ---------------------------------------------------------------- 生命周期

  mount(parent: HTMLElement, initialQuery?: string) {
    if (initialQuery !== undefined) this.query = initialQuery;
    this.root = parent.createDiv({ cls: "lss lss-inline" });
    this.unsubIndex?.();
    this.unsubIndex =
      this.plugin.searchIndex?.subscribe((status) => {
        this.indexStatus = status;
        this.renderIndexStatus();
      }) ?? null;
    this.render();
  }

  unmount() {
    window.clearTimeout(this.runTimer);
    this.unsubIndex?.();
    this.unsubIndex = null;
    this.indexEl = null;
    this.token++;
    this.closeScopePanel();
    this.root?.remove();
    this.root = null;
    this.listEl = null;
    this.progressEl = null;
    this.fixedEl = null;
    this.progressLabel = null;
    this.progressFill = null;
    this.moreEl = null;
    this.scopeAnchorEl = null;
    this.scopeBadgeEl = null;
    this.scopeChipsEl = null;
    this.scopeFilterEl = null;
    this.scopeListEl = null;
    this.scopeSumEl = null;
    this.scopeResetEl = null;
    this.scopeRows.clear();
    this.scopeGroupBoxes = [];
    this.scopeNodeCache = [];
    this.scopeGroupsCache = [];
    this.scopeTree = null;
  }

  refresh() {
    if (!this.root) return;
    this.render();
  }

  // ---------------------------------------------------------------- 关键词

  /** 输入过程中调用：防抖 + 立刻作废旧检索 + 先显示「正在检索」 */
  onQueryChange(next: string) {
    window.clearTimeout(this.runTimer);
    const changed = next.trim() !== this.query.trim();
    this.query = next;
    if (!changed) return; // 只是光标移动／首尾空白变化，不必重搜

    this.page = 1;
    this.invalidate();
    if (!this.query.trim()) {
      this.results = null;
      this.renderResults();
      return;
    }
    // 旧结果立刻清掉：屏幕上不能留着上一次关键词的结果
    this.results = null;
    this.showPending();
    this.runTimer = window.setTimeout(() => void this.run(), DEBOUNCE_FULL);
  }

  /** 回车等「立刻要结果」的场合：不防抖，直接开跑 */
  runNow(next?: string) {
    window.clearTimeout(this.runTimer);
    if (next !== undefined) this.query = next;
    this.page = 1;
    this.invalidate();
    if (!this.query.trim()) {
      this.results = null;
      this.renderResults();
      return;
    }
    void this.run();
  }

  focusScopeFilter() {
    window.setTimeout(() => this.scopeFilterEl?.focus(), 0);
  }

  /** 让正在进行的检索立刻作废（不再读文件、不再刷进度、结果不渲染） */
  private invalidate() {
    this.token++;
    // 换关键词 / 换范围 = 新一轮：回到顶部，别停在上一次搜索的位置
    this.resetScroll();
    this.partialAt = 0;
    this.partialHits = null;
    this.partialInfo = null;
    this.progressEl?.addClass("lsr-hidden");
    if (this.progressFill) this.progressFill.style.removeProperty("width");
    this.progressLabel?.setText("");
  }

  /**
   * 新一轮检索：整条链路回到顶部。
   * 不能指望「清空内容后浏览器自己把 scrollTop 归零」—— 列表刚被清空、新结果又马上填回来时
   * 浏览器还没走过一次布局，滚动位置会原样留着，看起来就像还停在上一次搜索的地方。
   * 有的主题让外层（view-content 等）承担滚动，所以一路往上都复位，别只清列表自己。
   */
  private resetScroll() {
    let el: HTMLElement | null = this.listEl;
    while (el) {
      if (el.scrollTop) el.scrollTop = 0;
      el = el.parentElement;
    }
  }

  /** 内容还没铺满视口时不算「在底部」：没有可滚的，更没什么可跟随的 */
  private canScroll(box: HTMLElement): boolean {
    return box.scrollHeight - box.clientHeight >= 40;
  }

  private showPending() {
    const box = this.listEl;
    if (!box) return;
    box.empty();
    this.fixedEl?.empty();
    box.scrollTop = 0;
    this.syncMorePill();
    const q = this.query.trim();
    box.createDiv({ cls: "lss-hint", text: `正在检索「${q}」…` });
  }

  // ---------------------------------------------------------------- 渲染

  private render() {
    const root = this.root;
    if (!root) return;
    window.clearTimeout(this.runTimer);
    // 旧检索立刻作废：DOM 都要重建了，它写不进任何地方
    this.token++;
    this.partialAt = 0;
    this.partialHits = null;
    this.partialInfo = null;
    // 浮窗挂在 body 上，不跟着 root 走：重绘前先收掉，免得留一个悬空的
    this.closeScopePanel();
    root.empty();
    this.pruneScopes();
    this.scopeRows.clear();
    this.scopeListEl = null;
    this.scopeSumEl = null;
    this.scopeResetEl = null;

    this.indexEl = root.createDiv({ cls: "lss-index-status" });
    this.renderIndexStatus();

    this.progressEl = root.createDiv({ cls: "lss-progress lsr-hidden" });
    this.progressLabel = this.progressEl.createDiv({ cls: "lss-progress-label", text: "" });
    const track = this.progressEl.createDiv({ cls: "lss-progress-track" });
    this.progressFill = track.createDiv({ cls: "lss-progress-fill" });

    this.fixedEl = root.createDiv({ cls: "lss-fixed" });
    this.listEl = root.createDiv({ cls: "lss-results" });
    this.moreEl = root.createDiv({ cls: "lss-more lsr-hidden" });
    this.moreEl.addEventListener("click", () => this.scrollToBottom());
    // 自己滚回去看某条时，提示要跟着隐掉；滚到一半又出现「还有 N 条」
    this.listEl.addEventListener("scroll", () => this.syncMorePill());
    this.renderResults();

    if (this.query.trim() && !this.results) window.setTimeout(() => void this.run(), 0);
  }

  /**
   * 索引状态条：侧栏很窄，只说「建好没 / 多少篇」。
   * 体积、更新时间与更新按钮都放设置页，不在这里堆一长串。
   */
  private renderIndexStatus() {
    const el = this.indexEl;
    if (!el) return;
    const s = this.indexStatus;
    let text: string;
    let extra = "";
    if (s.state === "building") {
      const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
      text = `正在建立索引：${s.done} / ${s.total}（${pct}%）`;
      extra = " is-building";
    } else if (s.state === "ready") {
      text = `✓ 索引已就绪（${s.docs} 篇）`;
      extra = " is-ready";
    } else if (s.state === "unavailable") {
      text = "索引不可用，检索会扫描全库";
      extra = " is-off";
    } else {
      text = "索引准备中…（后台自动建立）";
    }
    el.className = "lss-index-status" + extra;
    el.setText(text);
  }

  // ---------------------------------------------------------------- 范围（多选）

  /**
   * 按书库分别建树，顺序跟左侧书库一致；同名目录只算一个范围。
   * 面板只展示分组，范围本身仍按 rel 记账，老设置无需迁移。
   */
  private scopeGroups(): { name: string; nodes: TreeNode[] }[] {
    const roots = this.plugin.settings.dataRoots ?? [];
    const names = this.plugin.settings.dataRootNames ?? [];
    const groups: { name: string; nodes: TreeNode[] }[] = [];
    const seen = new Set<string>();
    const collect = (books: BookMeta[], label: string) => {
      const tree = this.plugin.library.buildTreeOf(books);
      const nodes: TreeNode[] = [];
      const walk = (n: TreeNode) => {
        for (const c of n.children) {
          if (c.count === 0) continue;
          if (!seen.has(c.rel)) {
            seen.add(c.rel);
            nodes.push(c);
          }
          walk(c);
        }
      };
      walk(tree);
      if (nodes.length) groups.push({ name: label, nodes });
    };
    roots.forEach((root: string, i: number) => {
      collect(
        this.plugin.library.books.filter((b) => this.plugin.library.rootIndexOf(b) === i),
        rootDisplayName(root, names[i])
      );
    });
    const orphans = this.plugin.library.books.filter(
      (b) => this.plugin.library.rootIndexOf(b) < 0
    );
    if (orphans.length) collect(orphans, "其他");
    return groups;
  }

  /** 去掉已经不存在的目录（改过库结构后老设置可能失效），顺手把嵌套范围收成最上层 */
  private pruneScopes() {
    const groups = this.scopeGroups();
    this.scopeGroupsCache = groups;
    const nodes = groups.reduce<TreeNode[]>((all, g) => all.concat(g.nodes), []);
    this.scopeNodeCache = nodes;
    this.scopeTree = null;
    const valid = new Set(nodes.map((n) => n.rel));
    const kept = this.scopes.filter((s) => valid.has(s));
    const next = this.collapseScopes(this.checkedSet(kept));
    if (next.join("\n") !== this.scopes.join("\n")) this.scopes = next;
  }

  private books() {
    return this.plugin.library.booksInScopes(this.scopes);
  }

  private scopeLabel(): string {
    const n = this.scopes.length;
    if (!n) return "全库";
    if (n === 1) return this.scopes[0].split("/").pop() ?? this.scopes[0];
    return `${n} 个范围`;
  }

  /**
   * 视图把搜索框右边的「范围」图标按钮交进来。
   * 面板贴它弹出，徽标与选中态也都画在它身上。
   */
  bindScopeButton(anchor: HTMLElement, badge?: HTMLElement | null) {
    // 换了一个新按钮（视图重绘过）：旧的锚点已经不在文档里，浮窗跟着收掉
    if (this.scopeAnchorEl && this.scopeAnchorEl !== anchor) this.closeScopePanel();
    this.scopeAnchorEl = anchor;
    this.scopeBadgeEl = badge ?? null;
    this.syncScopeButton();
  }

  /** 点图标按钮：开／关浮窗 */
  toggleScopePanel(anchor?: HTMLElement) {
    if (this.scopeOpen) {
      this.closeScopePanel();
      return;
    }
    if (anchor) this.scopeAnchorEl = anchor;
    this.openScopePanel();
  }

  /**
   * 浮窗挂在 activeDocument.body 上、position: fixed：
   * 侧栏再矮、再窄也挤不到它，也不会被侧栏的 overflow 裁掉。
   * 定位（贴按钮 / 翻到上方 / 矮窗口撑满）统一由 float.ts 处理。
   */
  private openScopePanel() {
    const anchor = this.scopeAnchorEl;
    if (!anchor || !anchor.isConnected) return;
    this.scopeFloat?.close();

    const float = openFloat({
      anchor,
      cls: "lss-scope-pop",
      label: "检索范围",
      width: 316,
      onClose: () => this.resetScopePanel(),
    });
    this.scopeFloat = float;
    this.scopePanelEl = float.el;
    this.scopeOpen = true;

    // 每次打开都从一级重新收起：目录树摊开几百行反而不好找；筛选也清掉
    this.scopeExpanded.clear();
    this.scopeFilter = "";
    this.fillScopePanel();
    // 内容填完再量一次：按真实高度决定贴哪边
    float.reposition();
    // 手机上别自动聚焦筛选框：一聚焦就弹键盘，横屏本来就矮，面板会被顶掉半截
    if (!Platform.isMobile) this.focusScopeFilter();
    this.syncScopeButton();
  }

  closeScopePanel() {
    if (this.scopeFloat) {
      this.scopeFloat.close();
      return;
    }
    this.resetScopePanel();
  }

  /** 浮窗已从 DOM 摘掉：把引用与状态收拾干净（按钮高亮也跟着变） */
  private resetScopePanel() {
    const had = this.scopeOpen || !!this.scopePanelEl;
    this.scopeFloat = null;
    this.scopeOpen = false;
    this.scopePanelEl = null;
    this.scopeChipsEl = null;
    this.scopeFilterEl = null;
    this.scopeListEl = null;
    this.scopeSumEl = null;
    this.scopeResetEl = null;
    this.scopeRows.clear();
    this.scopeGroupBoxes = [];
    this.scopeFilter = "";
    if (had) this.syncScopeButton();
  }

  /** 已选范围：浮窗下方的一排标签，× 摘掉其中一个；空的时候整行收起 */
  private renderChips() {
    const chips = this.scopeChipsEl;
    if (!chips) return;
    chips.empty();
    chips.toggleClass("is-empty", !this.scopes.length);
    for (const rel of this.scopes) {
      const chip = chips.createSpan({ cls: "lss-chip", attr: { title: rel } });
      chip.createSpan({ cls: "lss-chip-name", text: rel.split("/").pop() || rel });
      // × 用真按钮：触屏上手指点得中，也不再套 Obsidian 的默认按钮皮肤
      const x = chip.createEl("button", {
        cls: "lss-chip-x clickable-icon",
        attr: { "aria-label": `把「${rel}」移出检索范围`, title: "移出范围" },
      });
      setPluginIcon(x, "x", "×");
      x.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.commitScopes(this.scopes.filter((s) => s !== rel));
      });
    }
  }

  /** 篇数、合计、「全库」是否可点、按钮上的徽标：改完范围统一刷这几处 */
  private syncScopeChrome() {
    const n = this.scopes.length;
    const count = n ? this.books().length : this.plugin.library.books.length;
    if (this.scopeSumEl) {
      this.scopeSumEl.setText(n ? `已选 ${n} 个目录 · ${count} 篇` : `全库 · ${count} 篇`);
    }
    if (this.scopeResetEl) this.scopeResetEl.disabled = n === 0;
    this.syncScopeButton();
  }

  /** 搜索框右边那个图标按钮：选中态、徽标数字、无障碍标签 */
  private syncScopeButton() {
    const n = this.scopes.length;
    const count = n ? this.books().length : this.plugin.library.books.length;
    if (this.scopeBadgeEl) {
      this.scopeBadgeEl.setText(n > 9 ? "9+" : String(n));
      this.scopeBadgeEl.toggleClass("is-empty", n === 0);
    }
    const btn = this.scopeAnchorEl;
    if (!btn) return;
    btn.toggleClass("is-active", n > 0);
    btn.setAttr("aria-expanded", this.scopeOpen ? "true" : "false");
    const label = n ? `检索范围：${n} 个目录，共 ${count} 篇` : `检索范围：全库，共 ${count} 篇`;
    btn.setAttr("aria-label", label);
    btn.setAttr("title", label);
  }

  private fillScopePanel() {
    const panel = this.scopePanelEl;
    if (!panel) return;
    panel.empty();
    this.scopeRows.clear();

    const head = panel.createDiv({ cls: "lss-scope-head" });
    head.createSpan({ cls: "lss-scope-title", text: "检索范围" });
    const reset = head.createEl("button", {
      cls: "lss-scope-reset",
      text: "全库",
      attr: { title: "清空范围，检索整个书库" },
    });
    reset.addEventListener("click", () => this.commitScopes([]));
    this.scopeResetEl = reset;

    const search = panel.createDiv({ cls: "lss-scope-search" });
    setPluginIcon(search.createSpan({ cls: "lss-scope-search-ic" }), "search", "⌕");
    const filter = search.createEl("input", {
      cls: "lss-scope-filter",
      attr: { type: "text", placeholder: "筛选分类或目录…", spellcheck: "false" },
    });
    filter.value = this.scopeFilter;
    this.scopeFilterEl = filter;
    filter.addEventListener("input", () => {
      this.scopeFilter = filter.value;
      this.renderScopeList();
    });
    filter.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      this.closeScopePanel();
    });
    attachClearButton(search, filter);

    this.scopeListEl = panel.createDiv({ cls: "lss-scope-list" });

    // 已选的范围：浮窗下方单独一条，摘掉某个范围也在这里
    const picked = panel.createDiv({ cls: "lss-scope-picked" });
    this.scopeSumEl = picked.createDiv({ cls: "lss-scope-sum" });
    this.scopeChipsEl = picked.createDiv({ cls: "lss-chips" });
    this.renderChips();

    const foot = panel.createDiv({ cls: "lss-scope-foot" });
    foot.createSpan({ cls: "lss-scope-tip", text: "勾选父目录，其下子目录一并计入" });
    const done = foot.createEl("button", { cls: "lss-scope-done", text: "完成" });
    done.addEventListener("click", () => this.closeScopePanel());

    const groups = this.scopeGroups();
    this.scopeGroupsCache = groups;
    this.scopeNodeCache = groups.reduce<TreeNode[]>((all, g) => all.concat(g.nodes), []);
    this.scopeTree = null;
    this.renderScopeList();
    this.syncScopeChrome();
  }

  /**
   * 目录树：默认只铺一级，点开才往下走；筛选时自动展开到命中项。
   * 层级靠缩进 + 三角，不再把几百个目录一次摊平 —— 那样根本看不出谁属于谁。
   */
  private renderScopeList() {
    const list = this.scopeListEl;
    if (!list) return;
    const keep = list.scrollTop;
    list.empty();
    this.scopeRows.clear();
    this.scopeGroupBoxes = [];

    const nodes = this.scopeNodeCache;
    const { kids } = this.treeIndex();
    const checked = this.checkedSet();

    const q = this.scopeFilter.trim().toLowerCase();
    // 命中的目录 + 它的所有上级：上级要留着，才看得出命中在哪一层
    const shown = new Set<string>();
    if (q) {
      for (const n of nodes) {
        if (!n.rel.toLowerCase().includes(q)) continue;
        let cur = n.rel;
        while (cur) {
          shown.add(cur);
          cur = this.parentOf(cur);
        }
      }
    }

    const addRow = (host: HTMLElement, node: TreeNode, depth: number, hasKids: boolean) => {
      const on = checked.has(node.rel);
      const row = host.createDiv({
        cls:
          "lss-scope-row" +
          (depth ? " is-child" : "") +
          (hasKids ? " has-kids" : "") +
          (on ? " is-checked" : ""),
        attr: {
          role: "checkbox",
          "aria-checked": on ? "true" : "false",
          tabindex: "0",
        },
      });
      row.style.paddingLeft = 6 + depth * 18 + "px";

      // 没子目录也留出同宽的空位，兄弟行的勾选框才对得齐
      const caret = row.createSpan({ cls: "lss-scope-caret" });
      if (hasKids && !q) {
        const open = this.scopeExpanded.has(node.rel);
        setPluginIcon(caret, open ? "chevron-down" : "chevron-right", open ? "▾" : "▸");
        caret.setAttr("title", open ? "收起子目录" : "展开子目录");
        caret.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (open) this.scopeExpanded.delete(node.rel);
          else this.scopeExpanded.add(node.rel);
          this.renderScopeList();
        });
      }

      const box = row.createDiv({ cls: "lss-scope-box" });
      box.setText(on ? "✓" : "");
      row.createSpan({ cls: "lss-scope-name", text: node.name });
      row.createSpan({ cls: "lss-scope-count", text: String(node.count) });
      row.addEventListener("click", () => this.toggleScope(node.rel));
      row.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        this.toggleScope(node.rel);
      });
      this.scopeRows.set(node.rel, { row, box });
    };

    const walk = (host: HTMLElement, items: TreeNode[], depth: number) => {
      for (const node of items) {
        if (q && !shown.has(node.rel)) continue;
        const childCount = (kids.get(node.rel) ?? []).length;
        addRow(host, node, depth, childCount > 0);
        // 筛选时一律展开，命中项才露得出来
        if (childCount && (q || this.scopeExpanded.has(node.rel))) {
          walk(host, kids.get(node.rel) ?? [], depth + 1);
        }
      }
    };

    // 按书库切开：库的顺序就是设置里的顺序，中间用分割线隔开
    const groups = this.scopeGroupsCache.length
      ? this.scopeGroupsCache
      : [{ name: "书库", nodes }];
    const allRels = new Set(nodes.map((n) => n.rel));
    let shownGroups = 0;
    for (const g of groups) {
      if (q && !g.nodes.some((n) => shown.has(n.rel))) continue;
      // 顶层：父目录不在树里的那些（深层节点会跟着父节点展开）
      const tops = g.nodes.filter((n) => !allRels.has(this.parentOf(n.rel)));
      // 整库勾选范围：从顶层往下收全子树；跨库同名目录只归第一个库，仍按各自路径记账
      const rels = new Set<string>();
      for (const n of tops.length ? tops : g.nodes) {
        rels.add(n.rel);
        for (const d of this.descendants(n.rel)) rels.add(d);
      }
      const ids = Array.from(rels);
      const state = this.scopeGroupState(ids, checked);
      const head = list.createDiv({
        cls:
          "lss-scope-root" +
          (shownGroups++ ? "" : " is-first") +
          (state === "all" ? " is-checked" : state === "some" ? " is-partial" : ""),
        attr: {
          role: "checkbox",
          "aria-checked": state === "all" ? "true" : state === "some" ? "mixed" : "false",
          tabindex: "0",
          title: state === "all" ? "取消整个书库" : "全选整个书库",
        },
      });
      const box = head.createDiv({ cls: "lss-scope-root-box" });
      box.setText(state === "all" ? "✓" : state === "some" ? "–" : "");
      head.createSpan({ cls: "lss-scope-root-name", text: g.name });
      head.createSpan({
        cls: "lss-scope-root-count",
        text: `${g.nodes.length} 类`,
        attr: { title: "该书库的分类数" },
      });
      head.addEventListener("click", () => this.toggleScopeGroup(ids));
      head.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        this.toggleScopeGroup(ids);
      });
      this.scopeGroupBoxes.push({ head, box, rels: ids });
      walk(list, tops, 0);
    }

    if (!list.querySelector(".lss-scope-row")) {
      list.createDiv({
        cls: "lss-hint",
        text: q ? `没有匹配「${this.scopeFilter.trim()}」的目录` : "书库里还没有分类目录",
      });
    }
    list.scrollTop = keep;
  }

  private parentOf(rel: string): string {
    return rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
  }

  /** 目录树的父子索引（只含面板里真显示的目录）；换缓存时一起失效 */
  private treeIndex(): { kids: Map<string, TreeNode[]>; parent: Map<string, string> } {
    if (!this.scopeNodeCache.length) {
      const groups = this.scopeGroups();
      this.scopeGroupsCache = groups;
      this.scopeNodeCache = groups.reduce<TreeNode[]>((all, g) => all.concat(g.nodes), []);
    }
    if (this.scopeTree) return this.scopeTree;
    const kids = new Map<string, TreeNode[]>();
    const parent = new Map<string, string>();
    for (const n of this.scopeNodeCache) {
      const p = this.parentOf(n.rel);
      parent.set(n.rel, p);
      const arr = kids.get(p);
      if (arr) arr.push(n);
      else kids.set(p, [n]);
    }
    this.scopeTree = { kids, parent };
    return this.scopeTree;
  }

  /** 所有下级（不含自己） */
  private descendants(rel: string): string[] {
    const { kids } = this.treeIndex();
    const out: string[] = [];
    const walk = (r: string) => {
      for (const k of kids.get(r) ?? []) {
        out.push(k.rel);
        walk(k.rel);
      }
    };
    walk(rel);
    return out;
  }

  /** 真正勾上的目录：scopes 展开成子树，再把「子目录全选」的父目录回卷上来 */
  private checkedSet(from: string[] = this.scopes): Set<string> {
    const { kids } = this.treeIndex();
    const on = new Set<string>();
    const add = (rel: string) => {
      if (on.has(rel)) return;
      on.add(rel);
      for (const k of kids.get(rel) ?? []) add(k.rel);
    };
    for (const s of from) add(s);
    // 从深到浅回卷：子目录全勾上，父目录就算勾上
    const byDepth = this.scopeNodeCache
      .map((n) => ({ n, d: n.rel.split("/").length }))
      .sort((a, b) => b.d - a.d);
    for (const { n } of byDepth) {
      const ks = kids.get(n.rel) ?? [];
      if (ks.length && ks.every((k) => on.has(k.rel))) on.add(n.rel);
    }
    return on;
  }

  /** 反过来只留最上层：父目录勾上就不必再单列它的子目录，标签才不会炸成一片 */
  private collapseScopes(on: Set<string>): string[] {
    const { parent } = this.treeIndex();
    const out: string[] = [];
    for (const rel of on) {
      let a = parent.get(rel) ?? "";
      let covered = false;
      while (a) {
        if (on.has(a)) {
          covered = true;
          break;
        }
        a = parent.get(a) ?? "";
      }
      if (!covered) out.push(rel);
    }
    return out.sort(naturalCompare);
  }

  /**
   * 勾一个目录＝整棵子树一起勾，取消也一样。
   * 之后往上核对：子目录全勾上就带上父目录，缺一个就把父目录摘掉。
   */
  private toggleScope(rel: string) {
    const on = this.checkedSet();
    const off = on.has(rel);
    const subs = this.descendants(rel);
    for (const p of [rel, ...subs]) {
      if (off) on.delete(p);
      else on.add(p);
    }
    // 勾上父目录时顺手展开，让人看见整棵子树都跟着勾上了
    if (!off && subs.length) this.scopeExpanded.add(rel);
    const { kids, parent } = this.treeIndex();
    let a = parent.get(rel) ?? "";
    while (a) {
      const ks = kids.get(a) ?? [];
      if (ks.length && ks.every((k) => on.has(k.rel))) on.add(a);
      else on.delete(a);
      a = parent.get(a) ?? "";
    }
    this.commitScopes(this.collapseScopes(on));
  }

  /** 整个书库的勾选状态：一个都没勾 / 勾了一部分 / 全勾 */
  private scopeGroupState(rels: string[], on: Set<string>): "none" | "some" | "all" {
    const hits = rels.reduce((n, r) => n + (on.has(r) ? 1 : 0), 0);
    if (!hits) return "none";
    return hits === rels.length ? "all" : "some";
  }

  /** 点书库头：没全勾就整库选上，已经全勾就整库取消 */
  private toggleScopeGroup(rels: string[]) {
    if (!rels.length) return;
    const on = this.checkedSet();
    const all = rels.every((r) => on.has(r));
    for (const r of rels) {
      if (all) on.delete(r);
      else on.add(r);
    }
    // 子目录变了，逐层向上回卷父目录（跨库同名路径可能共用父节点）
    const { kids, parent } = this.treeIndex();
    const seen = new Set<string>();
    for (const r of rels) {
      let a = parent.get(r) ?? "";
      while (a && !seen.has(a)) {
        seen.add(a);
        const ks = kids.get(a) ?? [];
        if (ks.length && ks.every((k) => on.has(k.rel))) on.add(a);
        else on.delete(a);
        a = parent.get(a) ?? "";
      }
    }
    this.commitScopes(this.collapseScopes(on));
  }

  private syncScopePanel() {
    const on = this.checkedSet();
    for (const [rel, { row, box }] of this.scopeRows) {
      const checked = on.has(rel);
      row.toggleClass("is-checked", checked);
      row.setAttr("aria-checked", checked ? "true" : "false");
      box.setText(checked ? "✓" : "");
    }
    // 单条目录勾选后，书库头也要跟着变成半选 / 全选 / 未选
    for (const { head, box, rels } of this.scopeGroupBoxes) {
      const state = this.scopeGroupState(rels, on);
      head.toggleClass("is-checked", state === "all");
      head.toggleClass("is-partial", state === "some");
      head.setAttr("aria-checked", state === "all" ? "true" : state === "some" ? "mixed" : "false");
      head.setAttr("title", state === "all" ? "取消整个书库" : "全选整个书库");
      box.setText(state === "all" ? "✓" : state === "some" ? "–" : "");
    }
  }

  private commitScopes(next: string[]) {
    // 存最上层：勾了父目录就不再单列子目录
    const list = this.collapseScopes(this.checkedSet(next.filter(Boolean)));
    this.scopes = list;
    this.plugin.settings.searchScopes = list.slice();
    void this.plugin.saveSettings();

    this.renderChips();
    this.syncScopeChrome();
    this.syncScopePanel();
    this.page = 1;

    window.clearTimeout(this.runTimer);
    this.invalidate();
    if (!this.query.trim()) {
      this.results = null;
      this.renderResults();
      return;
    }
    this.results = null;
    this.showPending();
    void this.run();
  }

  // ---------------------------------------------------------------- 检索

  private async run() {
    if (!this.listEl) return;
    const q = this.query.trim();
    const token = ++this.token;
    if (!q) {
      this.results = null;
      this.renderResults();
      return;
    }

    const books = this.books();
    // 新一轮检索：上一轮的节流计时作废，第一条命中要立刻显示
    this.partialAt = 0;
    // 索引没建好、或关键词只有一个字（没有相邻片段可用）时，退回原来的全库扫描。
    // 有候选时只对这些书读正文，snippet / 小节定位仍走同一套逻辑。
    const candidate = this.plugin.searchIndex?.candidates(q, books) ?? null;
    const scan = candidate ? books.filter((b) => candidate.has(b.path)) : books;
    this.results = null;
    this.partialHits = null;
    this.partialInfo = null;
    this.listEl.empty();
    this.fixedEl?.empty();
    this.listEl.createDiv({
      cls: "lss-hint",
      text: `正在检索「${q}」…（${scan.length} 篇${candidate ? "候选" : ""}）`,
    });
    this.progressEl?.removeClass("lsr-hidden");
    if (this.progressFill) this.progressFill.style.removeProperty("width");
    this.progressLabel?.setText(`0 / ${scan.length}（0%）`);

    const hits = await fullTextSearch(q, scan, (b) => this.plugin.library.read(b), {
      limit: 2000,
      cancelled: () => token !== this.token,
      onProgress: (done, total) => {
        if (token !== this.token) return;
        const pct = total ? Math.round((done / total) * 100) : 0;
        if (this.progressFill) this.progressFill.style.width = pct + "%";
        this.progressLabel?.setText(`${done} / ${total}（${pct}%）`);
      },
      // 边搜边出：先把手上的命中显示出来，别让人对着进度条干等
      onHits: (partial, done, total) => {
        if (token !== this.token) return;
        this.renderPartial(partial, done, total);
      },
    });

    // 期间改过关键词 / 换过范围 / 视图重绘过 → 这批结果一律丢弃
    if (token !== this.token) return;
    if (q !== this.query.trim()) return;
    if (!this.listEl?.isConnected) return;

    this.progressEl?.addClass("lsr-hidden");
    this.partialHits = null;
    this.partialInfo = null;
    this.results = hits;
    // 收尾把整页换成定型结果时，保住用户已经滚到的位置（边搜时他可能已经在往下看了）
    this.renderResults(undefined, true);
  }

  /**
   * 边搜边显：把手上的命中先铺出来。
   * 节流到 ~320ms（每命中一条都重排整页太费）。重绘时**不跟着新结果往下走**：
   * 停在哪条就还在哪条，底部长出来的新结果交给右下角那个「↓ 还有 N 条」——
   * 搜索还没结束时列表一直在长，自动跟随会把正在看的内容一次次顶走。
   */
  private renderPartial(hits: SearchHit[], done: number, total: number) {
    const box = this.listEl;
    if (!box || !hits.length) return;
    const now = Date.now();
    if (this.partialAt && now - this.partialAt < 320) return;
    this.partialAt = now;
    this.partialHits = hits;
    this.partialInfo = { done, total };
    this.page = 1;
    // keepScroll：按视口顶部那条书原样放回去（在顶部时 anchor 为 null，自然停在第一条）
    this.renderResults({ hits, done, total }, true);
  }

  /** 贴住底部：跳到底部看最新的那批结果（点「还有 N 条」时用） */
  private scrollToBottom() {
    const box = this.listEl;
    if (!box) return;
    // 内容不够长、根本没得滚：别去动它
    if (!this.canScroll(box)) return;
    const go = () => {
      box.scrollTop = box.scrollHeight;
    };
    go();
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => {
        if (box.isConnected) go();
        this.syncMorePill();
      });
    }
    this.syncMorePill();
  }

  /**
   * 右下角的小提示：视口下面还压着多少条。
   * 不看「跟不跟随」，只看「有没有没看到的」—— 在顶部时不显示（那是正常的长列表）。
   */
  private syncMorePill() {
    const pill = this.moreEl;
    const box = this.listEl;
    if (!pill) return;
    // 只在检索进行中提示：收尾后按页显示，再提「还有 N 条」只会让人以为是翻页
    if (!box || !this.partialInfo || !this.canScroll(box) || box.scrollTop <= 8) {
      pill.addClass("lsr-hidden");
      return;
    }
    const bottom = box.scrollTop + box.clientHeight;
    let below = 0;
    for (const row of Array.from(box.querySelectorAll<HTMLElement>(".lss-hit"))) {
      if (row.offsetTop >= bottom - 4) below++;
    }
    if (!below) {
      pill.addClass("lsr-hidden");
      return;
    }
    pill.setText(`↓ 还有 ${below} 条`);
    pill.removeClass("lsr-hidden");
  }

  // ---------------------------------------------------------------- 排序

  /** 书库里的原始顺序，作为「书库顺序」与相关度并列时的次序 */
  private orderIndex(): Map<string, number> {
    const map = new Map<string, number>();
    this.plugin.library.books.forEach((b, i) => map.set(b.path, i));
    return map;
  }

  private sortedHits(hits: SearchHit[]): SearchHit[] {
    const idx = this.orderIndex();
    const at = (h: SearchHit) => idx.get(h.book.path) ?? Number.MAX_SAFE_INTEGER;
    const list = hits.slice();
    if (this.sort === "lib") {
      list.sort((a, b) => at(a) - at(b));
    } else {
      // 先按命中处数，再按书库顺序 —— 规则固定，不会因并发读取的完成先后而抖动
      list.sort((a, b) => b.count - a.count || at(a) - at(b));
    }
    return list;
  }

  // ---------------------------------------------------------------- 结果

  private renderResults(
    partialArg?: { hits: SearchHit[]; done: number; total: number },
    keepScroll = false
  ) {
    const box = this.listEl;
    if (!box) return;
    // 检索刚结束时整页会重画：先记住用户滚到了哪一条，画完再放回去
    const anchor = keepScroll ? this.captureAnchor(box) : null;
    // 不保留位置的整页重绘（换词、切排序、翻页、清空）一律从头开始
    if (!keepScroll) this.resetScroll();
    box.empty();
    this.fixedEl?.empty();

    const q = this.query.trim();
    const terms = parseTerms(q);
    // 检索还没结束时的普通重绘（切换排序等）也按「边搜边显」处理，别把已有结果丢掉
    const partial =
      partialArg ??
      (this.partialInfo && this.partialHits
        ? { hits: this.partialHits, done: this.partialInfo.done, total: this.partialInfo.total }
        : undefined);

    if (!q) {
      const noLib = !(this.plugin.settings.dataRoots ?? []).length;
      box.createDiv({
        cls: "lss-hint",
        text: noLib
          ? "还没有添加书库。先到「书库」页点右上角齿轮，或直接在列表里点「添加书库」，指定一个放 md 文档的文件夹，再回来检索。"
          : `在上面的输入框里输入关键词并回车，在「${this.scopeLabel()}」内检索正文。多个关键词用空格隔开。`,
      });
      this.syncMorePill();
      return;
    }

    const raw = partial ? partial.hits : this.results;
    if (!raw) {
      this.syncMorePill();
      return;
    }
    if (!raw.length) {
      box.createDiv({ cls: "lss-hint", text: `没有找到「${q}」。` });
      if (terms.length > 1) {
        box.createDiv({
          cls: "lss-hint-dim",
          text: `当前要求同时包含：${terms.map((t) => `「${t}」`).join(" ")}，可减少关键词或换个说法。`,
        });
      }
      this.syncMorePill();
      return;
    }

    const hits = this.sortedHits(raw);
    const pageCount = Math.max(1, Math.ceil(hits.length / PAGE_SIZE));
    if (partial) {
      // 边搜边显不分页：把已找到的都铺出来，滚到底也能继续看到新命中的书
      this.page = 1;
    } else if (anchor) {
      // 收尾切回按页显示：页码落在他正在看的那一页，别把人弹回第一页
      this.page = Math.min(pageCount, Math.max(1, Math.floor(anchor.index / PAGE_SIZE) + 1));
    }
    if (this.page > pageCount) this.page = pageCount;
    if (this.page < 1) this.page = 1;
    const from = (this.page - 1) * PAGE_SIZE;
    const slice = partial ? hits.slice(0, PARTIAL_MAX) : hits.slice(from, from + PAGE_SIZE);

    const totalMentions = hits.reduce((s, h) => s + h.count, 0);

    const fixed = this.fixedEl ?? box;
    const head = fixed.createDiv({ cls: "lss-results-head" });
    const info = head.createDiv({ cls: "lss-results-info" });
    info.createSpan({ cls: "lss-results-n", text: `${hits.length} 篇` });
    // 还没扫完：明确告诉用户这是「目前找到的」，数字会继续长
    if (partial) {
      info.createSpan({
        cls: "lss-results-live",
        text: `检索中 ${partial.done}/${partial.total}`,
      });
    }
    if (totalMentions) {
      info.createSpan({ cls: "lss-results-extra", text: `${totalMentions} 处` });
    }
    if (terms.length > 1) {
      info.createSpan({ cls: "lss-results-extra", text: `${terms.length} 词` });
    }
    if (!partial && hits.length > PAGE_SIZE) {
      info.createSpan({
        cls: "lss-results-extra",
        text: `${from + 1}–${Math.min(from + PAGE_SIZE, hits.length)}`,
      });
    }

    // 排序做成一小段分段控件：两个选项并排，当前项用强调色填实，一眼看出现在按什么排
    const sortWrap = head.createDiv({
      cls: "lss-sort",
      attr: { role: "group", "aria-label": "排序方式" },
    });
    const mkSort = (label: string, value: Sort, title: string) => {
      const b = sortWrap.createEl("button", {
        cls: "lss-sort-btn" + (this.sort === value ? " is-active" : ""),
        text: label,
        attr: { title, "aria-pressed": this.sort === value ? "true" : "false" },
      });
      b.addEventListener("click", () => {
        if (this.sort === value) return;
        this.sort = value;
        this.page = 1;
        // 换了排序就是从头看：列表回顶部（清空再填在同一个任务里，位置不会自己归零）
        this.resetScroll();
        this.renderResults();
      });
    };
    mkSort("书库序", "lib", "按左侧书库的目录与书名顺序（默认）");
    mkSort("相关度", "rel", "命中处数多的排前面，同分按书库顺序");

    // 到顶的提示单独占一行：挤在统计里会把这一行撑成两行
    if (!partial && hits.length >= 2000) {
      fixed.createDiv({ cls: "lss-results-warn", text: "已达 2000 篇上限，建议缩小检索范围" });
    }

    // 翻页放在结果上方、且不随列表滚动；边搜边显时先不翻页（数量还在变）
    if (!partial && pageCount > 1) this.renderPager(fixed, pageCount);

    // 当前正在看的那本：与书库一致，把对应的结果标出来
    const currentPath = this.plugin.activeReaderPath?.() ?? "";

    for (const h of slice) {
      const row = box.createDiv({ cls: "lss-hit" });
      row.setAttr("data-path", h.book.path);
      row.toggleClass("is-current", !!currentPath && currentPath === h.book.path);
      appendHit(row.createDiv({ cls: "lss-hit-title" }), h.book.title, q);

      const meta = row.createDiv({ cls: "lss-hit-meta" });
      meta.createSpan({ text: h.book.cat });
      if (h.book.group) {
        meta.createSpan({ cls: "lss-dot", text: "·" });
        meta.createSpan({ text: h.book.group });
      }
      if (h.heading) {
        meta.createSpan({ cls: "lss-dot", text: "·" });
        meta.createSpan({ cls: "lss-hit-sec", text: h.heading });
      }
      if (h.count > 1) {
        meta.createSpan({ cls: "lss-dot", text: "·" });
        meta.createSpan({ cls: "lss-hit-n", text: `${h.count} 处` });
      }

      if (h.snippet && h.ranges.length) {
        const sn = row.createDiv({ cls: "lss-snippet" });
        for (const part of snippetParts(h.snippet, h.ranges)) {
          if (part.mark) sn.createEl("mark", { text: part.text });
          else sn.appendText(part.text);
        }
      }

      // 与书库书行同一套操作：单击切换书籍，长按（或右键 / Ctrl+单击 / 中键）在新标签页另开
      row.setAttr("title", "单击切换书籍 · 长按在新标签页打开");
      const opts = () => {
        const first = h.ranges[0];
        const before = first ? h.snippet.slice(0, first.start).replace(/^…/, "") : "";
        // 带上清洗后正文的行号：阅读器可直接跳过去，不必等整篇渲染完再全文找一遍
        return { query: q, context: before, line: h.line ?? -1 };
      };
      const flash = () => {
        row.addClass("is-open");
        window.setTimeout(() => row.removeClass("is-open"), 800);
      };
      bindLongPress(
        row,
        () => {
          void this.plugin.openInNewTab(h.book, opts());
          flash();
        },
        () => {
          void this.plugin.activateReader(h.book, opts());
          flash();
          this.markCurrent(h.book.path);
        }
      );
    }

    // 边搜边显的上限：超出的等收尾按页看，给一句解释，别让人以为就这么多了
    if (partial && hits.length > slice.length) {
      box.createDiv({
        cls: "lss-hint-dim",
        text: `还有 ${hits.length - slice.length} 条，检索结束后可翻页查看`,
      });
    }

    this.restoreAnchor(box, anchor, from);
    this.syncMorePill();
  }

  /** 记下列表视口顶部那一条是哪本书、离顶部多远（行高不一，按行算比按像素稳） */
  private captureAnchor(box: HTMLElement): { path: string; index: number; delta: number } | null {
    const rows = Array.from(box.querySelectorAll<HTMLElement>(".lss-hit"));
    if (!rows.length) return null;
    const top = box.scrollTop;
    // 本来就在顶部：不需要恢复，也不必为「未布局」的容器瞎算
    if (top <= 0) return null;
    for (let i = 0; i < rows.length; i++) {
      const el = rows[i];
      if (el.offsetTop + el.offsetHeight > top) {
        return { path: el.getAttribute("data-path") ?? "", index: i, delta: el.offsetTop - top };
      }
    }
    return null;
  }

  /**
   * 重画之后滚回原来那条。
   * `from` 是当前页起点：收尾时会切成按页显示，序号得换算成页内序号。
   */
  private restoreAnchor(
    box: HTMLElement,
    anchor: { path: string; index: number; delta: number } | null,
    from = 0
  ) {
    if (!anchor) return;
    const relative = anchor.index - from;
    const place = () => {
      const rows = Array.from(box.querySelectorAll<HTMLElement>(".lss-hit"));
      if (!rows.length) return;
      const byPath = anchor.path
        ? rows.find((r) => r.getAttribute("data-path") === anchor.path)
        : undefined;
      const el = byPath ?? rows[Math.min(Math.max(0, relative), rows.length - 1)];
      if (!el) return;
      box.scrollTop = Math.max(0, el.offsetTop - anchor.delta);
    };
    place();
    // 刚插完行时布局可能还没算完，下一帧再校一次
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => {
        if (box.isConnected) place();
        // 布局算完再量一遍：行高不固定，「还有 N 条」要按真实位置数
        this.syncMorePill();
      });
    }
  }

  /** 切书后立刻把结果里的高亮挪过去，别等阅读器那边通知 */
  private markCurrent(path: string) {
    const rows = this.root?.querySelectorAll<HTMLElement>(".lss-hit[data-path]") ?? [];
    for (const row of Array.from(rows)) {
      row.toggleClass("is-current", !!path && row.getAttribute("data-path") === path);
    }
  }

  private renderPager(box: HTMLElement, pageCount: number) {
    const pager = box.createDiv({ cls: "lss-pager" });

    const step = (label: string, to: number, disabled: boolean, title: string) => {
      const b = pager.createEl("button", {
        cls: "lss-page-step" + (disabled ? " is-disabled" : ""),
        text: label,
        attr: { type: "button", title, "aria-label": title },
      });
      if (disabled) b.setAttr("disabled", "true");
      b.addEventListener("click", () => {
        if (disabled) return;
        this.goPage(to);
      });
    };

    step("‹", this.page - 1, this.page <= 1, "上一页");

    for (const p of this.pageWindow(pageCount)) {
      if (p === 0) {
        pager.createSpan({ cls: "lss-page-gap", text: "…" });
        continue;
      }
      const b = pager.createEl("button", {
        cls: "lss-page-btn" + (p === this.page ? " is-active" : ""),
        text: String(p),
        attr: {
          type: "button",
          title: `第 ${p} 页`,
          "aria-label": `第 ${p} 页`,
          "aria-current": p === this.page ? "page" : "false",
        },
      });
      b.addEventListener("click", () => this.goPage(p));
    }

    step("›", this.page + 1, this.page >= pageCount, "下一页");
  }

  /** 页码窗口：首页、末页、当前页左右各一，其余用 0 表示省略号 */
  private pageWindow(pageCount: number): number[] {
    const cur = this.page;
    const set = new Set<number>([1, pageCount, cur - 1, cur, cur + 1]);
    const pages = Array.from(set)
      .filter((p) => p >= 1 && p <= pageCount)
      .sort((a, b) => a - b);
    const out: number[] = [];
    let prev = 0;
    for (const p of pages) {
      if (prev && p - prev > 1) out.push(0);
      out.push(p);
      prev = p;
    }
    return out;
  }

  private goPage(page: number) {
    this.page = page;
    this.renderResults();
    if (this.listEl) this.listEl.scrollTop = 0;
  }
}
