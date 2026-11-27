import { SearchHit } from "../types";
import { fullTextSearch, parseTerms, snippetParts } from "../search";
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

  // 范围选择：chips 行 + 内嵌面板（不是浮层）
  private scopeRowEl: HTMLElement | null = null;
  private scopePanelEl: HTMLElement | null = null;
  private scopeToggleEl: HTMLElement | null = null;
  private scopeFilterEl: HTMLInputElement | null = null;
  private scopeRows = new Map<string, { row: HTMLElement; box: HTMLElement }>();
  private scopeOpen = false;
  private scopeFilter = "";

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
    this.root?.remove();
    this.root = null;
    this.listEl = null;
    this.progressEl = null;
    this.fixedEl = null;
    this.progressLabel = null;
    this.progressFill = null;
    this.scopeRowEl = null;
    this.scopePanelEl = null;
    this.scopeToggleEl = null;
    this.scopeFilterEl = null;
    this.scopeRows.clear();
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
    if (this.progressFill) this.progressFill.style.width = "0%";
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
    root.empty();
    this.pruneScopes();
    this.scopeRows.clear();

    // 范围：chips + 内嵌面板
    this.scopeRowEl = root.createDiv({ cls: "lss-scope" });
    this.renderScopeRow();
    this.scopePanelEl = root.createDiv({
      cls: "lss-scope-panel" + (this.scopeOpen ? "" : " lsr-hidden"),
    });
    if (this.scopeOpen) this.fillScopePanel();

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

  /** 去掉已经不存在的目录（改过库结构后老设置可能失效） */
  private pruneScopes() {
    const valid = new Set(this.plugin.library.scopeNodes().map((n) => n.rel));
    const kept = this.scopes.filter((s) => valid.has(s));
    if (kept.length !== this.scopes.length) this.scopes = kept;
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

  private renderScopeRow() {
    const row = this.scopeRowEl;
    if (!row) return;
    row.empty();
    const total = this.plugin.library.books.length;
    const chips = row.createDiv({ cls: "lss-chips" });

    if (!this.scopes.length) {
      chips.createSpan({ cls: "lss-chip is-on", text: `全部 ${total}` });
    } else {
      for (const rel of this.scopes) {
        const chip = chips.createSpan({ cls: "lss-chip is-on", attr: { title: rel } });
        chip.createSpan({ cls: "lss-chip-name", text: rel.split("/").pop() || rel });
        const x = chip.createSpan({ cls: "lss-chip-x", text: "×", attr: { title: "移除这个范围" } });
        x.addEventListener("click", (ev) => {
          ev.stopPropagation();
          this.commitScopes(this.scopes.filter((s) => s !== rel));
        });
      }
      chips.createSpan({ cls: "lss-chip-note", text: `共 ${this.books().length} 篇` });
    }

    const btn = row.createEl("button", {
      cls: "lss-scope-toggle" + (this.scopeOpen ? " is-open" : ""),
      text: this.scopeOpen ? "收起 ▴" : "范围 ▾",
      attr: { title: "选择检索范围（可多选）" },
    });
    this.scopeToggleEl = btn;
    btn.addEventListener("click", () => this.toggleScopePanel());
  }

  private toggleScopePanel() {
    this.scopeOpen = !this.scopeOpen;
    const panel = this.scopePanelEl;
    if (panel) {
      if (this.scopeOpen) {
        panel.removeClass("lsr-hidden");
        this.fillScopePanel();
        this.focusScopeFilter();
      } else {
        panel.addClass("lsr-hidden");
      }
    }
    this.scopeToggleEl?.setText(this.scopeOpen ? "收起 ▴" : "范围 ▾");
    this.scopeToggleEl?.toggleClass("is-open", this.scopeOpen);
  }

  private fillScopePanel() {
    const panel = this.scopePanelEl;
    if (!panel) return;
    panel.empty();
    this.scopeRows.clear();

    const top = panel.createDiv({ cls: "lss-scope-top" });
    const filter = top.createEl("input", {
      cls: "lss-scope-filter",
      attr: { type: "text", placeholder: "筛选分类…", spellcheck: "false" },
    });
    filter.value = this.scopeFilter;
    this.scopeFilterEl = filter;
    filter.addEventListener("input", () => {
      this.scopeFilter = filter.value;
      this.applyScopeFilter();
    });
    const reset = top.createEl("button", {
      cls: "lss-scope-reset",
      text: "全库",
      attr: { title: "清空范围，检索整个书库" },
    });
    reset.addEventListener("click", () => this.commitScopes([]));

    const list = panel.createDiv({ cls: "lss-scope-list" });

    const addRow = (rel: string, label: string, count: number, depth: number) => {
      const row = list.createDiv({ cls: "lss-scope-row" });
      row.style.paddingLeft = 6 + depth * 12 + "px";
      const box = row.createDiv({ cls: "lss-scope-box" });
      if (this.isOn(rel)) {
        box.setText("✓");
        row.addClass("is-checked");
      }
      row.createSpan({ cls: "lss-scope-name", text: label });
      row.createSpan({ cls: "lss-scope-count", text: String(count) });
      row.addEventListener("click", () => {
        // 用当前状态判断，避免闭包里拿到旧的勾选值
        if (rel === "") {
          this.commitScopes([]);
          return;
        }
        this.commitScopes(
          this.isOn(rel) ? this.scopes.filter((s) => s !== rel) : [...this.scopes, rel]
        );
      });
      this.scopeRows.set(rel, { row, box });
    };

    addRow("", "全库", this.plugin.library.books.length, 0);
    list.createDiv({ cls: "lss-scope-sep" });
    for (const node of this.plugin.library.scopeNodes()) {
      addRow(node.rel, node.name, node.count, node.rel.split("/").length - 1);
    }

    const foot = panel.createDiv({ cls: "lss-scope-foot" });
    foot.createSpan({ cls: "lss-scope-tip", text: "父目录含其下全部子目录" });
    const done = foot.createEl("button", { cls: "lss-scope-done", text: "完成" });
    done.addEventListener("click", () => this.toggleScopePanel());

    this.applyScopeFilter();
  }

  private isOn(rel: string): boolean {
    return rel === "" ? this.scopes.length === 0 : this.scopes.includes(rel);
  }

  private syncScopePanel() {
    for (const [rel, { row, box }] of this.scopeRows) {
      const on = this.isOn(rel);
      row.toggleClass("is-checked", on);
      box.setText(on ? "✓" : "");
    }
  }

  /** 筛选只影响显示：命中的目录及其匹配的上级都要留下，否则结构看不出来 */
  private applyScopeFilter() {
    const f = this.scopeFilter.trim().toLowerCase();
    const rels = Array.from(this.scopeRows.keys()).filter((r) => r !== "");
    for (const [rel, { row }] of this.scopeRows) {
      if (!f || rel === "") {
        row.removeClass("lsr-hidden");
        continue;
      }
      const low = rel.toLowerCase();
      const self = low.includes(f);
      const childMatch = rels.some(
        (r) => r !== rel && r.startsWith(rel + "/") && r.toLowerCase().includes(f)
      );
      if (self || childMatch) row.removeClass("lsr-hidden");
      else row.addClass("lsr-hidden");
    }
  }

  private commitScopes(next: string[]) {
    const uniq = Array.from(new Set(next.filter(Boolean)));
    this.scopes = uniq;
    this.plugin.settings.searchScopes = uniq.slice();
    void this.plugin.saveSettings();

    this.renderScopeRow();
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
    if (this.progressFill) this.progressFill.style.width = "0%";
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
      info.createSpan({ cls: "lss-results-extra", text: `${terms.length} 个关键词` });
    }
    if (hits.length > PAGE_SIZE) {
      info.createSpan({
        cls: "lss-results-extra",
        text: `${from + 1}–${Math.min(from + PAGE_SIZE, hits.length)}`,
      });
    }
    if (hits.length >= 2000) {
      info.createSpan({ cls: "lss-results-extra", text: "已达 2000 篇上限，建议缩小范围" });
    }

    const sortWrap = head.createDiv({ cls: "lss-sort" });
    sortWrap.createSpan({ cls: "lss-sort-label", text: "排序" });
    const mkSort = (label: string, value: Sort, title: string) => {
      const b = sortWrap.createEl("button", {
        cls: "lss-sort-btn" + (this.sort === value ? " is-active" : ""),
        text: label,
        attr: { title },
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

    const step = (label: string, to: number, disabled: boolean) => {
      const b = pager.createEl("button", {
        cls: "lss-page-step" + (disabled ? " is-disabled" : ""),
        text: label,
      });
      if (disabled) b.setAttr("disabled", "true");
      b.addEventListener("click", () => {
        if (disabled) return;
        this.goPage(to);
      });
    };

    step("‹", this.page - 1, this.page <= 1);

    for (const p of this.pageWindow(pageCount)) {
      if (p === 0) {
        pager.createSpan({ cls: "lss-page-gap", text: "…" });
        continue;
      }
      const b = pager.createEl("button", {
        cls: "lss-page-btn" + (p === this.page ? " is-active" : ""),
        text: String(p),
      });
      b.addEventListener("click", () => this.goPage(p));
    }

    step("›", this.page + 1, this.page >= pageCount);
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
