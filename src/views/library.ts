import { ItemView, Notice, WorkspaceLeaf, debounce } from "obsidian";
import { setPluginIcon } from "../icons";
import { BookMeta, TreeNode } from "../types";
import { Library, normalizeRoot, rootDisplayName } from "../library";
import { SearchPane } from "./search-pane";
import type LivingStonePlugin from "../main";

export const VIEW_TYPE_LIBRARY = "living-stone-library";

const BOOKS_PER_PAGE = 300;

/** 左侧栏的两个子页 */
type Tab = "library" | "search";

const TAB_META: Record<Tab, { label: string; icon: string }> = {
  library: { label: "书库", icon: "library" },
  search: { label: "搜索", icon: "search" },
};

export class LibrarySidebarView extends ItemView {
  plugin: LivingStonePlugin;
  library: Library;

  /** 当前子页：书库目录 / 全文检索 */
  private tab: Tab = "library";
  /** 书库子页的筛选词（只筛书名，不动目录结构） */
  private libFilter = "";
  /** 搜索子页的关键词，与书库筛选各记各的，切页不会互相覆盖 */
  private searchQuery = "";
  private pane: SearchPane | null = null;
  private bodyEl: HTMLElement | null = null;
  /** 头部副标题：书库页显示篇数/分类数，搜索页显示检索范围 */
  private subEl: HTMLElement | null = null;
  private inputEl: HTMLInputElement | null = null;
  private tabsEl: HTMLElement | null = null;
  /** 「全部折叠」只在书库页有意义，搜索页隐藏 */
  private collapseBtn: HTMLElement | null = null;
  private expanded: Set<string>;
  private treeEl: HTMLElement | null = null;
  /** 「已忽略」区块是否展开：默认折叠，只留一行计数，点开才列出被拿掉的目录 */
  private ignoreOpen = false;
  /** 书库管理面板：排序 / 添加 / 删除书库，就地操作不跳设置页 */
  private libPanelOpen = false;

  /** 书库分组在展开清单里的键，和目录 rel 分开存，避免撞名 */
  private rootKey(i: number): string {
    return "@root:" + i;
  }

  /** 按设置顺序把书分到各根目录，各自建树：侧栏先显示书库名，再显示该库的分类 */
  private rootGroups(): { key: string; name: string; path: string; tree: TreeNode }[] {
    const roots = this.plugin.settings.dataRoots ?? [];
    const names = this.plugin.settings.dataRootNames ?? [];
    const buckets: BookMeta[][] = roots.map(() => []);
    for (const b of this.library.books) {
      const i = this.library.rootIndexOf(b);
      if (i >= 0 && buckets[i]) buckets[i].push(b);
    }
    const groups = roots.map((root, i) => ({
      key: this.rootKey(i),
      name: rootDisplayName(root, names[i]),
      path: root,
      // 空文件夹也补进树里，书库能反映真实目录结构
      tree: this.library.buildTreeOf(buckets[i], this.library.emptyDirsOf(i)),
    }));
    // 缓存里若有不属于当前任何根目录的书（例如刚改过设置还没重建），单独归一组，别丢掉
    const orphans = this.library.books.filter((b) => this.library.rootIndexOf(b) < 0);
    if (orphans.length) {
      groups.push({ key: "@root:other", name: "其他", path: "", tree: this.library.buildTreeOf(orphans) });
    }
    return groups;
  }

  /** 全部展开：书库分组 + 每组的一级分类 */
  private expandAll() {
    for (const g of this.rootGroups()) {
      this.expanded.add(g.key);
      for (const c of g.tree.children) this.expanded.add(c.rel);
    }
  }

  constructor(leaf: WorkspaceLeaf, plugin: LivingStonePlugin) {
    super(leaf);
    this.plugin = plugin;
    this.library = plugin.library;
    this.expanded = new Set(plugin.settings.expanded ?? []);
  }

  getViewType(): string {
    return VIEW_TYPE_LIBRARY;
  }

  getDisplayText(): string {
    return "Living Stone";
  }

  getIcon(): string {
    return "library";
  }

  async onOpen() {
    this.contentEl.addClass("lsb");
    this.registerEvent(
      this.app.vault.on("create", (f) => f.path.endsWith(".md") && this.scheduleRebuild())
    );
    this.registerEvent(this.app.vault.on("delete", () => this.scheduleRebuild()));
    this.registerEvent(this.app.vault.on("rename", () => this.scheduleRebuild()));
    this.render();
  }

  async onClose() {
    this.contentEl.empty();
  }

  private scheduleRebuild = debounce(
    () => {
      this.library.build(this.plugin.settings.dataRoots);
      this.render();
    },
    1500,
    true
  );

  private persistExpanded = debounce(() => {
    this.plugin.settings.expanded = Array.from(this.expanded);
    void this.plugin.saveSettings();
  }, 500);

  refresh() {
    this.library = this.plugin.library;
    this.render();
  }

  // ------------------------------------------------------------------ 渲染

  private render() {
    const root = this.contentEl;
    root.empty();
    root.addClass("lsb");

    this.ensureRootGroupsExpanded();
    this.ensureDefaultExpanded();

    const head = root.createDiv({ cls: "lsb-head" });
    const title = head.createDiv({ cls: "lsb-title" });
    title.createSpan({ cls: "lsb-brand", text: "Living Stone" });
    this.subEl = title.createSpan({ cls: "lsb-sub", text: "" });

    const collapseBtn = head.createEl("button", {
      cls: "lsb-icon-btn clickable-icon",
      attr: {
        "aria-label": this.expanded.size ? "全部折叠" : "全部展开",
        title: this.expanded.size ? "全部折叠" : "展开一级分类",
      },
    });
    setPluginIcon(collapseBtn, this.expanded.size ? "chevrons-down-up" : "chevrons-up-down", this.expanded.size ? "折叠" : "展开");
    this.collapseBtn = collapseBtn;
    collapseBtn.addEventListener("click", (e) => {
      e.preventDefault();
      if (this.expanded.size) {
        this.expanded.clear();
      } else {
        this.expandAll();
      }
      void this.persistExpanded();
      this.render();
    });

    const refreshBtn = head.createEl("button", {
      cls: "lsb-icon-btn clickable-icon",
      attr: { "aria-label": "重建索引", title: "重建索引" },
    });
    setPluginIcon(refreshBtn, "refresh-cw", "重建");
    refreshBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      await this.plugin.rebuildIndex();
      this.refresh();
    });

    // 书库设置：在侧栏里直接排序、添加、删除书库
    const libBtn = head.createEl("button", {
      cls: "lsb-icon-btn lsb-lib-btn" + (this.libPanelOpen ? " is-active" : ""),
      attr: { "aria-label": "书库设置", title: "书库设置：排序、添加、删除书库" },
    });
    setPluginIcon(libBtn, "settings", "书库");
    libBtn.addEventListener("click", (e) => {
      e.preventDefault();
      this.libPanelOpen = !this.libPanelOpen;
      this.render();
    });

    if (this.libPanelOpen) this.renderLibPanel(root);

    // 子分页：书库（目录树）/ 搜索（全文检索）。两个子页共用一个输入框，
    // 但各自保留自己的内容与结果，来回切不会丢。
    this.tabsEl = root.createDiv({ cls: "lsb-tabs", attr: { role: "tablist" } });
    for (const key of ["library", "search"] as Tab[]) {
      const meta = TAB_META[key];
      const b = this.tabsEl.createEl("button", {
        cls: "lsb-tab",
        attr: { role: "tab", title: key === "library" ? "按目录浏览书库" : "全文检索正文" },
      });
      b.setAttr("data-tab", key);
      const ic = b.createSpan({ cls: "lsb-tab-ic" });
      setPluginIcon(ic, meta.icon, meta.label.charAt(0));
      b.createSpan({ cls: "lsb-tab-label", text: meta.label });
      b.addEventListener("click", () => this.setTab(key));
    }

    const searchWrap = root.createDiv({ cls: "lsb-search" });
    const input = searchWrap.createEl("input", {
      cls: "lsb-filter-input",
      attr: { type: "text", spellcheck: "false" },
    });
    this.inputEl = input;
    input.addEventListener("input", () => {
      if (this.tab === "search") {
        this.searchQuery = input.value;
        this.pane?.onQueryChange(this.searchQuery);
      } else {
        this.libFilter = input.value;
        this.renderTree();
      }
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && this.tab === "search") {
        e.preventDefault();
        this.pane?.runNow(this.searchQuery);
      } else if (e.key === "Escape" && this.tab === "search") {
        // Esc 直接回书库目录，不用去点分页
        e.preventDefault();
        this.setTab("library");
      }
    });

    this.bodyEl = root.createDiv({ cls: "lsb-body" });
    this.syncChrome();
    this.renderBody();
  }

  /** 书库管理面板：就地排序、改名、删除、添加，改动立即重建索引 */
  private renderLibPanel(parent: HTMLElement) {
    const roots = this.plugin.settings.dataRoots ?? [];
    const names = this.plugin.settings.dataRootNames ?? [];
    const panel = parent.createDiv({ cls: "lsb-libpanel" });

    const head = panel.createDiv({ cls: "lsb-libpanel-head" });
    head.createSpan({ cls: "lsb-libpanel-title", text: "书库管理" });
    const full = head.createEl("button", {
      cls: "lsb-libpanel-link",
      text: "完整设置",
      attr: { title: "打开 Living Stone 设置页" },
    });
    full.addEventListener("click", () => {
      // Obsidian 没有公开的「跳到某个插件设置」API，拿不到就提示手动进入
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const setting = (this.app as any).setting;
      if (setting?.open) {
        setting.open();
        setting.openTabById?.(this.plugin.manifest.id);
      } else {
        new Notice("请到 设置 → 第三方插件 → Living Stone 管理书库");
      }
    });
    const close = head.createEl("button", {
      cls: "lsb-icon-btn lsb-libpanel-close",
      text: "×",
      attr: { "aria-label": "收起书库设置", title: "收起" },
    });
    close.addEventListener("click", () => {
      this.libPanelOpen = false;
      this.render();
    });

    const commit = async (nextRoots: string[], nextNames: string[]) => {
      await this.plugin.setDataRoots(nextRoots, nextNames);
      this.library = this.plugin.library;
      this.render();
    };
    const countOf = (i: number) =>
      this.library.books.filter((b) => this.library.rootIndexOf(b) === i).length;
    const move = (i: number, delta: number) => {
      const j = i + delta;
      if (j < 0 || j >= roots.length) return;
      const nextRoots = roots.slice();
      const nextNames = names.slice();
      [nextRoots[i], nextRoots[j]] = [nextRoots[j], nextRoots[i]];
      [nextNames[i], nextNames[j]] = [nextNames[j], nextNames[i]];
      void commit(nextRoots, nextNames);
    };

    const list = panel.createDiv({ cls: "lsb-libpanel-list" });
    roots.forEach((root, i) => {
      const label = rootDisplayName(root, names[i]);
      const row = list.createDiv({ cls: "lsb-libpanel-row" });
      row.createSpan({ cls: "lsb-libpanel-idx", text: String(i + 1).padStart(2, "0") });

      const fields = row.createDiv({ cls: "lsb-libpanel-fields" });
      const name = fields.createEl("input", {
        cls: "lsb-libpanel-name",
        attr: {
          type: "text",
          placeholder: rootDisplayName(root),
          spellcheck: "false",
          "aria-label": `书库 ${i + 1} 的名称`,
        },
      });
      name.value = names[i] ?? "";
      name.addEventListener("change", () => {
        const next = names.slice();
        next[i] = name.value.trim();
        void commit(roots, next);
      });
      fields.createSpan({
        cls: "lsb-libpanel-meta",
        text: `${root} · ${countOf(i)} 篇`,
        attr: { title: root },
      });

      const actions = row.createDiv({ cls: "lsb-libpanel-actions" });
      const up = actions.createEl("button", {
        cls: "lsb-libpanel-btn",
        text: "↑",
        attr: { "aria-label": `上移书库「${label}」`, title: "上移" },
      });
      up.disabled = i === 0;
      up.addEventListener("click", (e) => {
        e.preventDefault();
        move(i, -1);
      });
      const down = actions.createEl("button", {
        cls: "lsb-libpanel-btn",
        text: "↓",
        attr: { "aria-label": `下移书库「${label}」`, title: "下移" },
      });
      down.disabled = i === roots.length - 1;
      down.addEventListener("click", (e) => {
        e.preventDefault();
        move(i, 1);
      });
      const del = actions.createEl("button", {
        cls: "lsb-libpanel-btn is-danger",
        text: "×",
        attr: { "aria-label": `移除书库「${label}」`, title: "移除这个书库（不会删除文件）" },
      });
      del.addEventListener("click", (e) => {
        e.preventDefault();
        void commit(
          roots.filter((_, j) => j !== i),
          names.filter((_, j) => j !== i)
        );
      });
    });
    if (!roots.length) {
      list.createDiv({ cls: "lsb-libpanel-empty", text: "还没有书库，先在下面添加一个。" });
    }

    const add = panel.createDiv({ cls: "lsb-libpanel-add" });
    const pathInput = add.createEl("input", {
      cls: "lsb-libpanel-add-path",
      attr: { type: "text", placeholder: "库内路径，如 02 资源/03 书库", spellcheck: "false" },
    });
    const addRow = add.createDiv({ cls: "lsb-libpanel-add-row" });
    const nameInput = addRow.createEl("input", {
      cls: "lsb-libpanel-add-name",
      attr: { type: "text", placeholder: "书库名（可选）", spellcheck: "false" },
    });
    const addBtn = addRow.createEl("button", { cls: "lsb-libpanel-add-btn", text: "添加" });
    const submit = () => {
      const path = normalizeRoot(pathInput.value.trim());
      if (!path) return;
      if (roots.some((r) => normalizeRoot(r) === path)) {
        new Notice("这个书库已经添加过了");
        return;
      }
      void commit([...roots, path], [...names, nameInput.value.trim()]);
    };
    addBtn.addEventListener("click", () => submit());
    pathInput.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    });
    nameInput.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    });
  }

  // ------------------------------------------------------------------ 书库 / 搜索 子页

  /** 切换子页：只重建下半部分，头部与输入框原地复用 */
  private setTab(next: Tab) {
    if (this.tab === next) {
      this.inputEl?.focus();
      return;
    }
    this.tab = next;
    this.syncChrome();
    this.renderBody();
    this.inputEl?.focus();
  }

  /** 分页高亮、输入框内容/占位、头部副标题、折叠按钮显隐，全部按当前子页同步 */
  private syncChrome() {
    if (this.tabsEl) {
      for (const b of Array.from(this.tabsEl.querySelectorAll(".lsb-tab")) as HTMLElement[]) {
        const on = b.getAttribute("data-tab") === this.tab;
        b.toggleClass("is-active", on);
        b.setAttr("aria-selected", on ? "true" : "false");
      }
    }
    if (this.inputEl) {
      const search = this.tab === "search";
      this.inputEl.value = search ? this.searchQuery : this.libFilter;
      this.inputEl.placeholder = search
        ? "检索正文，空格分隔多个关键词…"
        : "筛选书名…";
    }
    this.collapseBtn?.toggleClass("lsr-hidden", this.tab !== "library");
    if (this.subEl) {
      const groups = this.rootGroups();
      this.subEl.setText(
        this.tab === "search"
          ? "全文检索"
          : `${this.library.books.length} 篇 · ${this.library.buildTree().children.length} 类` +
            (groups.length > 1 ? ` · ${groups.length} 库` : "")
      );
    }
  }

  private renderBody() {
    const body = this.bodyEl;
    if (!body) return;
    body.empty();

    if (this.tab === "search") {
      if (!this.pane) this.pane = new SearchPane(this.plugin);
      // 面板自己保留关键词与结果，重挂即恢复（有词但没结果时会自动重跑）
      this.pane.unmount();
      this.pane.mount(body);
      return;
    }

    this.pane?.unmount();
    this.treeEl = body.createDiv({ cls: "lsb-tree" });
    this.renderTree();
  }

  /**
   * 老版本没有「书库名」这一层：升级后 expanded 里只有分类 rel，没有分组键。
   * 第一次渲染时把分组展开，用户此前展开的分类照旧可见，不会只剩两行书库名。
   */
  private ensureRootGroupsExpanded() {
    const groups = this.rootGroups();
    if (!groups.length || this.plugin.settings.rootGroupsInitialized) return;
    if (!groups.some((g) => this.expanded.has(g.key))) {
      for (const g of groups) this.expanded.add(g.key);
    }
    this.plugin.settings.rootGroupsInitialized = true;
    void this.persistExpanded();
  }

  /** 首次使用展开一级分类；用户「全部折叠」之后不再自动展开（靠 treeInitialized 记住） */
  private ensureDefaultExpanded() {
    if (this.plugin.settings.treeInitialized) return;
    if (this.library.buildTree().count === 0) return;
    this.expandAll();
    this.plugin.settings.treeInitialized = true;
    void this.persistExpanded();
  }

  private renderTree() {
    const box = this.treeEl;
    if (!box) return;
    box.empty();

    if (this.libFilter) {
      this.renderFlat(box);
      return;
    }

    const tree = this.library.buildTree();
    // count 只统计 Markdown；只有空文件夹时也要把目录结构显示出来
    if (tree.count === 0 && tree.children.length === 0) {
      // 区分「真的没有文档」和「vault 还没扫完」：后者等索引就绪会自动刷新，
      // 不要让人以为库是空的又去点重建索引
      const vaultFiles = this.app.vault.getFiles().length;
      const scanning = vaultFiles === 0 || this.plugin.indexBusy === true;
      const box2 = box.createDiv({ cls: "lsb-empty" });
      box2.setText(
        scanning
          ? "正在扫描库文件…（Obsidian 启动后需要一点时间读取目录，稍等会自动出现）"
          : `「${this.plugin.settings.dataRoots.join("、")}」下没有 Markdown 文档，请检查设置里的书库根目录。`
      );
      if (!scanning) {
        const btn = box2.createEl("button", { cls: "lsb-empty-btn", text: "重新扫描" });
        btn.addEventListener("click", () => {
          // 走插件的重建入口，别绕过索引守卫
          void this.plugin.rebuildIndex().then(() => this.refresh());
        });
      }
      return;
    }
    for (const g of this.rootGroups()) {
      if (g.tree.count > 0 || g.tree.children.length > 0) this.renderRootGroup(box, g);
    }
    this.renderIgnored(box);
  }

  /** 书库名这一层：可开合，下面挂该库的分类；名字取设置里的命名，没命名取目录末段 */
  private renderRootGroup(
    parent: HTMLElement,
    group: { key: string; name: string; path: string; tree: TreeNode }
  ) {
    const row = parent.createDiv({ cls: "lsb-dir lsb-lib" });
    const caret = row.createSpan({ cls: "lsb-caret" });
    setPluginIcon(caret, "chevron-right", "▸");
    row.createSpan({
      cls: "lsb-dir-name",
      text: group.name,
      attr: { title: group.path || group.name },
    });
    row.createSpan({ cls: "lsb-count", text: String(group.tree.count) });

    const kids = parent.createDiv({ cls: "lsb-kids" });
    let filled = false;
    const fill = () => {
      if (filled) return;
      filled = true;
      // 分类缩进一级，让「书库名 → 分类 → 子目录 → 书」的层级一眼可辨；
      // 根目录下直接放的 Markdown 没有分类，也要一起列出来（之前只渲染 children 会漏掉）
      this.renderChildren(kids, group.tree, 0);
    };
    const apply = (open: boolean) => {
      row.toggleClass("is-open", open);
      caret.toggleClass("is-open", open);
      kids.toggleClass("lsb-hidden", !open);
      if (open) fill();
    };
    row.addEventListener("click", () => {
      if (this.expanded.has(group.key)) this.expanded.delete(group.key);
      else this.expanded.add(group.key);
      void this.persistExpanded();
      apply(this.expanded.has(group.key));
    });
    apply(this.expanded.has(group.key));
  }

  /** 忽略一个目录：索引里直接拿掉，书库与检索都不再出现它 */
  private async ignoreDir(rel: string) {
    await this.plugin.addIgnoreFolder(rel);
    this.library = this.plugin.library;
    this.render();
  }

  private async restoreDir(rel: string) {
    await this.plugin.removeIgnoreFolder(rel);
    this.library = this.plugin.library;
    this.render();
  }

  /** 忽略一本书：和目录一样从索引里拿掉 */
  private async ignoreBook(book: BookMeta) {
    await this.plugin.addIgnoreBook(book.path);
    this.library = this.plugin.library;
    this.render();
  }

  private async restoreBook(path: string) {
    await this.plugin.removeIgnoreBook(path);
    this.library = this.plugin.library;
    this.render();
  }

  /** 底部「已忽略」：列出被拿掉的文件夹和书，点「恢复」放回来 */
  private renderIgnored(box: HTMLElement) {
    const dirs = this.plugin.settings.ignoreFolders ?? [];
    const books = this.plugin.settings.ignoreBooks ?? [];
    if (!dirs.length && !books.length) return;

    const wrap = box.createDiv({ cls: "lsb-ignored" });
    const head = wrap.createDiv({ cls: "lsb-ignored-head" });
    const caret = head.createSpan({ cls: "lsb-caret" + (this.ignoreOpen ? " is-open" : "") });
    setPluginIcon(caret, "chevron-right", "▸");
    const parts: string[] = [];
    if (dirs.length) parts.push(`${dirs.length} 个文件夹`);
    if (books.length) parts.push(`${books.length} 本书`);
    head.createSpan({ cls: "lsb-ignored-name", text: `已忽略 ${parts.join(" · ")}` });
    head.createSpan({ cls: "lsb-ignored-tip", text: "不显示、不检索" });

    const kids = wrap.createDiv({ cls: "lsb-ignored-kids" + (this.ignoreOpen ? "" : " lsb-hidden") });
    const fill = () => {
      if (kids.childElementCount) return;
      const addRow = (cls: string, label: string, title: string, restore: () => void) => {
        const row = kids.createDiv({ cls: "lsb-ignored-row " + cls });
        row.createSpan({ cls: "lsb-ignored-path", text: label, attr: { title } });
        const btn = row.createEl("button", { cls: "lsb-ignored-restore", text: "恢复" });
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          restore();
        });
      };
      for (const rel of dirs) {
        addRow("lsb-ignored-dir", rel, rel, () => void this.restoreDir(rel));
      }
      for (const path of books) {
        const name = path.split("/").pop() || path;
        addRow("lsb-ignored-book", name, path, () => void this.restoreBook(path));
      }
    };
    if (this.ignoreOpen) fill();

    head.addEventListener("click", () => {
      this.ignoreOpen = !this.ignoreOpen;
      head.querySelector(".lsb-caret")?.toggleClass("is-open", this.ignoreOpen);
      kids.toggleClass("lsb-hidden", !this.ignoreOpen);
      if (this.ignoreOpen) fill();
    });
  }

  private renderFlat(box: HTMLElement) {
    const q = this.libFilter.toLowerCase();
    const hits = this.library.books.filter((b) =>
      (b.title + " " + b.rel).toLowerCase().includes(q)
    );
    if (!hits.length) {
      box.createDiv({ cls: "lsb-empty", text: `没有匹配「${this.libFilter}」的书名。` });
      return;
    }
    box.createDiv({ cls: "lsb-flat-head", text: `${hits.length} 篇` });
    for (const b of hits.slice(0, 300)) {
      const row = box.createDiv({ cls: "lsb-book lsb-flat" });
      this.decorateBookRow(row, b);
    }
    if (hits.length > 300) {
      box.createDiv({ cls: "lsb-more", text: `还有 ${hits.length - 300} 篇，请输入更精确的关键词` });
    }
  }

  private decorateBookRow(row: HTMLElement, book: BookMeta) {
    row.createSpan({ cls: "lsb-book-icon" }).setText("•");
    const main = row.createDiv({ cls: "lsb-book-main" });
    main.createDiv({ cls: "lsb-book-title", text: book.title });
    if (book.group) main.createDiv({ cls: "lsb-book-meta", text: book.group });
    row.setAttribute("title", "单击切换书籍 · 长按在新标签页打开");

    // 单本忽略：与目录行的忽略按钮同一套样式与操作（eye-off 图标，低调常在）
    const ignoreBtn = row.createEl("button", {
      cls: "lsb-dir-ignore lsb-book-ignore clickable-icon",
      attr: {
        "aria-label": `忽略「${book.title}」`,
        title: "忽略这本书（不在书库显示，也不参与检索）",
      },
    });
    setPluginIcon(ignoreBtn, "eye-off", "忽略");
    for (const evt of ["pointerdown", "pointerup", "click", "contextmenu"]) {
      ignoreBtn.addEventListener(evt, (e: Event) => e.stopPropagation());
    }
    ignoreBtn.addEventListener("click", (e) => {
      e.preventDefault();
      void this.ignoreBook(book);
    });

    // 多标签时标出当前正在看的那本（侧栏重绘后也能认出来）
    const current = this.plugin.activeReaderPath?.() ?? "";
    row.toggleClass("is-current", !!current && current === book.path);

    // 长按 = 另外开一个标签页；鼠标和触屏都走 pointer 事件，滑动超过阈值视为滚动
    let timer = 0;
    let fired = false;
    let startX = 0;
    let startY = 0;
    const clear = () => {
      if (timer) window.clearTimeout(timer);
      timer = 0;
    };
    const openAnother = () => {
      fired = true;
      void this.plugin.openInNewTab(book);
      row.addClass("is-open");
      window.setTimeout(() => row.removeClass("is-open"), 600);
    };
    row.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement | null)?.closest?.("button")) return;
      fired = false;
      startX = e.clientX;
      startY = e.clientY;
      clear();
      timer = window.setTimeout(() => {
        timer = 0;
        openAnother();
      }, 450);
    });
    row.addEventListener("pointermove", (e) => {
      if (timer && Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 10) clear();
    });
    row.addEventListener("pointerup", clear);
    row.addEventListener("pointercancel", clear);
    row.addEventListener("pointerleave", clear);
    // 桌面右键也提供同样的入口，免得只有触屏才能发现长按
    row.addEventListener("contextmenu", (e) => {
      if ((e.target as HTMLElement | null)?.closest?.("button")) return;
      e.preventDefault();
      clear();
      openAnother();
    });

    row.addEventListener("click", () => {
      if (fired) {
        fired = false;
        return;
      }
      void this.plugin.activateReader(book);
      row.addClass("is-open");
      window.setTimeout(() => row.removeClass("is-open"), 600);
    });
  }

  private renderNode(parent: HTMLElement, node: TreeNode, depth: number) {
    const row = parent.createDiv({ cls: "lsb-dir" });
    row.style.paddingLeft = 6 + depth * 12 + "px";

    // 完全没有 Markdown 的空文件夹：列出名字，但不装成可展开的样子
    if (node.count === 0 && node.children.length === 0 && node.books.length === 0) {
      row.addClass("lsb-dir-empty");
      row.style.paddingLeft = 6 + depth * 12 + 20 + "px"; // 补出 caret + gap 的位置，与同级目录对齐
      row.createSpan({ cls: "lsb-dir-name", text: node.name });
      row.createSpan({ cls: "lsb-count", text: "0" });
      row.setAttribute("title", "空文件夹（没有 Markdown 文档）");

      // 空文件夹也可以隐藏，操作与普通目录一致：从书库拿掉，可在「已忽略」里恢复
      const hideBtn = row.createEl("button", {
        cls: "lsb-dir-ignore clickable-icon",
        attr: {
          "aria-label": `隐藏空文件夹「${node.name}」`,
          title: "隐藏这个空文件夹（可在「已忽略」里恢复）",
        },
      });
      setPluginIcon(hideBtn, "eye-off", "隐藏");
      hideBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        void this.ignoreDir(node.rel);
      });
      return;
    }

    const caret = row.createSpan({ cls: "lsb-caret" });
    setPluginIcon(caret, "chevron-right", "▸");
    row.createSpan({ cls: "lsb-dir-name", text: node.name });
    row.createSpan({ cls: "lsb-count", text: String(node.count) });

    const ignoreBtn = row.createEl("button", {
      cls: "lsb-dir-ignore clickable-icon",
      attr: {
        "aria-label": `忽略「${node.name}」`,
        title: "忽略此文件夹（不在书库显示，也不参与检索）",
      },
    });
    setPluginIcon(ignoreBtn, "eye-off", "忽略");
    ignoreBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void this.ignoreDir(node.rel);
    });

    const kids = parent.createDiv({ cls: "lsb-kids" });
    let filled = false;

    // 子节点只在第一次展开时生成，避免一次性铺开三千多行
    const fill = () => {
      if (filled) return;
      filled = true;
      this.renderChildren(kids, node, depth);
    };

    const apply = (open: boolean) => {
      row.toggleClass("is-open", open);
      caret.toggleClass("is-open", open);
      kids.toggleClass("lsb-hidden", !open);
      if (open) fill();
    };

    row.addEventListener("click", () => {
      const next = !this.expanded.has(node.rel);
      if (next) this.expanded.add(node.rel);
      else this.expanded.delete(node.rel);
      void this.persistExpanded();
      apply(next);
    });

    apply(this.expanded.has(node.rel));
  }

  private renderChildren(kids: HTMLElement, node: TreeNode, depth: number) {
    for (const child of node.children) this.renderNode(kids, child, depth + 1);

    const pad = 18 + depth * 12 + "px";
    let shown = 0;

    const more = kids.createDiv({ cls: "lsb-more", text: `还有 ${node.books.length} 篇…` });
    more.style.paddingLeft = pad;
    const loadMore = () => {
      const slice = node.books.slice(shown, shown + BOOKS_PER_PAGE);
      for (const book of slice) {
        const r = kids.createDiv({ cls: "lsb-book" });
        r.style.paddingLeft = pad;
        this.decorateBookRow(r, book);
        kids.insertBefore(r, more);
      }
      shown += slice.length;
      const left = node.books.length - shown;
      if (left <= 0) more.remove();
      else more.setText(`还有 ${left} 篇…`);
    };
    more.addEventListener("click", (e) => {
      e.stopPropagation();
      loadMore();
    });
    loadMore();
  }
}
