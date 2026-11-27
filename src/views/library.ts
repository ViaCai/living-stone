import { ItemView, Notice, WorkspaceLeaf, debounce } from "obsidian";
import { setPluginIcon } from "../icons";
import { BookMeta, CoverSize, TreeNode } from "../types";
import { Library, normalizeRoot, rootDisplayName } from "../library";
import { SearchPane } from "./search-pane";
import { attachClearButton } from "../ui";
import { showPopup, PopupItem } from "../menu";
import { attachPathSuggest, foldersFromFiles, PathSuggestHandle } from "../suggest";
import { openFloat, FloatPanel } from "../float";
import { coverLink, plainPreview } from "../cover";
import type LivingStonePlugin from "../main";

export const VIEW_TYPE_LIBRARY = "living-stone-library";

const BOOKS_PER_PAGE = 300;

/** 左侧栏的两个子页 */
type Tab = "library" | "search";

const TAB_META: Record<Tab, { label: string; icon: string }> = {
  library: { label: "书库", icon: "library" },
  search: { label: "搜索", icon: "search" },
};

/** 设置面板的内部 API：没有公开类型，只探测用得到的两三个方法 */
interface SettingPanel {
  open?: () => void;
  openTabById?: (id: string) => void;
}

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
  /** 代码里改输入框内容后，用它刷新「清空」按钮的显隐 */
  private syncClear: (() => void) | null = null;
  private tabsEl: HTMLElement | null = null;
  /** 「全部折叠」只在书库页有意义，搜索页隐藏 */
  private collapseBtn: HTMLElement | null = null;
  /** 搜索框右边的「检索范围」图标按钮：只用来开合浮窗，状态由检索面板同步 */
  private scopeBtn: HTMLButtonElement | null = null;
  private scopeBadge: HTMLElement | null = null;
  private expanded: Set<string>;
  private treeEl: HTMLElement | null = null;
  /** 「已忽略」区块是否展开：默认折叠，只留一行计数，点开才列出被拿掉的目录 */
  private ignoreOpen = false;
  /** 书库管理面板：排序 / 添加 / 删除书库，点齿轮在侧栏之上弹浮窗 */
  private libPanelOpen = false;
  /** 齿轮按钮：浮窗贴着它弹，重绘后要重新绑 */
  private libBtn: HTMLButtonElement | null = null;
  private libFloat: FloatPanel | null = null;
  /** 「添加书库」路径补全的句柄：面板关掉时要把挂 body 的列表一起撤掉 */
  private pathSuggest: PathSuggestHandle | null = null;
  /** 「正在阅读」书架是否展开：默认展开，收起只是临时状态，不写进设置 */
  private nowOpen = true;
  /** 封面缓存：path|mtime → 图片地址或正文预览，重绘时不再重读书 */
  private covers = new Map<string, { img?: string; preview?: string }>();
  /**
   * 重绘前记下滚动位置。加入/移出「正在阅读」也要整块重绘，
   * 不记的话书库会跳回顶部（书架是横滑的，高度不变，按像素还原就够准）。
   */
  private scrollMemo = { tree: 0, rail: 0 };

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
    // 浮窗挂在 body 上，不随 contentEl 一起清掉，得自己收
    this.libFloat?.close();
    this.pane?.unmount();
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

  /**
   * 只把「当前这本」的高亮挪一下，不重绘整棵树。
   * 切书很频繁（每次点书行、每次走历史），整棵重绘会丢滚动位置、把展开的分类收回去。
   */
  syncCurrent() {
    const current = this.plugin.activeReaderPath?.() ?? "";
    const rows = this.contentEl.querySelectorAll<HTMLElement>(
      ".lsb-book[data-path], .lsb-now-card[data-path]"
    );
    for (const row of Array.from(rows)) {
      const on = !!current && row.getAttribute("data-path") === current;
      row.toggleClass("is-current", on);
      if (on) row.setAttr("aria-current", "true");
      else row.removeAttribute("aria-current");
    }
  }

  // ------------------------------------------------------------------ 渲染

  private render() {
    const root = this.contentEl;
    this.rememberScroll();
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
    refreshBtn.addEventListener("click", (e) => {
      e.preventDefault();
      void this.plugin.rebuildIndex().then(() => this.refresh());
    });

    // 书库设置：在浮窗里排序、添加、删除书库。只要一个齿轮，不要按钮底色
    const libBtn = head.createEl("button", {
      cls:
        "lsb-icon-btn lsb-lib-btn clickable-icon" + (this.libPanelOpen ? " is-active" : ""),
      attr: {
        "aria-label": "书库设置",
        title: "书库设置：排序、添加、删除书库",
        "aria-expanded": this.libPanelOpen ? "true" : "false",
      },
    });
    setPluginIcon(libBtn, "settings", "⚙");
    this.libBtn = libBtn;
    libBtn.addEventListener("click", (e) => {
      e.preventDefault();
      if (this.libPanelOpen) this.closeLibPanel();
      else this.openLibPanel();
    });

    // 面板是挂 body 上的浮窗：重绘换了新按钮，就按新按钮的位置重新开一次
    if (this.libPanelOpen) this.openLibPanel();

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
    // 输入框单独包一层：清空按钮绝对定位在它右下角，后面再加「范围」图标也不会打架
    const field = searchWrap.createDiv({ cls: "lsb-search-field" });
    const input = field.createEl("input", {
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
    this.syncClear = attachClearButton(field, input);

    // 检索范围：只留一个符号按钮，点开浮窗在侧边栏之上选目录（矮窗口里也挤不掉）
    const scopeBtn = searchWrap.createEl("button", {
      cls: "lsb-icon-btn lsb-scope-btn clickable-icon",
      attr: { type: "button", "aria-label": "检索范围", title: "检索范围" },
    });
    setPluginIcon(scopeBtn, "list-tree", "范");
    const scopeBadge = scopeBtn.createSpan({ cls: "lsb-scope-badge is-empty" });
    this.scopeBtn = scopeBtn;
    this.scopeBadge = scopeBadge;
    scopeBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.pane?.toggleScopePanel(scopeBtn);
    });

    this.bodyEl = root.createDiv({ cls: "lsb-body" });
    this.syncChrome();
    this.renderBody();
  }

  /** 「添加书库」的候选目录：库里含 Markdown 的目录，篇数口径与侧栏一致 */
  private folderDirs() {
    const vault = this.app.vault as unknown as {
      getFiles?: () => { path: string; extension: string }[];
    };
    return foldersFromFiles(vault.getFiles?.() ?? [], true);
  }

  /** 点齿轮：在侧栏之上弹一个浮窗，侧栏再矮也不占它的高度 */
  private openLibPanel() {
    const anchor = this.libBtn;
    if (!anchor || !anchor.isConnected) return;
    // 重绘后重开：先收旧的（onClose 只清引用），再按新位置建一个
    this.libFloat?.close();
    const float = openFloat({
      anchor,
      cls: "lsb-libpanel lsb-libpop",
      label: "书库管理",
      width: 320,
      // 路径补全列表挂 body，点它不算「点外面」
      inside: () => Array.from(activeDocument.querySelectorAll(".ls-path-ac")),
      onClose: () => {
        this.libFloat = null;
        this.libPanelOpen = false;
        this.pathSuggest?.destroy();
        this.pathSuggest = null;
        this.syncLibButton();
      },
    });
    this.libFloat = float;
    this.libPanelOpen = true;
    this.renderLibPanel(float.el);
    float.reposition();
    this.syncLibButton();
  }

  private closeLibPanel() {
    this.libPanelOpen = false;
    this.libFloat?.close();
    this.syncLibButton();
  }

  /** 齿轮的选中态与展开状态：面板开合后统一刷这里 */
  private syncLibButton() {
    const btn = this.libBtn;
    if (!btn) return;
    btn.toggleClass("is-active", this.libPanelOpen);
    btn.setAttr("aria-expanded", this.libPanelOpen ? "true" : "false");
  }

  /** 书库管理面板的内容：就地排序、改名、删除、添加，改动立即重建索引 */
  private renderLibPanel(panel: HTMLElement) {
    const roots = this.plugin.settings.dataRoots ?? [];
    const names = this.plugin.settings.dataRootNames ?? [];
    panel.empty();

    const head = panel.createDiv({ cls: "lsb-libpanel-head" });
    head.createSpan({ cls: "lsb-libpanel-title", text: "书库管理" });
    const full = head.createEl("button", {
      cls: "lsb-libpanel-link",
      text: "完整设置",
      attr: { title: "打开 Living Stone 设置页" },
    });
    full.addEventListener("click", () => {
      // Obsidian 没有公开的「跳到某个插件设置」API，这里探测内部设置面板，拿不到就提示手动进入
      const setting = (this.app as unknown as { setting?: SettingPanel }).setting;
      if (setting?.open) {
        setting.open();
        setting.openTabById?.(this.plugin.manifest.id);
      } else {
        new Notice("请到 设置 → 第三方插件 → Living Stone 管理书库");
      }
    });
    const close = head.createEl("button", {
      cls: "lsb-icon-btn lsb-libpanel-close clickable-icon",
      text: "×",
      attr: { "aria-label": "收起书库设置", title: "收起" },
    });
    close.addEventListener("click", () => {
      this.closeLibPanel();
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
      // 路径可能很长，篇数单独靠右：窄侧栏里至少还能看见「多少篇」
      const meta = fields.createDiv({ cls: "lsb-libpanel-meta", attr: { title: root } });
      meta.createSpan({ cls: "lsb-libpanel-path", text: root });
      meta.createSpan({ cls: "lsb-libpanel-count", text: `${countOf(i)} 篇` });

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

    // 封面大小：小 / 中 / 大，点一下立刻重绘书架
    const sizeRow = panel.createDiv({ cls: "lsb-libpanel-size" });
    sizeRow.createSpan({ cls: "lsb-libpanel-size-label", text: "正在阅读封面" });
    const sizeOpts = sizeRow.createDiv({ cls: "lsb-libpanel-size-opts" });
    const coverSize = this.plugin.settings.coverSize ?? "m";
    for (const item of [
      { key: "s", label: "小" },
      { key: "m", label: "中" },
      { key: "l", label: "大" },
    ] as { key: CoverSize; label: string }[]) {
      const b = sizeOpts.createEl("button", {
        cls: "lsb-libpanel-size-btn" + (coverSize === item.key ? " is-active" : ""),
        text: item.label,
        attr: { "aria-label": `正在阅读封面：${item.label}` },
      });
      b.addEventListener("click", (e) => {
        e.preventDefault();
        void this.plugin.setCoverSize(item.key);
      });
    }

    const add = panel.createDiv({ cls: "lsb-libpanel-add" });
    add.createDiv({ cls: "lsb-libpanel-add-title", text: "＋ 添加书库" });
    const pathField = add.createDiv({ cls: "lsb-libpanel-add-field" });
    const pathInput = pathField.createEl("input", {
      cls: "lsb-libpanel-add-path",
      attr: {
        type: "text",
        placeholder: "库内路径，如 02 资源/03 书库",
        spellcheck: "false",
        autocomplete: "off",
      },
    });
    const addRow = add.createDiv({ cls: "lsb-libpanel-add-row" });
    const nameInput = addRow.createEl("input", {
      cls: "lsb-libpanel-add-name",
      attr: { type: "text", placeholder: "书库名（可选）", spellcheck: "false" },
    });
    const addBtn = addRow.createEl("button", { cls: "lsb-libpanel-add-btn", text: "添加" });
    // 路径补全：列库里真实存在、且有 Markdown 的目录，选中即填好，顺手把焦点送到书名框
    this.pathSuggest?.destroy();
    this.pathSuggest = attachPathSuggest(pathInput, pathField, this.folderDirs(), roots, {
      onPick: () => nameInput.focus(),
      // 面板是浮窗但内容区可滚，列表挂 body 上才不会被裁掉
      floating: true,
    });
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
      for (const b of Array.from(this.tabsEl.querySelectorAll<HTMLElement>(".lsb-tab"))) {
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
      // 换页时词是代码塞进去的，不会触发 input，清空按钮得手动同步
      this.syncClear?.();
    }
    this.collapseBtn?.toggleClass("lsr-hidden", this.tab !== "library");
    // 范围只对全文检索有意义，书库页不显示这个按钮
    this.scopeBtn?.toggleClass("lsr-hidden", this.tab !== "search");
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
    this.rememberScroll();
    body.empty();

    if (this.tab === "search") {
      if (!this.pane) this.pane = new SearchPane(this.plugin);
      // 面板自己保留关键词与结果，重挂即恢复（有词但没结果时会自动重跑）
      this.pane.unmount();
      this.pane.mount(body);
      // 挂载后重新认领按钮：徽标数字与选中态跟着范围走
      if (this.scopeBtn) this.pane.bindScopeButton(this.scopeBtn, this.scopeBadge);
      return;
    }

    this.pane?.unmount();
    // 筛选书名时让列表占满：正在阅读先收起来，免得结果被挤到下面
    if (!this.libFilter) this.renderReadingNow(body);
    this.treeEl = body.createDiv({ cls: "lsb-tree" });
    this.renderTree();
    this.restoreScroll();
  }

  /** 重绘前记录纵向（书库树）与横向（正在阅读书架）的滚动位置 */
  private rememberScroll() {
    const tree = this.contentEl.querySelector<HTMLElement>(".lsb-tree");
    if (tree) this.scrollMemo.tree = tree.scrollTop;
    const rail = this.contentEl.querySelector<HTMLElement>(".lsb-now-rail");
    if (rail) this.scrollMemo.rail = rail.scrollLeft;
  }

  /** 新 DOM 建好后把位置放回去；元素不存在（如搜索页）就跳过 */
  private restoreScroll() {
    if (this.treeEl && this.scrollMemo.tree) this.treeEl.scrollTop = this.scrollMemo.tree;
    const rail = this.bodyEl?.querySelector<HTMLElement>(".lsb-now-rail");
    if (rail && this.scrollMemo.rail) rail.scrollLeft = this.scrollMemo.rail;
  }

  // ------------------------------------------------------------ 正在阅读

  /** 正在阅读：横向书架，封面 + 书名；点开切换，长按另开标签页 */
  private renderReadingNow(parent: HTMLElement) {
    const all = this.plugin.settings.readingNow ?? [];
    // 只清理「文件真的没了」的条目：索引还没建好（启动瞬间）或书被临时忽略时都要留着
    const exists = (path: string) => {
      if (this.library.byPath.has(path)) return true;
      const vault = this.app.vault as unknown as { getAbstractFileByPath?: (p: string) => unknown };
      return !!vault.getAbstractFileByPath?.(path);
    };
    const keep = all.filter(exists);
    if (keep.length !== all.length) {
      this.plugin.settings.readingNow = keep;
      void this.plugin.saveSettings();
    }
    const books = keep
      .map((path) => this.library.byPath.get(path))
      .filter((b): b is BookMeta => !!b);
    if (!books.length) return;

    const size = this.plugin.settings.coverSize ?? "m";
    const wrap = parent.createDiv({ cls: `lsb-now lsb-now-${size}` });
    const head = wrap.createDiv({ cls: "lsb-now-head" });
    const caret = head.createSpan({ cls: "lsb-caret" + (this.nowOpen ? " is-open" : "") });
    setPluginIcon(caret, "chevron-right", "▸");
    head.createSpan({ cls: "lsb-now-title", text: "正在阅读" });
    head.createSpan({ cls: "lsb-now-count", text: String(books.length) });

    const rail = wrap.createDiv({ cls: "lsb-now-rail" });
    // 鼠标滚轮上下滚也要能横向移动书架（触控板的横向手势浏览器自己会处理）
    rail.addEventListener(
      "wheel",
      (e: WheelEvent) => {
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        if (rail.scrollWidth <= rail.clientWidth) return;
        e.preventDefault();
        rail.scrollLeft += e.deltaY;
      },
      { passive: false }
    );
    const apply = (open: boolean) => {
      wrap.toggleClass("is-collapsed", !open);
      caret.toggleClass("is-open", open);
    };
    head.addEventListener("click", () => {
      this.nowOpen = !this.nowOpen;
      apply(this.nowOpen);
    });
    apply(this.nowOpen);

    for (const book of books) this.renderNowCard(rail, book);
  }

  private renderNowCard(rail: HTMLElement, book: BookMeta) {
    const card = rail.createDiv({
      cls: "lsb-now-card",
      attr: { "data-path": book.path, title: `${book.title}\n单击阅读 · 长按在新标签页打开` },
    });
    const cover = card.createDiv({ cls: "lsb-now-cover" });
    card.createDiv({ cls: "lsb-now-name", text: book.title, attr: { title: book.title } });
    // 正在读的那本在书架上也要标出来
    if ((this.plugin.activeReaderPath?.() ?? "") === book.path) card.addClass("is-current");

    const x = card.createEl("button", {
      cls: "lsb-now-x clickable-icon",
      attr: { "aria-label": `移出「正在阅读」：${book.title}`, title: "移出正在阅读" },
    });
    setPluginIcon(x, "x", "×");
    for (const evt of ["pointerdown", "pointerup", "click"]) {
      x.addEventListener(evt, (e: Event) => e.stopPropagation());
    }
    x.addEventListener("click", (e) => {
      e.preventDefault();
      void this.plugin.toggleReadingNow(book.path);
    });

    this.bindLongPress(
      card,
      () => void this.plugin.openInNewTab(book),
      () => void this.plugin.activateReader(book)
    );
    void this.fillCover(cover, book);
  }

  /** 封面：书里有图就用图，没有就拿开头几行当预览 */
  private async fillCover(cover: HTMLElement, book: BookMeta) {
    const key = `${book.path}|${book.mtime}`;
    let info = this.covers.get(key);
    if (!info) {
      info = {};
      try {
        const raw = await this.plugin.library.read(book);
        const link = coverLink(raw);
        if (link) {
          const file = this.app.metadataCache.getFirstLinkpathDest(link, book.path);
          if (file) info.img = this.app.vault.adapter.getResourcePath(file.path);
        }
        if (!info.img) info.preview = plainPreview(raw);
      } catch {
        info.preview = "";
      }
      this.covers.set(key, info);
    }
    // 读完可能已经重绘过，别往废弃的节点里塞
    if (!cover.isConnected) return;
    if (info.img) {
      cover.addClass("has-img");
      cover.createEl("img", { attr: { src: info.img, alt: "" } });
      return;
    }
    cover.addClass("is-text");
    cover.createDiv({ cls: "lsb-now-cover-text", text: info.preview || book.title });
  }

  /**
   * 长按 = 另开标签页，单击 = 回调；鼠标右键等价于长按。
   * 滑动超过 10px 视为滚动，取消长按（触屏横向滑动书架时不会误触）。
   */
  private bindLongPress(el: HTMLElement, onLong: () => void, onTap: () => void) {
    let timer = 0;
    let fired = false;
    let startX = 0;
    let startY = 0;
    const clear = () => {
      if (timer) window.clearTimeout(timer);
      timer = 0;
    };
    el.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement | null)?.closest?.("button")) return;
      fired = false;
      startX = e.clientX;
      startY = e.clientY;
      clear();
      timer = window.setTimeout(() => {
        timer = 0;
        fired = true;
        onLong();
      }, 450);
    });
    el.addEventListener("pointermove", (e) => {
      if (timer && Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 10) clear();
    });
    el.addEventListener("pointerup", clear);
    el.addEventListener("pointercancel", clear);
    el.addEventListener("pointerleave", clear);
    el.addEventListener("contextmenu", (e) => {
      if ((e.target as HTMLElement | null)?.closest?.("button")) return;
      e.preventDefault();
      clear();
      fired = true;
      onLong();
    });
    el.addEventListener("click", () => {
      if (fired) {
        fired = false;
        return;
      }
      onTap();
    });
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
    row.setAttr("data-path", book.path);
    row.createSpan({ cls: "lsb-book-icon" }).setText("•");
    const main = row.createDiv({ cls: "lsb-book-main" });
    main.createDiv({ cls: "lsb-book-title", text: book.title });
    if (book.group) main.createDiv({ cls: "lsb-book-meta", text: book.group });
    row.setAttribute("title", "单击切换书籍 · 长按在新标签页打开");

    // 右侧「更多」：加入正在阅读 / 分享 / 另开 / 忽略，都收在这一个入口里
    const moreBtn = row.createEl("button", {
      cls: "lsb-book-more clickable-icon",
      attr: { "aria-label": `更多操作：${book.title}`, title: "更多操作" },
    });
    setPluginIcon(moreBtn, "more-horizontal", "⋯");
    for (const evt of ["pointerdown", "pointerup", "click", "contextmenu"]) {
      moreBtn.addEventListener(evt, (e: Event) => e.stopPropagation());
    }
    moreBtn.addEventListener("click", (e) => {
      e.preventDefault();
      this.openBookMenu(moreBtn, book);
    });

    // 多标签时标出当前正在看的那本（侧栏重绘后也能认出来）
    const current = this.plugin.activeReaderPath?.() ?? "";
    row.toggleClass("is-current", !!current && current === book.path);

    this.bindLongPress(
      row,
      () => {
        void this.plugin.openInNewTab(book);
        row.addClass("is-open");
        window.setTimeout(() => row.removeClass("is-open"), 600);
      },
      () => {
        void this.plugin.activateReader(book);
        row.addClass("is-open");
        window.setTimeout(() => row.removeClass("is-open"), 600);
      }
    );
  }

  /** 书行的「更多」菜单 */
  private openBookMenu(anchor: HTMLElement, book: BookMeta) {
    const inShelf = (this.plugin.settings.readingNow ?? []).includes(book.path);
    const items: PopupItem[] = [
      {
        icon: inShelf ? "book-minus" : "book-plus",
        label: inShelf ? "移出「正在阅读」" : "加入「正在阅读」",
        onClick: () => void this.plugin.toggleReadingNow(book.path),
      },
      {
        icon: "share",
        label: "分享 md 文档",
        onClick: () => void this.plugin.shareBooks([book], book.title),
      },
      {
        icon: "external-link",
        label: "在新标签页打开",
        onClick: () => void this.plugin.openInNewTab(book),
      },
      {
        icon: "eye-off",
        label: "忽略这本书",
        danger: true,
        onClick: () => void this.ignoreBook(book),
      },
    ];
    showPopup(anchor, items, book.title, book.group || book.path);
  }

  /** 分类下的全部书（含子分类），打包分享用 */
  private booksOf(node: TreeNode): BookMeta[] {
    const out: BookMeta[] = [...node.books];
    for (const child of node.children) out.push(...this.booksOf(child));
    return out;
  }

  /** 分类行的「更多」菜单：整包分享 + 忽略 */
  private openDirMenu(anchor: HTMLElement, node: TreeNode) {
    const books = this.booksOf(node);
    const items: PopupItem[] = [];
    if (books.length) {
      items.push({
        icon: "book-plus",
        label: "加入「正在阅读」",
        hint: `${books.length} 篇`,
        onClick: () => void this.plugin.addReadingNow(books.map((b) => b.path)),
      });
      items.push({
        icon: "share",
        label: "分享整个分类",
        hint: `${books.length} 篇打包`,
        onClick: () => void this.plugin.shareBooks(books, node.name),
      });
    }
    items.push({
      icon: "eye-off",
      label: "忽略此文件夹",
      danger: true,
      sep: true,
      onClick: () => void this.ignoreDir(node.rel),
    });
    // 顶层目录的 rel 和名字一样，就别在菜单头里重复一遍
    showPopup(anchor, items, node.name, node.rel === node.name ? "" : node.rel);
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
      const moreBtn = row.createEl("button", {
        cls: "lsb-dir-more clickable-icon",
        attr: {
          "aria-label": `更多操作：空文件夹「${node.name}」`,
          title: "更多操作",
        },
      });
      setPluginIcon(moreBtn, "more-horizontal", "⋯");
      moreBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        showPopup(
          moreBtn,
          [
            {
              icon: "eye-off",
              label: "隐藏这个空文件夹",
              danger: true,
              onClick: () => void this.ignoreDir(node.rel),
            },
          ],
          node.name,
          node.rel === node.name ? "" : node.rel
        );
      });
      return;
    }

    const caret = row.createSpan({ cls: "lsb-caret" });
    setPluginIcon(caret, "chevron-right", "▸");
    row.createSpan({ cls: "lsb-dir-name", text: node.name });
    row.createSpan({ cls: "lsb-count", text: String(node.count) });

    const moreBtn = row.createEl("button", {
      cls: "lsb-dir-more clickable-icon",
      attr: {
        "aria-label": `更多操作：${node.name}`,
        title: "更多操作：整包分享 / 忽略",
      },
    });
    setPluginIcon(moreBtn, "more-horizontal", "⋯");
    for (const evt of ["pointerdown", "pointerup", "click", "contextmenu"]) {
      moreBtn.addEventListener(evt, (e: Event) => e.stopPropagation());
    }
    moreBtn.addEventListener("click", (e) => {
      e.preventDefault();
      this.openDirMenu(moreBtn, node);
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
