import { ItemView, WorkspaceLeaf, MarkdownRenderer, ViewStateResult, TFile, Notice, Platform } from "obsidian";
import type { HoverPopover } from "obsidian";
import { setPluginIcon } from "../icons";
import { naturalCompare } from "../library";
import { BookMeta, DEFAULT_SETTINGS, TYPO_DEFAULTS, TocEntry, TypographyField } from "../types";
import { prepare, Prepared, VERSE_RE } from "../markdown";
import { getPrepared, putPrepared } from "../prepared-cache";
import { fingerprintOf } from "../render-cache";
import { canRenderPlain, renderPlain } from "../plain-render";
import { applyBibleRefs, cacheableHtml, focusBibleRefs } from "../bible-refs";
import {
  FORMAT_LABEL,
  decodeMarkTarget,
  noteKinds,
  removeFormatAt,
  wrapSelection,
  type FormatKind,
  type MarkTarget,
  type WrapAnchor,
} from "../annotate";
import { dlog, describeEl } from "../debug";
import { parseTerms } from "../search";
import { attachClearButton } from "../ui";
import { showPopup, PopupItem } from "../menu";
import type LivingStonePlugin from "../main";
import type { OpenOptions } from "../main";

export const VIEW_TYPE_READER = "living-stone-reader";

/** 单篇内最多高亮多少处：普通文档 500，大文档放宽，避免「搜到的词只标一半」 */
const MAX_MARKS = 500;
const MAX_MARKS_LARGE = 5000;
/** 超过这个规模的正文走轻量渲染：Obsidian 原生解析几 MB 要几秒 */
// 低于这个字数的纯文本书也走轻量渲染。原先 30 万太高：866KB 的马可福音
// 清洗后只有 29.8 万字，刚好掉进原生整篇解析，打开时直接卡死。
const LARGE_DOC_CHARS = 100_000;

/** 和 annotate.ts 的 normalize 同口径：空白折成单空格并去掉首尾 */
function normSelected(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function textOccurrences(haystack: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
    out.push(at);
  }
  return out;
}

/** 工具条与选区之间留的缝，免得盖住刚选中的字 */
const SEL_BAR_GAP = 10;
/** 选区停止变化多久才浮出工具条：拖选过程中不定位，避免弹窗上下闪 */
const SEL_BAR_SETTLE_MS = 220;

/** 滑轨感应半径：gogoga outline 只在焦点附近约 60px 内明显渐变，外面全是等长短线 */
const RAIL_FOCUS_RADIUS = 60;
/** 高斯衰减宽度：σ≈22.5 时长随距离曲线与 gogoga 一致（d=12→43px、d=24→33px、d=36→22px） */
const RAIL_FOCUS_SIGMA = 22.5;
/** 横线平时 12px 一小截，被指针贴近时最长拉到 46px（照 gogoga outline） */
const RAIL_LINE_BASE = 12;
const RAIL_LINE_MAX = 46;
/** 横线粗细随距离渐变：平时 2px，最近时 3px */
const RAIL_LINE_H_BASE = 2;
const RAIL_LINE_H_MAX = 3;
/** 纲目预览最多取标题后这么多字，避免底板盖住半屏正文 */
const RAIL_EXCERPT_CHARS = 140;
/** 横条区长按多久弹出全局大纲（鼠标 / 触屏同一门槛） */
const OUTLINE_LONG_PRESS_MS = 450;
/** 长按期间指针移动超过这个距离就算「滑动」，不弹全局大纲 */
const OUTLINE_MOVE_TOL = 8;
/** 大纲点标题后的平滑滚动停多久算「跳转结束」：之后的滚动事件才视为用户手动滚的 */
const TOC_JUMP_SETTLE_MS = 240;

/** 阅读区里可直接显示的图片扩展名 */
const IMAGE_EMBED_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif", "svg", "bmp", "avif"]);
/** 阅读区里可直接播放的嵌入媒体扩展名 */
const AUDIO_EMBED_EXTS = new Set([
  "mp3", "m4a", "wav", "ogg", "oga", "flac", "aac", "opus", "weba",
]);
const VIDEO_EMBED_EXTS = new Set([
  "mp4", "m4v", "webm", "ogv", "mov", "mkv",
]);
/**
 * 已经带协议、不需要再解析成 vault 资源地址的 URL。
 * 不能只列桌面端的 app: / http(s)：移动端（iOS Capacitor、Android WebView）的资源地址
 * 可能是 capacitor://、content://、ionic:// 等任意 scheme，一律按原地址放行，
 * 否则会被当成相对路径二次拼接成坏链接，图片 / 音视频在手机上就不显示。
 */
const MEDIA_SCHEME_RE = /^(?:[a-z][a-z0-9+.-]*:\/\/|(?:data|blob|file):)/i;
/** 交给系统浏览器打开的外链协议 */
const EXTERNAL_LINK_RE = /^(?:https?:|mailto:|obsidian:)/i;

/** 目录面板里的第一篇文档标记（高亮 / 加粗 / 删除线 / 下划线） */
interface DocNote {
  kind: FormatKind;
  text: string;
  el: HTMLElement;
  /** 在正文里的相对高度：同一段文字出现多次时用来定位到最近的一处 */
  ratio: number;
}

/** 视图 state 是外部给的对象，只挑出我们认识的几个字段 */
function readViewState(raw: unknown): {
  path?: string;
  query?: string;
  context?: string;
  mark?: string;
  line?: number;
  fromHistory?: boolean;
} {
  if (!raw || typeof raw !== "object") return {};
  const s = raw as {
    path?: unknown;
    query?: unknown;
    context?: unknown;
    mark?: unknown;
    line?: unknown;
    fromHistory?: unknown;
  };
  return {
    path: typeof s.path === "string" ? s.path : undefined,
    query: typeof s.query === "string" ? s.query : undefined,
    context: typeof s.context === "string" ? s.context : undefined,
    mark: typeof s.mark === "string" ? s.mark : undefined,
    line: typeof s.line === "number" && Number.isFinite(s.line) ? s.line : undefined,
    fromHistory: s.fromHistory === true,
  };
}

/** 排查期开关：在视图右下角留一个角标，用于确认「视图是否真的挂到了标签页上」 */
/** 排查用角标；正式使用关掉，需要时改成 true（版本号自动取 manifest） */
const DEBUG_BADGE = false;

export class ReaderView extends ItemView {
  plugin: LivingStonePlugin;

  /** 供外部识别自己（不能用 instanceof / 方法存在性判断，见 main.ts 的说明） */
  readonly isLivingStoneReader = true;

  /** Obsidian 页面预览（hover-link）挂浮层用的宿主字段，不初始化核心插件就无处挂载 */
  hoverPopover: HoverPopover | null = null;

  private currentBook: BookMeta | null = null;
  private prepared: Prepared | null = null;
  private loading = false;
  private loadToken = 0;
  /** 正文足够大且无行内语法：走轻量渲染，跳过 Obsidian 的整篇 Markdown 解析 */
  private largeDoc = false;
  /** 当前书的文件指纹，用于查渲染缓存；文件改了自然变 */
  private renderFingerprint = "";
  /** 当前正文对应的原文：外部改动后按它判断要不要重画，自己写回时不重复刷 */
  private renderedRaw = "";

  private tocVisible: boolean;
  private activeTocId = "";
  /** 目录面板当前显示哪一页：标题纲目 / 本篇标记管理 */
  private tocTab: "toc" | "notes" = "toc";
  /** 本篇正文里现有的标记（每次重画目录时重新收集） */
  private noteItems: DocNote[] = [];
  /** 标记页里勾选中的下标 */
  private notePicked = new Set<number>();
  private noteBoxes: HTMLInputElement[] = [];
  private noteFootEl: HTMLElement | null = null;
  private scrollMemo = new Map<string, number>();
  /** 有检索/跳标题目标时不还原上次位置，否则两处跳转会互相打架 */
  private skipRestore = false;
  private lastProgressAt = 0;
  private railDims = "";
  /** 移动端悬浮导航栏遮住视图底部的高度，写成 CSS 变量给状态栏让位 */
  private onViewportResize = () => this.syncMobileBottomInset();

  /** 标题栏书名与同文件夹上一本 / 下一本按钮 */
  private crumbTextEl: HTMLElement | null = null;
  private crumbPrevBtn: HTMLElement | null = null;
  private crumbNextBtn: HTMLElement | null = null;

  private readerEl: HTMLElement | null = null;
  private bodyEl: HTMLElement | null = null;
  private tocEl: HTMLElement | null = null;
  private railEl: HTMLElement | null = null;
  /** 指针沿滑轨扫过时「路过」的那个圆点：显示它的纲目，离开就收 */
  private railNear: HTMLElement | null = null;
  /** 当前卡片借用了哪个圆点的标签位置（拖动滑块时卡片跟着滑块走，内容按当前章节显示） */
  private railCardDot: HTMLElement | null = null;
  private railCardId = "";
  /** 圆点在滑轨内的百分比位置，布局时算一次，扫动时按当前滑轨高度换算 */
  private railDotPositions: { dot: HTMLElement; pct: number; offset: number }[] = [];
  /** 当前焦点是不是按正文滚动位置（按住/拖动滑块）算出来的：卡片显示当前所处章节 */
  private railFocusByScroll = false;
  /** 指针最近一次落在滑轨上的纵坐标；切书 / 重排后据此重画邻近长度 */
  private railFocusY: number | null = null;
  /** 当前焦点横线的命中长度：跟着线长伸缩，线够不到正文右缘时至少伸到正文右缘 */
  private railFocusWidth = RAIL_LINE_BASE;
  /** 上次写进 --rail-avail-w 的值：值没变就不写，避免每次 mousemove 让整排圆点重算样式 */
  private railAvailW = "";
  /** 此刻被拉长（is-prox）的圆点：指针离开后只复位这几个，不再整排重写 123 个点 */
  private railProx = new Set<HTMLElement>();
  /** 指针/手指此刻是否停在滑轨带里：滚动时用它决定跟滑块还是跟指针 */
  private railPointerActive = false;
  /** 指针/手指最后一次的视口坐标：滚动时判断它是否正压在横线上，优先保留它那张卡片 */
  private railPointerX = -1;
  private railPointerY = -1;
  /** 一次触屏手势是否已被滑轨接管：接管后整段都吃掉，不冒泡给 Obsidian 手势（命令面板） */
  private railTouchActive = false;
  /** 触屏抬手后短暂屏蔽 click：跳转已在 touchend 里按抬手位置做完，别再补发一次 */
  private railTouchClickGuardUntil = 0;
  /** 滑块滚动后延迟收起预览，免得滚一下就消失 */
  private railScrollFocusTimer = 0;
  /** 滑块自己路过时只拉长横线、不弹卡片；按住拖动时才弹 */
  private railNoCard = false;
  /** 鼠标 / 手指正按着右侧滑动条滑块：卡片按滑块当前位置显示 */
  private railThumbActive = false;
  /** 本次触屏手势按在滑动条滑块上（不是横条）：不当横条手势接管，抬手也不跳标题 */
  private railTouchThumb = false;
  /** window 松开 / 失焦监听只挂一次，保证滑出窗口也能收起滑块卡片 */
  private railThumbReleaseBound = false;
  // ------------------------------------------------------------ 全局大纲面板
  /** 长按横条区弹出的全局大纲浮层（挂 body，不被阅读区 overflow 裁） */
  private outlinePanel: HTMLElement | null = null;
  /** 面板的关闭监听：点外面 / Esc，延后一拍挂，避免打开时那一下就关掉 */
  private outlineGuards: { out: (ev: Event) => void; key: (ev: KeyboardEvent) => void } | null = null;
  /** 面板内的搜索词（只按标题筛，纲目文字不换行时也好看） */
  private outlineQuery = "";
  /** 面板当前高亮的条目：指针/手指沿横条滑动时跟着那条横条，没有焦点时跟当前章节 */
  private outlineCursorId = "";
  /**
   * 从全局大纲点了某条标题后锁住高亮：平滑滚动途中以及停稳后，都别让滚动判定
   * （标题顶边进入视口 80px 就算当前章节）把高亮抢到紧邻的下级标题上。
   * 直到用户下一次手动滚动，或者把指针/手指滑到横条上才解除。
   */
  private tocJumpPinId = "";
  /** 点大纲标题后的平滑滚动还在进行（滚动事件还在来） */
  private tocJumpScrolling = false;
  /** 滚动停稳的计时器：到点后下一次滚动就算手动滚动 */
  private tocJumpTimer = 0;
  /** 展开状态：折叠的标题 id（有下级才显示折叠箭头） */
  private outlineCollapsed = new Set<string>();
  /** 长按计时与起点：按下横条区开始，移动超出容差或抬手就取消 */
  private outlineHoldTimer = 0;
  private outlineHoldStart: { x: number; y: number } | null = null;
  /** 刚刚长按打开过面板：这段时间内的 click / touchend 不能再跳标题 */
  private outlineHoldGuardUntil = 0;
  /** 底部状态栏：总字数 + 全文进度 + 当前章节进度 */
  private statusEl: HTMLElement | null = null;
  private statusCharsEl: HTMLElement | null = null;
  private statusPctEl: HTMLElement | null = null;
  private statusChapterEl: HTMLElement | null = null;

  // 本文检索
  private inQuery = "";
  private marks: HTMLElement[] = [];
  private markIndex = -1;
  private jumpQuery = "";
  private jumpContext = "";
  /** 从侧栏「标记」页点过来时要落到的那一处标记 */
  private jumpMark: MarkTarget | null = null;
  /** 检索命中在清洗后正文中的行号：-1 表示没有，退回关键词匹配 */
  private jumpLine = -1;

  // 划词工具条（复制 / 高亮 / 删除线 / 下划线 / 加粗）
  private selBarEl: HTMLElement | null = null;
  private selTimer = 0;
  private selBound = false;
  /** 选区停稳时的快照：工具条按钮用它取文字，位置只在首次浮出时算一次 */
  private selSnapshot: { range: Range; text: string } | null = null;
  /** 点到已有格式时弹出的格式小条（与划词工具条分开，两者不会同时出现） */
  private fmtBarEl: HTMLElement | null = null;
  private fmtHit: { text: string; anchor: WrapAnchor; kinds: Set<FormatKind> } | null = null;
  /** 改完正文要恢复的滚动位置：重渲染会换掉整个正文，位置得自己放回去 */
  private pendingScrollTop: number | null = null;

  // 注意：不能靠 onOpen 的 Promise 来等视图就绪。Obsidian 可能把新标签页的视图
  // 延迟加载（deferred view），onOpen 迟迟不触发，await 在这里就会变成永远挂起，
  // 表现就是「点开一篇，标签页一片空白」。contentEl 在构造时就已存在，直接渲染即可。
  private pendingState: {
    path?: string;
    query?: string;
    context?: string;
    mark?: string;
    line?: number;
  } | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: LivingStonePlugin) {
    super(leaf);
    this.plugin = plugin;
    this.tocVisible = plugin.settings?.tocVisible ?? true;
    // 视图实例一建出来就画骨架：不依赖 onLoad / onOpen 的时机，
    // 只要 Obsidian 真的用了这个实例，屏幕上就一定有东西。
    try {
      this.contentEl.addClass("lsr");
      this.render();
      window.addEventListener("resize", this.onViewportResize);
      dlog(`ReaderView 构造并渲染 ${describeEl(this.contentEl)}`);
    } catch (e) {
      dlog(`ReaderView 构造期渲染失败 ${e instanceof Error ? e.stack : String(e)}`);
    }
  }

  getViewType(): string {
    return VIEW_TYPE_READER;
  }

  getDisplayText(): string {
    return this.currentBook ? this.currentBook.title : "阅读";
  }

  getIcon(): string {
    return "book-open";
  }

  /** 注意是小写 onload：Obsidian 的 Component.load() 调的是 this.onload()，签名要求同步返回 */
  onload(): void {
    dlog(`onload ${describeEl(this.contentEl)}`);
    this.contentEl.addClass("lsr");
    if (!this.contentEl.querySelector(".lsr-main")) this.render();
    window.requestAnimationFrame(() => this.syncMobileBottomInset());
  }

  async onOpen() {
    dlog(`onOpen ${describeEl(this.contentEl)} 已渲染=${!!this.contentEl.querySelector(".lsr-main")}`);
    this.contentEl.addClass("lsr");
    // 划词工具条：监听整份文档的选区变化，只对落在正文里的选区响应
    if (!this.selBound) {
      this.selBound = true;
      this.registerDomEvent(activeDocument, "selectionchange", () => this.scheduleSelectionBar());
      // 点到别处就把「取消…」小条收掉（捕获阶段，放进正文子面板里的点击也算）
      this.registerDomEvent(
        activeDocument,
        "pointerdown",
        (evt: PointerEvent) => {
          const node = evt.target as Node | null;
          if (this.fmtBarEl && node && !this.fmtBarEl.contains(node)) this.hideFmtBar();
        },
        true
      );
    }
    // open() 可能已经先渲染过（视图晚于取数就绪），此时不要重刷一遍
    if (!this.contentEl.querySelector(".lsr-main")) this.render();
    window.requestAnimationFrame(() => this.syncMobileBottomInset());
    const s = this.pendingState;
    this.pendingState = null;
    if (s?.path) {
      void this.applyState(s);
      return;
    }
    // 兜底：state 是在 setViewState 时给的，但视图延迟加载导致 setState 没跑
    const st = readViewState(this.leaf?.getViewState?.()?.state);
    if (st.path && st.path !== this.currentBook?.path) void this.applyState(st);
  }

  async onClose() {
    this.flushProgress();
    this.readerEl?.removeEventListener("scroll", this.onScroll);
    window.removeEventListener("resize", this.onViewportResize);
    window.clearTimeout(this.selTimer);
    this.selTimer = 0;
    window.clearTimeout(this.bibleFocusTimer);
    this.bibleFocusTimer = 0;
    window.clearTimeout(this.railScrollFocusTimer);
    this.railScrollFocusTimer = 0;
    window.removeEventListener("mouseup", this.releaseRailThumb);
    window.removeEventListener("blur", this.releaseRailThumb);
    this.railThumbReleaseBound = false;
    this.closeGlobalOutline();
    this.hideSelBar(true);
    this.hideFmtBar(true);
    this.contentEl.empty();
  }

  /**
   * Obsidian 手机端的悬浮导航栏浮在视图底边上，状态栏会被它盖住。
   * 量出实际重叠高度写进 --lsr-bottom-inset，由 CSS 给视图底部留白；
   * 导航栏隐藏或桌面端不存在时归零，不浪费正文空间。
   */
  private syncMobileBottomInset() {
    const root = this.contentEl;
    if (!root?.isConnected) return;
    const navbar = activeDocument.querySelector<HTMLElement>(".mobile-navbar");
    if (!navbar) {
      root.style.removeProperty("--lsr-bottom-inset");
      return;
    }
    const navStyle = window.getComputedStyle(navbar);
    if (navStyle.display === "none" || navStyle.visibility === "hidden") {
      root.style.removeProperty("--lsr-bottom-inset");
      return;
    }
    const viewRect = root.getBoundingClientRect();
    const navRect = navbar.getBoundingClientRect();
    if (!viewRect.height || !navRect.height) return;
    const overlap = Math.max(0, viewRect.bottom - navRect.top);
    const inset = overlap > 0 ? Math.min(overlap + 2, 140) : 0;
    root.style.setProperty("--lsr-bottom-inset", `${Math.round(inset)}px`);
  }

  // ---------------------------------------------------------------- 状态

  getState() {
    return { path: this.currentBook?.path ?? "" };
  }

  /**
   * 文档或它的上级文件夹被改名后，把正在读的这本换到新路径。
   * 正文已经渲染好了，不重新加载；只改路径、标题与滚动位置的 key，
   * 否则下一次刷新 / 存进度还会去找那个已经不存在的旧文件。
   */
  retargetPath(oldPath: string, newPath: string) {
    const book = this.currentBook;
    if (!book) return;
    const p = book.path;
    const next = p === oldPath ? newPath : p.startsWith(oldPath + "/") ? newPath + p.slice(oldPath.length) : "";
    if (!next) return;
    const memo = this.scrollMemo.get(p);
    if (memo !== undefined) {
      this.scrollMemo.set(next, memo);
      this.scrollMemo.delete(p);
    }
    // 索引还没重建时拿不到新 meta，先用文件名顶一下（书目标题就是文件名）
    const fresh = this.plugin.library.byPath.get(next);
    this.currentBook =
      fresh ?? { ...book, path: next, title: next.split("/").pop()?.replace(/\.md$/i, "") ?? book.title };
    const title = this.currentBook.title;
    this.contentEl.querySelector(".lsr-title")?.setText(title);
    const crumb = this.contentEl.querySelector(".lsr-crumb");
    if (crumb) crumb.setAttr("title", next);
    if (this.crumbTextEl) this.crumbTextEl.setText(title);
    this.refreshSiblingNav();
  }

  async setState(state: unknown, result: unknown) {
    const s = readViewState(state);
    if (s.path) {
      // 视图还没 onOpen 也照样能渲染，所以这里不再等待任何信号
      const book = this.resolveBook(s.path);
      if (book)
        await this.openBook(book, {
          query: s.query,
          context: s.context,
          mark: s.mark,
          line: s.line,
          fromHistory: s.fromHistory,
        });
      else {
        // 索引还没建好（插件刚启动）时先记下来，onOpen / 索引就绪后再补
        this.pendingState = s;
        window.setTimeout(() => {
          if (this.currentBook || this.pendingState !== s) return;
          void this.applyState(s);
        }, 300);
      }
    }
    await super.setState(state, result as ViewStateResult);
  }

  /** 按路径取书；索引为空时顺手重建一次（重启后索引尚未就绪的兜底） */
  private resolveBook(path: string): BookMeta | null {
    const hit = this.plugin.library.byPath.get(path);
    if (hit) return hit;
    if (this.plugin.library.books.length === 0) {
      this.plugin.library.build(this.plugin.settings.dataRoots);
      return this.plugin.library.byPath.get(path) ?? null;
    }
    return null;
  }

  private async applyState(s: {
    path?: string;
    query?: string;
    context?: string;
    mark?: string;
    line?: number;
    fromHistory?: boolean;
  }) {
    if (!s.path) return;
    const book = this.resolveBook(s.path);
    if (!book) return;
    await this.openBook(book, {
      query: s.query,
      context: s.context,
      mark: s.mark,
      line: s.line,
      fromHistory: s.fromHistory,
    });
  }

  // ---------------------------------------------------------------- 打开

  /**
   * 千万不能叫 open()。
   * Obsidian 的 View.open(parentEl) 正是「把视图挂进标签页 + load() + onOpen()」的那一步：
   *   leaf.open(view) { ...; await view.open(this.containerEl); }
   * 一旦被同名方法覆盖，Obsidian 拿到的是 HTMLElement，挂载那一行永远不会跑，
   * 结果就是 onLoad/onOpen 一次都不触发、视图建出来了却始终 connected=false，
   * 标签页标题有了、内容一片空白。
   */
  async openBook(book: BookMeta, opts: OpenOptions = {}) {
    if (!book || !book.path) {
      dlog(`openBook 收到无效书籍 ${String((book as BookMeta | undefined)?.path)}`);
      return;
    }
    // 同一篇已经开着：不重读、不重渲染。搜索结果连续点同一本的不同命中处时，
    // 原来每次都走完整重载（几 MB 的文档要等很久），这里只换定位与高亮。
    if (this.currentBook?.path === book.path && this.prepared && !this.loading) {
      // 从书库等入口点到当前这本：不重载，但历史照样要更新成最新一次阅读
      this.plugin.rememberRecent(book.path, { keepOrder: !!opts.fromHistory });
      if (opts.mark) {
        this.jumpMark = decodeMarkTarget(opts.mark);
        if (this.jumpToMarkTarget()) return;
      }
      if (opts.query) {
        this.jumpQuery = opts.query;
        this.jumpContext = opts.context ?? "";
        this.jumpLine = opts.line ?? -1;
        this.skipRestore = true;
        this.locateQuery(opts.query, opts.context ?? "", this.jumpLine);
        return;
      }
      if (!opts.heading) {
        dlog(`openBook 跳过重复打开 ${book.path}`);
        return;
      }
    }
    dlog(
      `openBook 开始 path=${book.path} contentEl=${describeEl(this.contentEl)} connected=${this.contentEl?.isConnected}`
    );
    if (this.currentBook && this.readerEl) {
      this.scrollMemo.set(this.currentBook.path, this.readerEl.scrollTop);
      this.flushProgress();
    }
    const token = ++this.loadToken;
    this.currentBook = book;
    this.prepared = null;
    this.loading = true;
    this.inQuery = "";
    this.marks = [];
    this.markIndex = -1;
    this.jumpQuery = opts.query ?? "";
    this.jumpContext = opts.context ?? "";
    this.jumpLine = opts.line ?? -1;
    this.jumpMark = opts.mark ? decodeMarkTarget(opts.mark) : null;
    this.skipRestore = !!(opts.query || opts.heading || this.jumpMark);
    this.activeTocId = "";
    this.clearTocJumpPin();
    // 换了一篇就回到纲目页：标记页留着一个「这篇还没有标记」的空面板反而让人以为出错了
    this.tocTab = "toc";
    this.notePicked.clear();
    this.render();
    dlog(`openBook 首帧渲染后 ${describeEl(this.contentEl)}`);

    // 自愈：视图重新挂载/延迟加载可能把 contentEl 清掉，短时间内补渲染
    for (const delay of [0, 120, 500]) {
      window.setTimeout(() => {
        if (token !== this.loadToken) return;
        const n = this.contentEl.childElementCount;
        const main = !!this.contentEl.querySelector(".lsr-main");
        dlog(`探针 ${delay}ms childElementCount=${n} 有main=${main} 挂载=${this.contentEl.isConnected}`);
        if (!main) {
          dlog(`自愈触发(${delay}ms) 重新渲染`);
          this.render();
        }
        this.updateBadge(`${n}子节点`);
      }, delay);
    }

    let raw = "";
    try {
      raw = await this.plugin.library.read(book);
    } catch (e) {
      dlog(`读取失败 ${(e as Error)?.message ?? e}`);
      console.error("[Living Stone] 读取失败", e);
      if (token !== this.loadToken) return;
      this.loading = false;
      this.render();
      return;
    }
    if (token !== this.loadToken) return;
    this.loading = false;
    this.renderedRaw = raw;
    this.renderFingerprint = fingerprintOf(book.mtime, book.size, raw);
    dlog(`读取到 ${raw.length} 字符`);
    try {
      // 检索命中时已经清洗过一次，这里按文件指纹复用，省掉大文档的第二遍逐行正则
      const cached = getPrepared(book.path, book.mtime, book.size, raw);
      this.prepared =
        cached ??
        prepare(raw, {
          exists: (target) => !!this.app.metadataCache.getFirstLinkpathDest(target, book.path),
        });
      if (!cached) putPrepared(book.path, book.mtime, book.size, raw, this.prepared);
    } catch (e) {
      dlog(`prepare 失败 ${e instanceof Error ? e.stack : String(e)}`);
      throw e;
    }
    // 只有「体量大且没有行内语法」的纯文本书才走轻量渲染；其余保持 Obsidian 原生渲染
    this.largeDoc =
      this.prepared.text.length >= LARGE_DOC_CHARS && canRenderPlain(this.prepared.text);
    dlog(
      `prepare 完成 正文 ${this.prepared.text.length} 字 / 目录 ${this.prepared.toc.length} 节 / 轻量渲染=${this.largeDoc}`
    );
    this.plugin.rememberRecent(book.path, { keepOrder: !!opts.fromHistory });
    // 书库侧栏的「当前这本」高亮跟着切（切书不一定触发 active-leaf-change）
    this.plugin.markCurrentBook?.();
    // 用户切书了：取消上一轮预热，改暖「正在阅读」里的下一本
    this.plugin.warmNearby?.(book.path);
    this.render();
    dlog(`openBook 完成渲染 ${describeEl(this.contentEl)}`);
  }

  // ---------------------------------------------------------------- 渲染

  private render() {
    // 重画会换掉整个正文，贴在旧元素上的小条必须先收掉
    this.hideSelBar();
    this.hideFmtBar();
    try {
      this.renderInner();
    } catch (e) {
      // 渲染里任何异常都不能变成「一片空白」，至少把错误摊在屏幕上
      dlog(`render 异常 ${e instanceof Error ? e.stack : String(e)}`);
      const root = this.contentEl;
      root.empty();
      const box = root.createDiv({ cls: "lsr-crash" });
      box.createDiv({ cls: "lsr-crash-title", text: "渲染出错了" });
      box.createDiv({
        cls: "lsr-crash-msg",
        text: e instanceof Error ? e.message : String(e),
      });
      box.createDiv({
        cls: "lsr-crash-hint",
        text: "可在开发者控制台查看详细信息，或到插件设置里打开调试日志后重现一次。",
      });
    }
    this.syncMobileBottomInset();
    this.updateBadge();
  }

  private badgeEl: HTMLElement | null = null;
  private badgeTimer = 0;

  /** 排查角标：只要视图挂在标签页上就一定看得见，用来区分「没渲染」和「根本没挂上」。
   *  确认挂载正常后 12 秒自动消失，不长期挡正文。 */
  private updateBadge(extra = "") {
    if (!DEBUG_BADGE) return;
    try {
      const host = this.containerEl ?? this.contentEl;
      if (!this.badgeEl || !this.badgeEl.isConnected) {
        this.badgeEl = host.createDiv({ cls: "lsr-badge" });
      }
      const mounted = this.contentEl?.isConnected ? "已挂载" : "未挂载";
      this.badgeEl.setText(
        `v${this.plugin.manifest?.version ?? "?"} ${mounted} · 子节点${this.contentEl?.childElementCount ?? -1} · ` +
          `${(this.currentBook?.title ?? "无书").slice(0, 10)}` +
          (extra ? ` · ${extra}` : "")
      );
      window.clearTimeout(this.badgeTimer);
      this.badgeTimer = window.setTimeout(() => {
        this.badgeEl?.remove();
        this.badgeEl = null;
      }, 12000);
    } catch {
      /* 角标本身不能影响主流程 */
    }
  }

  private renderInner() {
    const root = this.contentEl;
    root.empty();
    // 正文要重建了：浮在 body 上的划词工具条先收掉，别停在旧选区的位置
    this.hideSelBar();
    root.addClass("lsr");
    root.toggleClass("lsr-no-rail", !this.plugin.settings.railDots);
    this.renderTopBar(root);

    const main = root.createDiv({ cls: "lsr-main" });

    // 状态栏是 .lsr 的 flex 项，排在 main 后面，正文滚动时它固定不动
    const status = root.createDiv({ cls: "lsr-status" });
    this.statusEl = status;
    this.statusCharsEl = status.createSpan({ cls: "lsr-status-item lsr-status-chars", text: "" });
    this.statusPctEl = status.createSpan({ cls: "lsr-status-item lsr-status-pct", text: "" });
    this.statusChapterEl = status.createSpan({ cls: "lsr-status-item lsr-status-chapter", text: "" });
    this.renderStatus();

    if (!this.currentBook) {
      const empty = main.createDiv({ cls: "lsr-empty" });
      empty.createDiv({ cls: "lsr-empty-title", text: "从左侧书库选一本书" });
      empty.createDiv({ cls: "lsr-empty-hint", text: "也可以切到左侧栏的「搜索」页，全文检索后直接跳到某篇的命中处。" });
      return;
    }

    // 目录在左、正文在右：DOM 顺序决定左右（.lsr-main 是 flex row）
    const toc = main.createDiv({ cls: "lsr-toc" + (this.tocVisible ? "" : " lsr-hidden") });
    this.tocEl = toc;

    const wrap = main.createDiv({ cls: "lsr-reader" });
    this.readerEl = wrap;
    // rail 是 reader 的兄弟、贴在 main 右侧：放进 reader 会跟着内容一起滚，
    // 圆点就没法固定在滑轨上了。
    this.railEl = main.createDiv({ cls: "lsr-rail" });
    this.bindRailTrack();

    if (this.loading || !this.prepared) {
      this.renderTocPlaceholder(toc);
      wrap.createDiv({ cls: "lsr-loading", text: "载入中…" });
      return;
    }

    const article = wrap.createDiv({ cls: "lsr-article" });
    this.applyTypographyTo(article);

    const head = article.createDiv({ cls: "lsr-head" });
    head.createDiv({ cls: "lsr-title", text: this.currentBook.title });
    const meta = head.createDiv({ cls: "lsr-meta" });
    meta.createSpan({ text: this.currentBook.cat });
    if (this.currentBook.group) {
      meta.createSpan({ cls: "lsr-dot", text: "·" });
      meta.createSpan({ text: this.currentBook.group });
    }
    meta.createSpan({ cls: "lsr-dot", text: "·" });
    meta.createSpan({ text: `${this.prepared.chars.toLocaleString()} 字` });
    if (this.prepared.toc.length) {
      meta.createSpan({ cls: "lsr-dot", text: "·" });
      meta.createSpan({ text: `${this.prepared.toc.length} 节` });
    }

    const body = article.createDiv({ cls: "lsr-body markdown-rendered" });
    this.bodyEl = body;
    // 点已有格式的文字弹「取消…」：委托在正文上，正文重画后自然失效、不用手动解绑
    body.addEventListener("click", (evt) => this.onBodyClick(evt));
    body.addEventListener("mouseover", (evt) => this.onBodyLinkHover(evt));
    // 触屏上不弹系统的长按 / 选区菜单，只用我们自己的工具条
    body.addEventListener("contextmenu", (evt) => {
      if (this.isTouchLayout()) evt.preventDefault();
    });
    const prepared = this.prepared;
    const token = this.loadToken;
    const finish = () => {
      // 期间用户可能已经切到别的书，旧渲染结果不能再去动当前 DOM
      if (token !== this.loadToken) return;
      this.decorateBody(body);
      this.renderToc(toc);
      this.restoreProgress();
      this.applyPendingScroll();
      this.updateStatus();
      if (this.jumpQuery) {
        const q = this.jumpQuery;
        const ctx = this.jumpContext;
        const line = this.jumpLine;
        this.jumpQuery = "";
        this.jumpContext = "";
        this.jumpLine = -1;
        this.locateQuery(q, ctx, line);
      }
      // 从侧栏「标记」页点进来：等排版落定再滚到那一处
      if (this.jumpMark) window.requestAnimationFrame(() => this.jumpToMarkTarget());
    };
    const failed = (e: unknown) => {
      if (token !== this.loadToken) return;
      console.error("[Living Stone] 渲染失败", e);
      body.createEl("pre", { cls: "lsr-fallback", text: prepared.text });
      this.renderToc(toc);
      this.updateStatus();
    };

    if (this.largeDoc) {
      // 轻量渲染是同步的；先让骨架上屏，点击后不至于有一段完全没反应的时间
      window.setTimeout(() => {
        if (token !== this.loadToken) return;
        try {
          renderPlain(prepared.text, body);
          // 轻量渲染绕过了 Obsidian 的 MarkdownPostProcessor，圣经插件的引用高亮要手动补
          applyBibleRefs(this.app, body, this.currentBook?.path ?? "");
          finish();
        } catch (e) {
          failed(e);
        }
      }, 0);
      return;
    }

    // 原生渲染：先查缓存。命中就把上次渲染好的 DOM 拼回去，跳过 Obsidian 的整篇解析。
    // 缓存的是「渲染后、装饰前」的原生 HTML，所以命中后照常走 finish() 完成装饰与目录。
    const path = this.currentBook.path;
    const cache = this.plugin.renderCache;
    const fingerprint = this.renderFingerprint;
    const renderFresh = () =>
      MarkdownRenderer.render(this.app, prepared.text, body, path, this).then(() => {
        if (token !== this.loadToken) return;
        // 装饰之前抓 HTML 存缓存：装饰（标题 id、行号）每次都要重算，
        // 缓存原始渲染结果才能让命中后的 finish() 得到一模一样的最终 DOM
        // 引用 span 身上的点击回调不会随 innerHTML 持久化，缓存里只留纯文本，
        // 回放时再由 applyBibleRefs 重新绑定，否则会出现"认出来了却点不动"
        if (cache) void cache.put(path, fingerprint, cacheableHtml(body), prepared.text.length);
        finish();
      });

    if (cache && fingerprint) {
      void cache.get(path, fingerprint).then((html) => {
        if (token !== this.loadToken) return;
        if (html) {
          try {
            const doc = createFragment();
            const parsed = new DOMParser().parseFromString(html, "text/html");
            // 必须先快照 childNodes：importNode 不会从 parsed.body 摘掉原节点，
            // 直接 while(firstChild) 会无限追加、把内存撑爆
            for (const node of Array.from(parsed.body.childNodes)) {
              doc.appendChild(activeDocument.importNode(node, true));
            }
            body.appendChild(doc);
            // 缓存回放没有后处理器，补一次经文引用（含点击回调）
            applyBibleRefs(this.app, body, path);
            dlog(`渲染缓存命中 ${path}`);
            finish();
          } catch (e) {
            // 缓存内容坏了就当没命中，退回原生渲染
            dlog(`渲染缓存回放失败 ${String(e)}`);
            body.empty();
            void renderFresh().catch(failed);
          }
        } else {
          void renderFresh().catch(failed);
        }
      });
    } else {
      void renderFresh().catch(failed);
    }
  }

  private renderTopBar(root: HTMLElement) {
    const bar = root.createDiv({ cls: "lsr-top" });

    const tocBtn = this.makeBtn(
      bar,
      "panel-left",
      this.tocVisible ? "收起目录" : "展开目录",
      () => {
      // 目录占 228px，开合会让正文栏变窄、整篇重排：不补偿的话，
      // 视口里正读着的那一段会被顶走（行数变多，内容整体下移）。
      this.reflowKeepingAnchor(() => {
        this.tocVisible = !this.tocVisible;
        this.plugin.settings.tocVisible = this.tocVisible;
        void this.plugin.saveSettings();
        this.contentEl.toggleClass("lsr-no-toc", !this.tocVisible);
        this.tocEl?.toggleClass("lsr-hidden", !this.tocVisible);
        // 滑轨圆点独立于目录面板：目录收起后圆点仍在，由「滑轨圆点」开关单独控制
        this.layoutRail();
      });
        tocBtn.setAttr("aria-label", this.tocVisible ? "收起目录" : "展开目录");
        tocBtn.setAttr("title", this.tocVisible ? "收起目录" : "展开目录");
      },
      "目录"
    );
    tocBtn.toggleClass("is-on", this.tocVisible);

    const titleWrap = bar.createDiv({ cls: "lsr-crumb" });
    this.crumbTextEl = titleWrap.createSpan({
      cls: "lsr-crumb-text",
      text: this.currentBook?.title ?? "阅读",
    });
    if (this.currentBook) titleWrap.setAttr("title", this.currentBook.path);

    // 同文件夹上一本 / 下一本：紧跟书名，用 ‹ › 表示方向
    this.crumbPrevBtn = this.makeBtn(
      titleWrap,
      "chevron-left",
      "上一本（同一文件夹）",
      () => this.goSiblingBook(-1),
      "‹"
    );
    this.crumbPrevBtn.addClass("lsr-crumb-nav");
    this.crumbNextBtn = this.makeBtn(
      titleWrap,
      "chevron-right",
      "下一本（同一文件夹）",
      () => this.goSiblingBook(1),
      "›"
    );
    this.crumbNextBtn.addClass("lsr-crumb-nav");
    this.refreshSiblingNav();

    // 检索框与右侧按钮打包成一个整体（.lsr-actions）：窄屏时整块换到第二行，
    // 按钮始终跟在检索框后面，不会出现「按钮自己掉到一行」的碎块
    const actions = bar.createDiv({ cls: "lsr-actions" });

    // 本文检索
    const findWrap = actions.createDiv({ cls: "lsr-find" });
    const findIcon = findWrap.createSpan({ cls: "lsr-find-icon" });
    setPluginIcon(findIcon, "search", "⌕");
    // 用 type=text 而不是 search：Obsidian 对 input[type=search] 自带描边与背景，
    // 叠在 .lsr-find 的圆角框里就成了「两个框套在一起」。清空按钮用我们自己的。
    const findInput = findWrap.createEl("input", {
      cls: "lsr-find-input",
      attr: { type: "text", placeholder: "本文检索（空格分词）", spellcheck: "false" },
    });
    findInput.value = this.inQuery;
    attachClearButton(findWrap, findInput);
    const counter = findWrap.createSpan({ cls: "lsr-find-n", text: "" });

    findInput.addEventListener("input", () => {
      this.doSearch(findInput.value, "");
    });
    findInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (e.shiftKey) this.stepMark(-1);
        else this.stepMark(1);
      }
    });
    const prev = this.makeBtn(findWrap, "chevron-up", "上一处", () => this.stepMark(-1), "上");
    const next = this.makeBtn(findWrap, "chevron-down", "下一处", () => this.stepMark(1), "下");
    prev.addClass("lsr-mini");
    next.addClass("lsr-mini");
    this.finderCounter = counter;

    // 字号 ±、限宽、行号、历史本数、滑轨圆点都收进「阅读设置」面板：工具栏只留入口
    const tools = actions.createDiv({ cls: "lsr-tools" });

    this.makeBtn(
      tools,
      "settings-2",
      "阅读设置",
      (ev) => this.openLayoutPanel(ev.currentTarget as HTMLElement),
      "设置"
    );

    this.makeBtn(tools, "history", "阅读历史", () => this.showHistory(), "历史");

    this.makeBtn(
      tools,
      "folder-open",
      "在书库中显示当前文件",
      () => this.plugin.revealCurrentInLibrary?.(),
      "文件"
    );

    this.makeBtn(
      tools,
      "file-text",
      "在 Obsidian 中打开原文",
      () => {
        if (this.currentBook) {
          void this.app.workspace.openLinkText(this.currentBook.path, "", false);
        }
      },
      "原文"
    );
  }

  private finderCounter: HTMLElement | null = null;

  /**
   * 执行一次会改变正文宽度的操作，并把「视口顶部那一段」拉回原来的位置。
   * 目录开合、行宽切换都会让整篇重新排版，不补偿的话阅读位置会漂一屏。
   */
  private reflowKeepingAnchor(mutate: () => void) {
    const scroller = this.contentEl.querySelector<HTMLElement>(".lsr-reader");
    const body = this.contentEl.querySelector<HTMLElement>(".lsr-body");
    if (!scroller || !body) {
      mutate();
      return;
    }
    const topOf = () => scroller.getBoundingClientRect().top;
    const anchor = this.topVisibleBlock(body, topOf());
    const scrollBefore = scroller.scrollTop;
    const before = anchor ? anchor.getBoundingClientRect().top - topOf() : 0;

    mutate();

    if (!anchor) {
      this.updateStatus();
      return;
    }
    // 读一次 rect 会强制同步 layout，拿到的就是重排后的位置
    const dy = anchor.getBoundingClientRect().top - topOf() - before;
    if (Math.abs(dy) < 1) return;
    // 这一下要瞬间到位，不能被 scroll-behavior: smooth 拖成动画
    scroller.addClass("lsr-instant");
    scroller.scrollTop = Math.max(0, scrollBefore + dy);
    scroller.removeClass("lsr-instant");
    this.layoutRail();
    this.updateStatus();
  }

  /** 视口里第一个还露着的块（标题、段落…），用它当滚动锚点 */
  private topVisibleBlock(body: HTMLElement, top: number): HTMLElement | null {
    for (const el of Array.from(body.children) as HTMLElement[]) {
      if (el.getBoundingClientRect().bottom > top + 1) return el;
    }
    return null;
  }

  /** 同一文件夹（按路径的父目录算，不受多书库根目录影响） */
  private static dirOf(path: string): string {
    const i = path.lastIndexOf("/");
    return i >= 0 ? path.slice(0, i) : "";
  }

  /** 按书名自然序排列的同目录书籍；当前书不在索引里时也把它补上 */
  private siblingBooks(): BookMeta[] {
    const book = this.currentBook;
    if (!book) return [];
    const dir = ReaderView.dirOf(book.path);
    const all = Array.from(this.plugin.library?.books ?? []);
    if (!all.some((b) => b.path === book.path)) all.push(book);
    return all
      .filter((b) => ReaderView.dirOf(b.path) === dir)
      .sort((a, b) => naturalCompare(a.title, b.title) || naturalCompare(a.path, b.path));
  }

  private siblingBook(delta: number): BookMeta | null {
    const book = this.currentBook;
    if (!book) return null;
    const list = this.siblingBooks();
    const idx = list.findIndex((b) => b.path === book.path);
    if (idx < 0) return null;
    return list[idx + delta] ?? null;
  }

  /** 标题栏 ‹ › 的可用状态与提示跟着当前书走 */
  private refreshSiblingNav(): void {
    const prev = this.siblingBook(-1);
    const next = this.siblingBook(1);
    const apply = (btn: HTMLElement | null, target: BookMeta | null, label: string, empty: string) => {
      if (!btn) return;
      const title = target ? `${label}：${target.title}` : empty;
      btn.setAttr("title", title);
      btn.setAttr("aria-label", title);
      (btn as HTMLButtonElement).disabled = !target;
    };
    apply(this.crumbPrevBtn, prev, "上一本", "同一文件夹下没有上一本");
    apply(this.crumbNextBtn, next, "下一本", "同一文件夹下没有下一本");
  }

  private goSiblingBook(delta: number): void {
    const target = this.siblingBook(delta);
    if (!target) return;
    void this.plugin.activateReader(target);
  }

  private makeBtn(
    parent: HTMLElement,
    icon: string,
    label: string,
    onClick: (ev: MouseEvent) => void,
    short = label
  ): HTMLElement {
    const btn = parent.createEl("button", {
      cls: "lsr-btn clickable-icon",
      attr: { "aria-label": label, title: label },
    });
    setPluginIcon(btn, icon, short);
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      onClick(ev);
    });
    return btn;
  }

  // ---------------------------------------------------------------- 排版

  applyTypography() {
    const article = this.contentEl.querySelector<HTMLElement>(".lsr-article");
    if (article) this.applyTypographyTo(article);
    this.paintLineNumbers();
    this.layoutRail();
    this.updateStatus();
  }

  private applyTypographyTo(el: HTMLElement) {
    const s = this.plugin.settings;
    el.style.setProperty("--lsr-font", s.fontSize + "px");
    el.style.setProperty("--lsr-lh", String(s.lineHeight));
    el.style.setProperty("--lsr-gap", s.paragraphGap + "em");
    el.style.setProperty("--lsr-width", s.contentWidth + "px");
    el.toggleClass("lsr-indent", s.indent);
    // 限宽 / 不限宽、行号开关都只是容器上的类，切换不用重排版面
    el.toggleClass("lsr-wide", !!s.fullWidth);
    el.toggleClass("lsr-linenums", !!s.lineNumbers);
  }

  /**
   * 给正文里的自然段编号（段落、标题、列表项、代码块），写成 data-ln 交给 CSS 显示。
   * 这样做的好处：号码不在文本节点里，选中复制不会带上它，也不会影响本文检索与高亮。
   */
  private paintLineNumbers() {
    const body = this.bodyEl;
    if (!body) return;

    if (!this.plugin.settings.lineNumbers) {
      for (const el of Array.from(body.querySelectorAll("[data-ln]"))) el.removeAttribute("data-ln");
      return;
    }

    // 只给「块」编号：引用块、列表整体各算一段。
    // 不碰 li —— 主题常用 li::before 画项目符号，这里再抢 ::before 会把符号顶掉，
    // 而且号码落在引用块/列表左侧的装订线里，比压在竖线上好看。
    const sel = "p, ul, ol, blockquote, h1, h2, h3, h4, h5, h6, pre";
    const handled = new Set<Element>();
    let n = 0;
    for (const el of Array.from(body.querySelectorAll<HTMLElement>(sel))) {
      // 外层已经是编号块（如 <li> 里包着的 <p>）就不再单独占号，避免一个段落两个号
      let nested = false;
      for (let p = el.parentElement; p && p !== body; p = p.parentElement) {
        if (handled.has(p)) {
          nested = true;
          break;
        }
      }
      if (nested) continue;
      handled.add(el);
      // 空块（只有图片或分隔线）不占号
      if (!(el.textContent ?? "").trim()) continue;
      el.setAttribute("data-ln", String(++n));
    }
  }

  /** 切换行号 / 行宽后立刻生效，不必重开文章 */
  private toggleLineNumbers() {
    this.plugin.settings.lineNumbers = !this.plugin.settings.lineNumbers;
    void this.plugin.saveSettings();
    const article = this.contentEl.querySelector<HTMLElement>(".lsr-article");
    if (article) article.toggleClass("lsr-linenums", this.plugin.settings.lineNumbers);
    this.paintLineNumbers();
  }

  private toggleFullWidth() {
    this.plugin.settings.fullWidth = !this.plugin.settings.fullWidth;
    void this.plugin.saveSettings();
    const article = this.contentEl.querySelector<HTMLElement>(".lsr-article");
    if (article) article.toggleClass("lsr-wide", this.plugin.settings.fullWidth);
  }

  private openLayoutPanel(anchor: HTMLElement) {
    const exist = this.contentEl.querySelector(".lsr-pop");
    if (exist) {
      exist.remove();
      return;
    }
    const pop = this.contentEl.createDiv({ cls: "lsr-pop" });
    const rect = anchor.getBoundingClientRect();
    const base = this.contentEl.getBoundingClientRect();
    pop.style.top = rect.bottom - base.top + 6 + "px";
    // 右对齐到按钮，但不许顶出视图左边界（窄屏时按钮可能已经贴边）
    pop.style.right = Math.min(Math.max(8, base.right - rect.right), Math.max(8, base.width - 248)) + "px";

    /** 一行数值：标签 + ↺ + − + 当前值 + +，↺ 只恢复这一项 */
    const row = (
      label: string,
      value: () => string,
      field: TypographyField | "historyLimit",
      onMinus: () => void,
      onPlus: () => void
    ) => {
      const def = field === "historyLimit" ? DEFAULT_SETTINGS.historyLimit : TYPO_DEFAULTS[field];
      const r = pop.createDiv({ cls: "lsr-pop-row" });
      r.createSpan({ cls: "lsr-pop-label", text: label });
      const minus = r.createEl("button", {
        cls: "lsr-pop-btn",
        text: "−",
        attr: { "aria-label": `减小${label}` },
      });
      const v = r.createSpan({ cls: "lsr-pop-val", text: value() });
      const plus = r.createEl("button", {
        cls: "lsr-pop-btn",
        text: "+",
        attr: { "aria-label": `增大${label}` },
      });
      const reset = r.createEl("button", {
        cls: "lsr-pop-btn lsr-pop-reset",
        text: "↺",
        attr: { "aria-label": `恢复默认${label}`, title: `恢复默认${label}（${def}）` },
      });
      const sync = () => v.setText(value());
      minus.addEventListener("click", () => {
        onMinus();
        sync();
      });
      plus.addEventListener("click", () => {
        onPlus();
        sync();
      });
      reset.addEventListener("click", () => {
        if (field === "historyLimit") this.plugin.resetHistoryLimit?.();
        else this.plugin.resetTypographyValue(field);
        sync();
      });
    };

    row(
      "字号",
      () => this.plugin.settings.fontSize + " px",
      "fontSize",
      () => this.plugin.bumpFont(-1),
      () => this.plugin.bumpFont(1)
    );
    row(
      "行距",
      () => this.plugin.settings.lineHeight.toFixed(1),
      "lineHeight",
      () => this.plugin.bumpLineHeight(-0.1),
      () => this.plugin.bumpLineHeight(0.1)
    );
    row(
      "段距",
      () => this.plugin.settings.paragraphGap.toFixed(2) + " em",
      "paragraphGap",
      () => this.plugin.bumpParagraphGap(-0.05),
      () => this.plugin.bumpParagraphGap(0.05)
    );

    row(
      "历史",
      () => `${this.plugin.settings.historyLimit ?? DEFAULT_SETTINGS.historyLimit} 本`,
      "historyLimit",
      () => this.plugin.bumpHistoryLimit?.(-1),
      () => this.plugin.bumpHistoryLimit?.(1)
    );

    pop.createDiv({ cls: "lsr-pop-sep" });

    const toggleRow = (label: string, value: () => boolean, onToggle: () => void) => {
      const r = pop.createDiv({ cls: "lsr-pop-row" });
      r.createSpan({ cls: "lsr-pop-label", text: label });
      const b = r.createEl("button", {
        cls: "lsr-pop-toggle" + (value() ? " is-on" : ""),
        text: value() ? "开" : "关",
      });
      const sync = () => {
        b.setText(value() ? "开" : "关");
        b.toggleClass("is-on", value());
      };
      b.addEventListener("click", () => {
        onToggle();
        sync();
      });
    };

    toggleRow("首行缩进", () => this.plugin.settings.indent, () => this.plugin.toggleIndent());
    // 反向表述更好懂：开关「限制行宽」= 关掉「不限行宽」
    toggleRow("限制行宽", () => !this.plugin.settings.fullWidth, () => this.toggleFullWidth());
    toggleRow("显示行号", () => this.plugin.settings.lineNumbers, () => this.toggleLineNumbers());
    toggleRow("滑轨圆点", () => !!this.plugin.settings.railDots, () => this.plugin.toggleRailDots?.());

    pop.createDiv({ cls: "lsr-pop-sep" });
    toggleRow("状态栏·字数", () => this.plugin.settings.statusChars !== false, () => this.plugin.toggleStatusField?.("statusChars"));
    toggleRow("状态栏·全文进度", () => this.plugin.settings.statusOverall !== false, () => this.plugin.toggleStatusField?.("statusOverall"));
    toggleRow("状态栏·章节进度", () => this.plugin.settings.statusChapter !== false, () => this.plugin.toggleStatusField?.("statusChapter"));

    const close = (ev: MouseEvent) => {
      if (!pop.contains(ev.target as Node) && !anchor.contains(ev.target as Node)) {
        pop.remove();
        activeDocument.removeEventListener("mousedown", close);
      }
    };
    window.setTimeout(() => activeDocument.addEventListener("mousedown", close), 0);
  }

  // ---------------------------------------------------------------- 目录

  private get tocEntries(): TocEntry[] {
    return this.prepared?.toc ?? [];
  }

  private decorateBody(body: HTMLElement) {
    // 先把音频 / 视频嵌入补成可播放的媒体元素，再做标题与目录对齐
    this.enhanceBodyEmbeds(body);
    const toc = this.tocEntries;
    const domHeadings = Array.from(body.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"));
    const tocHeadings = toc.filter((t) => t.kind === "heading");

    if (domHeadings.length === tocHeadings.length) {
      domHeadings.forEach((el, i) => {
        el.id = tocHeadings[i].id;
        el.addClass("lsr-h");
        el.dataset.lsrToc = tocHeadings[i].id;
      });
    } else {
      const used = new Set<HTMLElement>();
      for (const t of tocHeadings) {
        const el = domHeadings.find((h) => !used.has(h) && (h.textContent ?? "").trim() === t.text);
        if (el) {
          used.add(el);
          el.id = t.id;
          el.dataset.lsrToc = t.id;
        }
      }
      domHeadings.forEach((h) => h.addClass("lsr-h"));
    }

    const paras = Array.from(body.querySelectorAll<HTMLElement>("p"));
    for (const p of paras) {
      if (VERSE_RE.test((p.textContent ?? "").trim())) p.addClass("lsr-verse");
    }

    // 卷 / 章 伪标题都是普通段落：按「同一文字第几次出现」对齐，
    // 否则书前目录页里那行会被当成章节起点，点目录只会滚回目录页。
    const byText = new Map<string, HTMLElement[]>();
    for (const p of paras) {
      const key = (p.textContent ?? "").trim();
      if (!key) continue;
      const list = byText.get(key);
      if (list) list.push(p);
      else byText.set(key, [p]);
    }
    const used = new Set<HTMLElement>();
    for (const v of toc.filter((t) => t.kind === "volume" || t.kind === "chapter")) {
      const list = byText.get(v.text);
      if (!list) continue;
      let el: HTMLElement | undefined = list[v.occ ?? 0];
      if (!el || used.has(el)) el = list.find((p) => !used.has(p));
      if (!el) continue;
      used.add(el);
      el.id = v.id;
      el.addClass(v.kind === "chapter" ? "lsr-chapter" : "lsr-volume");
      el.dataset.lsrToc = v.id;
    }

    // 重画正文时这段会被再调一次：先摘掉旧的，免得监听越叠越多
    this.readerEl?.removeEventListener("scroll", this.onScroll);
    this.readerEl?.addEventListener("scroll", this.onScroll, { passive: true });
    // 渲染完再编号：MarkdownRenderer 生成的结构这时才稳定
    this.paintLineNumbers();
  }

  private renderTocPlaceholder(parent: HTMLElement) {
    parent.empty();
    const head = parent.createDiv({ cls: "lsr-toc-head" });
    const tab = head.createEl("button", { cls: "lsr-toc-tab is-on", attr: { type: "button" } });
    tab.createSpan({ cls: "lsr-toc-tab-text", text: "目录" });
    parent.createDiv({ cls: "lsr-toc-empty", text: this.loading ? "载入中…" : "—" });
  }

  private renderToc(parent: HTMLElement) {
    this.renderRail();
    parent.empty();
    this.noteItems = this.collectNotes();
    // 重画后旧的下标就对不上了，勾选一并清掉
    this.notePicked.clear();
    this.renderTocHead(parent);
    const pane = parent.createDiv({ cls: "lsr-toc-pane" });
    if (this.tocTab === "notes") this.renderNotePane(pane);
    else this.renderTocPane(pane);
  }

  /** 标题栏上的两个页签：目录 / 标记 */
  private renderTocHead(parent: HTMLElement) {
    const head = parent.createDiv({ cls: "lsr-toc-head" });
    const tab = (key: "toc" | "notes", label: string, n: number) => {
      const on = this.tocTab === key;
      const btn = head.createEl("button", {
        cls: "lsr-toc-tab" + (on ? " is-on" : ""),
        attr: { type: "button", "aria-label": `${label}（${n}）` },
      });
      btn.createSpan({ cls: "lsr-toc-tab-text", text: label });
      btn.createSpan({ cls: "lsr-toc-n", text: String(n) });
      if (on) btn.setAttr("aria-current", "true");
      btn.addEventListener("click", () => {
        if (this.tocTab === key) return;
        this.tocTab = key;
        if (this.tocEl) this.renderToc(this.tocEl);
      });
    };
    tab("toc", "目录", this.tocEntries.length);
    tab("notes", "标记", this.noteItems.length);
  }

  private renderTocPane(pane: HTMLElement) {
    const toc = this.tocEntries;
    if (!toc.length) {
      pane.createDiv({ cls: "lsr-toc-empty", text: "这篇没有标题层级。" });
      return;
    }

    const list = pane.createDiv({ cls: "lsr-toc-list" });
    for (const t of toc) {
      const level = t.kind === "volume" ? 0 : t.level;
      const item = list.createDiv({
        cls:
          "lsr-toc-item" +
          (t.kind === "volume" ? " lsr-toc-vol" : "") +
          (t.kind === "chapter" ? " lsr-toc-chapter" : ""),
      });
      item.style.paddingLeft = 10 + (t.kind === "volume" ? 0 : Math.min(4, level - 1) * 12) + "px";
      item.dataset.id = t.id;
      item.setText(t.text);
      item.setAttr("title", t.text);
      item.addEventListener("click", () => this.jumpTo(t.id));
    }
  }

  // ------------------------------------------------------ 目录 · 标记管理

  /**
   * 收集正文里现有的标记：高亮 / 加粗 / 删除线 / 下划线各算一条。
   * 直接读渲染后的 DOM —— 用户看到什么就列什么，跳转也不必再从原文反查位置。
   * 本文检索的黄色高亮（`.lsr-mark`）不是文档里的标记，排除掉。
   */
  private collectNotes(): DocNote[] {
    const body = this.bodyEl;
    if (!body) return [];
    const out: DocNote[] = [];
    // 默认只认高亮与下划线：加粗 / 删除线要用户在设置里打开才列出来
    const kinds = this.markKinds();
    const els = Array.from(
      body.querySelectorAll<HTMLElement>("mark,strong,b,del,s,strike,u,ins")
    );
    for (const el of els) {
      if (el.classList.contains("lsr-mark")) continue;
      if (el.closest(".lsr-mark, pre, code, .lsr-footnote")) continue;
      const kind = ReaderView.FORMAT_TAGS[el.tagName];
      if (!kind || !kinds.has(kind)) continue;
      const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      out.push({ kind, text, el, ratio: this.elementRatio(el) });
    }
    return out;
  }

  /** 当前设置下标记列表要认的格式 */
  private markKinds(): ReadonlySet<FormatKind> {
    const s = this.plugin.settings;
    return noteKinds(s.noteBold === true, s.noteStrike === true);
  }

  /** 设置里改了「标记也认加粗 / 删除线」：重画目录面板，不必重读正文 */
  applyMarkKinds() {
    if (this.tocEl) this.renderToc(this.tocEl);
  }

  private renderNotePane(pane: HTMLElement) {
    const items = this.noteItems;
    if (!items.length) {
      const empty = pane.createDiv({ cls: "lsr-toc-empty" });
      empty.createDiv({ text: "这篇还没有高亮、下划线这类标记。" });
      empty.createDiv({
        cls: "lsr-note-hint",
        text: "在正文里选中文字，用划词工具条就能加上。",
      });
      this.renderNoteKindHint(empty);
      return;
    }

    const list = pane.createDiv({ cls: "lsr-note-list" });
    this.noteBoxes = [];
    items.forEach((it, i) => {
      const row = list.createDiv({ cls: "lsr-note-item" });
      row.dataset.kind = it.kind;
      const box = row.createEl("input", { cls: "lsr-note-pick", attr: { type: "checkbox" } });
      box.checked = this.notePicked.has(i);
      // 勾选框自己不该触发跳转
      for (const evt of ["click", "pointerdown"]) {
        box.addEventListener(evt, (e: Event) => e.stopPropagation());
      }
      box.addEventListener("change", () => {
        if (box.checked) this.notePicked.add(i);
        else this.notePicked.delete(i);
        this.syncNoteFoot();
      });
      this.noteBoxes.push(box);

      const main = row.createDiv({ cls: "lsr-note-main" });
      main.createSpan({ cls: "lsr-note-kind", text: FORMAT_LABEL[it.kind] });
      main.createSpan({ cls: "lsr-note-text", text: it.text });
      row.setAttr("title", `${FORMAT_LABEL[it.kind]}：${it.text}\n单击跳到这一处`);
      row.addEventListener("click", () => this.jumpToNote(i));
    });

    this.renderNoteKindHint(pane);
    this.noteFootEl = pane.createDiv({ cls: "lsr-note-foot" });
    this.syncNoteFoot();
  }

  /** 底部一句小声明：加粗 / 删除线默认不列，想看得去设置里打开 */
  private renderNoteKindHint(parent: HTMLElement) {
    const off: string[] = [];
    const s = this.plugin.settings;
    if (s.noteBold !== true) off.push(FORMAT_LABEL.bold);
    if (s.noteStrike !== true) off.push(FORMAT_LABEL.strike);
    if (!off.length) return;
    parent.createDiv({
      cls: "lsr-note-hint lsr-note-kind-hint",
      text: `默认只认高亮与下划线；${off.join("、")}可在设置里打开。`,
    });
  }

  /** 底部两个按钮的文案与可用状态跟着勾选走 */
  private syncNoteFoot() {
    const foot = this.noteFootEl;
    if (!foot) return;
    const total = this.noteItems.length;
    const n = this.notePicked.size;
    foot.empty();

    const all = foot.createEl("button", {
      cls: "lsr-note-btn",
      text: n >= total && total > 0 ? "取消全选" : "全选",
      attr: { type: "button" },
    });
    all.addEventListener("click", () => {
      const clear = this.notePicked.size >= total;
      this.notePicked.clear();
      if (!clear) for (let i = 0; i < total; i++) this.notePicked.add(i);
      this.noteBoxes.forEach((box, i) => (box.checked = this.notePicked.has(i)));
      this.syncNoteFoot();
    });

    const del = foot.createEl("button", {
      cls: "lsr-note-btn lsr-note-del",
      text: n ? `取消标记 ${n}` : "取消标记",
      attr: {
        type: "button",
        title: "只去掉 ==、~~、<u> 这些标记符号，正文文字一个字都不动",
      },
    });
    del.disabled = n === 0;
    del.addEventListener("click", () => void this.removePickedNotes());
  }

  /** 点一条标记：滚到它在正文里的位置，闪两下方便一眼看到 */
  /** 跳到侧栏「标记」页点名的那一处：同格式同文字的按出现顺序取第 nth 个 */
  private jumpToMarkTarget(): boolean {
    const want = this.jumpMark;
    if (!want) return false;
    this.jumpMark = null;
    const hits: number[] = [];
    this.noteItems.forEach((it, i) => {
      if (it.kind === want.kind && it.text === want.text) hits.push(i);
    });
    if (!hits.length) return false;
    this.jumpToNote(hits[Math.min(hits.length - 1, Math.max(0, want.nth ?? 0))]);
    return true;
  }

  private jumpToNote(index: number) {
    const it = this.noteItems[index];
    const reader = this.readerEl;
    if (!it || !reader || !it.el.isConnected) return;
    const y =
      it.el.getBoundingClientRect().top -
      reader.getBoundingClientRect().top +
      reader.scrollTop -
      reader.clientHeight / 3;
    reader.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    if (this.bodyEl) focusBibleRefs(this.bodyEl, it.el);
    it.el.addClass("lsr-note-flash");
    window.setTimeout(() => it.el.removeClass("lsr-note-flash"), 2400);
    this.updateStatus();
    // 窄屏目录是浮层，挡着正文：跳过去就收起来
    if (window.innerWidth < 760) {
      this.tocVisible = false;
      this.tocEl?.addClass("lsr-hidden");
    }
  }

  /** 把勾选的标记从原 md 里删掉（一次写盘），再按新内容重画 */
  private async removePickedNotes() {
    const book = this.currentBook;
    if (!book) return;
    const picked = this.noteItems.filter((_, i) => this.notePicked.has(i));
    if (!picked.length) return;
    const file = this.app.vault.getAbstractFileByPath(book.path);
    if (!(file instanceof TFile)) {
      new Notice("找不到这本书的文件，标记没有取消");
      return;
    }
    let raw = "";
    try {
      raw = await this.app.vault.read(file);
    } catch (e) {
      console.warn("[Living Stone] 读取原文失败", book.path, e);
      new Notice("读取原文失败，标记没有取消");
      return;
    }

    // 先全部按原文本算出要删的区间，再用一张「保留位图」一次拼出新文本：
    // 直接按下标倒着截会把嵌套标记（加粗里套高亮）的区间算错
    const drop = new Uint8Array(raw.length);
    let removed = 0;
    let missed = 0;
    for (const it of picked) {
      const res = removeFormatAt(raw, it.kind, it.text, it.ratio);
      if (!res) {
        missed++;
        continue;
      }
      for (const cut of res.cuts) {
        for (let i = Math.max(0, cut.start); i < Math.min(raw.length, cut.end); i++) drop[i] = 1;
      }
      removed++;
    }
    if (!removed) {
      new Notice("这些标记在原文里对不上（可能被改过），没有改动");
      return;
    }

    let text = "";
    for (let i = 0; i < raw.length; i++) if (!drop[i]) text += raw[i];
    try {
      await this.app.vault.modify(file, text);
    } catch (e) {
      console.warn("[Living Stone] 写入失败", book.path, e);
      new Notice("写入失败：文件可能没有写权限");
      return;
    }
    this.notePicked.clear();
    new Notice(`已取消 ${removed} 处标记，正文文字保留${missed ? `；${missed} 处对不上已跳过` : ""}`);
    // 只换正文，不整屏重画：否则每删一次都闪一下、滚动位置还会跳
    await this.repaintBody(text);
  }

  private jumpTo(id: string, pin = false) {
    const el = id ? this.readerEl?.querySelector<HTMLElement>("#" + id) : null;
    if (!el || !this.readerEl) return;
    const reader = this.readerEl;
    const y = el.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop - 12;
    // 大纲点标题：先锁住高亮，跳转的平滑滚动不能让 80px 判定把高亮切到下一级
    if (pin) this.beginTocJumpPin(id);
    else this.clearTocJumpPin();
    reader.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    // 跳到后面的章节时，立即标记目标附近的经文出处
    if (this.bodyEl) focusBibleRefs(this.bodyEl, el);
    this.activeTocId = id;
    this.renderTocActive();
    this.updateStatus();
    if (window.innerWidth < 760) {
      this.tocVisible = false;
      this.tocEl?.addClass("lsr-hidden");
    }
  }

  private renderTocActive() {
    if (this.tocEl) {
      for (const item of Array.from(this.tocEl.querySelectorAll<HTMLElement>(".lsr-toc-item"))) {
        item.toggleClass("is-active", item.dataset.id === this.activeTocId);
      }
      this.tocEl.querySelector<HTMLElement>(".lsr-toc-item.is-active")?.scrollIntoView({ block: "nearest" });
    }
    for (const dot of Array.from(this.railEl?.querySelectorAll<HTMLElement>(".lsr-rail-dot") ?? [])) {
      dot.toggleClass("is-active", dot.dataset.id === this.activeTocId);
    }
  }

  /**
   * 点全局大纲标题后锁定高亮：平滑滚动期间不断刷新「还没停」计时，滚停后才把
   * 之后来的第一次滚动认作手动滚动并解除锁定。
   */
  private beginTocJumpPin(id: string) {
    this.tocJumpPinId = id;
    this.tocJumpScrolling = true;
    window.clearTimeout(this.tocJumpTimer);
    this.tocJumpTimer = window.setTimeout(() => {
      this.tocJumpTimer = 0;
      this.tocJumpScrolling = false;
    }, TOC_JUMP_SETTLE_MS);
  }

  private clearTocJumpPin() {
    this.tocJumpPinId = "";
    this.tocJumpScrolling = false;
    window.clearTimeout(this.tocJumpTimer);
    this.tocJumpTimer = 0;
  }

  /** 滚动事件：平滑滚动中还锁着高亮；滚停后的第一次滚动就是手动滚动，解除锁定 */
  private trackTocJumpScroll() {
    if (!this.tocJumpPinId) return;
    if (this.tocJumpScrolling) {
      window.clearTimeout(this.tocJumpTimer);
      this.tocJumpTimer = window.setTimeout(() => {
        this.tocJumpTimer = 0;
        this.tocJumpScrolling = false;
      }, TOC_JUMP_SETTLE_MS);
      return;
    }
    this.clearTocJumpPin();
    // 解除后立刻按新滚动位置重判当前章节，不要被 120ms 节流再拖一拍
    this.lastScrollAt = 0;
  }

  private lastScrollAt = 0;
  /** 滚稳后再补经文标记，滚动途中不动 DOM，避免 span 越多越卡 */
  private bibleFocusTimer = 0;
  private onScroll = () => {
    const el = this.readerEl;
    if (!el) return;
    // 先处理大纲跳转锁定：跳转中的滚动不抢高亮，之后的手动滚动解除锁定
    this.trackTocJumpScroll();
    // 一旦滚动（含拖动滑块、滚轮滚页）就取消长按，别把拖动误当成按住横线弹大纲
    this.cancelOutlineHold();
    // 底部工具条滚动不影响它；贴选区的工具条滚完就脱离了，收掉
    if (!this.isBottomBar()) this.hideSelBar();
    this.hideFmtBar();
    // 拖右侧滚动条滑块时浏览器不总在页面里派发 mousemove，得按滚动位置把焦点贴到滑块上
    this.focusRailFromThumb();
    if (this.currentBook) this.scrollMemo.set(this.currentBook.path, el.scrollTop);
    const now = Date.now();
    // 滚动期间最多每 0.8 秒落一次盘，避免高频写 data.json；切书/关标签时还会补一次
    if (now - this.lastProgressAt > 800) {
      this.lastProgressAt = now;
      this.flushProgress();
    }
    if (now - this.lastScrollAt < 120) return;
    this.lastScrollAt = now;
    // 经文标记是分批补的：等滚稳再把那一段提到队首。滚动途中补 DOM 会反复强制重排，
    // 已标记的 span 越多越明显，所以这里只排队、不立即动手。
    window.clearTimeout(this.bibleFocusTimer);
    this.bibleFocusTimer = window.setTimeout(() => {
      this.bibleFocusTimer = 0;
      if (this.bodyEl) focusBibleRefs(this.bodyEl);
    }, 220);
    // 章节进度依赖「当前所在标题」，先定标题再刷新状态栏
    this.syncActiveFromScroll();
    this.updateStatus();
    const dims = `${el.scrollHeight}|${el.clientHeight}`;
    if (dims !== this.railDims) this.layoutRail();
  };

  /** 视口顶部落在哪个标题上：目录高亮和进度锚点共用同一套判定 */
  private syncActiveFromScroll() {
    if (this.tocJumpPinId) return;
    const el = this.readerEl;
    if (!el) return;
    const body = el.querySelector<HTMLElement>(".lsr-body");
    if (!body) return;
    const marks = Array.from(body.querySelectorAll<HTMLElement>("[data-lsr-toc]"));
    const top = el.getBoundingClientRect().top;
    let current = "";
    for (const m of marks) {
      if (m.getBoundingClientRect().top - top <= 80) current = m.dataset.lsrToc ?? "";
      else break;
    }
    if (current && current !== this.activeTocId) {
      this.activeTocId = current;
      this.renderTocActive();
    }
  }

  /** 把当前滚动位置记到插件里（进度与历史是同一条记录） */
  private flushProgress() {
    const book = this.currentBook;
    const reader = this.readerEl;
    if (!book || !reader || typeof this.plugin.rememberReading !== "function") return;
    const scroll = reader.scrollTop;
    const maxScroll = Math.max(0, reader.scrollHeight - reader.clientHeight);
    const heading = this.activeTocId;
    let headingDy = 0;
    if (heading) {
      const el = reader.querySelector<HTMLElement>("#" + heading);
      if (el) {
        const y = el.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop;
        headingDy = Math.max(0, scroll - y);
      }
    }
    // 只保存读到哪儿：打开历史条目、恢复滚动、切走时补存都不该重排历史
    this.plugin.rememberReading(
      book.path,
      {
        at: Date.now(),
        scroll,
        maxScroll,
        heading,
        headingDy,
      },
      { keepOrder: true }
    );
  }

  /** 底部状态栏：字数在准备完正文时固定下来，进度随滚动更新 */
  private renderStatus() {
    const bar = this.statusEl;
    if (!bar) return;
    const ready = !!this.currentBook && !!this.prepared;
    bar.toggleClass("lsr-hidden", !ready);
    if (ready && this.prepared && this.statusCharsEl) {
      this.statusCharsEl.setText(`${this.prepared.chars.toLocaleString()} 字`);
    }
    this.applyStatusSetting();
  }

  /** 阅读设置里的三个开关：只显隐对应项，不重建状态栏（由 main.ts 通知所有阅读器） */
  applyStatusSetting() {
    const ready = !!this.currentBook && !!this.prepared;
    if (!ready) {
      this.statusEl?.addClass("lsr-hidden");
      return;
    }
    const s = this.plugin.settings;
    this.statusCharsEl?.toggleClass("lsr-hidden", s.statusChars === false);
    this.statusPctEl?.toggleClass("lsr-hidden", s.statusOverall === false);
    this.statusChapterEl?.toggleClass("lsr-hidden", s.statusChapter === false);
    // 三项全关时整条也收掉，不留一条空线
    this.statusEl?.toggleClass(
      "lsr-hidden",
      s.statusChars === false && s.statusOverall === false && s.statusChapter === false
    );
    this.updateStatus();
  }

  private updateStatus() {
    if (!this.prepared) return;
    const reader = this.readerEl;
    // 一屏就读完的短文：没有可滚动距离，视为已读 100%
    let pct = 100;
    if (reader) {
      const max = Math.max(0, reader.scrollHeight - reader.clientHeight);
      if (max > 0) pct = (Math.max(0, Math.min(max, reader.scrollTop)) / max) * 100;
    }
    this.statusPctEl?.setText(`进度 ${Math.round(pct)}%`);
    this.statusChapterEl?.setText(`章节 ${Math.round(this.chapterProgress())}%`);
  }

  /** 章节进度：视口顶部从当前标题走到下一标题的比例 */
  private chapterProgress(): number {
    const reader = this.readerEl;
    if (!reader || !this.activeTocId) return 0;
    const maxScroll = Math.max(0, reader.scrollHeight - reader.clientHeight);
    if (maxScroll === 0) return 100;
    const headings = Array.from(reader.querySelectorAll<HTMLElement>(".lsr-body [data-lsr-toc]"));
    if (!headings.length) return 0;
    const idx = headings.findIndex((h) => h.dataset.lsrToc === this.activeTocId);
    if (idx < 0) return 0;
    const yOf = (el: HTMLElement) =>
      el.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop;
    const start = yOf(headings[idx]);
    // 最后一章没有下界标题，用整篇可滚动底部做终点，读到底就是 100%
    const end = idx + 1 < headings.length ? yOf(headings[idx + 1]) : Math.max(start + 1, maxScroll);
    const span = end - start;
    if (span <= 0) return 100;
    return (Math.max(0, Math.min(span, reader.scrollTop - start)) / span) * 100;
  }

  /**
   * 重开时回到上次读到的地方：
   * 优先用「当时所在标题 + 离标题多远」，字号/行宽变了也能大体对上；
   * 标题找不到就退回到滚动比例；都没有才用同一次会话里的像素值。
   */
  private restoreProgress() {
    if (!this.currentBook || !this.readerEl) return;
    const reader = this.readerEl;
    const maxScroll = Math.max(0, reader.scrollHeight - reader.clientHeight);
    const rec =
      typeof this.plugin.getReading === "function"
        ? this.plugin.getReading(this.currentBook.path)
        : null;
    let y = -1;
    if (!this.skipRestore && rec && rec.at > 0) {
      let found = false;
      if (rec.heading) {
        const el = reader.querySelector<HTMLElement>("#" + rec.heading);
        if (el) {
          const top = el.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop;
          y = top + Math.max(0, rec.headingDy ?? 0);
          found = true;
        }
      }
      if (!found && rec.maxScroll > 0 && maxScroll > 0) y = (rec.scroll / rec.maxScroll) * maxScroll;
      else if (!found && rec.maxScroll <= 0) y = rec.scroll;
    }
    if (y < 0) y = this.scrollMemo.get(this.currentBook.path) ?? 0;
    const target = Math.max(0, Math.min(y, maxScroll));
    if (target > 0) {
      reader.addClass("lsr-instant");
      reader.scrollTop = target;
      reader.removeClass("lsr-instant");
    }
    // 重开时先读 restoring 的位置：把那里的经文出处优先标记出来
    if (this.bodyEl) focusBibleRefs(this.bodyEl);
    this.layoutRail();
    this.syncActiveFromScroll();
    this.updateStatus();
  }

  // ---------------------------------------------------------------- 滑轨圆点

  /** 每个目录标题在右侧滑轨上对应一个圆点，位置按它在正文里的实际位置换算 */
  private renderRail() {
    const rail = this.railEl;
    if (!rail) return;
    rail.empty();
    this.railNear = null;
    this.railCardDot = null;
    this.railCardId = "";
    this.railDotPositions = [];
    this.railProx.clear();
    this.railFocusY = null;
    this.railFocusByScroll = false;
    this.clearTocJumpPin();
    const toc = this.tocEntries;
    if (!toc.length || !this.plugin.settings.railDots) {
      rail.addClass("lsr-hidden");
      return;
    }
    rail.removeClass("lsr-hidden");
    // 基础命中长度只量一次：此前每个圆点各调一次 railHitWidth → 每点一次
    // getBoundingClientRect + getComputedStyle，标题多的书连渲染都慢
    const baseHit = this.railHitWidth(RAIL_LINE_BASE);
    for (const t of toc) {
      // 不写 aria-label / title：Obsidian 会把它变成额外的黑色标题气泡，
      // 和纲目卡片叠成两个提示。用 aria-labelledby 指向卡片里的标题，
      // 保留无障碍名称但不再弹原生 tooltip。
      const titleId = "lsr-rail-label-" + t.id;
      const dot = rail.createDiv({
        cls: "lsr-rail-dot" + (t.kind === "volume" ? " is-vol" : ""),
        attr: { role: "button", "aria-labelledby": titleId },
      });
      dot.dataset.id = t.id;
      // 横线长度不再由标题字数决定，而是由指针离它的距离决定；线是视觉元素，
      // 按高斯正常拉长（最长 46px），允许画到文字上方。命中区跟随线长；线还不够长时，
      // 命中区至少延伸到正文右缘，保证空白间隙也能触发。
      dot.style.setProperty("--rail-w", RAIL_LINE_BASE + "px");
      dot.style.setProperty("--rail-hit-w", baseHit + "px");
      dot.style.setProperty("--rail-h", RAIL_LINE_H_BASE + "px");
      dot.style.setProperty(
        "--rail-label-w",
        Math.min(340, Math.max(220, 120 + t.text.length * 18)) + "px"
      );
      dot.createSpan({ cls: "lsr-rail-line" });
      const label = dot.createSpan({ cls: "lsr-rail-label" });
      label.createSpan({
        cls: "lsr-rail-label-title",
        text: t.text,
        attr: { id: titleId },
      });
      label.createSpan({ cls: "lsr-rail-label-excerpt" });
      dot.createSpan({ cls: "lsr-rail-point" });
      dot.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        // 触屏跳转已在 touchend 按抬手位置处理；浏览器稍后补发的 click 不能再跳一次
        if (Date.now() < this.railTouchClickGuardUntil) return;
        // 长按横条弹大纲那一下抬手也会带 click，不能顺手跳标题
        if (Date.now() < this.outlineHoldGuardUntil) return;
        // 标题密集处多条横线的命中区会互相盖住：点到的 DOM 圆点可能是相邻那条，
        // 而卡片显示的是离指针最近的那条。跳转认「卡片显示的那条」，不然会出现
        // 卡片写着五中点、点了却跳到六中点。键盘/程序 click 没有坐标，仍用自身 id。
        const nearest =
          ev.clientX > 0 && ev.clientY > 0 ? this.railNearestAt(ev.clientY) : null;
        const id = nearest?.dataset.id || t.id;
        // 跳到无正文的标题时，紧邻的下一条标题也会落进 80px 判定带；锁住高亮，
        // 蓝色横条留在点击的这条上，直到用户手动滚动或再次滑过横条。
        this.jumpTo(id, true);
        if (this.outlinePanel) this.focusOutlineRow(id, true);
      });
    }
    this.layoutRail();
  }

  /**
   * 指针 / 手指靠近滑轨时，靠得越近的横线越长，最近的那条显示纲目与正文预览。
   * 滑轨本身 pointer-events:none（不挡右侧滚动条、也不干扰正文选中），
   * 收不到自己的鼠标事件，所以监听挂在它的父容器上。
   */
  private bindRailTrack() {
    const host = this.railEl?.parentElement;
    if (!host) return;
    if (!this.railThumbReleaseBound) {
      this.railThumbReleaseBound = true;
      window.addEventListener("mouseup", this.releaseRailThumb);
      window.addEventListener("blur", this.releaseRailThumb);
    }
    const touch = (ev: Event) => {
      const point = (ev as TouchEvent).touches?.[0];
      if (!point) return;
      // 按在右侧滑动条滑块上：不接管成横条手势、不 preventDefault（让原生拖动继续），
      // 卡片由 scroll 按滑块位置显示；抬手由 touchEnd 收起。
      if (this.railTouchThumb) {
        this.railPointerX = point.clientX;
        this.railPointerY = point.clientY;
        ev.stopPropagation();
        return;
      }
      if (
        ev.type === "touchstart" &&
        this.railThumbZone(point.clientX, point.clientY)
      ) {
        this.railTouchThumb = true;
        this.railThumbActive = true;
        this.railPointerX = point.clientX;
        this.railPointerY = point.clientY;
        ev.stopPropagation();
        this.focusRailFromThumb();
        return;
      }
      // 一旦 touchstart 在带内接管了这段手势，后续 move 即使手指滑出带也继续接管——
      // 否则中途在带外漏一次、事件冒泡给 Obsidian 就会被识别成命令面板手势。
      const inBand = this.railTouchActive || this.railBandHit(point.clientX);
      if (inBand) this.railTouchActive = true;
      this.railPointerActive = inBand;
      this.railPointerX = point.clientX;
      this.railPointerY = point.clientY;
      // 接管期间阻止冒泡，挡 Obsidian 的边缘手势（命令面板）。
      // 只在真正滑动（touchmove）时 preventDefault 挡正文滚动；touchstart 绝不能拦，
      // 否则移动端浏览器会把后续 click 一起取消，轻点横线就无法跳转。
      if (inBand) {
        if (ev.type === "touchmove" && ev.cancelable) ev.preventDefault();
        ev.stopPropagation();
      }
      this.trackOutlineHold(ev.type, point.clientX, point.clientY);
      this.updateRailFocus(inBand ? point.clientY : null);
    };
    const touchEnd = (ev: Event) => {
      // 按着滑块的那段触屏手势：松开收起卡片，不当作横条轻点去跳标题
      if (this.railTouchThumb) {
        ev.stopPropagation();
        this.railTouchThumb = false;
        this.railThumbActive = false;
        this.railTouchActive = false;
        this.railPointerActive = false;
        this.railPointerX = -1;
        this.railPointerY = -1;
        this.cancelOutlineHold();
        window.clearTimeout(this.railScrollFocusTimer);
        this.railScrollFocusTimer = 0;
        this.updateRailFocus(null);
        return;
      }
      if (this.railTouchActive) {
        ev.stopPropagation();
        // 抬手后浏览器可能补发 click，跳转这里已经按抬手位置做完，挡掉那一次重复点击。
        this.railTouchClickGuardUntil = Date.now() + 500;
        // 只在正常抬手时判断落点；touchcancel 是系统打断，不跳。
        // 长按已经弹了大纲就不跳，否则抬手位置恰好压在某条横线上会闪一下跳转。
        if (ev.type === "touchend" && Date.now() >= this.outlineHoldGuardUntil) {
          const point =
            (ev as TouchEvent).changedTouches?.[0] ?? (ev as TouchEvent).touches?.[0];
          // 落在横条区 / 拉长横条包成的钟形曲线内，就跳到此刻卡片显示的标题
          const shown = point ? this.railReleaseHit(point.clientX, point.clientY) : null;
          if (shown?.dataset.id) this.jumpTo(shown.dataset.id, true);
        }
      }
      this.cancelOutlineHold();
      this.railTouchActive = false;
      this.railPointerActive = false;
      this.railPointerX = -1;
      this.railPointerY = -1;
      this.updateRailFocus(null);
    };
    host.addEventListener("mousedown", (ev) => {
      // 右键 / 中键不算长按；横线判定交给 trackOutlineHold 里的 railDotAt
      if (ev.button !== 0) return;
      this.railPointerX = ev.clientX;
      this.railPointerY = ev.clientY;
      // 鼠标按住滚动条滑块：立刻按滑块位置显示纲目卡片，拖动时 scroll 再持续更新
      if (this.railThumbZone(ev.clientX, ev.clientY)) {
        this.railThumbActive = true;
        this.focusRailFromThumb();
      }
      this.trackOutlineHold("mousedown", ev.clientX, ev.clientY);
    });
    host.addEventListener("mousemove", (ev) => {
      this.trackOutlineHold("mousemove", ev.clientX, ev.clientY);
      this.railPointerX = ev.clientX;
      this.railPointerY = ev.clientY;
      this.railPointerActive = this.railBandHit(ev.clientX);
      this.updateRailFocus(this.railPointerActive ? ev.clientY : null);
    });
    host.addEventListener("mouseup", () => {
      this.cancelOutlineHold();
      this.releaseRailThumb();
    });
    host.addEventListener("mouseleave", () => {
      this.cancelOutlineHold();
      this.railPointerActive = false;
      this.railPointerX = -1;
      this.railPointerY = -1;
      if (!this.railThumbActive) this.updateRailFocus(null);
    });
    // 触屏沿右缘滑动时跟着手指走；带内滑动要 preventDefault 挡住滚屏，故用非 passive
    host.addEventListener("touchstart", touch, { passive: false });
    host.addEventListener("touchmove", touch, { passive: false });
    host.addEventListener("touchend", touchEnd, { passive: true });
    host.addEventListener("touchcancel", touchEnd, { passive: true });
    // 圆点能接住指针（pointer-events:auto），但滑轨挂在滚动容器外面：
    // 滚轮落在圆点上时浏览器找不到可滚的祖先，页面就不动了 —— 这里替它滚正文
    this.railEl?.addEventListener(
      "wheel",
      (ev) => {
        const reader = this.readerEl;
        if (!reader) return;
        const delta =
          ev.deltaMode === 1
            ? ev.deltaY * 16
            : ev.deltaMode === 2
              ? ev.deltaY * reader.clientHeight
              : ev.deltaY;
        if (!delta) return;
        this.cancelOutlineHold();
        this.clearTocJumpPin();
        // 跟读时手感要跟手，别被 scroll-behavior: smooth 拖成滑行
        reader.addClass("lsr-instant");
        reader.scrollTop += delta;
        reader.removeClass("lsr-instant");
        ev.preventDefault();
      },
      { passive: false }
    );
  }

  /**
   * 正文文字显示区的右缘（视口 x）。取 .lsr-body 的内容右边界（border 右缘减去右 padding），
   * 正文居中或全宽时都能正确算出。取不到（正文还没渲染）时返回 -Infinity。
   * 注意：横线与命中区都可以画到文字上方，不受这个边界约束。
   */
  private railTextRight(): number {
    const body = this.bodyEl?.isConnected
      ? this.bodyEl
      : this.readerEl?.querySelector<HTMLElement>(".lsr-body");
    if (!body || !body.isConnected) return -Infinity;
    const r = body.getBoundingClientRect();
    if (!r.width) return -Infinity;
    const pad = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;
    return r.right - pad;
  }

  /**
   * 从横线右锚点（rail.right - 2）到正文右缘的距离。线短于这段距离时，
   * 命中区要至少伸到正文右缘；线更长时则完全跟着线长走，不再钳在文字右缘。
   */
  private railTextGap(): number {
    const rail = this.railEl;
    if (!rail || !rail.isConnected) return 0;
    const right = rail.getBoundingClientRect().right - 2;
    const textRight = this.railTextRight();
    if (!Number.isFinite(textRight)) return 0;
    return Math.max(0, right - textRight);
  }

  /** 命中区长度 = 线长；线还够不到正文右缘时，至少伸到正文右缘。 */
  private railHitWidth(lineWidth: number): number {
    return Math.max(lineWidth, this.railTextGap());
  }

  /**
   * 指针/手指是否落在贴滑轨的那一小条里（正文区中间移动不触发）。
   * 左边界跟着当前焦点的命中长度伸缩：线长就宽、线短就窄；线短于正文间隙时
   * 仍至少伸到正文右缘。右边界放宽到把滚动条滑块带上（滑轨为让位整体左移了 12px）：
   * 按住滑块拖动时指针落在滚动条上仍算「靠近滑轨」。
   */
  private railBandHit(x: number) {
    const rail = this.railEl;
    if (!rail || !rail.isConnected) return false;
    const r = rail.getBoundingClientRect();
    if (!(r.width > 0)) return false;
    // 判定带左端 = 横线右锚点 - 命中长度，与横线的左端对齐
    const left = r.right - 2 - this.railFocusWidth;
    return x >= left && x <= r.right + 16;
  }

  /**
   * 抬手位置落在哪条横线上。触屏手势的 target 会锁在 touchstart 的元素上，
   * 不能靠 ev.target 判断手指最后停在哪，所以按抬手坐标和滑轨几何反查。
   * 横向范围按该条横线当前的命中长度，纵向按命中区高度（12px + ::before 上下各 2px）。
   */
  private railDotAt(x: number, y: number): HTMLElement | null {
    const rail = this.railEl;
    if (!rail || !rail.isConnected) return null;
    const r = rail.getBoundingClientRect();
    if (!(r.width > 0) || !(r.height > 0)) return null;
    const right = r.right - 2;
    let found: HTMLElement | null = null;
    let bestDist = Infinity;
    for (const { dot, pct } of this.railDotPositions) {
      const dotY = r.top + (pct / 100) * r.height;
      const dist = Math.abs(y - dotY);
      if (dist > 8) continue;
      const hitW =
        Number.parseFloat(dot.style.getPropertyValue("--rail-hit-w")) || RAIL_LINE_BASE;
      if (x < right - hitW || x > right) continue;
      if (dist < bestDist) {
        bestDist = dist;
        found = dot;
      }
    }
    return found;
  }

  /**
   * 指针 / 触点是否落在阅读区最右侧的滑动条滑块带。滑轨整体左移 12px 让出滚动条，
   * 所以滑块带从滑轨右缘开始到阅读区右缘：按住这里拖动时按滑块位置显示卡片。
   */
  private railThumbZone(x: number, y?: number): boolean {
    const rail = this.railEl;
    const reader = this.readerEl;
    if (!rail || !rail.isConnected || !reader || x < 0) return false;
    const r = rail.getBoundingClientRect();
    const rr = reader.getBoundingClientRect();
    if (!(r.width > 0) || !(rr.width > 0)) return false;
    const left = Math.max(r.right, rr.right - 12);
    if (x < left - 0.5 || x > rr.right + 4) return false;
    if (y !== undefined && (y < rr.top - 2 || y > rr.bottom + 2)) return false;
    return true;
  }

  /** 松开滑块（或窗口失焦）后收起由滑块带出的卡片，等下一次悬停/拖动再出现 */
  private releaseRailThumb = () => {
    if (!this.railThumbActive && !this.railTouchThumb) return;
    this.railThumbActive = false;
    if (this.railTouchThumb) return;
    window.clearTimeout(this.railScrollFocusTimer);
    this.railScrollFocusTimer = 0;
    if (!this.railTouchActive) this.updateRailFocus(null);
  };

  /**
   * 触屏抬手位置是否落在「横条区 + 拉长横条包成的钟形曲线」内：
   * 左边界 = 横线右锚点 - 该高度按同一套高斯衰减算出的命中宽度（不短于到正文右缘），
   * 右边界到滑轨右缘；落在里面就跳转到此刻显示卡片（railNear）的那条标题。
   */
  private railReleaseHit(x: number, y: number): HTMLElement | null {
    const rail = this.railEl;
    const near = this.railNear;
    if (!rail || !near || !rail.isConnected) return null;
    const r = rail.getBoundingClientRect();
    if (!(r.width > 0) || !(r.height > 0)) return null;
    if (y < r.top - 8 || y > r.bottom + 8) return null;
    if (x > r.right + 1) return null;
    const focusY = this.railFocusY ?? y;
    const dist = Math.abs(y - focusY);
    let lineW = RAIL_LINE_BASE;
    if (dist <= RAIL_FOCUS_RADIUS) {
      const factor = Math.exp(-(dist * dist) / (2 * RAIL_FOCUS_SIGMA * RAIL_FOCUS_SIGMA));
      lineW = RAIL_LINE_BASE + (RAIL_LINE_MAX - RAIL_LINE_BASE) * factor;
    }
    const anchor = r.right - 2;
    const left = anchor - this.railHitWidth(lineW);
    return x >= left ? near : null;
  }

  /**
   * 鼠标 / 手指此刻是否正压在一条横线上（或触屏手势已接管滑轨）。
   * 是的话滚动时优先保留它触发的卡片，不让滑块焦点把 is-near 挪走——
   * 否则 :hover 的卡片和滑块 setIsNear 出的卡片会同时出现两张。
   */
  private railPointerOnLine(): boolean {
    if (this.railTouchActive) return true;
    if (!this.railPointerActive || this.railPointerX < 0) return false;
    return !!this.railDotAt(this.railPointerX, this.railPointerY);
  }

  /**
   * 拖动右侧滚动条滑块时，浏览器常常不向页面派发 mousemove。
   * 所以滚动时按 scrollTop 反推滑块中心，把邻近效果贴到滑块附近。
   * 按住滑块时始终以滑块为准（哪怕指针坐标恰好压在横线上）：显示滑块附近的纲目卡片。
   * 指针/手指只是压在横线上滚动时则保留它那张卡片，不让滑块叠出第二张。
   */
  private focusRailFromThumb() {
    const reader = this.readerEl;
    if (!reader) return;
    const thumbHeld =
      this.railThumbActive || this.railThumbZone(this.railPointerX, this.railPointerY);
    if (!thumbHeld && this.railPointerOnLine()) return;
    const rect = reader.getBoundingClientRect();
    const maxScroll = Math.max(0, reader.scrollHeight - reader.clientHeight);
    // 原生滚动条滑块高度按「视口 / 全文」比例缩放，和浏览器画出来的一致
    const thumbH = Math.max(24, (rect.height * rect.height) / Math.max(1, reader.scrollHeight));
    const travel = Math.max(0, rect.height - thumbH);
    const y = rect.top + thumbH / 2 + (maxScroll > 0 ? reader.scrollTop / maxScroll : 0) * travel;
    // 按住滑块（或指针停在滑块带）出卡片；单纯路过只拉长横线
    this.updateRailFocus(y, thumbHeld || this.railPointerActive, true);
    window.clearTimeout(this.railScrollFocusTimer);
    this.railScrollFocusTimer = window.setTimeout(() => {
      if (!this.railPointerActive && !this.railThumbActive) this.updateRailFocus(null);
    }, 600);
  }

  /**
   * 当前视口顶部所处章节的圆点：与 syncActiveFromScroll 共用同一判定（标题顶边到
   * 视口顶部 80px 以内才算切过去），所以按住滑块拖动时卡片显示的是正在读的那一节，
   * 不会因为下一节标题还在屏幕下方、只是离滑块更近就提前报成下一节。
   */
  private railCurrentDot(): HTMLElement | null {
    const positions = this.railDotPositions;
    if (!positions.length || !this.readerEl) return null;
    const top = this.readerEl.scrollTop + 80;
    let current = positions[0].dot;
    let best = -Infinity;
    for (const p of positions) {
      if (p.offset <= top && p.offset >= best) {
        best = p.offset;
        current = p.dot;
      }
    }
    return current;
  }

  /**
   * 按纵坐标找离它最近的那条横线：和 updateRailFocus 里算卡片用同一套判定
   * （按各圆点的百分比位置在滑轨高度上换算）。click 的目标元素只代表 DOM 叠在最
   * 上面的那个点，标题密集时可能是相邻点，不能用它决定跳转。
   */
  private railNearestAt(y: number): HTMLElement | null {
    const rail = this.railEl;
    if (!rail || !this.railDotPositions.length) return null;
    const rect = rail.getBoundingClientRect();
    if (!(rect.height > 0)) return null;
    const localY = y - rect.top;
    const height = rect.height;
    let nearest: HTMLElement | null = null;
    let nearestDist = Infinity;
    for (const { dot, pct } of this.railDotPositions) {
      const dist = Math.abs(localY - (pct / 100) * height);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = dot;
      }
    }
    return nearest;
  }

  /**
   * 只把跟上次不同的长度写进内联样式：鼠标每动一帧都会重算一遍，整排重复 setProperty
   * 会让浏览器把全部圆点的样式重新算一次，标题多的书在滑轨上扫两下就卡。
   */
  private applyRailDotSize(dot: HTMLElement, w: number, h: number, hit: number) {
    const wS = w + "px";
    const hS = h + "px";
    const hitS = hit + "px";
    if (dot.style.getPropertyValue("--rail-w") !== wS) dot.style.setProperty("--rail-w", wS);
    if (dot.style.getPropertyValue("--rail-hit-w") !== hitS)
      dot.style.setProperty("--rail-hit-w", hitS);
    if (dot.style.getPropertyValue("--rail-h") !== hS) dot.style.setProperty("--rail-h", hS);
  }

  /** 按离指针的远近重画横线长度：近处拉长变亮，最近的一条弹出纲目预览 */
  private updateRailFocus(y: number | null, showCard = true, byScroll = false) {
    const rail = this.railEl;
    if (!rail) return;
    // 全局大纲面板打开时只保留横线伸缩，标题与正文卡片统一收起
    this.railNoCard = !showCard || !!this.outlinePanel;
    rail.toggleClass("lsr-rail-no-card", this.railNoCard);
    // 窄窗口里卡片不能按标题字数硬撑宽度：留出横线 + 两侧余量后按可用宽度收窄。
    // 值没变就不重写：改这个变量会让全部 123 个圆点卡片宽度重算。
    const hostWidth = rail.parentElement?.clientWidth ?? window.innerWidth;
    const availW = Math.max(160, hostWidth - RAIL_LINE_MAX - 24) + "px";
    if (availW !== this.railAvailW) {
      this.railAvailW = availW;
      rail.style.setProperty("--rail-avail-w", availW);
    }
    // 正文右缘到滑轨的距离每帧只量一次：以前每个圆点各调一次 railHitWidth，
    // 每次都要 getBoundingClientRect + getComputedStyle，123 个标题就是 123 次强制样式计算
    const gap = this.railTextGap();
    const baseHit = Math.max(RAIL_LINE_BASE, gap);
    if (y === null || !this.railDotPositions.length) {
      this.railFocusY = null;
      this.railFocusByScroll = false;
      this.railFocusWidth = baseHit;
      for (const dot of this.railProx) {
        this.applyRailDotSize(dot, RAIL_LINE_BASE, RAIL_LINE_H_BASE, baseHit);
        dot.removeClass("is-prox");
      }
      this.railProx.clear();
      this.setRailNear(null);
      if (this.outlinePanel) this.positionGlobalOutline(this.outlinePanel);
      return;
    }
    this.railFocusY = y;
    this.railFocusByScroll = byScroll;
    const railRect = rail.getBoundingClientRect();
    const localY = y - railRect.top;
    const height = railRect.height || rail.clientHeight || 1;
    let nearest: HTMLElement | null = null;
    let nearestDist = Infinity;
    let nearestHit = baseHit;
    for (const { dot, pct } of this.railDotPositions) {
      const dist = Math.abs(localY - (pct / 100) * height);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = dot;
        nearestHit = baseHit;
      }
      if (dist <= RAIL_FOCUS_RADIUS) {
        // 高斯钟形衰减：焦点附近饱满、离远快速缩回基础长度，和 gogoga outline 一致。
        // 线性衰减会让十几条横杠一起渐变，拖出一条长长的渐变链，不是那个效果。
        const factor = Math.exp(-(dist * dist) / (2 * RAIL_FOCUS_SIGMA * RAIL_FOCUS_SIGMA));
        const width = RAIL_LINE_BASE + (RAIL_LINE_MAX - RAIL_LINE_BASE) * factor;
        const lineH = RAIL_LINE_H_BASE + (RAIL_LINE_H_MAX - RAIL_LINE_H_BASE) * factor;
        // 线长按高斯原样（可到 46px）；命中区与线等长，线够不到正文右缘时才延伸过去
        const w = Math.round(width);
        const hit = Math.round(Math.max(width, gap));
        this.applyRailDotSize(dot, w, Math.round(lineH), hit);
        if (!this.railProx.has(dot)) {
          this.railProx.add(dot);
          dot.addClass("is-prox");
        }
        if (dist === nearestDist) nearestHit = hit;
      } else if (this.railProx.delete(dot)) {
        // 只复位刚从焦点带滑出去的那几个点，不再把其余 100 多个点每帧重写一遍
        this.applyRailDotSize(dot, RAIL_LINE_BASE, RAIL_LINE_H_BASE, baseHit);
        dot.removeClass("is-prox");
      }
    }
    // 判定带宽度跟着最近那条横线的命中长度走：线长带宽、线短带窄
    this.railFocusWidth = nearest ? nearestHit : baseHit;
    // 卡片挂在滑块附近那条横线上，但内容按当前章节取：正在读第二节时就不会提前
    // 显示第三节标题；普通悬停/按压横线仍显示那条横线自己的标题
    const sourceId =
      byScroll && !this.railNoCard ? this.railCurrentDot()?.dataset.id ?? "" : "";
    this.setRailNear(nearest, sourceId);
    if (this.outlinePanel) {
      // 指针/手指主动沿横条滑动：以滑到的那条为准，解除大纲点击后的锁定
      if (!byScroll) this.clearTocJumpPin();
      if (!this.tocJumpPinId) {
        // 面板开着时纲目跟着指针/手指滑到的横条走：高亮对应条目并滚到列表中间
        const rowId = byScroll
          ? this.railCurrentDot()?.dataset.id || nearest?.dataset.id || ""
          : nearest?.dataset.id || "";
        if (rowId) this.focusOutlineRow(rowId);
      }
      // 横条伸缩会改变最长那条所占的宽度，面板右缘同步让位
      this.positionGlobalOutline(this.outlinePanel);
    }
  }

  /** 最近圆点下方的正文预览：优先读渲染后的 DOM，读不到再退回清洗后的原文 */
  private railExcerpt(id: string): string {
    const parts: string[] = [];
    const el = this.bodyEl?.querySelector<HTMLElement>(`[data-lsr-toc="${id}"]`);
    if (el) {
      let node = el.nextElementSibling;
      while (node && parts.length < 8) {
        if (node.hasAttribute("data-lsr-toc")) break;
        const block = node as HTMLElement;
        if (!block.classList?.contains("lsr-footnote")) {
          const txt = (block.textContent ?? "").replace(/\s+/g, " ").trim();
          if (txt) parts.push(txt);
        }
        node = node.nextElementSibling;
      }
    }
    if (!parts.length) {
      const t = this.tocEntries.find((x) => x.id === id);
      const lines = this.prepared?.text.split(/\r?\n/) ?? [];
      if (t) {
        const next = new Set(this.tocEntries.map((x) => x.line));
        for (let i = t.line + 1; i < lines.length && parts.length < 8; i++) {
          if (next.has(i)) break;
          const raw = lines[i].trim();
          if (!raw) continue;
          const clean = raw
            .replace(/^[#>\s]+/, "")
            .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
            .replace(/[*_`~]/g, "")
            .trim();
          if (clean) parts.push(clean);
        }
      }
    }
    const joined = parts.join("  ");
    if (!joined) return "（本节暂无正文）";
    return joined.length > RAIL_EXCERPT_CHARS ? joined.slice(0, RAIL_EXCERPT_CHARS) + "…" : joined;
  }

  /** 把某个圆点的标签恢复成它自己的标题（拖滑块借用的卡片离开后要还原） */
  private restoreRailLabel(dot: HTMLElement) {
    const t = this.tocEntries.find((x) => x.id === dot.dataset.id);
    const titleEl = dot.querySelector<HTMLElement>(".lsr-rail-label-title");
    if (titleEl && t && titleEl.textContent !== t.text) titleEl.setText(t.text);
  }

  /**
   * 高亮并弹出某个圆点的卡片。sourceId 非空时卡片借用这个圆点的位置、但显示
   * sourceId 那一节的标题与正文（拖滑块时卡片贴着滑块走，内容对应当前章节）。
   */
  private setRailNear(dot: HTMLElement | null, sourceId = "") {
    if (dot !== this.railNear) {
      if (this.railNear) {
        this.railNear.removeClass("is-near");
        this.restoreRailLabel(this.railNear);
      }
      // 兜底清掉任何遗留的 is-near：同一时刻只能有一张卡片亮着
      for (const item of this.railDotPositions) {
        if (item.dot !== dot) item.dot.removeClass("is-near");
      }
      this.railNear = dot;
      if (dot) dot.addClass("is-near");
    }
    if (!dot) {
      this.railCardDot = null;
      this.railCardId = "";
      return;
    }
    const id = sourceId || dot.dataset.id || "";
    const t = this.tocEntries.find((x) => x.id === id);
    const titleEl = dot.querySelector<HTMLElement>(".lsr-rail-label-title");
    if (titleEl && t && titleEl.textContent !== t.text) titleEl.setText(t.text);
    if (this.railCardDot === dot && this.railCardId === id) return;
    this.railCardDot = dot;
    this.railCardId = id;
    const excerpt = dot.querySelector<HTMLElement>(".lsr-rail-label-excerpt");
    if (excerpt) excerpt.setText(this.railExcerpt(id));
  }

  /** 圆点百分比 = 标题在正文中的位置 ÷ 可滚动距离；点一下就跳到对应标题 */
  private layoutRail() {
    const rail = this.railEl;
    const reader = this.readerEl;
    if (!rail || !reader) return;
    const dots = Array.from(rail.querySelectorAll<HTMLElement>(".lsr-rail-dot"));
    if (!dots.length) return;
    const maxScroll = Math.max(0, reader.scrollHeight - reader.clientHeight);
    const total = reader.scrollHeight || 1;
    this.railDims = `${reader.scrollHeight}|${reader.clientHeight}`;
    const readerTop = reader.getBoundingClientRect().top;
    // 先量完所有标题的位置，再统一写回：原来写一次 top 又量下一个标题，
    // 几十上百个圆点时每次写入都要等浏览器重新布局，开书和调宽窗口都会卡
    const next: { dot: HTMLElement; pct: number; offset: number }[] = [];
    for (const dot of dots) {
      const id = dot.dataset.id ?? "";
      const el = reader.querySelector<HTMLElement>("#" + id);
      if (!el) continue;
      const y = el.getBoundingClientRect().top - readerTop + reader.scrollTop;
      const ratio = maxScroll > 1 ? y / maxScroll : y / total;
      const pct = Math.min(99.4, Math.max(0.6, ratio * 100));
      next.push({ dot, pct, offset: y });
    }
    const baseHit = this.railHitWidth(RAIL_LINE_BASE);
    for (const item of next) {
      item.dot.style.top = item.pct.toFixed(2) + "%";
      item.dot.classList.toggle("label-below", item.pct < 18);
      item.dot.classList.toggle("label-above", item.pct > 82);
      // 重排后命中长度可能变了，统一回到基础长度，焦点由下面的 updateRailFocus 重算
      this.applyRailDotSize(item.dot, RAIL_LINE_BASE, RAIL_LINE_H_BASE, baseHit);
      item.dot.removeClass("is-prox");
    }
    this.railProx.clear();
    this.railDotPositions = next;
    // 重排后圆点位置变了，指针还停在滑轨上时就按新位置重算邻近长度
    if (this.railFocusY !== null) {
      this.updateRailFocus(this.railFocusY, !this.railNoCard, this.railFocusByScroll);
    }
  }

  /** 设置页 / 阅读设置浮层切换「滑轨圆点」后立刻生效 */
  applyRailSetting() {
    this.contentEl.toggleClass("lsr-no-rail", !this.plugin.settings.railDots);
    this.renderRail();
  }

  // ---------------------------------------------------------------- 全局大纲

  /**
   * 按住一条横线（鼠标 / 触屏）超过门槛弹全局大纲；中途移动超过容差算滑动，取消。
   * 只认横线本身（railDotAt 按命中区几何反查），滑轨空白处 / 滚动条滑块都不算：
   * 点击、拖动、长按滑轨与滑块都不能弹出面板。
   * 计时器到点前抬手（mouseup / touchend）也取消，所以轻点横线仍是跳转。
   */
  private trackOutlineHold(type: string, x: number, y: number) {
    if (type === "mousedown" || type === "touchstart") {
      if (this.outlinePanel || !this.railDotAt(x, y)) return;
      window.clearTimeout(this.outlineHoldTimer);
      this.outlineHoldStart = { x, y };
      this.outlineHoldTimer = window.setTimeout(() => {
        this.outlineHoldTimer = 0;
        this.outlineHoldStart = null;
        // 长按抬手会带一次 click / touchend，这段时间内不让它们再跳标题
        this.outlineHoldGuardUntil = Date.now() + 600;
        this.openGlobalOutline();
      }, OUTLINE_LONG_PRESS_MS);
      return;
    }
    const start = this.outlineHoldStart;
    if (!start) return;
    if (
      Math.abs(x - start.x) > OUTLINE_MOVE_TOL ||
      Math.abs(y - start.y) > OUTLINE_MOVE_TOL
    ) {
      this.cancelOutlineHold();
    }
  }

  private cancelOutlineHold() {
    window.clearTimeout(this.outlineHoldTimer);
    this.outlineHoldTimer = 0;
    this.outlineHoldStart = null;
  }

  /** 把大纲 / 卡片字号写进 CSS 变量，两处一起变 */
  applyOutlineFont() {
    const size = Math.min(20, Math.max(10, this.plugin.settings.outlineFontSize ?? 12));
    this.contentEl.style.setProperty("--ls-outline-font", size + "px");
    this.outlinePanel?.style.setProperty("--ls-outline-font", size + "px");
  }

  /** 过长标题是否单行省略：关掉时给面板加类，CSS 把标题夹成一行 */
  applyOutlineFullTitle() {
    const full = this.plugin.settings.outlineFullTitle !== false;
    this.outlinePanel?.toggleClass("lsr-outline-clamp-title", !full);
  }

  /** 标题间分割线：关掉时给面板加类，CSS 去掉行间横线 */
  applyOutlineDivider() {
    const show = this.plugin.settings.outlineDivider !== false;
    this.outlinePanel?.toggleClass("lsr-outline-no-divider", !show);
  }

  /**
   * 面板放在横条的左侧，右边缘跟着当前拉得最长的那条横条走：横条变长时面板左移让位，
   * 缩回时长面板再右移回去；上下对齐阅读区，不压住 Obsidian 右侧边栏。
   * 挂 body 用 fixed，所以这里把几何换算成 CSS 变量；阅读区还没布局好（测试桩 / 首帧）
   * 时退回 8px 贴视口。
   */
  private positionGlobalOutline(panel: HTMLElement) {
    const rect = this.readerEl?.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) {
      // 退回 CSS 里的默认 8px 贴视口（不写死内联变量）
      panel.style.removeProperty("--ls-outline-right");
      panel.style.removeProperty("--ls-outline-top");
      panel.style.removeProperty("--ls-outline-bottom");
      return;
    }
    const vw = activeDocument.documentElement.clientWidth || window.innerWidth;
    const vh = activeDocument.documentElement.clientHeight || window.innerHeight;
    const railRect = this.railEl?.getBoundingClientRect?.();
    // 横线右锚点 = 滑轨右缘 - 2px；滑轨还取不到时按阅读区右缘推 12+2px
    const anchor = railRect && railRect.width > 0 ? railRect.right - 2 : rect.right - 14;
    // 所有横条里最长的那条：面板右缘要停在它左边，横条伸缩时面板跟着左右让位
    let span = RAIL_LINE_BASE;
    for (const { dot } of this.railDotPositions) {
      const w = Number.parseFloat(dot.style.getPropertyValue("--rail-w")) || RAIL_LINE_BASE;
      if (w > span) span = w;
    }
    const panelW = panel.offsetWidth || Math.min(240, Math.max(0, vw - 32));
    const rightX = Math.max(panelW + 8, Math.min(vw - 8, anchor - span - 12));
    panel.style.setProperty(
      "--ls-outline-right",
      Math.max(8, Math.round(vw - rightX)) + "px"
    );
    panel.style.setProperty("--ls-outline-top", Math.max(8, Math.round(rect.top + 12)) + "px");
    panel.style.setProperty(
      "--ls-outline-bottom",
      Math.max(8, Math.round(vh - rect.bottom + 12)) + "px"
    );
  }

  /** 目录树：给每条算出父 id 与缩进层级，供折叠箭头使用 */
  private outlineTree(): { t: TocEntry; parent: string; depth: number }[] {
    const rows: { t: TocEntry; parent: string; depth: number }[] = [];
    const stack: { id: string; level: number }[] = [];
    for (const t of this.tocEntries) {
      const level = t.kind === "volume" ? 0 : t.level;
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      rows.push({ t, parent: stack.length ? stack[stack.length - 1].id : "", depth: stack.length });
      stack.push({ id: t.id, level });
    }
    return rows;
  }

  /** 面板当前高亮的条目：指针/手指停在横条上时跟那条横条，否则跟当前章节 */
  private outlineActiveId(): string {
    return this.outlineCursorId || this.tocJumpPinId || this.activeTocId;
  }

  /** 高亮并滚动到指定纲目：面板开着时随着指针/手指在横条上的滑动调用 */
  private focusOutlineRow(id: string, force = false) {
    const panel = this.outlinePanel;
    if (!panel || !id) return;
    if (!force && this.outlineCursorId === id) return;
    this.outlineCursorId = id;
    const list = panel.querySelector<HTMLElement>(".lsr-outline-list");
    if (!list) return;
    let target: HTMLElement | null = null;
    for (const row of Array.from(list.querySelectorAll<HTMLElement>(".lsr-outline-row"))) {
      const on = row.dataset.id === id;
      if (on) target = row;
      row.toggleClass("is-active", on);
    }
    if (target) this.scrollOutlineRowIntoView(list, target);
  }

  /**
   * 把高亮纲目滚进列表可视区：只在它跑出可视范围时做最小滚动，已经看得见就不动。
   * 以前每次把高亮条目滚到列表正中间，指针在相邻横条间移动时整列纲目会跟着上下挪，
   * 看起来一直在闪；改成最小滚动后，相邻条目都能看见时列表保持静止。
   */
  private scrollOutlineRowIntoView(list: HTMLElement, row: HTMLElement) {
    const ch = list.clientHeight;
    const listRect = ch > 0 ? list.getBoundingClientRect?.() : null;
    const rowRect = listRect ? row.getBoundingClientRect?.() : null;
    if (!listRect || !rowRect || !(listRect.height > 0)) {
      row.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      return;
    }
    const max = Math.max(0, list.scrollHeight - ch);
    const pad = 8;
    let next = list.scrollTop;
    if (rowRect.top < listRect.top + pad) {
      next = list.scrollTop - (listRect.top + pad - rowRect.top);
    } else if (rowRect.bottom > listRect.bottom - pad) {
      next = list.scrollTop + (rowRect.bottom - (listRect.bottom - pad));
    }
    next = Math.max(0, Math.min(max, Math.round(next)));
    if (Math.abs(list.scrollTop - next) > 0.5) list.scrollTop = next;
  }

  /** 这次按下是不是在操作滑轨本身（横条 / 滚动条滑块）：是的话不关大纲面板 */
  private railInteractionAt(ev: Event): boolean {
    const target = ev.target as Node | null;
    if (target && this.railEl?.contains(target)) return true;
    const pe = ev as PointerEvent;
    const x = Number(pe.clientX);
    const y = Number(pe.clientY);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    return !!this.railDotAt(x, y) || this.railThumbZone(x, y);
  }

  /** 大纲浮层：搜索 + 层级纲目 + 每条下的正文预览 + 设置按钮 */
  openGlobalOutline() {
    if (this.outlinePanel) return;
    const doc = activeDocument;
    const panel = doc.body.createDiv({ cls: "lsr-outline lsr-outline-enter" });
    panel.setAttr("role", "dialog");
    panel.setAttr("aria-label", "全局大纲");
    this.outlinePanel = panel;
    this.outlineCursorId = "";
    this.clearTocJumpPin();
    this.applyOutlineFont();
    this.applyOutlineFullTitle();
    this.applyOutlineDivider();

    const head = panel.createDiv({ cls: "lsr-outline-head" });
    const input = head.createEl("input", {
      cls: "lsr-outline-search",
      attr: { type: "text", placeholder: "搜索标题", "aria-label": "搜索标题" },
    });
    attachClearButton(head, input);
    const gear = head.createEl("button", {
      cls: "lsr-outline-gear",
      attr: { type: "button", "aria-label": "大纲设置", title: "大纲设置" },
    });
    setPluginIcon(gear, "settings", "⚙");
    gear.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.toggleOutlineSettings();
    });
    panel.createDiv({ cls: "lsr-outline-list" });
    input.addEventListener("input", () => {
      this.outlineQuery = input.value;
      this.renderOutlineList();
    });
    // 打开面板时保留横条焦点：横条继续随指针伸缩、面板跟着让位，只把纲目卡片收起。
    // 先按焦点算出对应的纲目，列表一渲染就高亮并滚到正确位置，不用滚两次。
    const focusY = this.railFocusY ?? (this.railPointerY >= 0 ? this.railPointerY : null);
    if (focusY !== null) this.updateRailFocus(focusY, false, this.railFocusByScroll);
    else this.updateRailFocus(null);
    if (!this.outlineCursorId) this.outlineCursorId = this.activeTocId;
    this.renderOutlineList();
    this.positionGlobalOutline(panel);
    // 打开这一拍先禁用过渡把位置定在最终处，下一帧再恢复过渡：
    // 否则面板会从 CSS 默认的贴右位置一路滑到目标位置，像是从最右边移过来。
    void panel.offsetWidth;
    window.requestAnimationFrame(() => {
      if (this.outlinePanel === panel) panel.removeClass("lsr-outline-enter");
    });

    // 打开它的长按还在路上：等这一拍过去再挂「点外面 / Esc 关闭」
    window.setTimeout(() => {
      if (this.outlinePanel !== panel) return;
      const out = (ev: Event) => {
        const target = ev.target as Node;
        // 设置浮层开着时：点它外面（齿轮本身除外，齿轮是开关）先收设置浮层，
        // 大纲保持打开；点整块面板外才关大纲。齿轮的 click 会自己 toggle。
        const settings = panel.querySelector<HTMLElement>(".lsr-outline-settings");
        const gear = panel.querySelector<HTMLElement>(".lsr-outline-gear");
        if (
          settings &&
          !settings.contains(target) &&
          !(gear && gear.contains(target))
        ) {
          settings.remove();
        }
        // 面板开着时鼠标/手指还能在横条和滑块上继续滑动来切换纲目，这一段不算「点外面」
        if (this.railInteractionAt(ev)) return;
        if (panel.contains(target)) return;
        this.closeGlobalOutline();
      };
      const key = (ev: KeyboardEvent) => {
        if (ev.key !== "Escape") return;
        ev.preventDefault();
        ev.stopPropagation();
        this.closeGlobalOutline();
      };
      this.outlineGuards = { out, key };
      doc.addEventListener("pointerdown", out, true);
      doc.addEventListener("keydown", key, true);
    }, 0);
  }

  closeGlobalOutline() {
    this.cancelOutlineHold();
    if (this.outlineGuards) {
      activeDocument.removeEventListener("pointerdown", this.outlineGuards.out, true);
      activeDocument.removeEventListener("keydown", this.outlineGuards.key, true);
      this.outlineGuards = null;
    }
    this.outlinePanel?.remove();
    this.outlinePanel = null;
    this.outlineQuery = "";
    this.outlineCursorId = "";
    this.outlineCollapsed.clear();
  }

  /** 重画大纲列表：折叠 / 搜索都走这里，列表节点本身复用 */
  private renderOutlineList() {
    const panel = this.outlinePanel;
    const list = panel?.querySelector<HTMLElement>(".lsr-outline-list");
    if (!list) return;
    list.empty();
    const rows = this.outlineTree();
    const byId = new Map(rows.map((r) => [r.t.id, r]));
    const childCount = new Map<string, number>();
    for (const r of rows) {
      if (r.parent) childCount.set(r.parent, (childCount.get(r.parent) ?? 0) + 1);
    }
    const isHidden = (row: (typeof rows)[number]) => {
      let parent = row.parent;
      while (parent) {
        if (this.outlineCollapsed.has(parent)) return true;
        parent = byId.get(parent)?.parent ?? "";
      }
      return false;
    };
    const q = this.outlineQuery.trim().toLowerCase();
    if (!rows.length) {
      list.createDiv({ cls: "lsr-outline-empty", text: "这篇没有标题层级。" });
      return;
    }
    const activeId = this.outlineActiveId();
    let shown = 0;
    let activeRow: HTMLElement | null = null;
    for (const row of rows) {
      if (q ? !row.t.text.toLowerCase().includes(q) : isHidden(row)) continue;
      shown++;
      const item = list.createDiv({
        cls: "lsr-outline-row" + (row.t.id === activeId ? " is-active" : ""),
        attr: { "data-id": row.t.id },
      });
      if (row.t.id === activeId) activeRow = item;
      item.style.paddingLeft = 8 + row.depth * 14 + "px";
      const hasKids = !q && (childCount.get(row.t.id) ?? 0) > 0;
      if (hasKids) {
        const twisty = item.createSpan({
          cls: "lsr-outline-twisty",
          text: this.outlineCollapsed.has(row.t.id) ? "▸" : "▾",
        });
        twisty.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (this.outlineCollapsed.has(row.t.id)) this.outlineCollapsed.delete(row.t.id);
          else this.outlineCollapsed.add(row.t.id);
          this.renderOutlineList();
        });
      } else {
        item.createSpan({ cls: "lsr-outline-twisty is-empty" });
      }
      const main = item.createDiv({ cls: "lsr-outline-main" });
      main.createDiv({ cls: "lsr-outline-title", text: row.t.text });
      main.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.outlineCursorId = row.t.id;
        this.jumpTo(row.t.id, true);
        if (!this.plugin.settings.outlineKeepOpen) this.closeGlobalOutline();
        else {
          this.renderOutlineList();
          this.focusOutlineRow(row.t.id, true);
        }
      });
    }
    if (!shown) {
      list.createDiv({ cls: "lsr-outline-empty", text: "没有匹配的标题。" });
    }
    if (activeRow) this.scrollOutlineRowIntoView(list, activeRow);
  }

  /** 齿轮按钮：展开 / 收起设置浮层（字号增减 + 点标题后是否保持打开） */
  private toggleOutlineSettings() {
    const panel = this.outlinePanel;
    if (!panel) return;
    const exist = panel.querySelector<HTMLElement>(".lsr-outline-settings");
    if (exist) {
      exist.remove();
      return;
    }
    // 与阅读设置浮层同一套样式（.lsr-pop）：贴齿轮下方，浮在纲目列表上方
    const box = createDiv({ cls: "lsr-pop lsr-outline-settings" });
    panel.appendChild(box);

    /** 数值行：标签 + − + 当前值 + + + ↺（↺ 恢复默认） */
    const fontRow = box.createDiv({ cls: "lsr-pop-row" });
    fontRow.createSpan({ cls: "lsr-pop-label", text: "字号" });
    const minus = fontRow.createEl("button", {
      cls: "lsr-pop-btn",
      text: "−",
      attr: { "aria-label": "减小字号" },
    });
    const value = fontRow.createSpan({
      cls: "lsr-pop-val",
      text: `${this.plugin.settings.outlineFontSize ?? 12} px`,
    });
    const plus = fontRow.createEl("button", {
      cls: "lsr-pop-btn",
      text: "+",
      attr: { "aria-label": "增大字号" },
    });
    const reset = fontRow.createEl("button", {
      cls: "lsr-pop-btn lsr-pop-reset",
      text: "↺",
      attr: { "aria-label": "恢复默认字号", title: "恢复默认字号（12 px）" },
    });
    const syncFont = () => {
      value.setText(`${this.plugin.settings.outlineFontSize ?? 12} px`);
      this.applyOutlineFont();
    };
    minus.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.plugin.bumpOutlineFontSize(-1);
      syncFont();
    });
    plus.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.plugin.bumpOutlineFontSize(1);
      syncFont();
    });
    reset.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.plugin.bumpOutlineFontSize(
        DEFAULT_SETTINGS.outlineFontSize - (this.plugin.settings.outlineFontSize ?? 12)
      );
      syncFont();
    });

    box.createDiv({ cls: "lsr-pop-sep" });

    /** 开关行：标签 + 开/关按钮（复用 .lsr-pop-toggle，与阅读设置一致） */
    const toggleRow = (
      label: string,
      get: () => boolean,
      key: "outlineKeepOpen" | "outlineFullTitle" | "outlineDivider",
      toggle: () => void
    ) => {
      const row = box.createDiv({ cls: "lsr-pop-row" });
      row.createSpan({ cls: "lsr-pop-label", text: label });
      const b = row.createEl("button", {
        cls: "lsr-pop-toggle" + (get() ? " is-on" : ""),
        text: get() ? "开" : "关",
      });
      b.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        toggle();
        if (key === "outlineFullTitle") this.applyOutlineFullTitle();
        if (key === "outlineDivider") this.applyOutlineDivider();
        const now = get();
        b.setText(now ? "开" : "关");
        b.toggleClass("is-on", now);
      });
      return b;
    };

    toggleRow(
      "显示完整标题",
      () => this.plugin.settings.outlineFullTitle !== false,
      "outlineFullTitle",
      () => this.plugin.toggleOutlineFullTitle()
    );
    toggleRow(
      "保持纲目打开",
      () => !!this.plugin.settings.outlineKeepOpen,
      "outlineKeepOpen",
      () => this.plugin.toggleOutlineKeepOpen()
    );
    toggleRow(
      "显示分割线",
      () => this.plugin.settings.outlineDivider !== false,
      "outlineDivider",
      () => this.plugin.toggleOutlineDivider()
    );
  }

  // ---------------------------------------------------------------- 阅读历史

  /** 命令面板入口：没有锚点按钮时贴在右上角 */
  showHistory() {
    this.openHistoryPanel();
  }

  private openHistoryPanel(anchor?: HTMLElement) {
    const exist = this.contentEl.querySelector(".lsr-hist");
    if (exist) {
      exist.remove();
      return;
    }
    const pop = this.contentEl.createDiv({ cls: "lsr-pop lsr-hist" });
    const base = this.contentEl.getBoundingClientRect();
    if (anchor?.isConnected) {
      const rect = anchor.getBoundingClientRect();
      pop.style.top = Math.max(6, rect.bottom - base.top + 6) + "px";
      pop.style.right =
        Math.min(Math.max(8, base.right - rect.right), Math.max(8, base.width - 308)) + "px";
    } else {
      pop.addClass("lsr-pop-pin");
    }
    const head = pop.createDiv({ cls: "lsr-hist-head" });
    head.createSpan({ text: "阅读历史" });
    head.createSpan({
      cls: "lsr-hist-n",
      text: String(Array.isArray(this.plugin.history) ? this.plugin.history.length : 0),
    });

    const list = pop.createDiv({ cls: "lsr-hist-list" });
    const history = Array.isArray(this.plugin.history) ? this.plugin.history : [];
    if (!history.length) {
      list.createDiv({ cls: "lsr-hist-empty", text: "还没有阅读记录" });
    }
    // 当前在读的那本要标出来：打开历史后一眼能看出自己在哪本上
    const currentPath = this.currentBook?.path ?? "";
    for (const rec of history.slice(0, 30)) {
      const book = this.plugin.library?.byPath?.get(rec.path);
      const title =
        book?.title ??
        rec.path.split("/").pop()?.replace(/\.md$/, "") ??
        rec.path;
      const pct =
        rec.maxScroll > 0 ? Math.round(Math.min(100, Math.max(0, (rec.scroll / rec.maxScroll) * 100))) : 0;
      const date = rec.at
        ? new Date(rec.at).toLocaleString("zh-CN", {
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "较早";
      const isCurrent = !!currentPath && rec.path === currentPath;
      const item = list.createDiv({
        cls: "lsr-hist-item" + (book ? "" : " is-missing") + (isCurrent ? " is-current" : ""),
        attr: { title: rec.path },
      });
      if (isCurrent) item.setAttr("aria-current", "true");
      const text = item.createDiv({ cls: "lsr-hist-main" });
      text.createDiv({ cls: "lsr-hist-title", text: title });
      text.createDiv({
        cls: "lsr-hist-meta",
        text: `${book?.cat ?? ""} · 读到 ${pct}% · ${date}`,
      });

      // 右侧「更多」：和书库书行同一套操作，另加「从历史中移除」
      const moreBtn = item.createEl("button", {
        cls: "lsr-hist-more clickable-icon",
        attr: { "aria-label": `更多操作：${title}`, title: "更多操作" },
      });
      setPluginIcon(moreBtn, "more-horizontal", "⋯");
      for (const evt of ["pointerdown", "pointerup", "click", "contextmenu"]) {
        moreBtn.addEventListener(evt, (e: Event) => e.stopPropagation());
      }
      const refreshAfterForget = () => {
        const n = pop.querySelector(".lsr-hist-n");
        if (n) n.setText(String(this.plugin.history.length));
        if (!this.plugin.history.length) {
          list.empty();
          list.createDiv({ cls: "lsr-hist-empty", text: "还没有阅读记录" });
        } else {
          item.remove();
        }
      };
      const openMore = () => this.openHistoryMenu(moreBtn, rec.path, book, title, refreshAfterForget);
      moreBtn.addEventListener("click", (e) => {
        e.preventDefault();
        openMore();
      });

      if (!book) continue;

      // 单击 = 在当前阅读器标签页里切过去；长按 = 另开一个标签页；右键 = 行末「更多」
      item.setAttribute("title", "单击切换到当前标签页 · 长按在新标签页打开 · 右键更多操作");
      let timer = 0;
      let fired = false;
      let startX = 0;
      let startY = 0;
      const clearTimer = () => {
        if (timer) window.clearTimeout(timer);
        timer = 0;
      };
      const openAnother = () => {
        fired = true;
        pop.remove();
        void this.plugin.openInNewTab?.(book, { fromHistory: true });
      };
      item.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        fired = false;
        startX = e.clientX;
        startY = e.clientY;
        clearTimer();
        timer = window.setTimeout(() => {
          timer = 0;
          openAnother();
        }, 450);
      });
      item.addEventListener("pointermove", (e) => {
        if (timer && Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 10) clearTimer();
      });
      item.addEventListener("pointerup", clearTimer);
      item.addEventListener("pointercancel", clearTimer);
      item.addEventListener("pointerleave", clearTimer);
      item.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        clearTimer();
        fired = true;
        openMore();
      });
      item.addEventListener("click", () => {
        if (fired) {
          fired = false;
          return;
        }
        pop.remove();
        void this.plugin.activateReader?.(book, { fromHistory: true });
      });
    }

    const foot = pop.createDiv({ cls: "lsr-hist-foot" });
    const clear = foot.createEl("button", { cls: "lsr-hist-clear", text: "清空历史" });
    clear.addEventListener("click", () => {
      this.plugin.clearHistory?.();
      pop.remove();
    });
    const close = (ev: MouseEvent) => {
      // 行末「更多」的菜单挂在 body 上，点菜单里的东西不算「点外面」
      if ((ev.target as HTMLElement | null)?.closest?.(".ls-pop")) return;
      if (!pop.contains(ev.target as Node)) {
        pop.remove();
        activeDocument.removeEventListener("mousedown", close);
      }
    };
    window.setTimeout(() => activeDocument.addEventListener("mousedown", close), 0);
  }

  /** 历史条目的「更多」：与书库书行同一套操作，多一项「从历史中移除」 */
  private openHistoryMenu(
    anchor: HTMLElement,
    path: string,
    book: BookMeta | undefined,
    title: string,
    forget: () => void
  ) {
    const inShelf = (this.plugin.settings.readingNow ?? []).includes(path);
    const items: PopupItem[] = [];
    if (book) {
      items.push({
        icon: inShelf ? "book-minus" : "book-plus",
        label: inShelf ? "移出「正在阅读」" : "加入「正在阅读」",
        onClick: () => void this.plugin.toggleReadingNow(path),
      });
      items.push({
        icon: "share",
        label: "分享 md 文档",
        onClick: () => void this.plugin.shareBooks([book], title),
      });
      items.push({
        icon: "external-link",
        label: "在新标签页打开",
        onClick: () => void this.plugin.openInNewTab(book, { fromHistory: true }),
      });
    }
    items.push({
      icon: "history",
      label: "从历史中移除",
      onClick: () => {
        this.plugin.forgetHistory?.(path);
        forget();
      },
    });
    if (book) {
      items.push({
        icon: "eye-off",
        label: "忽略这本书",
        danger: true,
        sep: true,
        onClick: () => void this.plugin.addIgnoreBook(path),
      });
    }
    showPopup(anchor, items, title, book?.cat || path);
  }

  // ---------------------------------------------------------------- 本文检索

  private clearMarks() {
    if (!this.bodyEl) return;
    for (const m of this.marks) {
      const parent = m.parentNode;
      if (!parent) continue;
      parent.replaceChild(activeDocument.createTextNode(m.textContent ?? ""), m);
      parent.normalize();
    }
    this.marks = [];
    this.markIndex = -1;
    this.updateCounter();
  }

  /**
   * 从检索结果跳进来：有行号就先滚到那一段，再把全文所有命中标出来。
   * 高亮是结果而不是到达手段——不能再像以前那样「先全文标完、再挑一处滚过去」。
   */
  private locateQuery(query: string, context: string, line: number) {
    if (!query || !this.bodyEl) return;
    this.inQuery = query;
    this.doSearch(query, context, line);
  }

  /** 清洗后正文的第 n 行落在哪个渲染块上（轻量渲染的块带 data-lsr-line） */
  private elementAtLine(line: number): HTMLElement | null {
    if (line < 0 || !this.bodyEl) return null;
    let best: HTMLElement | null = null;
    let bestLine = -1;
    for (const el of Array.from(this.bodyEl.querySelectorAll<HTMLElement>("[data-lsr-line]"))) {
      const ln = Number(el.dataset.lsrLine ?? -1);
      if (ln <= line && ln > bestLine) {
        best = el;
        bestLine = ln;
      }
    }
    return best;
  }

  /** 直接把某一段顶到视口上方四分之一处，不等高亮结果 */
  private scrollToLine(el: HTMLElement) {
    const reader = this.readerEl;
    if (!reader) return;
    const y =
      el.getBoundingClientRect().top -
      reader.getBoundingClientRect().top +
      reader.scrollTop -
      reader.clientHeight / 4;
    reader.addClass("lsr-instant");
    reader.scrollTo({ top: Math.max(0, y), behavior: "auto" });
    reader.removeClass("lsr-instant");
    this.updateStatus();
  }

  /** 在正文里查找并高亮；空格分隔的多个关键词全部标出。targetLine 是检索命中的行号 */
  private doSearch(rawQuery: string, context: string, targetLine = -1) {
    const terms = parseTerms(rawQuery);
    this.inQuery = rawQuery;
    this.clearMarks();
    if (!terms.length || !this.bodyEl) {
      this.updateCounter();
      return;
    }

    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(terms.map(esc).join("|"), "gi");
    const limit = this.largeDoc ? MAX_MARKS_LARGE : MAX_MARKS;
    const walker = activeDocument.createTreeWalker(this.bodyEl, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest("mark.lsr-mark")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    const nodes: Text[] = [];
    let n: Node | null = walker.nextNode();
    while (n) {
      nodes.push(n as Text);
      n = walker.nextNode();
    }

    for (const node of nodes) {
      if (this.marks.length >= limit) break;
      const text = node.nodeValue ?? "";
      if (!text) continue;
      re.lastIndex = 0;
      const frag = createFragment();
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) && this.marks.length < limit) {
        const len = m[0].length;
        if (!len) {
          re.lastIndex++;
          continue;
        }
        const idx = m.index;
        if (idx > last) frag.appendChild(activeDocument.createTextNode(text.slice(last, idx)));
        const mark = createEl("mark", { cls: "lsr-mark", text: m[0] });
        frag.appendChild(mark);
        this.marks.push(mark);
        last = idx + len;
      }
      if (!frag.childNodes.length) continue; // 本节点没命中，保持原样
      if (last < text.length) frag.appendChild(activeDocument.createTextNode(text.slice(last)));
      node.parentNode?.replaceChild(frag, node);
    }

    if (!this.marks.length) {
      this.updateCounter();
      return;
    }

    // 挑起点：有行号直接落到那一段；没有才退回「上下文 + 关键词」匹配
    let start = 0;
    const target = targetLine >= 0 ? this.elementAtLine(targetLine) : null;
    if (target) {
      this.scrollToLine(target);
      const idx = this.marks.findIndex((m) => target.contains(m));
      if (idx >= 0) start = idx;
    } else {
      const ctx = context.trim();
      if (ctx) {
        const probe = ctx.slice(-12);
        const hit = this.marks.findIndex((m) => {
          const p = m.closest("p, li, blockquote, td");
          return !!p && (p.textContent ?? "").includes(probe);
        });
        if (hit >= 0) start = hit;
      }
    }

    this.markIndex = start;
    this.updateCounter();
    if (target) {
      // 已经按行号滚到位了：标出当前这一处即可，别再滚第二次
      for (const el of this.marks) el.removeClass("is-current");
      this.marks[start]?.addClass("is-current");
    } else {
      this.scrollToMark(start, true);
    }
  }

  private stepMark(delta: number) {
    if (!this.marks.length) return;
    const next = (this.markIndex + delta + this.marks.length) % this.marks.length;
    this.markIndex = next;
    this.updateCounter();
    this.scrollToMark(next, false);
  }

  private scrollToMark(index: number, first: boolean) {
    const m = this.marks[index];
    if (!m || !this.readerEl) return;
    const reader = this.readerEl;
    const y = m.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop - reader.clientHeight / 3;
    reader.scrollTo({ top: Math.max(0, y), behavior: first ? "auto" : "smooth" });
    this.updateStatus();
    for (const el of this.marks) el.removeClass("is-current");
    m.addClass("is-current");
  }

  private updateCounter() {
    if (!this.finderCounter) return;
    if (!this.marks.length) this.finderCounter.setText(this.inQuery.trim() ? "0" : "");
    else this.finderCounter.setText(`${this.markIndex + 1}/${this.marks.length}`);
  }

  // ------------------------------------------------------------ 划词工具条

  /**
   * 全平台统一：只读浏览器原生选区，绝不改写它。
   * 之前在 selectionchange 里 removeAllRanges() 去抢系统菜单，结果安卓只能选一个字、
   * iOS 拖选时工具条上下闪；系统选区交给系统，选区本身才稳。
   */
  private scheduleSelectionBar() {
    // 每次变化都重开计时：拖选过程中一次都不定位，停手 220ms 后才浮出
    window.clearTimeout(this.selTimer);
    this.selTimer = window.setTimeout(() => {
      this.selTimer = 0;
      this.syncSelectionBar();
    }, SEL_BAR_SETTLE_MS);
  }

  /** 从浏览器现读选区：只认落在正文里、非空、且不是工具条自己的选区 */
  private liveSelection(): { range: Range; text: string } | null {
    const body = this.bodyEl;
    if (!body) return null;
    const sel = activeDocument.getSelection?.();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const node = range.commonAncestorContainer;
    if (!body.contains(node)) return null;
    if (this.selBarEl?.contains(node)) return null;
    if (this.fmtBarEl?.contains(node)) return null;
    const text = sel.toString().trim();
    return text ? { range, text } : null;
  }

  /** 工具条动作取文字：优先现读，原生选区刚被系统清掉时用停稳时的快照兜底 */
  private currentSelection(): { range: Range; text: string } | null {
    const live = this.liveSelection();
    if (live) return live;
    const snap = this.selSnapshot;
    const body = this.bodyEl;
    if (!snap || !body) return null;
    try {
      return body.contains(snap.range.commonAncestorContainer) ? snap : null;
    } catch {
      return null;
    }
  }

  private syncSelectionBar() {
    const live = this.liveSelection();
    if (!live) {
      this.hideSelBar();
      return;
    }
    // 位置只在工具条从隐藏到显示时算一次；之后拖手柄扩展选区也不重定位，杜绝闪动
    if (!this.selBarEl || this.selBarEl.classList.contains("lsr-hidden")) {
      this.showSelBar(live.range);
    }
    this.selSnapshot = { range: live.range, text: live.text };
  }

  /** 工具条只建一次，挂在 body 上：正文容器是滚动区，放里面会被裁掉 */
  private ensureSelBar(): HTMLElement {
    const old = this.selBarEl;
    if (old?.isConnected) return old;
    const bar = createDiv();
    bar.className = "lsr-sel-bar lsr-hidden";
    const add = (kind: FormatKind | "copy", icon: string, label: string, fallback: string) => {
      const btn = createEl("button");
      btn.className = "lsr-sel-btn";
      btn.setAttribute("type", "button");
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label);
      const ico = btn.createSpan({ cls: "lsr-sel-icon" });
      setPluginIcon(ico, icon, fallback);
      btn.createSpan({ cls: "lsr-sel-label", text: label });
      // 按下按钮不能把选区取消掉，否则「选中→点按钮」这条路直接断掉
      for (const evt of ["pointerdown", "mousedown"]) {
        btn.addEventListener(evt, (e: Event) => e.preventDefault());
      }
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        void this.runSelectionAction(kind);
      });
      bar.appendChild(btn);
    };
    add("copy", "copy", "复制", "⧉");
    add("highlight", "highlighter", "高亮", "▮");
    add("strike", "strikethrough", "删除线", "S");
    add("underline", "underline", "下划线", "U");
    add("bold", "bold", "加粗", "B");
    activeDocument.body.appendChild(bar);
    this.selBarEl = bar;
    return bar;
  }

  /**
   * 只有 iOS 的系统选区菜单禁不掉，工具条钉在屏幕底部和它错开；
   * 安卓没有这个菜单（用户实测），和桌面一样贴着选区更好点。
   * 这里只决定工具条位置，选区本身全平台交给系统处理。
   */
  private isBottomBar(): boolean {
    return this.isTouchLayout() && !Platform.isAndroidApp;
  }

  /** 触屏设备：只决定工具条放在哪里，不参与选区处理（选区全平台交给系统） */
  private isTouchLayout(): boolean {
    try {
      // 手机 / 平板是「无 hover + 粗指针」；触屏笔记本鼠标为主，不能误判成手机
      if (window.matchMedia?.("(hover: none) and (pointer: coarse)")?.matches) return true;
    } catch {
      /* 老 WebView 没有 matchMedia，继续看触摸能力 */
    }
    const nav = typeof navigator !== "undefined" ? navigator : null;
    const touchWindow = window as Window & { ontouchstart?: unknown };
    // maxTouchPoints>0 的触屏笔记本仍以鼠标为主，必须同时真有 touchstart 处理器才算
    return (
      !!nav &&
      (nav.maxTouchPoints ?? 0) > 0 &&
      typeof touchWindow.ontouchstart === "function"
    );
  }

  private showSelBar(range: Range) {
    const bar = this.ensureSelBar();
    // 先显示再量尺寸：隐藏时 offsetWidth 是 0，算出来会贴边
    bar.removeClass("lsr-hidden");
    const vw = window.innerWidth || 800;
    const w = bar.offsetWidth || 220;

    if (this.isBottomBar()) {
      // iOS：钉在屏幕底部中央。系统菜单在选区附近弹，两边不重叠；
      // 位置固定，拖选、滚动时弹窗都不会上下闪。
      bar.style.removeProperty("top");
      bar.style.removeProperty("bottom");
      bar.addClass("lsr-sel-bar-fixed");
      bar.style.left = `${Math.round(Math.max(8, (vw - w) / 2))}px`;
      return;
    }

    // 桌面：贴选区上方，上面没地方就翻到下方
    bar.removeClass("lsr-sel-bar-fixed");
    let rects: DOMRect[] = [];
    try {
      rects = Array.from(range.getClientRects?.() ?? []);
    } catch {
      rects = [];
    }
    const hits = rects.filter((r) => r && (r.width > 0 || r.height > 0));
    if (!hits.length) {
      try {
        const fallback = range.getBoundingClientRect?.();
        if (fallback) hits.push(fallback);
      } catch {
        /* 量不到就不乱贴一个角 */
      }
    }
    if (!hits.length) return;
    const rect = hits[hits.length - 1];
    const h = bar.offsetHeight || 34;
    const vh = window.innerHeight || 600;
    const left = rect.left + rect.width / 2 - w / 2;
    let top = rect.top - h - SEL_BAR_GAP;
    if (top < 8) top = rect.bottom + SEL_BAR_GAP;
    bar.style.left = `${Math.round(Math.max(8, Math.min(left, Math.max(8, vw - w - 8))))}px`;
    bar.style.top = `${Math.round(Math.max(8, Math.min(top, Math.max(8, vh - h - 8))))}px`;
  }

  private hideSelBar(detach = false) {
    this.selSnapshot = null;
    const bar = this.selBarEl;
    if (!bar) return;
    bar.addClass("lsr-hidden");
    if (detach) {
      bar.remove();
      this.selBarEl = null;
    }
  }

  // ------------------------------------------- 点到已有格式：弹「取消…」小条

  /** 格式小条 / 划词工具条共用的按钮顺序与图标（和截图保持一致） */
  private static readonly FORMAT_BUTTONS: Array<{ kind: FormatKind; icon: string; fallback: string }> = [
    { kind: "highlight", icon: "highlighter", fallback: "▮" },
    { kind: "strike", icon: "strikethrough", fallback: "S" },
    { kind: "underline", icon: "underline", fallback: "U" },
    { kind: "bold", icon: "bold", fallback: "B" },
  ];

  /** 渲染出来的标签 → 对应的行内标记类型（检索高亮用的 <mark class="lsr-mark"> 不算） */
  private static readonly FORMAT_TAGS: Record<string, FormatKind> = {
    MARK: "highlight",
    STRONG: "bold",
    B: "bold",
    DEL: "strike",
    S: "strike",
    STRIKE: "strike",
    U: "underline",
    INS: "underline",
  };

  /** 点在加粗 / 高亮 / 删除线 / 下划线的文字上：弹一条「取消…」，不用先选中 */
  private onBodyClick(evt: MouseEvent) {
    const body = this.bodyEl;
    const target = evt.target as HTMLElement | null;
    if (!body || !target || !body.contains(target)) return;
    // 正文里的链接优先：点击双链跳转、外链交给系统浏览器、页内锚点滚到目标
    const anchor = target.closest<HTMLAnchorElement>("a");
    if (anchor && body.contains(anchor)) {
      this.handleBodyLinkClick(anchor, evt);
      return;
    }
    // 已经选了字：这次点击是划词的那一刻，交给划词工具条
    const sel = activeDocument.getSelection?.();
    if (sel && !sel.isCollapsed) return;
    // 链接、检索高亮、脚注里的文字不当作可取消的格式
    if (target.closest("a, button, .ls-hit, .lsr-mark, .lsr-footnote, .internal-link")) return;
    const hit = this.findFormatted(target);
    if (!hit) {
      this.hideFmtBar();
      return;
    }
    this.hideSelBar();
    this.showFmtBar(hit, evt);
  }

  /**
   * 阅读区正文是自定义视图，MarkdownRenderer 只负责把链接标签画出来：
   * 内部双链要自己调 workspace.openLinkText，外链交给系统浏览器，
   * 页内锚点（脚注等）则让阅读区滚过去，不能把整个 Obsidian 窗口带走。
   */
  private handleBodyLinkClick(anchor: HTMLAnchorElement, evt: MouseEvent) {
    const href = (
      anchor.getAttribute("data-href") ||
      anchor.getAttribute("href") ||
      ""
    ).trim();
    if (!href) return;
    const sourcePath = this.currentBook?.path ?? "";
    if (href.startsWith("#")) {
      evt.preventDefault();
      evt.stopPropagation();
      this.scrollToBodyAnchor(href.slice(1));
      return;
    }
    if (
      anchor.classList.contains("internal-link") ||
      anchor.hasAttribute("data-href")
    ) {
      evt.preventDefault();
      evt.stopPropagation();
      const newLeaf = evt.ctrlKey || evt.metaKey;
      void this.app.workspace.openLinkText(href, sourcePath, newLeaf);
      return;
    }
    if (anchor.classList.contains("external-link") || EXTERNAL_LINK_RE.test(href)) {
      evt.preventDefault();
      evt.stopPropagation();
      window.open(href, "_blank", "noopener");
    }
  }

  /** 把正文里的页内锚点（如脚注 #fn1）滚到阅读区顶部附近 */
  private scrollToBodyAnchor(raw: string) {
    const reader = this.readerEl;
    if (!reader) return;
    let id = raw;
    try {
      id = decodeURIComponent(raw);
    } catch {
      /* 保留原始 id */
    }
    const target = activeDocument.getElementById(id);
    if (!target || !reader.contains(target)) return;
    const y =
      target.getBoundingClientRect().top -
      reader.getBoundingClientRect().top +
      reader.scrollTop -
      12;
    reader.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
  }

  /** 鼠标停在双链上时触发 Obsidian 核心的页面预览（悬停浮窗） */
  private onBodyLinkHover(evt: MouseEvent) {
    const target = evt.target as HTMLElement | null;
    if (!target) return;
    const body = this.bodyEl;
    if (!body || !body.contains(target)) return;
    const anchor = target.closest<HTMLAnchorElement>("a.internal-link");
    if (!anchor || !body.contains(anchor)) return;
    const href = (
      anchor.getAttribute("data-href") ||
      anchor.getAttribute("href") ||
      ""
    ).trim();
    if (!href || href.startsWith("#")) return;
    // 在链接内部不同文字节点间移动不重复触发
    const related = evt.relatedTarget as Node | null;
    if (related && anchor.contains(related)) return;
    const workspace = this.app?.workspace as
      | { trigger?: (name: string, ...data: unknown[]) => void }
      | undefined;
    if (typeof workspace?.trigger !== "function") return;
    workspace.trigger("hover-link", {
      event: evt,
      source: "preview",
      hoverParent: this,
      targetEl: anchor,
      linktext: href,
      sourcePath: this.currentBook?.path ?? "",
    });
  }

  /**
   * 把阅读区里的嵌入图片 / 音频 / 视频补成真正可见、可播放的元素。
   *
   * 两条来源：
   *  1. 轻量渲染（大文档）输出的 `.lsr-embed` 占位块，只有目标路径；
   *  2. MarkdownRenderer 画出的 `.internal-embed` 空壳（自定义视图没有阅读视图的
   *     内嵌加载器，图片、音频、视频都可能只是一个空 div / 未解析的相对地址）。
   * 顺手把正文里相对路径的 <img> 也解析成 vault 资源地址。
   */
  private enhanceBodyEmbeds(body: HTMLElement) {
    const sourcePath = this.currentBook?.path ?? "";
    const resourceOf = (file: { path?: string } | null | undefined): string => {
      if (!file) return "";
      if (typeof this.app.vault?.getResourcePath === "function") {
        try {
          const src = this.app.vault.getResourcePath(file as never);
          if (src) return src;
        } catch {
          /* 退回适配器解析 */
        }
      }
      const adapter = this.app.vault?.adapter as
        | { getResourcePath?: (path: string) => string }
        | undefined;
      if (file.path && typeof adapter?.getResourcePath === "function") {
        try {
          return adapter.getResourcePath(file.path) || "";
        } catch {
          /* 找不到资源就返回空 */
        }
      }
      return "";
    };
    const resolveMediaSrc = (raw: string): string => {
      const target = raw.split("|")[0].split("#")[0].trim();
      if (!target) return "";
      if (MEDIA_SCHEME_RE.test(target)) return target;
      let decoded = target;
      try {
        decoded = decodeURIComponent(target);
      } catch {
        /* 不是合法编码就按原样找 */
      }
      const tries = decoded !== target ? [target, decoded] : [target];
      for (const t of tries) {
        const file = this.app.metadataCache?.getFirstLinkpathDest?.(t, sourcePath);
        const src = resourceOf(file);
        if (src) return src;
      }
      // Markdown 里常见的相对写法（../images/x.jpg）：按当前书所在目录拼出 vault 路径
      const dir = sourcePath.includes("/") ? sourcePath.slice(0, sourcePath.lastIndexOf("/")) : "";
      const baseParts = dir ? dir.split("/") : [];
      const adapter = this.app.vault?.adapter as
        | { getResourcePath?: (path: string) => string }
        | undefined;
      for (const t of tries) {
        const parts = t.startsWith("/") ? [] : baseParts.slice();
        for (const seg of t.split("/")) {
          if (!seg || seg === ".") continue;
          if (seg === "..") parts.pop();
          else parts.push(seg);
        }
        const rel = parts.join("/");
        if (!rel) continue;
        const abs = this.app.vault?.getAbstractFileByPath?.(rel);
        const src = resourceOf(abs);
        if (src) return src;
        if (typeof adapter?.getResourcePath === "function") {
          try {
            const got = adapter.getResourcePath(rel);
            if (got) return got;
          } catch {
            /* 继续尝试下一个候选 */
          }
        }
      }
      return "";
    };
    const mediaKind = (raw: string): "audio" | "video" | "image" | "" => {
      const target = raw.split("|")[0].split("#")[0].split("?")[0].trim();
      const dot = target.lastIndexOf(".");
      if (dot < 0) return "";
      const ext = target.slice(dot + 1).toLowerCase();
      if (IMAGE_EMBED_EXTS.has(ext)) return "image";
      if (AUDIO_EMBED_EXTS.has(ext)) return "audio";
      if (VIDEO_EMBED_EXTS.has(ext)) return "video";
      return "";
    };
    const ensureControls = (media: HTMLMediaElement) => {
      if (!media.hasAttribute("controls")) media.setAttribute("controls", "");
      if (!media.hasAttribute("preload")) media.setAttribute("preload", "metadata");
      if (media.tagName === "VIDEO" && !media.hasAttribute("playsinline")) {
        media.setAttribute("playsinline", "");
      }
      media.classList.add("lsr-media");
    };

    // 1. 嵌入容器：轻量渲染占位块 + MarkdownRenderer 空壳，图片 / 音视频一并补全
    const embeds = Array.from(
      body.querySelectorAll<HTMLElement>(".lsr-embed, .internal-embed, .media-embed, .file-embed")
    );
    for (const el of embeds) {
      const raw = (
        el.getAttribute("data-lsr-embed") ||
        el.getAttribute("src") ||
        el.getAttribute("data-src") ||
        ""
      ).trim();
      const alias = (el.getAttribute("data-lsr-embed-alias") || "").trim();
      const kind = mediaKind(raw);
      if (!kind) continue;
      if (kind === "image") {
        let img = el.querySelector<HTMLImageElement>("img");
        if (!img) {
          const src = resolveMediaSrc(raw);
          if (!src) continue;
          img = createEl("img");
          img.setAttribute("src", src);
          const base = raw.split("|")[0].split("#")[0].split("/").pop() ?? "";
          const alt = alias && !/^(?:\d+|\d+x\d+)$/.test(alias) ? alias : base;
          img.setAttribute("alt", alt);
          // `![[图.jpg|300]]` 的别名是像素宽度；`![[图.jpg|说明]]` 的别名当 alt
          if (/^\d+$/.test(alias)) img.style.setProperty("width", `${alias}px`);
          el.appendChild(img);
        } else {
          const current = img.getAttribute("src") || "";
          if (!current || !MEDIA_SCHEME_RE.test(current)) {
            const src = resolveMediaSrc(current || raw);
            if (src) img.setAttribute("src", src);
          }
          if (alias && !img.getAttribute("alt")) {
            img.setAttribute("alt", /^(?:\d+|\d+x\d+)$/.test(alias) ? baseName(raw) : alias);
          }
        }
        el.classList.add("lsr-image-embed");
        continue;
      }
      const existing = el.querySelector<HTMLMediaElement>("audio, video");
      if (existing) {
        ensureControls(existing);
        const current = existing.getAttribute("src") || "";
        if (!current || !MEDIA_SCHEME_RE.test(current)) {
          const src = resolveMediaSrc(current || raw);
          if (src) existing.setAttribute("src", src);
        }
        el.classList.add("lsr-media-embed");
        continue;
      }
      const src = resolveMediaSrc(raw);
      if (!src) continue;
      const media = createEl(kind);
      ensureControls(media);
      media.setAttribute("src", src);
      while (el.firstChild) el.removeChild(el.firstChild);
      el.appendChild(media);
      el.classList.add("lsr-media-embed");
    }

    // 2. 直接渲染出来的 audio / video（例如 Markdown 里的 HTML 标签）：相对地址同样解析
    const medias = Array.from(body.querySelectorAll<HTMLMediaElement>("audio, video"));
    for (const media of medias) {
      if (media.classList.contains("lsr-media")) continue;
      ensureControls(media);
      const raw = media.getAttribute("src") || "";
      if (raw && !MEDIA_SCHEME_RE.test(raw)) {
        const src = resolveMediaSrc(raw);
        if (src) media.setAttribute("src", src);
      }
    }

    // 3. 普通 <img>（![说明](相对路径)）：相对地址 / URL 编码同样解析成 vault 资源
    const images = Array.from(body.querySelectorAll<HTMLImageElement>("img"));
    for (const img of images) {
      const raw = (img.getAttribute("src") || "").trim();
      if (raw && !MEDIA_SCHEME_RE.test(raw)) {
        const src = resolveMediaSrc(raw);
        if (src) img.setAttribute("src", src);
      }
    }

    function baseName(raw: string): string {
      return raw.split("|")[0].split("#")[0].split("/").pop() ?? "";
    }
  }

  /**
   * 从点击处往上找这一截文字已有的全部格式。
   * 只认可见文字完全相同的祖先：`<strong>前文 <mark>甲</mark></strong>` 里点「甲」，
   * 不能把它当成整段 strong 都带高亮。
   */
  private findFormatted(
    target: HTMLElement
  ): { text: string; el: HTMLElement; kinds: Set<FormatKind> } | null {
    const body = this.bodyEl;
    let el: HTMLElement | null = target;
    let inner: { text: string; el: HTMLElement } | null = null;
    const kinds = new Set<FormatKind>();
    while (el && el !== body) {
      const kind = ReaderView.FORMAT_TAGS[el.tagName];
      if (kind) {
        const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
        if (text) {
          if (!inner) inner = { text, el };
          if (text === inner.text) kinds.add(kind);
        }
      }
      el = el.parentElement;
    }
    return inner ? { ...inner, kinds } : null;
  }

  private showFmtBar(
    hit: { text: string; el: HTMLElement; kinds: Set<FormatKind> },
    evt: MouseEvent
  ) {
    this.fmtHit = { text: hit.text, anchor: this.elementAnchor(hit.el, hit.text), kinds: hit.kinds };
    let bar = this.fmtBarEl;
    if (!bar || !bar.isConnected) {
      bar = activeDocument.createElement("div");
      bar.className = "lsr-sel-bar lsr-fmt-bar lsr-hidden";
      activeDocument.body.appendChild(bar);
      this.fmtBarEl = bar;
    }
    bar.empty();
    const addButton = (label: string, icon: string, fallback: string, onClick: () => void) => {
      const btn = createEl("button");
      btn.className = "lsr-sel-btn";
      btn.setAttribute("type", "button");
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label);
      const ico = btn.createSpan({ cls: "lsr-sel-icon" });
      setPluginIcon(ico, icon, fallback);
      btn.createSpan({ cls: "lsr-sel-label", text: label });
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      });
      bar.appendChild(btn);
    };

    // 和划词工具条同一排项目：复制 + 四种格式；已有的那种显示「取消XX」
    const text = hit.text;
    addButton("复制", "copy", "⧉", () => {
      this.hideFmtBar();
      void copyPlainText(text).then((ok) => {
        new Notice(ok ? "已复制这段文字" : "复制失败，请用系统菜单复制");
      });
    });
    for (const item of ReaderView.FORMAT_BUTTONS) {
      const on = hit.kinds.has(item.kind);
      const label = on ? `取消${FORMAT_LABEL[item.kind]}` : FORMAT_LABEL[item.kind];
      addButton(label, item.icon, item.fallback, () => void this.runFmtAction(item.kind));
    }

    // 先显示再量尺寸，隐藏时 offsetWidth 是 0
    bar.removeClass("lsr-hidden");
    const w = bar.offsetWidth || 120;
    const h = bar.offsetHeight || 34;
    const vw = window.innerWidth || 800;
    const vh = window.innerHeight || 600;
    let left = evt.clientX - w / 2;
    left = Math.max(8, Math.min(left, Math.max(8, vw - w - 8)));
    let top = evt.clientY - h - 10;
    if (top < 8) top = evt.clientY + 14;
    top = Math.max(8, Math.min(top, Math.max(8, vh - h - 8)));
    bar.style.left = `${Math.round(left)}px`;
    bar.style.top = `${Math.round(top)}px`;
  }

  /** 元素在正文里的相对高度：同一段文字出现多次时用来取最近的一处 */
  private elementRatio(el: HTMLElement): number {
    const body = this.bodyEl;
    if (!body) return 0;
    const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top;
    const total = body.scrollHeight || 1;
    return Math.min(1, Math.max(0, top / total));
  }

  private hideFmtBar(detach = false) {
    this.fmtHit = null;
    const bar = this.fmtBarEl;
    if (!bar) return;
    bar.addClass("lsr-hidden");
    if (detach) {
      bar.remove();
      this.fmtBarEl = null;
    }
  }

  /** 格式小条上的四种动作：已带这种格式就是取消，没带就是加上 */
  private async runFmtAction(kind: FormatKind) {
    const hit = this.fmtHit;
    this.hideFmtBar();
    if (!hit) return;
    await this.applyFormat(kind, hit.text, hit.anchor);
  }

  /** 工具条动作：复制走剪贴板，其余几种改写原文 */
  private async runSelectionAction(kind: FormatKind | "copy") {
    const hit = this.currentSelection();
    if (!hit) {
      new Notice("先选中要处理的文字");
      return;
    }
    // 点了哪一项都先把工具条收掉：留着会盖住刚改过的那段字
    this.hideSelBar();
    if (kind === "copy") {
      const ok = await copyPlainText(hit.text);
      new Notice(ok ? "已复制选中的文字" : "复制失败，请用系统菜单复制");
      return;
    }
    await this.applyFormat(kind, hit.text, this.selectionAnchor(hit.range, hit.text));
  }

  /** 选中位置在正文里的相对高度，同一段文字出现多次时用来取最近的一处 */
  private selectionRatio(range: Range): number {
    const body = this.bodyEl;
    if (!body) return 0;
    const node = range.startContainer;
    const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement;
    if (!el || !body.contains(el)) return 0;
    const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top;
    const total = body.scrollHeight || 1;
    return Math.min(1, Math.max(0, top / total));
  }

  /**
   * 用渲染后的 DOM 顺序标出「这是正文里第几处相同的文字」。
   * 原先只按相对高度猜，长文里同一句出现十几次时经常标到别处去。
   */
  private selectionAnchor(range: Range, selected: string): WrapAnchor {
    const ratio = this.selectionRatio(range);
    const body = this.bodyEl;
    const target = normSelected(selected);
    if (!body || !target) return { ratio };
    try {
      const doc = body.ownerDocument ?? activeDocument;
      const before = doc.createRange();
      before.setStart(body, 0);
      before.setEnd(range.startContainer, range.startOffset);
      // 前缀 + 选区一起数：选中文字正好跨边界时也算得上
      const joined = normSelected(before.toString() + range.toString());
      const upto = textOccurrences(joined, target);
      if (!upto.length) return { ratio };
      const whole = doc.createRange();
      whole.selectNodeContents(body);
      const renderedMatches = textOccurrences(normSelected(whole.toString()), target).length;
      return { ratio, ordinal: upto.length - 1, renderedMatches };
    } catch {
      return { ratio };
    }
  }

  /** 点已有格式文字时，用整个元素的 Range 反推它是正文里第几处 */
  private elementAnchor(el: HTMLElement, text: string): WrapAnchor {
    const ratio = this.elementRatio(el);
    try {
      const doc = el.ownerDocument ?? activeDocument;
      const range = doc.createRange();
      range.selectNodeContents(el);
      const anchor = this.selectionAnchor(range, text);
      return { ...anchor, ratio };
    } catch {
      return { ratio };
    }
  }

  /** 把格式写回原文件，然后按新内容重画（仍然停在原来读到的位置） */
  private async applyFormat(kind: FormatKind, selected: string, anchor: number | WrapAnchor) {
    const book = this.currentBook;
    if (!book) return;
    const vault = this.app.vault;
    const file = vault.getAbstractFileByPath(book.path);
    if (!(file instanceof TFile)) {
      new Notice("找不到这本书的文件，格式没有写入");
      return;
    }
    let raw = "";
    try {
      raw = await vault.read(file);
    } catch (e) {
      console.warn("[Living Stone] 读取原文失败", book.path, e);
      new Notice("读取原文失败，格式没有写入");
      return;
    }
    const res = wrapSelection(raw, selected, kind, anchor);
    if (!res.ok || res.text === undefined) {
      new Notice(res.reason ?? "这段文字没法直接改");
      return;
    }
    try {
      await vault.modify(file, res.text);
    } catch (e) {
      console.warn("[Living Stone] 写入失败", book.path, e);
      new Notice("写入失败：文件可能没有写权限");
      return;
    }
    const label = FORMAT_LABEL[kind];
    const hint =
      res.matches && res.matches > 1 ? `（原文有 ${res.matches} 处相同文字，已改最近的一处）` : "";
    new Notice(`${res.removed ? `已取消${label}` : `已${label === "加粗" ? "加粗" : "加" + label}`}${hint}`);
    this.hideSelBar();
    this.hideFmtBar();
    // 只换正文那一段：整屏重画会闪一下，滚动位置也会跳
    await this.repaintBody(res.text);
  }

  /**
   * 原文变了：只把正文那一块换掉，不重画整屏。
   *
   * 整屏 render() 会先 empty 再等 MarkdownRenderer 画完，中间那一下空白就是「闪」，
   * 而且滚动位置要事后找补（rAF + 80ms，容易看出跳动）。
   * 这里先把新正文画到屏幕外的临时容器里，画好了再一次性替换：
   * 老正文一直留在原位，滚动容器没被清空，滚动条也就不动。
   */
  private async repaintBody(raw: string) {
    const book = this.currentBook;
    const body = this.bodyEl;
    const reader = this.readerEl;
    if (!book || !body || !reader || !body.parentElement) {
      // 正文还没画出来（载入中 / 渲染出错）：退回整屏重画
      this.applyEditedText(raw);
      return;
    }

    let prepared: Prepared;
    try {
      prepared = prepare(raw, {
        exists: (target) => !!this.app.metadataCache.getFirstLinkpathDest(target, book.path),
      });
    } catch (e) {
      console.warn("[Living Stone] 修改后重新解析失败", e);
      return;
    }
    // 加标记后仍可能是大文档；路径要跟初次渲染保持一致，否则一划词就退回整篇原生解析
    this.largeDoc = prepared.text.length >= LARGE_DOC_CHARS && canRenderPlain(prepared.text);

    const bodyClass = body.className;
    const top = reader.scrollTop;
    const token = this.loadToken;

    // iOS 上若原生选区还挂在旧正文节点里，replaceWith 会把视口带回顶部并闪一下。
    // 走到这里用户已经点了工具条按钮，选区不再有用，先把系统选区收掉再换 DOM。
    const sel = activeDocument.getSelection?.();
    if (sel && !sel.isCollapsed) {
      try {
        sel.removeAllRanges();
      } catch {
        /* 收不掉也不影响重绘 */
      }
    }

    // 离屏容器：挂进 body 才能正常渲染内嵌内容，但不上屏、不参与布局
    const sink = createDiv();
    sink.className = bodyClass + " lsr-render-sink";
    sink.style.width = `${body.clientWidth || 720}px`;
    activeDocument.body.appendChild(sink);
    try {
      if (this.largeDoc) {
        renderPlain(prepared.text, sink);
        applyBibleRefs(this.app, sink, book.path);
      } else await MarkdownRenderer.render(this.app, prepared.text, sink, book.path, this);
    } catch (e) {
      console.error("[Living Stone] 重画正文失败", e);
      sink.remove();
      return;
    }
    // 期间切了书、或者正文已经被换掉：这份结果作废
    const target = this.bodyEl;
    if (token !== this.loadToken || !target || !target.isConnected) {
      sink.remove();
      return;
    }

    sink.className = target.className;
    sink.removeAttribute("style");
    target.replaceWith(sink);
    this.bodyEl = sink;
    this.renderedRaw = raw;
    sink.addEventListener("click", (evt) => this.onBodyClick(evt));
    sink.addEventListener("mouseover", (evt) => this.onBodyLinkHover(evt));
    sink.addEventListener("contextmenu", (evt) => {
      if (this.isTouchLayout()) evt.preventDefault();
    });

    this.prepared = prepared;
    this.decorateBody(sink);
    if (this.tocEl) this.renderToc(this.tocEl);
    // .lsr-reader 默认 scroll-behavior:smooth：替换正文后浏览器若把 scrollTop 归零，
    // 直接赋值会从顶部一路滚回来，看着就是「跳回首页再闪回」。临时关掉平滑并补几帧。
    const putScroll = () => {
      const r = this.readerEl ?? reader;
      // 没有布局信息时（无头测试 / 还没排版）别用 0 当上限，原样放回去
      const max = r.scrollHeight > r.clientHeight ? r.scrollHeight - r.clientHeight : Infinity;
      r.addClass("lsr-instant");
      r.scrollTop = Math.min(top, max);
      r.removeClass("lsr-instant");
    };
    putScroll();
    window.requestAnimationFrame(putScroll);
    window.setTimeout(putScroll, 80);
    this.updateStatus();
    // 正文改过了：旧缓存里的 HTML 已经过期，显式丢掉，下次打开重新渲染
    void this.plugin.renderCache?.drop(book.path);
    // 书目 mtime 与检索索引跟着更新，否则搜到的还是旧正文；
    // 带上路径，侧栏「标记」页只重扫这一篇
    this.plugin.noteBookEdited?.(book.path);
  }

  /** 侧栏删掉了这篇的标记（或文件被外部改过）：按磁盘上的正文重画那一段 */
  async reloadFromDisk() {
    const book = this.currentBook;
    if (!book) return;
    const file = this.app.vault.getAbstractFileByPath(book.path);
    if (!(file instanceof TFile)) return;
    try {
      const raw = await this.app.vault.read(file);
      // 划词写回时自己也触发 vault modify：正文已经是这份了，别重复重画
      if (raw === this.renderedRaw) return;
      await this.repaintBody(raw);
    } catch (e) {
      console.warn("[Living Stone] 重新载入失败", book.path, e);
    }
  }

  /** 原文变了：直接用新文本重算预览，不重新读盘，也不动阅读历史顺序 */
  private applyEditedText(raw: string) {
    const book = this.currentBook;
    if (!book) return;
    const top = this.readerEl?.scrollTop ?? 0;
    try {
      this.prepared = prepare(raw, {
        exists: (target) => !!this.app.metadataCache.getFirstLinkpathDest(target, book.path),
      });
    } catch (e) {
      console.warn("[Living Stone] 修改后重新解析失败", e);
      return;
    }
    this.renderedRaw = raw;
    this.skipRestore = true;
    this.pendingScrollTop = top;
    this.render();
    // 书目 mtime 与检索索引跟着更新，否则搜到的还是旧正文；
    // 带上路径，侧栏「标记」页只重扫这一篇
    this.plugin.noteBookEdited?.(book.path);
  }

  /** 重画完把滚动位置放回去；行高要等排版稳定，多补两帧 */
  private applyPendingScroll() {
    const target = this.pendingScrollTop;
    if (target === null) return;
    this.pendingScrollTop = null;
    this.skipRestore = false;
    const reader = this.readerEl;
    if (!reader) return;
    const put = () => {
      const max = Math.max(0, reader.scrollHeight - reader.clientHeight);
      reader.addClass("lsr-instant");
      reader.scrollTop = Math.min(target, max);
      reader.removeClass("lsr-instant");
      if (this.bodyEl) focusBibleRefs(this.bodyEl);
    };
    put();
    window.requestAnimationFrame(put);
    window.setTimeout(put, 80);
  }
}

/** 复制纯文本：优先 Clipboard API，不可用（手机上常见）就退回 execCommand */
async function copyPlainText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 落到下面的兜底 */
  }
  try {
    const area = createEl("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    // 样式放 CSS 里（.lsr-copy-sink）：临时离屏、透明，不影响页面
    area.className = "lsr-copy-sink";
    activeDocument.body.appendChild(area);
    area.select();
    // 老 WebView / 非安全上下文里没有 Clipboard API，只能退回这条（已废弃但仍是唯一兜底）。
    // 走自定义结构读方法名，避免直接把已废弃的 execCommand 当新 API 引用
    const legacy = activeDocument as unknown as { execCommand?: (cmd: string) => boolean };
    const ok = typeof legacy.execCommand === "function" && legacy.execCommand.call(activeDocument, "copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
