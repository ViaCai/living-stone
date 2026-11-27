import { Platform } from "obsidian";
import { SearchHit, TreeNode } from "../types";
import { fullTextSearch, parseTerms, snippetParts } from "../search";
import { attachClearButton } from "../ui";
import { setPluginIcon } from "../icons";
import { naturalCompare } from "../library";
import { openFloat, FloatPanel } from "../float";
import type LivingStonePlugin from "../main";

type Sort = "rel" | "lib";

/** 默认按书库顺序（左侧书库的目录与书名次序），需要更看重命中密度时再切「相关度」 */
const DEFAULT_SORT: Sort = "lib";

const PAGE_SIZE = 50;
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
  private progressLabel: HTMLElement | null = null;
  private progressFill: HTMLElement | null = null;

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
  /** 打开面板时取一次目录树：每敲一个字都重建整棵树太浪费 */
  private scopeNodeCache: TreeNode[] = [];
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
    this.render();
  }

  unmount() {
    window.clearTimeout(this.runTimer);
    this.token++;
    this.closeScopePanel();
    this.root?.remove();
    this.root = null;
    this.listEl = null;
    this.progressEl = null;
    this.fixedEl = null;
    this.progressLabel = null;
    this.progressFill = null;
    this.scopeAnchorEl = null;
    this.scopeBadgeEl = null;
    this.scopeChipsEl = null;
    this.scopeFilterEl = null;
    this.scopeListEl = null;
    this.scopeSumEl = null;
    this.scopeResetEl = null;
    this.scopeRows.clear();
    this.scopeNodeCache = [];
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
    this.progressEl?.addClass("lsr-hidden");
    if (this.progressFill) this.progressFill.style.removeProperty("width");
    this.progressLabel?.setText("");
  }

  private showPending() {
    const box = this.listEl;
    if (!box) return;
    box.empty();
    this.fixedEl?.empty();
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
    // 浮窗挂在 body 上，不跟着 root 走：重绘前先收掉，免得留一个悬空的
    this.closeScopePanel();
    root.empty();
    this.pruneScopes();
    this.scopeRows.clear();
    this.scopeListEl = null;
    this.scopeSumEl = null;
    this.scopeResetEl = null;

    this.progressEl = root.createDiv({ cls: "lss-progress lsr-hidden" });
    this.progressLabel = this.progressEl.createDiv({ cls: "lss-progress-label", text: "" });
    const track = this.progressEl.createDiv({ cls: "lss-progress-track" });
    this.progressFill = track.createDiv({ cls: "lss-progress-fill" });

    this.fixedEl = root.createDiv({ cls: "lss-fixed" });
    this.listEl = root.createDiv({ cls: "lss-results" });
    this.renderResults();

    if (this.query.trim() && !this.results) window.setTimeout(() => void this.run(), 0);
  }

  // ---------------------------------------------------------------- 范围（多选）

  /** 去掉已经不存在的目录（改过库结构后老设置可能失效），顺手把嵌套范围收成最上层 */
  private pruneScopes() {
    const nodes = this.plugin.library.scopeNodes();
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

    this.scopeNodeCache = this.plugin.library.scopeNodes();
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

    const addRow = (node: TreeNode, depth: number, hasKids: boolean) => {
      const on = checked.has(node.rel);
      const row = list.createDiv({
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

    const walk = (parent: string, depth: number) => {
      for (const node of kids.get(parent) ?? []) {
        if (q && !shown.has(node.rel)) continue;
        const childCount = (kids.get(node.rel) ?? []).length;
        addRow(node, depth, childCount > 0);
        // 筛选时一律展开，命中项才露得出来
        if (childCount && (q || this.scopeExpanded.has(node.rel))) walk(node.rel, depth + 1);
      }
    };
    walk("", 0);

    if (!list.children.length) {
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
    if (!this.scopeNodeCache.length) this.scopeNodeCache = this.plugin.library.scopeNodes();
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

  private syncScopePanel() {
    const on = this.checkedSet();
    for (const [rel, { row, box }] of this.scopeRows) {
      const checked = on.has(rel);
      row.toggleClass("is-checked", checked);
      row.setAttr("aria-checked", checked ? "true" : "false");
      box.setText(checked ? "✓" : "");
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
    this.results = null;
    this.listEl.empty();
    this.fixedEl?.empty();
    this.listEl.createDiv({
      cls: "lss-hint",
      text: `正在检索「${q}」…（${books.length} 篇）`,
    });
    this.progressEl?.removeClass("lsr-hidden");
    if (this.progressFill) this.progressFill.style.removeProperty("width");
    this.progressLabel?.setText(`0 / ${books.length}（0%）`);

    const hits = await fullTextSearch(q, books, (b) => this.plugin.library.read(b), {
      limit: 2000,
      cancelled: () => token !== this.token,
      onProgress: (done, total) => {
        if (token !== this.token) return;
        const pct = total ? Math.round((done / total) * 100) : 0;
        if (this.progressFill) this.progressFill.style.width = pct + "%";
        this.progressLabel?.setText(`${done} / ${total}（${pct}%）`);
      },
    });

    // 期间改过关键词 / 换过范围 / 视图重绘过 → 这批结果一律丢弃
    if (token !== this.token) return;
    if (q !== this.query.trim()) return;
    if (!this.listEl?.isConnected) return;

    this.progressEl?.addClass("lsr-hidden");
    this.results = hits;
    this.renderResults();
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

  private renderResults() {
    const box = this.listEl;
    if (!box) return;
    box.empty();
    this.fixedEl?.empty();

    const q = this.query.trim();
    const terms = parseTerms(q);

    if (!q) {
      box.createDiv({
        cls: "lss-hint",
        text: `在上面的输入框里输入关键词并回车，在「${this.scopeLabel()}」内检索正文。多个关键词用空格隔开。`,
      });
      return;
    }

    const raw = this.results;
    if (!raw) return;
    if (!raw.length) {
      box.createDiv({ cls: "lss-hint", text: `没有找到「${q}」。` });
      if (terms.length > 1) {
        box.createDiv({
          cls: "lss-hint-dim",
          text: `当前要求同时包含：${terms.map((t) => `「${t}」`).join(" ")}，可减少关键词或换个说法。`,
        });
      }
      return;
    }

    const hits = this.sortedHits(raw);
    const pageCount = Math.max(1, Math.ceil(hits.length / PAGE_SIZE));
    if (this.page > pageCount) this.page = pageCount;
    if (this.page < 1) this.page = 1;
    const from = (this.page - 1) * PAGE_SIZE;
    const slice = hits.slice(from, from + PAGE_SIZE);

    const totalMentions = hits.reduce((s, h) => s + h.count, 0);

    const fixed = this.fixedEl ?? box;
    const head = fixed.createDiv({ cls: "lss-results-head" });
    const info = head.createDiv({ cls: "lss-results-info" });
    info.createSpan({ cls: "lss-results-n", text: `${hits.length} 篇` });
    if (totalMentions) {
      info.createSpan({ cls: "lss-results-extra", text: `${totalMentions} 处` });
    }
    if (terms.length > 1) {
      info.createSpan({ cls: "lss-results-extra", text: `${terms.length} 词` });
    }
    if (hits.length > PAGE_SIZE) {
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
        this.renderResults();
      });
    };
    mkSort("书库序", "lib", "按左侧书库的目录与书名顺序（默认）");
    mkSort("相关度", "rel", "命中处数多的排前面，同分按书库顺序");

    // 到顶的提示单独占一行：挤在统计里会把这一行撑成两行
    if (hits.length >= 2000) {
      fixed.createDiv({ cls: "lss-results-warn", text: "已达 2000 篇上限，建议缩小检索范围" });
    }

    // 翻页放在结果上方、且不随列表滚动
    if (pageCount > 1) this.renderPager(fixed, pageCount);

    for (const h of slice) {
      const row = box.createDiv({ cls: "lss-hit" });
      row.createDiv({ cls: "lss-hit-title", text: h.book.title });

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

      row.addEventListener("click", () => {
        const first = h.ranges[0];
        const before = first ? h.snippet.slice(0, first.start).replace(/^…/, "") : "";
        void this.plugin.openInNewTab(h.book, { query: q, context: before });
        row.addClass("is-open");
        window.setTimeout(() => row.removeClass("is-open"), 800);
      });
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
