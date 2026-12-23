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
  CoverSize,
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
import { deliverFiles, packZip, safeName, ShareFile, textBytes } from "./share";
import { OnboardingModal, onboardingSeenBefore } from "./onboarding";
import { foldersFromFiles } from "./suggest";
import { IdbSearchIndexStore, SearchIndex } from "./search-index";
import { MarksIndex } from "./marks-index";
import { fileMarksCache } from "./marks-cache";
import { IdbRenderCache, type RenderCache } from "./render-cache";
import { CacheWarmer } from "./warm-cache";
import { noteKinds } from "./annotate";
import { fileDataStore, settingsForDisk, type SplitDataStore } from "./persist";

/**
 * 运行时探测视图能力用的小接口。
 * 不用 instanceof：延迟视图、以及插件模块被重复加载时，拿到的实例可能不是同一个类对象。
 */
interface ViewProbe {
  getViewType?: () => string;
  getDisplayText?: () => string;
  contentEl?: HTMLElement;
  refresh?: () => void;
  isLivingStoneReader?: boolean;
  openBook?: unknown;
}

/** 延迟视图的唤醒方法挂在 leaf 或 view 上，不同版本位置不同 */
interface DeferredLoadable {
  loadIfDeferred?: () => unknown;
}

/** 侧栏只切「当前这本」高亮用的钩子 */
interface CurrentMarkable {
  syncCurrent?: () => void;
}

/** 侧栏按路径定位书 / 文件夹用的钩子 */
interface LibraryRevealable {
  revealInLibrary?: (path: string, folder?: boolean) => void;
}

/** 云端 manifest 只关心版本号，且内容不可信 */
function readVersion(text: string): string | null {
  try {
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== "object") return null;
    const v = (data as { version?: unknown }).version;
    return typeof v === "string" ? v : "";
  } catch {
    return null;
  }
}

export interface OpenOptions {
  /** 需要定位并高亮的关键词（会全文高亮所有命中） */
  query?: string;
  /** 关键词前的上下文，没有行号时用于在多次命中中挑对那一处 */
  context?: string;
  /** 命中处在清洗后正文中的行号，直接定位；-1 表示没给 */
  line?: number;
  /** 直接跳到某个标题 */
  heading?: string;
  /** 跳到某一处标记（`encodeMarkTarget` 压成的字符串，侧栏「标记」页用） */
  mark?: string;
  /** 从阅读历史点开：不改历史顺序与「上次阅读」时间；其它入口都会把这本书顶到最前 */
  fromHistory?: boolean;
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
  /** 正文签名索引：查询时先把候选从几千篇压到几十篇；不可用时自动退回全库扫描 */
  searchIndex: SearchIndex | null = null;
  /** 全库标记索引（侧栏「标记」页）：按需扫描，结果只留在内存里 */
  marksIndex!: MarksIndex;
  /** 渲染结果缓存：Obsidian 渲染好的 HTML 按文件指纹存 IndexedDB，重复打开秒开 */
  renderCache: RenderCache | null = null;
  /** 渲染缓存预热：空闲时把「正在阅读」的下一本提前渲好 */
  private cacheWarmer: CacheWarmer | null = null;
  /** 兼容 v1 的 recent 路径清单；新数据统一放在 history 里 */
  recent: string[] = [];
  /** 按最近阅读时间倒序，最多 40 条；同一条同时保存该书的阅读位置 */
  history: ReadingRecord[] = [];
  /** 最近用过（或正在看）的阅读器标签页；多标签时单击书行切到这里 */
  private lastReaderLeaf: WorkspaceLeaf | null = null;
  private persisted: Persisted = {};
  /** 拆分落盘：历史 / 正在阅读 / 书目索引各自一个 json，data.json 只留设置 */
  private splitStore: SplitDataStore | null = null;
  /** 上次写进 data.json 的设置文本：没变就不重复写 */
  private lastSettingsText = "";
  private saveTimer = 0;
  /** 本次会话里已经提示过的新版本，避免重复检查时刷屏 */
  private _updateNoticeShown = "";

  async onload() {
    initDebug(this);
    dlog(`插件加载 v${this.manifest.version} manifest=${this.manifest.id}`);
    const data = ((await this.loadData()) ?? {}) as Persisted;
    this.persisted = data;
    // 拆分后的数据文件：history.json / reading-now.json / library-index.json。
    // 旧版只有一个 data.json，新文件读不到时下面逐项回退到 data 里的旧字段。
    this.splitStore = fileDataStore(this.app.vault.adapter, this.pluginDir());
    const split = await this.splitStore.load();
    const cachedIndex = split.index ?? data.index;
    if (cachedIndex) this.persisted.index = cachedIndex;
    this.settings = { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) };
    if (!Array.isArray(this.settings.expanded)) this.settings.expanded = [];
    // 老版本把检索范围存成单个字符串，迁移成多选数组
    const legacyScope = (data.settings as { searchScope?: unknown } | undefined)?.searchScope;
    // 老版本没有这两项：补默认值，并把越界的历史本数夹回合理范围
    if (typeof this.settings.railDots !== "boolean") this.settings.railDots = true;
    // 老版本没有全局大纲字号 / 保持打开：补默认值并夹回合理区间
    if (typeof this.settings.outlineFontSize !== "number" || !Number.isFinite(this.settings.outlineFontSize)) {
      this.settings.outlineFontSize = DEFAULT_SETTINGS.outlineFontSize;
    }
    this.settings.outlineFontSize = Math.min(20, Math.max(10, Math.round(this.settings.outlineFontSize)));
    if (typeof this.settings.outlineKeepOpen !== "boolean") {
      this.settings.outlineKeepOpen = DEFAULT_SETTINGS.outlineKeepOpen;
    }
    if (typeof this.settings.outlineFullTitle !== "boolean") {
      this.settings.outlineFullTitle = DEFAULT_SETTINGS.outlineFullTitle;
    }
    if (typeof this.settings.outlineDivider !== "boolean") {
      this.settings.outlineDivider = DEFAULT_SETTINGS.outlineDivider;
    }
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
    // 阅读历史与进度：优先读 history.json；旧版仍在 data.json 的 reading / recent 里
    if (split.history) {
      this.history = split.history;
    } else if (Array.isArray(data.reading)) {
      // v1 只存了路径，没有位置：迁成空进度记录，历史不至于丢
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
    // 新手引导：老用户（留过版本记录 / 索引 / 阅读历史）直接算看过，不拦一道；
    // 真正的新安装才在布局就绪后自动弹一次。拆分后这些痕迹也可能只在独立文件里。
    if (typeof this.settings.onboardingDone !== "boolean") {
      this.settings.onboardingDone = onboardingSeenBefore({
        ...data,
        index: cachedIndex,
        reading: this.history,
        recent: this.recent,
      });
    }
    // 忽略清单必须是数组；老库没有这个字段
    this.settings.ignoreFolders = normalizeIgnore(this.settings.ignoreFolders);
    this.settings.ignoreBooks = normalizeIgnoreBooks(this.settings.ignoreBooks);
    // 「正在阅读」书架：优先读 reading-now.json，保持加入顺序（不排序，用户看着稳定）
    if (split.readingNow) this.settings.readingNow = split.readingNow;
    this.settings.readingNow = normalizeRoots(this.settings.readingNow);
    if (this.settings.coverSize !== "s" && this.settings.coverSize !== "l") this.settings.coverSize = "m";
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
    if (this.library.canUseCache(cachedIndex, this.settings.dataRoots)) {
      this.library.loadFrom(cachedIndex!, this.settings.dataRoots);
      dlog(`用缓存秒开 书目 ${this.library.books.length} 篇`);
    }
    // 把旧版集中在 data.json 里的历史 / 正在阅读 / 索引迁到独立文件，并写一次精简后的设置。
    // 必须赶在 ensureIndex 之前：此刻库里只有完整缓存（或空），不会把扫到一半的结果覆盖进去。
    void this.saveNow();
    this.ensureIndex("onload");
    // IndexedDB 在手机上按 WebView 同源共享；库名 + 配置目录进 DB 名，避免多库互相串索引
    this.searchIndex = new SearchIndex(
      new IdbSearchIndexStore(`${this.app.vault.getName()}|${this.app.vault.configDir}`),
      (b) => this.library.read(b)
    );
    // 渲染缓存：库名 + 配置目录进 DB 名，和搜索索引一样避免多库串数据
    this.renderCache = new IdbRenderCache(
      `living-stone-render|${this.app.vault.getName()}|${this.app.vault.configDir}`
    );
    const renderCache = this.renderCache;
    this.cacheWarmer = this.addChild(new CacheWarmer({
      app: this.app,
      cache: renderCache,
      read: (b) => this.library.read(b),
      activePath: () => this.activeReaderPath(),
    }));
    // 全库标记：不进启动流程，第一次点开侧栏「标记」页才开扫；
    // 扫出来的结果按 mtime / size 落盘到插件目录，下次只读改过的篇
    this.marksIndex = new MarksIndex(
      () => this.library.books,
      (b) => this.library.read(b),
      () => noteKinds(this.settings.noteBold, this.settings.noteStrike),
      fileMarksCache(this.app.vault.adapter, `${this.pluginDir()}/marks-cache.json`)
    );

    // vault 扫完之后才是真数据，多路兜底触发一次校准
    // （「resolved」在部分版本会逐文件触发，所以统一走防抖）
    const bump = this.debounce(() => {
      this.ensureIndex("vault-change");
      this.queueSearchIndex();
    }, 900);
    this.app.workspace.onLayoutReady(() => {
      this.ensureIndex("layout-ready");
      // 正文索引放后台建，不挡界面；等书目稳下来再动手
      window.setTimeout(() => this.queueSearchIndex(), 2500);
      this.dropLegacySearchLeaves();
      // 顺手清掉上次更新可能残留的 .old 备份（新版能正常加载，说明不需要回退了）
      void this.cleanupUpdateBackups();
      // 启动后再走更新流程：先看有没有「刚升级上来」的版本说明，再检查云端有无新版
      void this.onUpdateFlow();
      // 首次安装：等索引与界面都稳下来再弹引导，别和上面的更新说明抢同一个位置
      this.maybeShowOnboarding();
    });
    this.registerEvent(this.app.metadataCache.on("resolved", bump));
    this.registerEvent(this.app.vault.on("create", bump));
    this.registerEvent(this.app.vault.on("delete", bump));
    // 改名：Obsidian 只负责搬链接，我们自己存的路径（阅读进度 / 正在阅读）要跟着搬
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        this.handleRename(oldPath, file.path);
        bump();
      })
    );
    // 正文被外部改过（在普通编辑器里编辑）：标记页只重扫这一篇，
    // 正开着这篇的阅读器也按新正文重画（自己写回时阅读器会按原文比对跳过）
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if ((file as { extension?: string }).extension !== "md") return;
        this.queueMarkRescan(file.path);
        this.queueReaderRefresh(file.path);
      })
    );

    this.registerView(VIEW_TYPE_LIBRARY, (leaf: WorkspaceLeaf) => new LibrarySidebarView(leaf, this));
    this.registerView(VIEW_TYPE_READER, (leaf: WorkspaceLeaf) => new ReaderView(leaf, this));
    // 用户在多个阅读器标签之间切换时记住最近那个：单击书行要换的正是它
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf: WorkspaceLeaf | null) => {
        if (leaf && this.asReader(leaf.view)) this.lastReaderLeaf = leaf;
        // 换了标签页也可能换了书，书库的高亮跟着走
        this.markCurrentBook();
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
    this.addCommand({
      id: "show-onboarding",
      name: "新手引导：书库、检索与阅读",
      callback: () => this.showOnboarding(),
    });

    this.addSettingTab(new LibrarySettingTab(this.app, this));
  }

  onunload() {
    window.clearTimeout(this.indexTimer);
    window.clearTimeout(this.settleTimer);
    window.clearTimeout(this.searchIndexTimer);
    for (const t of this.markRescanTimers.values()) window.clearTimeout(t);
    this.markRescanTimers.clear();
    for (const t of this.readerRefreshTimers.values()) window.clearTimeout(t);
    this.readerRefreshTimers.clear();
    this.marksIndex?.destroy();
    this.cacheWarmer?.cancel();
    this.cacheWarmer = null;
    this.renderCache = null;
    void this.saveNow(false);
  }

  // ------------------------------------------------------------ 新手引导

  /** 本次会话只自动弹一次：重载插件不该反复打扰 */
  private onboardingShown = false;
  /** 引导已经开着：命令面板 / 设置页再点一次不该叠出第二个 */
  private onboardingOpen = false;

  /** 首次安装自动弹；老用户的 onboardingDone 早已是 true，直接跳过 */
  private maybeShowOnboarding() {
    if (this.settings.onboardingDone || this.onboardingShown) return;
    this.onboardingShown = true;
    // 等 vault 扫完、索引建好再弹：引导里「检测到的目录」才是真实数据
    window.setTimeout(() => this.showOnboarding(true), 1200);
  }

  /** 命令面板与设置页的入口；firstRun 只影响开头那句文案 */
  showOnboarding(firstRun = false) {
    if (this.onboardingOpen) return;
    this.onboardingOpen = true;
    new OnboardingModal(this.app, {
      firstRun,
      dirs: () => foldersFromFiles(this.app.vault.getFiles?.() ?? [], true),
      roots: () => this.settings.dataRoots ?? [],
      bookCount: () => this.library.books.length,
      // 引导里点「添加书库」是真的写进设置：首次安装顺手就配好了
      applyRoot: async (path) => {
        const roots = this.settings.dataRoots ?? [];
        const next = normalizeRoots([...roots, path]);
        if (next.length === roots.length) return false;
        await this.setDataRoots(next, [...(this.settings.dataRootNames ?? []), ""]);
        return true;
      },
      onDone: () => {
        this.onboardingOpen = false;
        if (this.settings.onboardingDone) return;
        this.settings.onboardingDone = true;
        void this.saveNow();
      },
      onStart: () => void this.openWorkspace(),
    }).open();
  }

  // ------------------------------------------------------------ 索引

  /** 正文索引的防抖计时器：连续改动只重算一次 */
  private searchIndexTimer = 0;

  /** 书库根目录 / 忽略清单变了，整份索引作废重建 */
  private searchFingerprint(): string {
    return JSON.stringify([
      this.settings.dataRoots,
      this.settings.ignoreFolders,
      this.settings.ignoreBooks,
    ]);
  }

  private queueSearchIndex() {
    if (!this.searchIndex) return;
    window.clearTimeout(this.searchIndexTimer);
    this.searchIndexTimer = window.setTimeout(() => {
      void this.searchIndex?.ensure(this.library.books, this.searchFingerprint());
    }, 1500);
  }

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
      void this.app.workspace.revealLeaf(existing[0]);
      return existing[0];
    }
    const leaf =
      kind === "left" ? this.app.workspace.getLeftLeaf(false) : this.app.workspace.getRightLeaf(false);
    if (!leaf) return null;
    await leaf.setViewState({ type, active: true });
    void this.app.workspace.revealLeaf(leaf);
    return leaf;
  }

  /** 旧版右侧「检索」侧栏已经被左侧书库栏吸收，这里把遗留的叶子收掉 */
  private dropLegacySearchLeaves() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_SEARCH)) {
      if (leaf.view.getViewType() === VIEW_TYPE_SEARCH) {
        try {
          leaf.detach();
        } catch (e) {
          dlog(`收掉旧检索侧栏失败 ${e instanceof Error ? e.message : String(e)}`);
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
   * 不看 instanceof（延迟视图/重复加载会假阴），也不看「有没有 open 方法」
   * —— View 自带 open()，那样谁都像。只认明确的类型标记 + 能力。
   */
  private asReader(view: unknown): ReaderView | null {
    const v = view as ViewProbe | null;
    if (!v || typeof v.getViewType !== "function") return null;
    if (v.getViewType() !== VIEW_TYPE_READER) return null;
    if (v.isLivingStoneReader !== true || typeof v.openBook !== "function") return null;
    return view as ReaderView;
  }

  /** 把 leaf 上的延迟视图催起来（不同版本这个方法挂在 leaf 或 view 上） */
  private async wakeLeaf(leaf: WorkspaceLeaf) {
    const targets: DeferredLoadable[] = [leaf, leaf.view as unknown as DeferredLoadable];
    for (const target of targets) {
      const fn = target.loadIfDeferred;
      if (typeof fn !== "function") continue;
      try {
        await Promise.resolve(fn.call(target));
      } catch {
        /* 不支持就算了，后面还有兜底 */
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
      ? {
          path: book.path,
          query: opts.query ?? "",
          context: opts.context ?? "",
          line: opts.line ?? -1,
          mark: opts.mark ?? "",
          ...(opts.fromHistory ? { fromHistory: true } : {}),
        }
      : undefined;
    dlog(`mountReader 开始 path=${book?.path ?? "(无)"} leaf.view=${leaf.view?.getViewType?.() ?? "?"}`);
    try {
      await leaf.setViewState({ type: VIEW_TYPE_READER, active: true, state });
      const probe = leaf.view as unknown as ViewProbe;
      dlog(
        `setViewState 返回 leaf.view=${probe?.getViewType?.() ?? "?"} contentEl=${describeEl(probe?.contentEl)}`
      );
    } catch (e) {
      // setViewState 失败（视图未注册/时机太早）不能让标签页停在空白，继续走下面的兜底
      dlog(`setViewState 失败 ${e instanceof Error ? e.stack : String(e)}`);
      console.error("[Living Stone] setViewState 失败", e);
    }
    await this.wakeLeaf(leaf);
    void this.app.workspace.revealLeaf(leaf);
    // 新开的书成为「最近使用」的那个：之后单击书行就切回它，不会跳回第一个标签
    this.lastReaderLeaf = leaf;
    this.dumpReaderLeaves("setViewState+reveal 之后");

    if (!book) return leaf;

    // 兜底 1：视图已经就位但 state 没送到（部分版本建视图时不透传 state）
    const view = this.asReader(leaf.view);
    if (view) {
      const cur = (view.getState?.() as { path?: string } | undefined)?.path ?? "";
      dlog(`兜底1 命中 reader 实例 cur=${cur || "(空)"} 目标=${book.path}`);
      // 同一篇也要走一次：mark 是「跳到某处标记」，query 是检索结果换了一处命中，
      // 两者都只定位不重载（openBook 里有同书快速路径）
      if (cur !== book.path || opts.mark || opts.query) await view.openBook(book, opts);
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
      const v = lf.view as unknown as ViewProbe;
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

  /**
   * 文件/文件夹改名后，把指向旧路径的本地记录一起搬到新路径。
   * 阅读进度、正在阅读清单都是我们自己存的路径，Obsidian 不会替我们改；
   * 以前不改的表现是：改完名，历史里那本点了打不开、正在阅读只剩个死路径。
   */
  handleRename(oldPath: string, newPath: string) {
    if (!oldPath || !newPath || oldPath === newPath) return;
    const swap = (p: string) =>
      p === oldPath ? newPath : p.startsWith(oldPath + "/") ? newPath + p.slice(oldPath.length) : p;
    let changed = false;
    const nextHistory = this.history.map((r) => {
      const p = swap(r.path);
      if (p === r.path) return r;
      changed = true;
      return { ...r, path: p };
    });
    if (changed) {
      this.history = nextHistory;
      this.recent = this.history.map((r) => r.path).slice(0, 12);
    }
    const shelf = normalizeRoots(this.settings.readingNow ?? []);
    const nextShelf = normalizeRoots(shelf.map(swap));
    if (nextShelf.length !== shelf.length || nextShelf.some((p, i) => p !== shelf[i])) {
      this.settings.readingNow = nextShelf;
      changed = true;
    }
    if (changed) void this.saveSoon();

    // 阅读器里正开着的那本：路径跟着换，别让下一次刷新去找旧文件
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      const view = this.asReader(leaf.view) as ReaderView & { retargetPath?: (o: string, n: string) => void };
      view?.retargetPath?.(oldPath, newPath);
    }
    this.markCurrentBook();
  }

  /**
   * 切书之后让左侧书库立刻认出「当前这本」。
   * 只改高亮用的 class，不重绘整棵树 —— 重绘会丢滚动位置和展开状态，也会闪一下。
   */
  markCurrentBook() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_LIBRARY)) {
      const probe = leaf.view as unknown as CurrentMarkable;
      if (typeof probe.syncCurrent !== "function") continue;
      try {
        probe.syncCurrent();
      } catch (e) {
        dlog(`同步书库当前书高亮失败 ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  /** 单击书行时该切到哪个标签：优先当前激活的，其次是最近用过的，最后才是第一个 */
  private preferredReaderLeaf(leaves: WorkspaceLeaf[]): WorkspaceLeaf | null {    const active = this.app.workspace.getMostRecentLeaf();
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
    // 用户主动点「全部重建」：正文签名也整份重算，状态条会显示进度
    if (this.searchIndex) await this.searchIndex.clear();
    this.queueSearchIndex();
  }

  /**
   * 阅读器里改了正文（划词加高亮/删除线/加粗）之后调一次：
   * 重扫书目拿到新的 mtime/size，再排队增量重建检索索引。
   * 不动界面、不动阅读历史与「正在阅读」。
   */
  noteBookEdited(path?: string) {
    this.library.build(this.settings.dataRoots);
    this.queueSearchIndex();
    // 侧栏「标记」页跟着变：只重扫这一篇，扫过的其它篇不用管。
    // 不带路径时（批量删除已经自己 set() 过）不再整库重扫——那是几千篇的代价。
    if (path) this.queueMarkRescan(path);
  }

  /** 同一篇连改几次只扫一次：写盘 + 重扫都要等手停下来 */
  private markRescanTimers = new Map<string, number>();

  /** 外部改正文时防抖重画：编辑器连续输入会连发 modify，没必要一句一重画 */
  private readerRefreshTimers = new Map<string, number>();

  private queueReaderRefresh(path: string) {
    if (!path) return;
    const old = this.readerRefreshTimers.get(path);
    if (old) window.clearTimeout(old);
    this.readerRefreshTimers.set(
      path,
      window.setTimeout(() => {
        this.readerRefreshTimers.delete(path);
        this.refreshReaderFor([path]);
      }, 300)
    );
  }

  private queueMarkRescan(path: string) {
    if (!path || !this.marksIndex.started) return;
    const old = this.markRescanTimers.get(path);
    if (old) window.clearTimeout(old);
    this.markRescanTimers.set(
      path,
      window.setTimeout(() => {
        this.markRescanTimers.delete(path);
        void this.marksIndex.rescanPath(path);
      }, 500)
    );
  }

  /** 侧栏删了标记 / 外部改了文件：正开着这篇的阅读器按新正文重画 */
  refreshReaderFor(paths: string[]) {
    if (!paths.length) return;
    const want = new Set(paths);
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      const view = this.asReader(leaf.view);
      const cur = (view?.getState?.() as { path?: string } | undefined)?.path ?? "";
      if (cur && want.has(cur)) void view?.reloadFromDisk?.();
    }
  }

  /** 「增量更新」：只重读 mtime/size 变过的书，不动已经建好的签名 */
  async updateIndex() {
    this.library.setIgnore(this.settings.ignoreFolders);
    this.library.setIgnoreBooks(this.settings.ignoreBooks);
    this.library.build(this.settings.dataRoots);
    await this.saveNow();
    if (this.searchIndex) {
      await this.searchIndex.ensure(this.library.books, this.searchFingerprint());
    }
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

  // ------------------------------------------------------------ 正在阅读

  /** 加入 / 移出「正在阅读」，已有就当切换；返回切换后的状态 */
  async toggleReadingNow(path: string): Promise<boolean> {
    if (!path) return false;
    const list = normalizeRoots(this.settings.readingNow);
    const has = list.includes(path);
    this.settings.readingNow = has ? list.filter((p) => p !== path) : [...list, path];
    await this.saveNow();
    this.refreshViews();
    new Notice(has ? "已移出「正在阅读」" : "已加入「正在阅读」");
    return !has;
  }

  /**
   * 把书（或「整夹算一本」的文件夹）加入「正在阅读」。
   * 加入文件夹时先把这个文件夹底下零散加入的 md 收掉，书架上只留文件夹这一本，
   * 否则用户会看到「一整本 + 十几章」挤在一起。
   */
  async addReadingNow(paths: string[]) {
    const list = normalizeRoots(this.settings.readingNow);
    const incoming = normalizeRoots(paths);
    // md 文件当作普通书；文件夹路径（没有 .md 后缀）当作一本整书
    const folders = incoming.filter((p) => !p.toLowerCase().endsWith(".md"));
    const kept = folders.length
      ? list.filter((p) => !folders.some((f) => p === f || p.startsWith(f + "/")))
      : list;
    const add = incoming.filter((p) => !kept.includes(p));
    if (!add.length && kept.length === list.length) {
      new Notice("这些书已经在「正在阅读」里了");
      return;
    }
    this.settings.readingNow = [...kept, ...add];
    await this.saveNow();
    this.refreshViews();
    new Notice(`已把 ${add.length} 本加入「正在阅读」`);
  }

  /** 在书库里显示当前打开的书（供阅读器工具栏调用） */
  revealCurrentInLibrary() {
    const path = this.activeReaderPath();
    if (!path) {
      new Notice("当前没有打开的书");
      return;
    }
    void this.revealInLibrary(path);
  }

  /** 让左侧书库跳到指定书 / 文件夹并闪一下；文件夹路径请传 folder=true */
  async revealInLibrary(path: string, folder = false) {
    if (!path) return;
    const leaf = await this.ensureSidebar("left", VIEW_TYPE_LIBRARY);
    if (!leaf) return;
    await this.wakeLeaf(leaf);
    const probe = leaf.view as unknown as LibraryRevealable;
    if (typeof probe.revealInLibrary !== "function") return;
    try {
      probe.revealInLibrary(path, folder);
    } catch (e) {
      dlog(`书库定位失败 ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** 书架封面尺寸：只有小 / 中 / 大三档 */
  async setCoverSize(size: CoverSize) {
    this.settings.coverSize = size === "s" || size === "l" ? size : "m";
    await this.saveNow();
    this.refreshViews();
  }

  /**
   * 分享书：单本直接发 md；多本（整个分类）先打包成 zip 再发。
   * 移动端走系统分享面板（微信、文件、隔空投送都在里面）；
   * 桌面端把文件放进系统临时目录并复制文件本身，可直接粘到微信/资源管理器。
   */
  async shareBooks(books: BookMeta[], label: string) {
    const list = (books ?? []).filter((b) => !!b?.path);
    if (!list.length) {
      new Notice("这里没有可分享的 Markdown 文档。");
      return;
    }
    const used = new Set<string>();
    const files: ShareFile[] = [];
    for (const book of list) {
      let text = "";
      try {
        text = await this.library.read(book);
      } catch (e) {
        dlog(`分享时读不到 ${book.path}：${e instanceof Error ? e.message : String(e)}`);
        continue;
      }
      const base = safeName(book.title);
      let name = `${base}.md`;
      let n = 2;
      while (used.has(name)) name = `${base}-${n++}.md`;
      used.add(name);
      files.push({ name, data: text, mime: "text/markdown" });
    }
    if (!files.length) {
      new Notice("读取文档失败，没法分享。");
      return;
    }
    if (files.length === 1) {
      await deliverFiles(files, label || files[0].name, {
        saveToVault: (f) => this.saveShareFile(f),
      });
      return;
    }
    await deliverFiles([packZip(files, `${safeName(label, "书报打包")}.zip`)], label, {
      saveToVault: (f) => this.saveShareFile(f),
    });
  }

  /**
   * 手机端拿不到系统分享面板时的兜底：把打包好的文件写进库里的「Living Stone 分享」，
   * 用户可以去系统的「文件」App 里找到再分享。返回库内路径，失败返回 null。
   */
  private async saveShareFile(file: ShareFile): Promise<string | null> {
    const dir = "Living Stone 分享";
    const ext = /\.[a-z0-9]+$/i.exec(file.name)?.[0] ?? "";
    const base = ext ? file.name.slice(0, -ext.length) : file.name;
    const now = new Date();
    const p2 = (n: number) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}`;
    const path = `${dir}/${base}-${stamp}${ext || ".zip"}`;
    try {
      if (!(await this.app.vault.adapter.exists(dir))) await this.app.vault.createFolder(dir);
    } catch {
      /* 目录已存在就不管，写文件时再判断 */
    }
    const bytes = typeof file.data === "string" ? textBytes(file.data) : file.data;
    const buf = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer;
    try {
      await this.app.vault.adapter.writeBinary(path, buf);
      return path;
    } catch (e) {
      dlog(`写入分享文件失败：${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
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
      const parsed = readVersion(res.text);
      if (parsed === null) {
        if (manual) new Notice("检查更新失败：云端版本信息格式异常。");
        return;
      }
      const current = this.manifest.version;
      const latest = parsed;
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
            onUpdate: () => void this.performUpdate(latest),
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
    const wrap = createDiv({ cls: "ls-upd-notice" });
    const title = wrap.createDiv({ cls: "ls-upd-notice-title", text: "📢 Living Stone 有新版本可更新" });
    const desc = wrap.createDiv({
      cls: "ls-upd-notice-desc",
      text: `最新版本 v${latest}（当前 v${this.manifest.version}）`,
    });
    const bar = wrap.createDiv({ cls: "ls-upd-notice-bar" });

    const updateBtn = bar.createEl("button", { cls: "mod-cta", text: "立即更新" });
    const detailBtn = bar.createEl("button", { text: "查看详情" });
    const muteBtn = bar.createEl("button", { text: "不再提醒" });
    // Notice 只接受字符串或 DocumentFragment，元素要先装进片段
    const frag = createFragment();
    frag.appendChild(wrap);
    notice.setMessage(frag);

    const openDetail = async () => {
      const note = await this.getChangelogFor(latest);
      new UpdateModal(this.app, this, latest, note, {
        title: `📢 Living Stone 有可用更新 v${latest}`,
        downloadVersion: latest,
        onUpdate: () => void this.performUpdate(latest),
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

  /** 插件自身所在目录：manifest 里由 Obsidian 注入；兜底才按 vault 的实际配置目录拼 */
  private pluginDir(): string {
    const injected = (this.manifest as unknown as { dir?: string }).dir;
    if (injected) return injected;
    return `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
  }

  /** 下载并覆盖插件本体。备份只在替换过程中临时存在，成功后立即清除。 */
  async performUpdate(target: string) {
    const tip = new Notice("正在下载更新…", 0);
    const dir = this.pluginDir();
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
      const remoteVer = readVersion(decode(got["manifest.json"]));
      if (remoteVer === null) throw new Error("下载的 manifest.json 无法解析");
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
      if (readVersion(written) !== target) throw new Error("写入校验失败");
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
    const dir = this.pluginDir();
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

  private async saveNow(queueIndex = true) {
    window.clearTimeout(this.saveTimer);
    if (queueIndex) this.queueSearchIndex();
    // data.json 只写设置（正在阅读单独进 reading-now.json）；设置没变不重写
    const settings = settingsForDisk(this.settings);
    const settingsText = JSON.stringify(settings);
    if (settingsText !== this.lastSettingsText) {
      try {
        await this.saveData({ settings });
        this.lastSettingsText = settingsText;
      } catch (e) {
        console.warn("[Living Stone] 写入 data.json 失败", e);
      }
    }
    const record = this.library.toRecord();
    this.persisted.index = record;
    const store = this.splitStore;
    if (!store) return;
    // 各自比较内容，只有变过的那份才真写盘
    await Promise.all([
      store.writeHistory(this.history),
      store.writeReadingNow(normalizeRoots(this.settings.readingNow)),
      store.writeIndex(record),
    ]);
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

  /**
   * 更新阅读进度；同一本书只留一条。
   * 默认置顶（第一次打开新书）；keepOrder 用于滚动时保存位置 —— 从历史点开旧书、
   * 恢复滚动位置、切走时补存进度都不改列表顺序，也不改「上次阅读」时间。
   */
  rememberReading(
    path: string,
    patch: Partial<ReadingRecord>,
    opts: { keepOrder?: boolean } = {}
  ) {
    const idx = this.history.findIndex((r) => r.path === path);
    const old = idx >= 0 ? this.history[idx] : undefined;
    const next: ReadingRecord = {
      path,
      at: opts.keepOrder && old ? old.at : patch.at ?? old?.at ?? Date.now(),
      scroll: patch.scroll ?? old?.scroll ?? 0,
      maxScroll: patch.maxScroll ?? old?.maxScroll ?? 0,
      headingDy: patch.headingDy ?? old?.headingDy ?? 0,
      heading: patch.heading ?? old?.heading ?? "",
    };
    if (opts.keepOrder && idx >= 0) {
      this.history[idx] = next;
    } else {
      this.history = [next, ...this.history.filter((r) => r.path !== path)].slice(
        0,
        Math.min(200, Math.max(5, this.settings.historyLimit ?? DEFAULT_SETTINGS.historyLimit))
      );
    }
    this.recent = this.history.map((r) => r.path).slice(0, 12);
    void this.saveSoon();
  }

  /**
   * 打开一本书时记一笔：默认把这本书顶到历史第一条并更新「上次阅读」时间，
   * 即使列表里已经有它 —— 从书库 / 检索 / 正在阅读等入口点开都算一次新的阅读。
   * keepOrder 只给「从阅读历史点开」用：保持原来的顺序与时间，
   * 否则列表会在眼皮底下重排，也看不出「上次读到哪」。
   * 滚动时 flushProgress 只更新位置，同样不改顺序。
   */
  rememberRecent(path: string, opts: { keepOrder?: boolean } = {}) {
    if (opts.keepOrder && this.history.some((r) => r.path === path)) return;
    this.rememberReading(path, { at: Date.now() });
  }

  /**
   * 一本书打开后，趁空闲把「正在阅读」里的下一本提前渲好。
   * 由阅读器在渲染完成后调用；预热全程可取消，不抢前台。
   */
  warmNearby(currentPath: string) {
    if (!this.cacheWarmer || !this.renderCache) return;
    this.cacheWarmer.cancel();
    const reading = normalizeRoots(this.settings.readingNow)
      .map((p) => this.library.byPath.get(p))
      .filter((b): b is BookMeta => !!b && b.path !== currentPath);
    // 正在阅读没有下一本时，退而预热最近读过的几本
    const candidates = reading.length
      ? reading
      : this.history
          .map((r) => this.library.byPath.get(r.path))
          .filter((b): b is BookMeta => !!b && b.path !== currentPath);
    if (candidates.length) this.cacheWarmer.enqueue(candidates);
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

  /** 全局大纲字号：面板内设置按钮增减，字号同时作用于大纲条目与横条卡片 */
  bumpOutlineFontSize(delta: number) {
    const next = Math.min(20, Math.max(10, (this.settings.outlineFontSize ?? 12) + delta));
    if (next === this.settings.outlineFontSize) return;
    this.settings.outlineFontSize = next;
    void this.saveSoon();
    this.notifyOutlineFont();
  }

  /** 点全局大纲标题跳转后是否保持面板打开 */
  toggleOutlineKeepOpen() {
    this.settings.outlineKeepOpen = !this.settings.outlineKeepOpen;
    void this.saveSoon();
  }

  /** 全局大纲过长标题是否换行显示全文（关则单行省略） */
  toggleOutlineFullTitle() {
    this.settings.outlineFullTitle = !this.settings.outlineFullTitle;
    void this.saveSoon();
    this.notifyOutlineFullTitle();
  }

  /** 全局大纲标题间是否显示分割线 */
  toggleOutlineDivider() {
    this.settings.outlineDivider = !this.settings.outlineDivider;
    void this.saveSoon();
    this.notifyOutlineDivider();
  }

  private notifyOutlineFullTitle() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      this.asReader(leaf.view)?.applyOutlineFullTitle();
    }
  }

  private notifyOutlineDivider() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      this.asReader(leaf.view)?.applyOutlineDivider();
    }
  }

  private notifyOutlineFont() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      this.asReader(leaf.view)?.applyOutlineFont();
    }
  }

  clearHistory() {
    this.history = [];
    this.recent = [];
    void this.saveSoon();
  }

  /** 从历史里拿掉一本：只删这条记录，书本身不动，下次打开还会重新记一笔 */
  forgetHistory(path: string) {
    const next = this.history.filter((r) => r.path !== path);
    if (next.length === this.history.length) return;
    this.history = next;
    this.recent = this.history.map((r) => r.path).slice(0, 12);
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
        const v = leaf.view as unknown as ViewProbe;
        if (typeof v?.refresh === "function") {
          try {
            v.refresh();
          } catch (e) {
            dlog(`refresh ${type} 失败 ${e instanceof Error ? e.message : String(e)}`);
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
