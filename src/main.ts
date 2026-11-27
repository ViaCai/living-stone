import { Notice, Plugin, WorkspaceLeaf } from "obsidian";
import {
  Library,
  normalizeIgnore,
  normalizeIgnoreBooks,
  normalizeRoot,
  normalizeRoots,
} from "./library";
import {
  BookMeta,
  DEFAULT_SETTINGS,
  IndexRecord,
  LibrarySettings,
  ReadingRecord,
  TYPO_DEFAULTS,
  TypographyField,
} from "./types";
import { LibrarySidebarView, VIEW_TYPE_LIBRARY } from "./views/library";
import { ReaderView, VIEW_TYPE_READER } from "./views/reader";
import { LegacySearchView, VIEW_TYPE_SEARCH } from "./views/search-legacy";
import { LibrarySettingTab } from "./settings";
import {
  CHANGELOG_CONTENT,
  compareVersion,
  fetchRemote,
  UpdateModal,
} from "./update";
import { dlog, describeEl, initDebug } from "./debug";

export interface OpenOptions {
  /** 需要定位并高亮的关键词 */
  query?: string;
  /** 关键词前的上下文，用于在多次命中中挑对那一处 */
  context?: string;
  /** 直接跳到某个标题 */
  heading?: string;
}

interface Persisted {
  settings?: Partial<LibrarySettings>;
  index?: IndexRecord;
  recent?: string[];
  /** v2：阅读进度 + 历史（按最近阅读时间倒序） */
  reading?: ReadingRecord[];
}

export default class LivingStonePlugin extends Plugin {
  settings: LibrarySettings = { ...DEFAULT_SETTINGS };
  library!: Library;
  /** 兼容 v1 的 recent 路径清单；新数据统一放在 history 里 */
  recent: string[] = [];
  /** 按最近阅读时间倒序，最多 40 条；同一条同时保存该书的阅读位置 */
  history: ReadingRecord[] = [];
  /** 最近用过（或正在看）的阅读器标签页；多标签时单击书行切到这里 */
  private lastReaderLeaf: WorkspaceLeaf | null = null;
  private persisted: Persisted = {};
  private saveTimer = 0;
  /** 本次会话里已经提示过的新版本，避免重复检查时刷屏 */
  private _updateNoticeShown = "";

  async onload() {
    initDebug(this);
    dlog(`插件加载 v${this.manifest.version} manifest=${this.manifest.id}`);
    const data = ((await this.loadData()) ?? {}) as Persisted;
    this.persisted = data;
    this.settings = { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) };
    if (!Array.isArray(this.settings.expanded)) this.settings.expanded = [];
    // 老版本把检索范围存成单个字符串，迁移成多选数组
    const legacyScope = (data.settings as { searchScope?: unknown } | undefined)?.searchScope;
    // 老版本没有这两项：补默认值，并把越界的历史本数夹回合理范围
    if (typeof this.settings.railDots !== "boolean") this.settings.railDots = true;
    // 老版本状态栏只有字数 + 全文进度：升级后三项都先打开，用户再按需关
    for (const key of ["statusChars", "statusOverall", "statusChapter"] as const) {
      if (typeof this.settings[key] !== "boolean") this.settings[key] = true;
    }
    if (typeof this.settings.historyLimit !== "number" || !Number.isFinite(this.settings.historyLimit)) {
      this.settings.historyLimit = DEFAULT_SETTINGS.historyLimit;
    }
    this.settings.historyLimit = Math.min(200, Math.max(5, Math.round(this.settings.historyLimit)));
    // 老版本没有更新功能：默认开启自动检查，版本号留空（首次运行只记录，不弹「已更新」）
    if (typeof this.settings.autoCheckUpdate !== "boolean") this.settings.autoCheckUpdate = true;
    if (typeof this.settings.lastVersion !== "string") this.settings.lastVersion = "";
    if (typeof this.settings.lastUpdateCheckAt !== "number") this.settings.lastUpdateCheckAt = 0;
    if (typeof this.settings.dismissedVersion !== "string") this.settings.dismissedVersion = "";
    if (!Array.isArray(this.settings.searchScopes)) {
      this.settings.searchScopes = typeof legacyScope === "string" && legacyScope ? [legacyScope] : [];
    }
    if (Array.isArray(legacyScope)) this.settings.searchScopes = legacyScope.filter((s) => typeof s === "string");
    this.recent = Array.isArray(data.recent) ? data.recent : [];
    // v1 只存了路径，没有位置：迁成空进度记录，历史不至于丢
    if (Array.isArray(data.reading)) {
      this.history = data.reading.filter(
        (r): r is ReadingRecord => !!r && typeof r.path === "string"
      );
    } else if (this.recent.length) {
      this.history = this.recent.map((path) => ({
        path,
        at: 0,
        scroll: 0,
        maxScroll: 0,
        headingDy: 0,
        heading: "",
      }));
    }
    this.recent = this.history.map((r) => r.path);
    // 忽略清单必须是数组；老库没有这个字段
    this.settings.ignoreFolders = normalizeIgnore(this.settings.ignoreFolders);
    this.settings.ignoreBooks = normalizeIgnoreBooks(this.settings.ignoreBooks);
    // 老版本只有一个 dataRoot：迁移成数组；已有多根时用规范化的那份
    const legacyRoot = typeof this.settings.dataRoot === "string" ? this.settings.dataRoot : "";
    const migrated = normalizeRoots(this.settings.dataRoots);
    this.settings.dataRoots = migrated.length ? migrated : normalizeRoots(legacyRoot);
    // 书库名与根目录按位置对齐；老库没有这个字段，统一填空，显示时按目录末段兜底
    const legacyNames = Array.isArray(this.settings.dataRootNames) ? this.settings.dataRootNames : [];
    this.settings.dataRootNames = this.settings.dataRoots.map((_, i) =>
      typeof legacyNames[i] === "string" ? legacyNames[i].trim() : ""
    );

    this.library = new Library(this.app);
    this.library.setIgnore(this.settings.ignoreFolders);
    this.library.setIgnoreBooks(this.settings.ignoreBooks);
    // 先用缓存的索引把界面填上：插件 onload 往往早于 vault 扫描完成，
    // 此刻 getFiles() 还是空的，绝不能因为「查不到文件」就把缓存丢掉。
    if (this.library.canUseCache(data.index, this.settings.dataRoots)) {
      this.library.loadFrom(data.index!, this.settings.dataRoots);
      dlog(`用缓存秒开 书目 ${this.library.books.length} 篇`);
    }
    this.ensureIndex("onload");

    // vault 扫完之后才是真数据，多路兜底触发一次校准
    // （「resolved」在部分版本会逐文件触发，所以统一走防抖）
    const bump = this.debounce(() => this.ensureIndex("vault-change"), 900);
    this.app.workspace.onLayoutReady(() => {
      this.ensureIndex("layout-ready");
      this.dropLegacySearchLeaves();
      // 顺手清掉上次更新可能残留的 .old 备份（新版能正常加载，说明不需要回退了）
      void this.cleanupUpdateBackups();
      // 启动后再走更新流程：先看有没有「刚升级上来」的版本说明，再检查云端有无新版
      void this.onUpdateFlow();
    });
    this.registerEvent(this.app.metadataCache.on("resolved", bump));
    this.registerEvent(this.app.vault.on("create", bump));
    this.registerEvent(this.app.vault.on("delete", bump));
    this.registerEvent(this.app.vault.on("rename", bump));

    this.registerView(VIEW_TYPE_LIBRARY, (leaf: WorkspaceLeaf) => new LibrarySidebarView(leaf, this));
    this.registerView(VIEW_TYPE_READER, (leaf: WorkspaceLeaf) => new ReaderView(leaf, this));
    // 用户在多个阅读器标签之间切换时记住最近那个：单击书行要换的正是它
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf: WorkspaceLeaf | null) => {
        if (leaf && this.asReader(leaf.view)) this.lastReaderLeaf = leaf;
      })
    );
    // 检索已并入左侧书库栏；这个旧视图类型只为「已在右侧栏打开过检索」的工作区保留，
    // 打开时给一句提示，并在布局就绪后自动收掉
    this.registerView(VIEW_TYPE_SEARCH, (leaf: WorkspaceLeaf) => new LegacySearchView(leaf, this));
    dlog(`视图已注册 书目 ${this.library.books.length} 篇 roots=${this.settings.dataRoots.join(" | ")}`);

    this.addRibbonIcon("book-open", "Living Stone：书库 + 阅读", () => void this.openWorkspace());

    this.addCommand({
      id: "open-workspace",
      name: "打开书库与阅读器",
      callback: () => void this.openWorkspace(),
    });
    this.addCommand({
      id: "open-library",
      name: "打开书库侧栏",
      callback: () => void this.activateLibrary(),
    });
    this.addCommand({
      id: "open-reader",
      name: "打开阅读器标签页",
      callback: () => void this.activateReader(),
    });
    this.addCommand({
      id: "open-history",
      name: "打开阅读历史",
      callback: () => void this.openHistory(),
    });
    this.addCommand({
      id: "rebuild-index",
      name: "重建书库索引",
      callback: async () => {
        await this.rebuildIndex();
        this.refreshViews();
      },
    });

    this.addSettingTab(new LibrarySettingTab(this.app, this));
  }

  onunload() {
    window.clearTimeout(this.indexTimer);
    window.clearTimeout(this.settleTimer);
    void this.saveData({
      settings: this.settings,
      recent: this.recent,
      reading: this.history,
      index: this.library.toRecord(),
    });
  }

  // ------------------------------------------------------------ 索引

  private indexTry = 0;
  private indexTimer = 0;
  /** 「文件数稳了再落盘」的确认定时器 */
  private settleTimer = 0;
  /** 最近一次扫描到的 vault 文件数，用来判断「vault 是不是还在陆续扫入」 */
  private scanTotal = -1;
  private scanSame = 0;
  /** 正在后台重试扫描：界面据此显示「正在扫描」而不是「没有文档」 */
  indexBusy = false;

  private debounce(fn: () => void, wait: number): () => void {
    let t = 0;
    return () => {
      window.clearTimeout(t);
      t = window.setTimeout(fn, wait);
    };
  }

  private retryScan(tag: string, why: string) {
    const delays = [300, 600, 1200, 2000, 3000, 4000, 5000, 6000];
    if (this.indexTry >= 12) {
      this.indexBusy = false;
      dlog(`已重试 ${this.indexTry} 次仍拿不到结果，先维持现状（${tag}）`);
      return;
    }
    const wait = delays[Math.min(this.indexTry, delays.length - 1)];
    this.indexTry++;
    this.indexBusy = true;
    dlog(`${why}，${wait}ms 后重试（${tag} 第 ${this.indexTry} 次）`);
    window.clearTimeout(this.indexTimer);
    this.indexTimer = window.setTimeout(() => this.ensureIndex(tag), wait);
  }

  /**
   * 从 vault 真实文件清单重建书库索引。
   * 有两个坑都不能踩：
   * 1. 插件 onload 时 getFiles() 往往是空的 → 退避重试，等 vault 就绪；
   * 2. vault 是**陆续**扫进来的，中途能拿到几百个文件、却一个书库文件都还没有。
   *    这时若直接采信「0 篇」，就会把原本 3360 篇的缓存覆盖成空，界面整片空白。
   *    所以：缓存里明明有书、这次却扫出 0 篇，就判定「还在扫描」，先哄着旧数据、稍后再试。
   */
  private ensureIndex(tag = "init") {
    window.clearTimeout(this.settleTimer);
    const total = this.app.vault.getFiles().length;
    const before = this.library.books.length;

    if (total === this.scanTotal) this.scanSame++;
    else {
      this.scanSame = 0;
      this.scanTotal = total;
    }

    if (total === 0) {
      this.retryScan(tag, "vault 还没扫完");
      return;
    }

    // 扫描前留一份快照，判定为「还没扫完」时用来还原，界面不闪、缓存不丢
    const snapshot = before > 0 ? this.library.toRecord() : null;
    const books = this.library.build(this.settings.dataRoots);

    // 文件总数还在变、却一篇书都没扫到 → 这次结果不可信（哪怕缓存本来是空的）
    const partial = books.length === 0 && this.scanSame < 2;
    if (partial) {
      if (snapshot) this.library.loadFrom(snapshot, this.settings.dataRoots);
      this.retryScan(tag, `只扫到 0 篇（vault 共 ${total} 个文件、缓存 ${before} 篇）→ 仍在扫描`);
      return;
    }

    this.indexTry = 0;
    this.indexBusy = false;
    dlog(`扫描完成 书目 ${books.length} 篇（vault 共 ${total} 个文件 · ${tag}）`);

    if (books.length !== before) this.refreshViews();

    // 文件总数还在变 = vault 可能只扫到一部分，先别写盘（否则会把完整缓存换成半截的），
    // 等 2.5 秒再确认一次，稳了才落盘
    const persisted = this.persisted.index?.books?.length ?? -1;
    if (this.scanSame >= 1) {
      if (books.length !== persisted) void this.saveNow();
    } else {
      window.clearTimeout(this.settleTimer);
      this.settleTimer = window.setTimeout(() => this.ensureIndex("settle"), 2500);
    }
  }

  // ------------------------------------------------------------ 打开视图

  private async ensureSidebar(kind: "left" | "right", type: string): Promise<WorkspaceLeaf | null> {
    const existing = this.app.workspace.getLeavesOfType(type);
    if (existing.length) {
      this.app.workspace.revealLeaf(existing[0]);
      return existing[0];
    }
    const leaf =
      kind === "left" ? this.app.workspace.getLeftLeaf(false) : this.app.workspace.getRightLeaf(false);
    if (!leaf) return null;
    await leaf.setViewState({ type, active: true });
    this.app.workspace.revealLeaf(leaf);
    return leaf;
  }

  /** 旧版右侧「检索」侧栏已经被左侧书库栏吸收，这里把遗留的叶子收掉 */
  private dropLegacySearchLeaves() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_SEARCH)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const v = leaf.view as any;
      if (v?.getViewType?.() === VIEW_TYPE_SEARCH) {
        try {
          leaf.detach();
        } catch (e) {
          dlog(`收掉旧检索侧栏失败 ${(e as Error)?.message ?? e}`);
        }
      }
    }
  }

  async activateLibrary() {
    await this.ensureSidebar("left", VIEW_TYPE_LIBRARY);
  }

  async openWorkspace() {
    await this.activateLibrary();
    const reader = this.app.workspace.getLeavesOfType(VIEW_TYPE_READER);
    if (!reader.length) await this.activateReader();
  }

  /**
   * 判断一个 leaf.view 是不是我们的阅读器。
   * 不用 instanceof：Obsidian 的延迟视图、以及插件模块被重复加载时，
   * 拿到的实例可能不是同一个类对象，instanceof 会假阴。
   * 也不看「有没有 open 方法」—— View 自带 open()，那样谁都像。
   */
  private asReader(view: unknown): ReaderView | null {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const v = view as any;
    if (!v) return null;
    try {
      if (typeof v.getViewType !== "function" || v.getViewType() !== VIEW_TYPE_READER) return null;
      return v.isLivingStoneReader === true && typeof v.openBook === "function" ? (v as ReaderView) : null;
    } catch {
      return null;
    }
  }

  /** 把 leaf 上的延迟视图催起来（不同版本这个方法挂在 leaf 或 view 上） */
  private async wakeLeaf(leaf: WorkspaceLeaf) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const anyLeaf = leaf as any;
    for (const target of [anyLeaf, leaf.view as unknown]) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const fn = (target as any)?.loadIfDeferred;
      if (typeof fn === "function") {
        try {
          await fn.call(target);
        } catch {
          /* 不支持就算了，后面还有兜底 */
        }
      }
    }
  }

  private nextFrame(): Promise<void> {
    return new Promise((r) => window.requestAnimationFrame(() => r()));
  }

  /**
   * 打开阅读器。state 直接交给 setViewState，让 Obsidian 自己在建视图时送进 setState，
   * 这比「建好视图再调用 view.openBook()」可靠 —— 后者在延迟视图下拿不到实例。
   */
  private async mountReader(leaf: WorkspaceLeaf, book: BookMeta | null, opts: OpenOptions = {}) {
    const state = book
      ? { path: book.path, query: opts.query ?? "", context: opts.context ?? "" }
      : undefined;
    dlog(`mountReader 开始 path=${book?.path ?? "(无)"} leaf.view=${leaf.view?.getViewType?.() ?? "?"}`);
    try {
      await leaf.setViewState({ type: VIEW_TYPE_READER, active: true, state });
      dlog(
        `setViewState 返回 leaf.view=${leaf.view?.getViewType?.() ?? "?"} contentEl=${describeEl(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (leaf.view as any)?.contentEl
        )}`
      );
    } catch (e) {
      // setViewState 失败（视图未注册/时机太早）不能让标签页停在空白，继续走下面的兜底
      dlog(`setViewState 失败 ${(e as Error)?.stack ?? e}`);
      console.error("[Living Stone] setViewState 失败", e);
    }
    await this.wakeLeaf(leaf);
    this.app.workspace.revealLeaf(leaf);
    // 新开的书成为「最近使用」的那个：之后单击书行就切回它，不会跳回第一个标签
    this.lastReaderLeaf = leaf;
    this.dumpReaderLeaves("setViewState+reveal 之后");

    if (!book) return leaf;

    // 兜底 1：视图已经就位但 state 没送到（部分版本建视图时不透传 state）
    const view = this.asReader(leaf.view);
    if (view) {
      const cur = (view.getState?.() as { path?: string } | undefined)?.path ?? "";
      dlog(`兜底1 命中 reader 实例 cur=${cur || "(空)"} 目标=${book.path}`);
      if (cur !== book.path) await view.openBook(book, opts);
      this.dumpReaderLeaves("兜底1 完成后");
      return leaf;
    }

    // 兜底 2：延迟视图要过若干帧才换上来，轮询等它，等到就自己打开
    for (let i = 0; i < 20; i++) {
      await this.nextFrame();
      await this.wakeLeaf(leaf);
      const later = this.asReader(leaf.view);
      if (later) {
        const cur = (later.getState?.() as { path?: string } | undefined)?.path ?? "";
        dlog(`兜底2 第 ${i} 帧拿到 reader 实例 cur=${cur || "(空)"}`);
        if (cur !== book.path) await later.openBook(book, opts);
        return leaf;
      }
    }
    dlog(`兜底2 失败：20 帧后仍无 reader 实例，leaf.view=${leaf.view?.getViewType?.() ?? "?"}`);
    console.warn("[Living Stone] 阅读器视图未就绪", book.path);
    // 宁可给一句明确的话，也不要留一个空白标签页让人猜
    new Notice("「Living Stone」阅读器没加载出来，请按 Ctrl+R 重载 Obsidian 再试。");
    return leaf;
  }

  private dumpReaderLeaves(tag: string) {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_READER);
    dlog(`${tag} 阅读器 leaf 共 ${leaves.length} 个`);
    leaves.forEach((lf, i) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const v = lf.view as any;
      dlog(
        `  [${i}] viewType=${v?.getViewType?.() ?? "?"} contentEl=${describeEl(v?.contentEl)} title=${
          v?.getDisplayText?.() ?? "?"
        }`
      );
    });
  }

  /** 当前正在看的书；侧栏用它标出已经打开的书 */
  activeReaderPath(): string {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_READER);
    const leaf = this.preferredReaderLeaf(leaves);
    const view = leaf ? this.asReader(leaf.view) : null;
    return (view?.getState?.() as { path?: string } | undefined)?.path ?? "";
  }

  /** 单击书行时该切到哪个标签：优先当前激活的，其次是最近用过的，最后才是第一个 */
  private preferredReaderLeaf(leaves: WorkspaceLeaf[]): WorkspaceLeaf | null {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const active = (this.app.workspace as any).activeLeaf as WorkspaceLeaf | undefined;
    if (active && leaves.includes(active)) return active;
    if (this.lastReaderLeaf && leaves.includes(this.lastReaderLeaf)) return this.lastReaderLeaf;
    return leaves[0] ?? null;
  }

  /** 在正在看的阅读器标签页里切换书籍；没有阅读器就新建一个 */
  async activateReader(book?: BookMeta, opts: OpenOptions = {}) {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_READER);
    dlog(`activateReader 已有阅读器 leaf ${existing.length} 个，book=${book?.path ?? "(无)"}`);
    const leaf = this.preferredReaderLeaf(existing) ?? this.app.workspace.getLeaf(true);
    return this.mountReader(leaf, book ?? null, opts);
  }

  /** 始终新开一个标签页（长按书行、检索结果用这个） */
  async openInNewTab(book: BookMeta, opts: OpenOptions = {}) {
    dlog(`openInNewTab ${book.path}`);
    return this.mountReader(this.app.workspace.getLeaf("tab"), book, opts);
  }

  // ------------------------------------------------------------ 状态

  async rebuildIndex() {
    this.library.setIgnore(this.settings.ignoreFolders);
    this.library.setIgnoreBooks(this.settings.ignoreBooks);
    this.library.build(this.settings.dataRoots);
    await this.saveNow();
  }

  /**
   * 设置忽略的文件夹（增/删都走这里）。
   * 改完必须重建索引并刷新两侧栏 —— 忽略是「从库里拿掉」，不是只把界面藏起来：
   * 索引里没有这些书，检索也就不可能命中。
   */
  async setIgnoreFolders(list: string[]) {
    const next = normalizeIgnore(list);
    this.settings.ignoreFolders = next;
    this.library.setIgnore(next);
    this.library.setIgnoreBooks(this.settings.ignoreBooks);
    const before = this.library.books.length;
    this.library.build(this.settings.dataRoots);
    dlog(`忽略清单 ${next.length} 个：${next.join(" | ") || "(空)"}，书目 ${before} → ${this.library.books.length}`);
    await this.saveNow();
    this.refreshViews();
  }

  /** 更新书库根目录（可多个，顺序即书库界面顺序）：规范化、重建索引、刷新两侧栏 */
  async setDataRoots(list: string[], names?: string[]) {
    const next = normalizeRoots(list);
    // 名称按「规范化后的路径」对齐：重复/空路径被去掉时不会串位
    const nameByRoot = new Map<string, string>();
    list.forEach((r, i) => {
      const n = normalizeRoot(r);
      if (n && !nameByRoot.has(n)) nameByRoot.set(n, (names?.[i] ?? "").trim());
    });
    this.settings.dataRoots = next;
    this.settings.dataRootNames = next.map((r) => nameByRoot.get(r) ?? "");
    // 旧字段同步成第一个，保证老版本插件读到仍有值
    this.settings.dataRoot = next[0] ?? "";
    this.library.build(next);
    await this.saveNow();
    this.refreshViews();
  }

  /** 追加一个忽略目录；已经在里面（或父目录已忽略）时不会有变化 */
  async addIgnoreFolder(rel: string) {
    await this.setIgnoreFolders([...this.settings.ignoreFolders, rel]);
  }

  /** 取消忽略一个目录 */
  async removeIgnoreFolder(rel: string) {
    await this.setIgnoreFolders(this.settings.ignoreFolders.filter((r) => r !== rel));
  }

  /**
   * 设置单独忽略的书（存 vault 相对路径）。
   * 和目录一样从索引里拿掉：书库看不到、检索也命中不了。
   */
  async setIgnoreBooks(list: string[]) {
    const next = normalizeIgnoreBooks(list);
    this.settings.ignoreBooks = next;
    this.library.setIgnoreBooks(next);
    this.library.setIgnore(this.settings.ignoreFolders);
    const before = this.library.books.length;
    this.library.build(this.settings.dataRoots);
    dlog(`单书忽略 ${next.length} 本：${next.join(" | ") || "(空)"}，书目 ${before} → ${this.library.books.length}`);
    await this.saveNow();
    this.refreshViews();
  }

  /** 忽略一本书；重复添加不会有变化 */
  async addIgnoreBook(path: string) {
    await this.setIgnoreBooks([...this.settings.ignoreBooks, path]);
  }

  /** 恢复一本书 */
  async removeIgnoreBook(path: string) {
    await this.setIgnoreBooks(this.settings.ignoreBooks.filter((p) => p !== path));
  }

  /** 一次性恢复所有被忽略的目录和书（只重建一次索引） */
  async clearIgnores() {
    this.settings.ignoreFolders = [];
    this.settings.ignoreBooks = [];
    this.library.setIgnore([]);
    this.library.setIgnoreBooks([]);
    this.library.build(this.settings.dataRoots);
    await this.saveNow();
    this.refreshViews();
  }

  // ------------------------------------------------------------ 更新

  /** 启动流程：先展示「刚更新到的新版本说明」（若有），再检查云端有无更新 */
  async onUpdateFlow() {
    let shown = false;
    try {
      shown = await this.checkAndShowChangelog();
    } catch (e) {
      console.warn("[Living Stone] 更新说明失败:", e);
    }
    try {
      // 刚弹过说明就稍等一会儿再检查，避免两个弹窗叠在一起
      if (shown) window.setTimeout(() => void this.checkForUpdate(), 4000);
      else void this.checkForUpdate();
    } catch (e) {
      console.warn("[Living Stone] 检查更新失败:", e);
    }
  }

  /** 版本号变了（刚更新过）就弹一次说明；首次安装只记录版本，不打扰 */
  private async checkAndShowChangelog(): Promise<boolean> {
    const current = this.manifest.version;
    const last = this.settings.lastVersion || "";
    if (!last) {
      this.settings.lastVersion = current;
      await this.saveSettings();
      return false;
    }
    if (compareVersion(current, last) <= 0) {
      if (last !== current) {
        this.settings.lastVersion = current;
        await this.saveSettings();
      }
      return false;
    }
    const note = await this.getChangelogFor(current);
    this.settings.lastVersion = current;
    await this.saveSettings();
    new UpdateModal(this.app, this, current, note, {
      title: `🎉 Living Stone 已更新至 v${current}`,
    }).open();
    return true;
  }

  /** 设置页「查看」：当前版本改了什么 */
  async showCurrentChangelog() {
    const v = this.manifest.version;
    const note = await this.getChangelogFor(v);
    new UpdateModal(this.app, this, v, note, { title: `📜 Living Stone v${v} 更新说明` }).open();
  }

  /** 设置页「查看历史更新」 */
  showUpdateHistory() {
    new UpdateModal(this.app, this, "", "", {
      historyOnly: true,
      title: "📜 Living Stone 历史更新",
    }).open();
  }

  /** 拉远端 manifest 比对版本；manual=true 时无论结果都给提示 */
  async checkForUpdate(manual = false) {
    try {
      if (!manual && !this.settings.autoCheckUpdate) return;
      const now = Date.now();
      // 每次启动都检查；只对同一会话里的重复调用做 5 秒去抖，手动检查不受限
      if (!manual && now - (this.settings.lastUpdateCheckAt || 0) < 5000) return;
      this.settings.lastUpdateCheckAt = now;
      try {
        await this.saveSettings();
      } catch {
        /* 时间戳存不上不影响后面的联网比对 */
      }

      const res = await fetchRemote("manifest.json");
      if (!res) {
        if (manual) new Notice("检查更新失败：无法获取云端版本信息，请检查网络后重试。");
        return;
      }
      let remote: { version?: string } = {};
      try {
        remote = JSON.parse(res.text);
      } catch {
        if (manual) new Notice("检查更新失败：云端版本信息格式异常。");
        return;
      }
      const current = this.manifest.version;
      const latest = String(remote.version || "");
      if (!latest) {
        if (manual) new Notice("检查更新失败：云端没有版本号。");
        return;
      }

      if (compareVersion(latest, current) > 0) {
        if (manual) {
          const note = await this.getChangelogFor(latest);
          new UpdateModal(this.app, this, latest, note, {
            title: `📢 Living Stone 有可用更新 v${latest}`,
            downloadVersion: latest,
          }).open();
        } else if (this.settings.dismissedVersion !== latest) {
          this.showUpdateNotification(latest);
        }
      } else if (manual) {
        new Notice(`当前已是最新版本 v${current}`);
      }
    } catch (e) {
      console.error("[Living Stone] 检查更新失败:", e);
      if (manual) new Notice(`检查更新失败：${(e as Error).message}`);
    }
  }

  /** 更新通知：常驻右上角，提供「立即更新 / 查看详情 / 不再提醒」 */
  private showUpdateNotification(latest: string) {
    if (this._updateNoticeShown === latest) return;
    this._updateNoticeShown = latest;

    const notice = new Notice("", 0);
    const wrap = document.createElement("div");
    wrap.className = "ls-upd-notice";
    const title = document.createElement("div");
    title.className = "ls-upd-notice-title";
    title.textContent = "📢 Living Stone 有新版本可更新";
    const desc = document.createElement("div");
    desc.className = "ls-upd-notice-desc";
    desc.textContent = `最新版本 v${latest}（当前 v${this.manifest.version}）`;
    const bar = document.createElement("div");
    bar.className = "ls-upd-notice-bar";

    const updateBtn = document.createElement("button");
    updateBtn.className = "mod-cta";
    updateBtn.textContent = "立即更新";
    const detailBtn = document.createElement("button");
    detailBtn.textContent = "查看详情";
    const muteBtn = document.createElement("button");
    muteBtn.textContent = "不再提醒";
    bar.append(updateBtn, detailBtn, muteBtn);
    wrap.append(title, desc, bar);
    // Notice 只接受字符串或 DocumentFragment，元素要先装进片段
    const frag = document.createDocumentFragment();
    frag.appendChild(wrap);
    notice.setMessage(frag);

    const openDetail = async () => {
      const note = await this.getChangelogFor(latest);
      new UpdateModal(this.app, this, latest, note, {
        title: `📢 Living Stone 有可用更新 v${latest}`,
        downloadVersion: latest,
      }).open();
    };
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap || e.target === title || e.target === desc) void openDetail();
    });
    detailBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      void openDetail();
    });
    updateBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      notice.hide();
      void this.performUpdate(latest);
    });
    muteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.settings.dismissedVersion = latest;
      void this.saveSettings();
      notice.hide();
    });
  }

  /** 下载并覆盖插件本体。备份只在替换过程中临时存在，成功后立即清除。 */
  async performUpdate(target: string) {
    const tip = new Notice("正在下载更新…", 0);
    const dir =
      (this.manifest as unknown as { dir?: string }).dir || `.obsidian/plugins/${this.manifest.id}`;
    const adapter = this.app.vault.adapter;
    const files = ["main.js", "manifest.json", "styles.css"];
    const decode = (b: ArrayBuffer) => new TextDecoder().decode(b);
    const backed: string[] = [];
    let wrote = false;

    try {
      const got: Record<string, ArrayBuffer> = {};
      for (const f of files) {
        const res = await fetchRemote(f);
        if (!res) throw new Error(`下载 ${f} 失败，请检查网络后重试`);
        got[f] = res.arrayBuffer;
      }

      // 先验收再动本地文件：版本对不上或 main.js 是残包就直接中止
      let remoteVer = "";
      try {
        remoteVer = String(JSON.parse(decode(got["manifest.json"])).version || "");
      } catch {
        throw new Error("下载的 manifest.json 无法解析");
      }
      if (remoteVer !== target) {
        throw new Error(`云端版本为 ${remoteVer || "未知"}，与目标 v${target} 不一致`);
      }
      if (got["main.js"].byteLength < 5000) throw new Error("下载的 main.js 不完整");

      if (!(await adapter.exists(dir))) await adapter.mkdir(dir);

      // 覆盖前临时留一份 .old 用于回滚；写入成功后马上删掉，不在插件目录里留文件
      for (const f of files) {
        if (!(await adapter.exists(`${dir}/${f}`))) continue;
        await adapter.writeBinary(`${dir}/${f}.old`, await adapter.readBinary(`${dir}/${f}`));
        backed.push(f);
      }
      for (const f of files) await adapter.writeBinary(`${dir}/${f}`, got[f]);
      wrote = true;

      // 回读确认落盘的确实是新版本，再撤掉备份
      const written = decode(await adapter.readBinary(`${dir}/manifest.json`));
      if (String(JSON.parse(written).version || "") !== target) throw new Error("写入校验失败");
      await this.dropBackups(dir, backed);

      this.settings.lastVersion = target;
      this.settings.dismissedVersion = "";
      await this.saveNow();
      tip.hide();
      new Notice(`✅ Living Stone 已更新至 v${target}，请重启 Obsidian 生效。`, 10000);
      const note = await this.getChangelogFor(target);
      new UpdateModal(this.app, this, target, note, {
        title: `🎉 Living Stone 已更新至 v${target}`,
      }).open();
    } catch (e) {
      // 已经写过本地文件就回滚到更新前的版本，再清掉残留的备份
      if (wrote) {
        for (const f of backed) {
          try {
            await adapter.writeBinary(`${dir}/${f}`, await adapter.readBinary(`${dir}/${f}.old`));
          } catch (err) {
            console.warn(`[Living Stone] 回滚 ${f} 失败:`, err);
          }
        }
      }
      await this.dropBackups(dir, backed);
      tip.hide();
      console.error("[Living Stone] 更新失败:", e);
      new Notice(`更新失败：${(e as Error).message}。可在「查看详情」里前往 Release 页面手动下载。`, 8000);
    }
  }

  /** 删除更新过程中留下的 .old 备份 */
  private async dropBackups(dir: string, list: string[]) {
    const adapter = this.app.vault.adapter;
    for (const f of list) {
      try {
        if (await adapter.exists(`${dir}/${f}.old`)) await adapter.remove(`${dir}/${f}.old`);
      } catch (e) {
        console.warn(`[Living Stone] 清理 ${f}.old 失败:`, e);
      }
    }
  }

  /** 启动时清掉历史版本留下的 .old：更新成功就没必要再占着插件目录 */
  async cleanupUpdateBackups() {
    const dir =
      (this.manifest as unknown as { dir?: string }).dir || `.obsidian/plugins/${this.manifest.id}`;
    const adapter = this.app.vault.adapter;
    try {
      if (!(await adapter.exists(dir))) return;
      const listed = await adapter.list(dir);
      for (const f of listed.files || []) {
        if (f.endsWith(".old")) await adapter.remove(f);
      }
    } catch (e) {
      console.warn("[Living Stone] 清理旧备份失败:", e);
    }
  }

  /** 某个版本的说明：先用内置兜底，再读仓库 CHANGELOG.md */
  private async getChangelogFor(version: string): Promise<string> {
    const local = CHANGELOG_CONTENT[version];
    if (local && local.trim()) return local;
    const all = await this.fetchRemoteChangelogAll();
    const hit = all.find((s) => s.version === version);
    return hit ? hit.body.join("\n").trim() : "";
  }

  /** 解析远端 CHANGELOG.md；失败时回退到内置的那几条 */
  async fetchRemoteChangelogAll(): Promise<{ version: string; date: string; body: string[] }[]> {
    const out: { version: string; date: string; body: string[] }[] = [];
    const res = await fetchRemote("CHANGELOG.md");
    if (res && res.text) {
      let cur: { version: string; date: string; body: string[] } | null = null;
      for (const raw of String(res.text).split("\n")) {
        const line = raw.trim();
        const m = line.match(/^##\s*\[?v?([0-9][0-9.]*)\]?\s*[-–]?\s*(.*)$/);
        if (m) {
          if (cur) out.push(cur);
          cur = { version: m[1], date: (m[2] || "").trim(), body: [] };
        } else if (cur) {
          cur.body.push(raw);
        }
      }
      if (cur) out.push(cur);
    }
    if (!out.length) {
      for (const v of Object.keys(CHANGELOG_CONTENT)) {
        out.push({ version: v, date: "", body: CHANGELOG_CONTENT[v].split("\n") });
      }
    }
    out.sort((a, b) => compareVersion(b.version, a.version));
    return out;
  }

  async saveSettings() {
    await this.saveSoon();
  }

  private async saveNow() {
    window.clearTimeout(this.saveTimer);
    await this.saveData({
      settings: this.settings,
      recent: this.recent,
      reading: this.history,
      index: this.library.toRecord(),
    });
  }

  private async saveSoon() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.saveNow(), 600);
  }

  /** 找某本书上次的阅读位置（没有记录时返回空位置） */
  getReading(path: string): ReadingRecord {
    return (
      this.history.find((r) => r.path === path) ?? {
        path,
        at: 0,
        scroll: 0,
        maxScroll: 0,
        headingDy: 0,
        heading: "",
      }
    );
  }

  /** 更新阅读进度；同一本书只留一条，并置顶 */
  rememberReading(path: string, patch: Partial<ReadingRecord>) {
    const old = this.history.find((r) => r.path === path);
    const next: ReadingRecord = {
      path,
      at: patch.at ?? old?.at ?? Date.now(),
      scroll: patch.scroll ?? old?.scroll ?? 0,
      maxScroll: patch.maxScroll ?? old?.maxScroll ?? 0,
      headingDy: patch.headingDy ?? old?.headingDy ?? 0,
      heading: patch.heading ?? old?.heading ?? "",
    };
    this.history = [next, ...this.history.filter((r) => r.path !== path)].slice(
      0,
      Math.min(200, Math.max(5, this.settings.historyLimit ?? DEFAULT_SETTINGS.historyLimit))
    );
    this.recent = this.history.map((r) => r.path).slice(0, 12);
    void this.saveSoon();
  }

  /** 打开一本书时先更新历史时间，位置等滚动时再补（不会冲掉上次的位置） */
  rememberRecent(path: string) {
    this.rememberReading(path, { at: Date.now() });
  }

  /** 设置页调小本数后立刻裁剪已存历史 */
  trimHistory() {
    const n = Math.min(
      200,
      Math.max(5, this.settings.historyLimit ?? DEFAULT_SETTINGS.historyLimit)
    );
    if (this.history.length <= n) return;
    this.history = this.history.slice(0, n);
    this.recent = this.history.map((r) => r.path).slice(0, 12);
    void this.saveSoon();
  }

  bumpHistoryLimit(delta: number) {
    const next = Math.min(
      200,
      Math.max(5, (this.settings.historyLimit ?? DEFAULT_SETTINGS.historyLimit) + delta)
    );
    if (next === this.settings.historyLimit) return;
    this.settings.historyLimit = next;
    this.history = this.history.slice(0, next);
    this.recent = this.history.map((r) => r.path).slice(0, 12);
    void this.saveSoon();
  }

  resetHistoryLimit() {
    this.settings.historyLimit = DEFAULT_SETTINGS.historyLimit;
    void this.saveSoon();
  }

  /** 滑轨圆点开关：设置页与阅读设置浮层共用 */
  toggleRailDots() {
    this.settings.railDots = !this.settings.railDots;
    void this.saveSoon();
    this.notifyRail();
  }

  /** 底部状态栏的三项各自开关（阅读设置浮层用） */
  toggleStatusField(field: "statusChars" | "statusOverall" | "statusChapter") {
    this.settings[field] = !this.settings[field];
    void this.saveSoon();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      this.asReader(leaf.view)?.applyStatusSetting();
    }
  }

  private notifyRail() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      this.asReader(leaf.view)?.applyRailSetting();
    }
  }

  clearHistory() {
    this.history = [];
    this.recent = [];
    void this.saveSoon();
  }

  /** 从命令面板打开阅读历史：没有阅读器标签就先建一个 */
  private async openHistory() {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_READER);
    let leaf = leaves[0];
    if (!leaf) {
      await this.activateReader();
      leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)[0];
    }
    if (leaf) await this.wakeLeaf(leaf);
    const view = leaf ? this.asReader(leaf.view) : null;
    if (view) view.showHistory();
  }

  refreshViews() {
    // 不用 instanceof：插件模块被重复加载时类对象可能不是同一个，isinstanceof 会假阴
    for (const type of [VIEW_TYPE_LIBRARY]) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const v = leaf.view as any;
        if (typeof v?.refresh === "function") {
          try {
            v.refresh();
          } catch (e) {
            dlog(`refresh ${type} 失败 ${(e as Error)?.message ?? e}`);
          }
        }
      }
    }
  }

  bumpFont(delta: number) {
    const next = Math.min(28, Math.max(13, this.settings.fontSize + delta));
    if (next === this.settings.fontSize) return;
    this.settings.fontSize = next;
    void this.saveSoon();
    this.notifyTypography();
  }

  bumpLineHeight(delta: number) {
    const next = Math.min(2.6, Math.max(1.3, Math.round((this.settings.lineHeight + delta) * 10) / 10));
    this.settings.lineHeight = next;
    void this.saveSoon();
    this.notifyTypography();
  }

  bumpParagraphGap(delta: number) {
    const next = Math.min(1.8, Math.max(0, Math.round((this.settings.paragraphGap + delta) * 20) / 20));
    this.settings.paragraphGap = next;
    void this.saveSoon();
    this.notifyTypography();
  }

  toggleIndent() {
    this.settings.indent = !this.settings.indent;
    void this.saveSoon();
    this.notifyTypography();
  }

  /** 单个排版项恢复默认（字号/行距/段距行末的 ↺ 按钮） */
  resetTypographyValue(key: TypographyField) {
    this.settings[key] = TYPO_DEFAULTS[key];
    void this.saveSoon();
    this.notifyTypography();
  }

  private notifyTypography() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      this.asReader(leaf.view)?.applyTypography();
    }
  }
}
