import { ItemView, Notice, TFile, WorkspaceLeaf, debounce } from "obsidian";
import { setPluginIcon } from "../icons";
import { BookMeta, CoverSize, TreeNode } from "../types";
import { Library, naturalCompare, normalizeRoot, rootDisplayName } from "../library";
import { SearchPane } from "./search-pane";
import { appendHit, attachClearButton, bindLongPress } from "../ui";
import { showPopup, PopupItem } from "../menu";
import { attachPathSuggest, foldersFromFiles, PathSuggestHandle } from "../suggest";
import { openFloat, FloatPanel } from "../float";
import { coverLink, plainPreview } from "../cover";
import { ConfirmModal, PromptModal } from "../confirm";
import { formatIndexInfo, type SearchIndexStatus } from "../search-index";
import {
  FORMAT_LABEL,
  FORMAT_MARK,
  encodeMarkTarget,
  removeFormatAt,
  scanFormats,
  type FormatSpan,
} from "../annotate";
import type LivingStonePlugin from "../main";

export const VIEW_TYPE_LIBRARY = "living-stone-library";

/** 文件名里 Obsidian 不接受、也最容易把链接搞坏的字符 */
const BAD_NAME_RE = /[\\/:*?"<>|#^[\]]/;

/** 虚拟列表行高：书行固定「标题 + 来源」两行（各自单行省略），所有行等高，滚动位置换算才简单 */
const ROW_H = 38;
/** 视口上下各多渲染几行，滚动时不会出现空白 */
const OVERSCAN = 8;
/** 每个分类默认画多少本；组末「继续显示」只加载本类，不影响别的组 */
const FLAT_CAT_PAGE = 20;

/** 左侧栏的三个子页 */
type Tab = "library" | "search" | "marks";

interface RootGroup {
  key: string;
  name: string;
  path: string;
  index: number;
  tree: TreeNode;
}

/** 展平后的行：树逻辑上全展开，DOM 里只保留视口附近的一小段 */
type FlatRow =
  | { kind: "lib"; depth: number; group: RootGroup; folder: number }
  | { kind: "dir"; depth: number; node: TreeNode; rootPath: string; rootIndex: number; folder: number }
  | { kind: "empty"; depth: number; node: TreeNode; rootPath: string; rootIndex: number; folder: number }
  | { kind: "book"; depth: number; book: BookMeta; folder: number };

/** 正在阅读书架上的条目：普通书是 md，文件夹整夹算一本 */
interface NowEntry {
  path: string;
  title: string;
  book?: BookMeta;
  folder?: VaultFileLike;
}

/** 标记子页里的一行：一篇书里的一处标记 */
interface MarkRow {
  /** `${path}#${span.open[0]}`：重扫后下标会变，但它只在一次绘制内使用 */
  key: string;
  path: string;
  title: string;
  span: FormatSpan;
}

/** 全库标记先画多少行，滚到底再续一页：几千处一次全画出来侧栏会卡 */
const MARKS_PAGE = 200;

const TAB_META: Record<Tab, { label: string; icon: string; tip: string }> = {
  library: { label: "书库", icon: "library", tip: "按目录浏览书库" },
  search: { label: "搜索", icon: "search", tip: "全文检索正文" },
  marks: { label: "标记", icon: "highlighter", tip: "管理全库的高亮 / 加粗等标记" },
};

/** 文件列表 / 回收站这些接口没有稳定公开类型，只声明本插件用得到的几个方法 */
interface VaultFileLike {
  path: string;
  children?: unknown[];
}
/** 文件列表内部的条目：parent 用来展开上级目录，selfEl 用来滚动并闪一下 */
interface FileItemLike {
  selfEl?: HTMLElement;
  parent?: FileItemLike;
  collapsed?: boolean;
  setCollapsed?: (collapsed: boolean) => void;
}
interface FileExplorerLike {
  fileItems?: Record<string, FileItemLike>;
  containerEl?: HTMLElement;
  revealInFolder?: (file: VaultFileLike) => void;
  tree?: {
    setFocusedItem?: (item: FileItemLike, scrollIntoView?: boolean) => void;
  };
}
interface WorkspaceLike {
  getLeavesOfType?: (type: string) => { view?: FileExplorerLike; containerEl?: HTMLElement }[];
  revealLeaf?: (leaf: unknown) => void;
  openLinkText?: (link: string, source: string, newLeaf?: boolean) => Promise<void> | void;
  executeCommand?: (id: string) => void;
}
interface VaultLike {
  getAbstractFileByPath?: (path: string) => VaultFileLike | null;
  trash?: (file: VaultFileLike, system: boolean) => Promise<void>;
  delete?: (file: VaultFileLike, force?: boolean) => Promise<void>;
  rename?: (file: VaultFileLike, path: string) => Promise<void>;
}
interface FileManagerLike {
  trashFile?: (file: VaultFileLike) => Promise<void>;
  trashFolder?: (file: VaultFileLike) => Promise<void>;
  renameFile?: (file: VaultFileLike, path: string) => Promise<void>;
}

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
  /** 筛选结果里用户手动收起的书库 / 分类，默认全展开 */
  private filterCollapsed = new Set<string>();
  /** 分类各自已加载到第几本；收起一个大类不影响别的类 */
  private filterPages = new Map<string, number>();
  /** 上次筛选词：换词时清空折叠与分页，重新按命中量决定默认展开方式 */
  private flatQuery = "";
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
  /** 当前可见树的展平行；DOM 里只保留落在视口附近的一小段 */
  private flatRows: FlatRow[] = [];
  private treeWindowEl: HTMLElement | null = null;
  /** 撑出总滚动高度的占位层；展开/折叠后要跟着行数改高度 */
  private spacerEl: HTMLElement | null = null;
  /** 吸顶文件夹条的插槽与按钮；滚进某个文件夹的书中间时把所属文件夹钉在树顶部，点一下折叠 */
  private pinSlotEl: HTMLElement | null = null;
  private pinEl: HTMLButtonElement | null = null;
  /** 当前吸顶的是哪一行 / 哪个键；行号或键变了才重建条里的文字 */
  private pinSig = "";
  private pinTarget: { index: number; key: string } | null = null;
  /** 折叠后落位的那一下先不弹吸顶条，免得父文件夹盖住刚折叠好的这一行 */
  private pinMutedTop = -1;
  private ignoredEl: HTMLElement | null = null;
  private treeScrollRaf = 0;
  /** 行元素 → 行数据，事件委托时按它找到对应的书/目录 */
  private rowData = new WeakMap<HTMLElement, FlatRow | { kind: "flat-book"; book: BookMeta }>();
  /** 长按状态放在容器上，滚动重建行时不会残留旧监听器 */
  private press = { row: null as HTMLElement | null, timer: 0, fired: false, moved: false, x: 0, y: 0 };
  /** 手指滑动 / 列表滚动后，个别移动端 WebView 仍会补发一次 click：这一下不能当成点书 */
  private suppressClick = false;
  private treeEl: HTMLElement | null = null;
  /** 「已忽略」区块是否展开：默认折叠，只留一行计数，点开才列出被拿掉的目录 */
  private ignoreOpen = false;
  /** 书库管理面板：排序 / 添加 / 删除书库，点齿轮在侧栏之上弹浮窗 */
  private libPanelOpen = false;
  /** 齿轮按钮：浮窗贴着它弹，重绘后要重新绑 */
  private libBtn: HTMLButtonElement | null = null;
  private libFloat: FloatPanel | null = null;
  /** 书库管理面板里的索引状态订阅：面板关闭或重画时退订 */
  private libIndexUnsub: (() => void) | null = null;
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
  /** 文件列表定位的临时高亮：同一行重复定位时重置计时，别让旧计时器提前撤掉标记 */
  private revealTimers = new WeakMap<HTMLElement, number>();
  /** 当前正在标记的条目，换目标时先把旧标记撤掉 */
  private revealMarked = new Set<HTMLElement>();
  /** 每次定位 +1：旧定位的延迟重试看到令牌变了就不再滚动，避免把新目标挤走 */
  private revealToken = 0;
  /** 书库树定位的目标行号：虚拟窗口每重画一次都要按行号重新贴高亮 */
  private revealRow: { index: number; until: number } | null = null;
  /** 书库树里当前贴着高亮的那一行（换行元素时用它撤掉旧标记） */
  private revealFlashEl: HTMLElement | null = null;

  // ---- 标记子页
  /** 标记子页的筛选词（筛标记文字或书名），和另外两页各记各的 */
  private marksFilter = "";
  /** 勾选中的标记，键是「路径#开标记位置」：重画后下标会变，用它才稳 */
  private marksPicked = new Set<string>();
  /** 这一次画出来的行，删除时按 key 找回具体的标记 */
  private marksRows: MarkRow[] = [];
  /** 画出来的勾选框，全选时同步它们的勾选状态 */
  private marksBoxes: HTMLInputElement[] = [];
  private marksListEl: HTMLElement | null = null;
  private marksFootEl: HTMLElement | null = null;
  private marksStatusEl: HTMLElement | null = null;
  /** 全库索引的订阅：离开标记页要退订，否则重画整页会白跑 */
  private marksUnsub: (() => void) | null = null;
  private marksRaf = 0;
  /** 上一次整体重画列表的时间：扫描途中用它限流 */
  private marksPaintAt = 0;
  /** 现在画到第几页：滚到底就往后加一页，不用筛选也能看全 */
  private marksLimit = MARKS_PAGE;
  /** 还有没画出来的行 */
  private marksMore = 0;

  /** 书库分组在展开清单里的键，和目录 rel 分开存，避免撞名 */
  private rootKey(i: number): string {
    return "@root:" + i;
  }

  /** 按设置顺序把书分到各根目录，各自建树：侧栏先显示书库名，再显示该库的分类 */
  private rootGroups(): RootGroup[] {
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
      index: i,
      // 空文件夹也补进树里，书库能反映真实目录结构
      tree: this.library.buildTreeOf(buckets[i], this.library.emptyDirsOf(i)),
    }));
    // 缓存里若有不属于当前任何根目录的书（例如刚改过设置还没重建），单独归一组，别丢掉
    const orphans = this.library.books.filter((b) => this.library.rootIndexOf(b) < 0);
    if (orphans.length) {
      groups.push({
        key: "@root:other",
        name: "其他",
        path: "",
        index: -1,
        tree: this.library.buildTreeOf(orphans),
      });
    }
    return groups;
  }

  /**
   * 书名筛选专用的轻量分桶：只要书库名和书，不要目录树。
   * 每敲一个字都会走这里，不能每次都 buildTreeOf 重建整棵目录。
   */
  private flatGroups(): { key: string; name: string; path: string; index: number; books: BookMeta[] }[] {
    const roots = this.plugin.settings.dataRoots ?? [];
    const names = this.plugin.settings.dataRootNames ?? [];
    const groups = roots.map((root, i) => ({
      key: this.rootKey(i),
      name: rootDisplayName(root, names[i]),
      path: root,
      index: i,
      books: [] as BookMeta[],
    }));
    const orphans: BookMeta[] = [];
    for (const b of this.library.books) {
      const i = this.library.rootIndexOf(b);
      if (i >= 0 && groups[i]) groups[i].books.push(b);
      else orphans.push(b);
    }
    if (orphans.length) {
      groups.push({ key: "@root:other", name: "其他", path: "", index: -1, books: orphans });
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
    this.resetTreeRuntime();
    this.libIndexUnsub?.();
    this.libIndexUnsub = null;
    this.libFloat?.close();
    this.pane?.unmount();
    this.unmountMarks();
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
      ".lsb-book[data-path], .lsb-now-card[data-path], .lss-hit[data-path]"
    );
    for (const row of Array.from(rows)) {
      const on = !!current && row.getAttribute("data-path") === current;
      row.toggleClass("is-current", on);
      if (on) row.setAttr("aria-current", "true");
      else row.removeAttribute("aria-current");
    }
  }

  /**
   * 在插件自己的书库树里展开到指定书籍 / 文件夹并闪一下对应行。
   * 虚拟列表只保留视口附近的行，所以必须先算出行号、滚动到位，再补标记。
   */
  revealInLibrary(path: string, folder = false) {
    if (!path) return;
    // 从搜索子页或书名筛选态跳过来时，先回到完整的书库树，否则目标根本没渲染
    if (this.tab !== "library" || this.libFilter) {
      this.tab = "library";
      this.libFilter = "";
      this.syncChrome();
      this.render();
    }
    const groups = this.rootGroups();
    const targetGroup =
      groups.find((g) => !!g.path && (path === g.path || path.startsWith(g.path + "/"))) ??
      groups.find((g) => !g.path) ??
      null;
    if (!targetGroup) {
      new Notice(`书库里找不到：${path}`);
      return;
    }
    const rel = targetGroup.path
      ? path === targetGroup.path
        ? ""
        : path.slice(targetGroup.path.length + 1)
      : path;
    // 文件夹整夹算一本时把自身也展开，让里面的文档一并列出来
    const parts = rel.split("/").filter(Boolean);
    const dirParts = folder ? parts : parts.slice(0, -1);
    this.expanded.add(targetGroup.key);
    for (let i = 1; i <= dirParts.length; i++) {
      this.expanded.add(dirParts.slice(0, i).join("/"));
    }
    void this.persistExpanded();
    this.renderTree();

    const idx = this.flatRows.findIndex((row) => {
      if (folder && rel === "") {
        return row.kind === "lib" && row.group.key === targetGroup.key;
      }
      if (folder) {
        return (
          (row.kind === "dir" || row.kind === "empty") &&
          row.node.rel === rel &&
          row.rootIndex === targetGroup.index
        );
      }
      return row.kind === "book" && row.book.path === path;
    });
    if (idx < 0) {
      new Notice(`书库里找不到：${path}`);
      return;
    }
    const tree = this.treeEl;
    if (!tree) return;
    // 书库树是虚拟列表：滚动之后浏览器会补一个 scroll 事件，窗口整块重画，
    // 刚加上的行元素连同高亮一起被替换掉（这就是「目标原来不在视口里时闪不出来」的原因）。
    // 记下目标行号，重画时按行号重新贴一次。
    this.revealRow = { index: idx, until: Date.now() + 4000 };
    const viewH = tree.clientHeight || 520;
    tree.scrollTop = Math.max(0, idx * ROW_H - viewH / 2 + ROW_H / 2);
    this.scrollMemo.tree = tree.scrollTop;
    this.renderTreeWindow();
    this.markRevealRow(idx);
  }

  /**
   * 按行号把定位高亮贴到当前窗口里的那一行。
   * 虚拟列表每次重画都会换掉行元素，标记必须跟着新元素重贴，否则只在「本来就在视口里」
   * 那种不需要滚动的情况下才看得到方框。
   */
  private markRevealRow(index: number) {
    const el = this.treeWindowEl?.querySelector<HTMLElement>(`[data-row-index="${index}"]`);
    if (!el) return;
    const prev = this.revealFlashEl;
    if (prev && prev !== el) {
      window.clearTimeout(this.revealTimers.get(prev) ?? 0);
      prev.removeClass("ls-reveal-flash");
      this.revealTimers.delete(prev);
      this.revealMarked.delete(prev);
    }
    // 已经被虚拟列表换掉的旧行别再留着引用
    for (const old of Array.from(this.revealMarked)) {
      if (old !== prev && !old.isConnected) {
        window.clearTimeout(this.revealTimers.get(old) ?? 0);
        this.revealMarked.delete(old);
      }
    }
    this.revealFlashEl = el;
    // 同一行还在闪就别重启动画，免得滚一下高亮又续 4 秒
    if (el.classList.contains("ls-reveal-flash")) return;
    this.markRevealed(el, true);
  }

  // ------------------------------------------------------------------ 渲染

  /** 重绘/关闭时把上一轮的滚动帧与长按计时作废，别让旧状态漏到新 DOM */
  private resetTreeRuntime() {
    if (this.treeScrollRaf) {
      window.cancelAnimationFrame(this.treeScrollRaf);
      this.treeScrollRaf = 0;
    }
    if (this.press.timer) {
      window.clearTimeout(this.press.timer);
      this.press.timer = 0;
    }
    this.press.row = null;
    this.press.fired = false;
    this.press.moved = false;
    this.suppressClick = false;
  }

  /** 按展开态把当前可见的树摊平成行；只算数据，不建 DOM。folder 记所属目录 / 书库行的下标 */
  private flattenTreeRows(): FlatRow[] {
    const out: FlatRow[] = [];
    const walk = (node: TreeNode, depth: number, rootPath: string, rootIndex: number, parent: number) => {
      const empty = node.count === 0 && node.children.length === 0 && node.books.length === 0;
      const self = out.length;
      out.push(
        empty
          ? { kind: "empty", depth, node, rootPath, rootIndex, folder: parent }
          : { kind: "dir", depth, node, rootPath, rootIndex, folder: parent }
      );
      if (empty || !this.expanded.has(node.rel)) return;
      for (const child of node.children) walk(child, depth + 1, rootPath, rootIndex, self);
      for (const book of node.books) out.push({ kind: "book", depth, book, folder: self });
    };
    for (const g of this.rootGroups()) {
      const self = out.length;
      out.push({ kind: "lib", depth: 0, group: g, folder: -1 });
      if (!this.expanded.has(g.key)) continue;
      for (const child of g.tree.children) walk(child, 1, g.path, g.index, self);
      for (const book of g.tree.books) out.push({ kind: "book", depth: 0, book, folder: self });
    }
    return out;
  }

  private render() {
    const root = this.contentEl;
    this.resetTreeRuntime();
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

    // 子分页：书库（目录树）/ 搜索（全文检索）/ 标记（全库高亮等）。
    // 三页共用一个输入框，但各自保留自己的内容与结果，来回切不会丢。
    this.tabsEl = root.createDiv({ cls: "lsb-tabs", attr: { role: "tablist" } });
    for (const key of ["library", "search", "marks"] as Tab[]) {
      const meta = TAB_META[key];
      const b = this.tabsEl.createEl("button", {
        cls: "lsb-tab",
        attr: { role: "tab", title: meta.tip },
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
      } else if (this.tab === "marks") {
        this.marksFilter = input.value;
        this.marksPicked.clear();
        // 换了筛选词就从头一页开始，否则可能停在上一次的第三页上
        this.marksLimit = MARKS_PAGE;
        this.renderMarksList();
      } else {
        this.libFilter = input.value;
        // 输入词时只重绘树，正文书架会留在原地挡在结果上面；就地收掉，清空再放回来
        const shelf = this.contentEl.querySelector<HTMLElement>(".lsb-now");
        shelf?.classList.toggle("lsr-hidden", !!this.libFilter);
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
  private openLibPanel(focusAdd = false) {
    const anchor = this.libBtn;
    if (!anchor || !anchor.isConnected) return;
    // 重绘后重开：先收旧的（onClose 只清引用），再按新位置建一个
    this.libIndexUnsub?.();
    this.libIndexUnsub = null;
    this.libFloat?.close();
    const float = openFloat({
      anchor,
      cls: "lsb-libpanel lsb-libpop",
      label: "书库管理",
      width: 320,
      // 路径补全列表挂 body，点它不算「点外面」
      inside: () => Array.from(activeDocument.querySelectorAll(".ls-path-ac")),
      onClose: () => {
        this.libIndexUnsub?.();
        this.libIndexUnsub = null;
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
    // 从「还没有添加书库」的空态点进来时，直接把光标放到路径输入框
    if (focusAdd) {
      float.el.querySelector<HTMLInputElement>(".lsb-libpanel-add-path")?.focus();
    }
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

    this.renderLibIndexActions(panel);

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

  /** 书库管理浮窗里的索引入口：状态一句话 + 增量更新 / 全部重建 */
  private renderLibIndexActions(parent: HTMLElement) {
    const box = parent.createDiv({ cls: "lsb-libpanel-index" });
    const head = box.createDiv({ cls: "lsb-libpanel-index-head" });
    head.createSpan({ cls: "lsb-libpanel-index-title", text: "正文检索索引" });
    const actions = head.createDiv({ cls: "lsb-libpanel-index-actions" });
    const incremental = actions.createEl("button", {
      cls: "lsb-libpanel-index-btn",
      text: "增量更新",
      attr: { "aria-label": "只更新修改过的文档", title: "只重新读取修改过的文档" },
    });
    const rebuild = actions.createEl("button", {
      cls: "lsb-libpanel-index-btn",
      text: "全部重建",
      attr: { "aria-label": "全部重新生成索引", title: "清空后重新读取所有正文" },
    });
    const stateEl = box.createDiv({ cls: "lsb-libpanel-index-state" });
    const unavailable: SearchIndexStatus = {
      state: "unavailable", done: 0, total: 0, docs: 0, bytes: 0, builtAt: 0,
    };
    let updating: "inc" | "full" | null = null;

    const show = (s: SearchIndexStatus) => {
      let text: string;
      if (s.state === "building") {
        const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
        text = `正在建立：${s.done} / ${s.total}（${pct}%）…`;
      } else if (s.state === "ready") {
        text = `已就绪：${s.docs} 篇${formatIndexInfo(s)}`;
      } else if (s.state === "unavailable") {
        text = "不可用，检索会扫描全库";
      } else {
        text = "尚未建立，启动后会自动建立";
      }
      stateEl.setText(text);
      stateEl.className = "lsb-libpanel-index-state is-" + s.state;
      const busy = !!updating || s.state === "building";
      incremental.disabled = busy;
      rebuild.disabled = busy;
      incremental.setText(
        updating === "inc" || (!updating && s.state === "building") ? "更新中…" : "增量更新"
      );
      rebuild.setText(updating === "full" ? "重建中…" : "全部重建");
    };

    const run = (mode: "inc" | "full") => {
      if (updating || this.plugin.searchIndex?.getStatus?.().state === "building") return;
      updating = mode;
      show(this.plugin.searchIndex?.getStatus?.() ?? unavailable);
      const task = mode === "inc" ? this.plugin.updateIndex() : this.plugin.rebuildIndex();
      void Promise.resolve(task)
        .then(() => {
          updating = null;
          this.library = this.plugin.library;
          this.plugin.refreshViews?.();
          this.render();
          show(this.plugin.searchIndex?.getStatus?.() ?? unavailable);
        })
        .catch((e) => {
          console.warn(`[Living Stone] ${mode === "inc" ? "增量更新" : "全部重建"}索引失败`, e);
          updating = null;
          show(this.plugin.searchIndex?.getStatus?.() ?? unavailable);
        });
    };

    incremental.addEventListener("click", (e) => {
      e.preventDefault();
      run("inc");
    });
    rebuild.addEventListener("click", (e) => {
      e.preventDefault();
      run("full");
    });

    this.libIndexUnsub?.();
    this.libIndexUnsub = this.plugin.searchIndex?.subscribe(show) ?? null;
    if (!this.libIndexUnsub) show(unavailable);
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
      const marks = this.tab === "marks";
      this.inputEl.value = search ? this.searchQuery : marks ? this.marksFilter : this.libFilter;
      this.inputEl.placeholder = search
        ? "检索正文，空格分隔多个关键词…"
        : marks
          ? "筛选标记文字或书名…"
          : "筛选书名…";
      // 换页时词是代码塞进去的，不会触发 input，清空按钮得手动同步
      this.syncClear?.();
    }
    this.collapseBtn?.toggleClass("lsr-hidden", this.tab !== "library");
    // 范围只对全文检索有意义，书库页 / 标记页不显示这个按钮
    this.scopeBtn?.toggleClass("lsr-hidden", this.tab !== "search");
    if (this.subEl) {
      const groups = this.rootGroups();
      this.subEl.setText(
        this.tab === "search"
          ? "全文检索"
          : this.tab === "marks"
            ? this.marksSummary()
            : `${this.library.books.length} 篇 · ${this.library.buildTree().children.length} 类` +
              (groups.length > 1 ? ` · ${groups.length} 库` : "")
      );
    }
  }

  /** 标记页的副标题：扫描进度 / 总处数 */
  private marksSummary(): string {
    const idx = this.plugin.marksIndex;
    if (!idx) return "全库标记";
    const st = idx.status();
    if (!st.total) return "全库标记";
    if (!st.done) return `扫描中 ${st.scanned}/${st.total} 篇`;
    return `${st.marks} 处 · ${idx.entries().length} 篇`;
  }

  private renderBody() {
    const body = this.bodyEl;
    if (!body) return;
    this.rememberScroll();
    body.empty();
    // 除了标记页，别的页都不该留着全库扫描的订阅
    if (this.tab !== "marks") this.unmountMarks();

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

    if (this.tab === "marks") {
      this.renderMarks(body);
      return;
    }

    // 筛选书名时让列表占满：正在阅读先收起来，免得结果被挤到下面
    if (!this.libFilter) this.renderReadingNow(body);
    this.treeEl = body.createDiv({ cls: "lsb-tree" });
    this.ignoredEl = body.createDiv({ cls: "lsb-ignored-wrap" });
    this.bindTreeEvents(this.treeEl);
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
    const wanted = this.scrollMemo.tree;
    if (this.treeEl && wanted) {
      this.treeEl.scrollTop = wanted;
      // 窗口是按 scrollTop 算出来的，恢复位置后要重画一次
      this.renderTreeWindow();
      // 侧栏刚挂上、还没量出高度时，赋 scrollTop 会被浏览器夹到 0，下一帧再放一次
      const tree = this.treeEl;
      window.requestAnimationFrame(() => {
        if (tree !== this.treeEl) return; // 又重绘过，交给新一轮
        if (tree.scrollTop > 1) return; // 已经落位，或用户自己滚走了
        tree.scrollTop = wanted;
        this.renderTreeWindow();
      });
    }
    const rail = this.bodyEl?.querySelector<HTMLElement>(".lsb-now-rail");
    if (rail && this.scrollMemo.rail) rail.scrollLeft = this.scrollMemo.rail;
  }

  // ------------------------------------------------------------------ 标记子页

  private renderMarks(body: HTMLElement) {
    const idx = this.plugin.marksIndex;
    if (!idx) {
      body.createDiv({ cls: "lsb-marks-empty", text: "标记索引还没准备好，稍后再打开这个页签试试。" });
      return;
    }
    const wrap = body.createDiv({ cls: "lsb-marks" });
    this.marksStatusEl = wrap.createDiv({ cls: "lsb-marks-status" });
    this.renderMarksKindHint(wrap);
    this.marksListEl = wrap.createDiv({ cls: "lsb-marks-list" });
    this.marksFootEl = wrap.createDiv({ cls: "lsb-marks-foot" });
    // 滚到底自动续一页：几千处也能一条不漏地看，但 DOM 始终只有几页大小
    this.marksListEl.addEventListener(
      "scroll",
      () => {
        const list = this.marksListEl;
        if (!list || !this.marksMore) return;
        if (list.scrollTop + list.clientHeight < list.scrollHeight - 240) return;
        this.marksLimit += MARKS_PAGE;
        this.renderMarksList(true);
      },
      { passive: true }
    );
    // 扫描是异步的，边扫边出结果：订阅后每推一次进度就重画一版
    if (!this.marksUnsub) this.marksUnsub = idx.subscribe(() => this.onMarksChanged());
    if (!idx.started) idx.start();
    this.marksLimit = MARKS_PAGE;
    this.renderMarksList();
  }

  /** 一句小声明：加粗 / 删除线默认不列，想看得去设置里打开 */
  private renderMarksKindHint(parent: HTMLElement) {
    const off: string[] = [];
    if (this.plugin.settings.noteBold !== true) off.push("加粗");
    if (this.plugin.settings.noteStrike !== true) off.push("删除线");
    if (!off.length) return;
    parent.createDiv({
      cls: "lsb-marks-hint",
      text: `默认只列高亮与下划线；${off.join("、")}可在设置里打开。`,
    });
  }

  /** 离开标记页：退订、停掉待重画，别让后台扫描一直刷别的页 */
  private unmountMarks() {
    this.marksUnsub?.();
    this.marksUnsub = null;
    if (this.marksRaf) {
      window.cancelAnimationFrame(this.marksRaf);
      this.marksRaf = 0;
    }
    this.marksStatusEl = null;
    this.marksListEl = null;
    this.marksFootEl = null;
    this.marksRows = [];
    this.marksBoxes = [];
  }

  /** 扫描途中会推很多次：合并到一帧里重画，别把侧栏刷抖 */
  private onMarksChanged() {
    if (this.marksRaf) return;
    const st = this.plugin.marksIndex.status();
    // 扫描期间每推一次都重画整个列表太贵（几百行）：只改那行进度，列表隔一会儿再整体换
    if (!st.done && Date.now() - this.marksPaintAt < 500) {
      this.updateMarksStatus(st);
      if (this.subEl) this.subEl.setText(this.marksSummary());
      return;
    }
    this.marksRaf = window.requestAnimationFrame(() => {
      this.marksRaf = 0;
      if (this.tab !== "marks") return;
      this.marksPaintAt = Date.now();
      // 保住滚动位置：否则边扫边跳回顶部，很像是「没更新」
      this.renderMarksList(true);
      if (this.subEl) this.subEl.setText(this.marksSummary());
    });
  }

  /** 顶部那行进度 / 总数 */
  private updateMarksStatus(st: {
    scanned: number;
    total: number;
    done: boolean;
    marks: number;
    reused?: number;
  }) {
    const status = this.marksStatusEl;
    if (!status) return;
    status.empty();
    if (!st.done && st.total) {
      const cached = st.reused ? `（缓存 ${st.reused} 篇）` : "";
      status.createSpan({ text: `正在扫描全库… ${st.scanned} / ${st.total} 篇${cached}` });
      return;
    }
    status.createSpan({ text: `全库 ${st.marks} 处 · ${this.plugin.marksIndex.entries().length} 篇` });
    const again = status.createEl("button", {
      cls: "lsb-marks-rescan",
      text: "重新扫描",
      attr: { type: "button", title: "重新读一遍全库正文，找出所有标记" },
    });
    again.addEventListener("click", () => this.plugin.marksIndex.start());
  }

  private renderMarksList(keepScroll = false) {
    const list = this.marksListEl;
    if (!list) return;
    const idx = this.plugin.marksIndex;
    const st = idx.status();
    this.updateMarksStatus(st);

    const top = keepScroll ? list.scrollTop : 0;
    list.empty();
    const q = this.marksFilter.trim().toLowerCase();
    const rows: MarkRow[] = [];
    for (const entry of idx.entries()) {
      for (const span of entry.spans) {
        if (q && !(span.text + " " + entry.title).toLowerCase().includes(q)) continue;
        rows.push({ key: `${entry.path}#${span.open[0]}`, path: entry.path, title: entry.title, span });
      }
    }
    // 勾选的行可能已经被筛掉 / 删掉了，顺手清掉
    const live = new Set(rows.map((r) => r.key));
    for (const k of Array.from(this.marksPicked)) if (!live.has(k)) this.marksPicked.delete(k);

    if (!rows.length) {
      this.marksRows = [];
      this.marksMore = 0;
      const empty = list.createDiv({ cls: "lsb-marks-empty" });
      empty.setText(
        !st.done && st.total
          ? "正在扫描…"
          : q
            ? "没有匹配的标记。"
            : "还没有任何标记。在阅读器里选中文字，用划词工具条就能加上。"
      );
      this.syncMarksFoot();
      return;
    }

    // 每组有几条，先数好，省得每画一行都过一遍
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.path, (counts.get(row.path) ?? 0) + 1);

    const drawn: MarkRow[] = [];
    this.marksBoxes = [];
    let lastPath = "";
    for (const row of rows) {
      if (drawn.length >= this.marksLimit) break;
      if (row.path !== lastPath) {
        lastPath = row.path;
        const head = list.createDiv({ cls: "lsb-mark-book", attr: { title: row.path } });
        head.createSpan({ cls: "lsb-mark-book-name", text: row.title });
        head.createSpan({ cls: "lsb-mark-book-n", text: String(counts.get(row.path) ?? 1) });
        head.addEventListener("click", () => void this.openBookAt(row.path));
      }

      const line = list.createDiv({ cls: "lsb-mark-row" });
      line.dataset.kind = row.span.kind;
      const box = line.createEl("input", {
        cls: "lsb-mark-pick",
        attr: { type: "checkbox", "aria-label": "选中这处标记" },
      });
      box.checked = this.marksPicked.has(row.key);
      // 勾选框自己不该跳走
      for (const evt of ["click", "pointerdown"]) {
        box.addEventListener(evt, (e: Event) => e.stopPropagation());
      }
      box.addEventListener("change", () => {
        if (box.checked) this.marksPicked.add(row.key);
        else this.marksPicked.delete(row.key);
        this.syncMarksFoot();
      });

      const main = line.createDiv({ cls: "lsb-mark-main" });
      main.createSpan({ cls: "lsb-mark-kind", text: FORMAT_LABEL[row.span.kind] });
      main.createSpan({ cls: "lsb-mark-text", text: row.span.text });
      line.setAttr(
        "title",
        `${FORMAT_LABEL[row.span.kind]}：${row.span.text}\n单击打开这篇并跳到这一处`
      );
      line.addEventListener("click", () => void this.openMark(row));
      this.marksBoxes.push(box);
      drawn.push(row);
    }

    this.marksRows = drawn;
    this.marksMore = rows.length - drawn.length;
    if (this.marksMore > 0) {
      const more = list.createDiv({
        cls: "lsb-marks-more",
        text: `已显示 ${drawn.length} / ${rows.length} 处 · 继续向下滚动加载`,
      });
      more.addEventListener("click", () => {
        this.marksLimit += MARKS_PAGE;
        this.renderMarksList(true);
      });
    }
    this.syncMarksFoot();
    if (keepScroll) list.scrollTop = top;
  }

  private syncMarksFoot() {
    const foot = this.marksFootEl;
    if (!foot) return;
    foot.empty();
    const total = this.marksRows.length;
    const n = this.marksPicked.size;
    if (!total) return;

    const all = foot.createEl("button", {
      cls: "lsb-mark-btn",
      text: n >= total && n > 0 ? "取消全选" : "全选",
      attr: { type: "button" },
    });
    all.addEventListener("click", () => {
      const clear = this.marksPicked.size >= total;
      this.marksPicked.clear();
      if (!clear) for (const r of this.marksRows) this.marksPicked.add(r.key);
      for (const box of this.marksBoxes) box.checked = this.marksPicked.size > 0;
      this.syncMarksFoot();
    });

    const del = foot.createEl("button", {
      cls: "lsb-mark-btn lsb-mark-del",
      text: n ? `取消标记 ${n}` : "取消标记",
      attr: {
        type: "button",
        title: "只去掉 ==、~~、<u> 这些标记符号，正文文字一个字都不动",
      },
    });
    del.disabled = n === 0;
    del.addEventListener("click", () => void this.removePickedMarks());
  }

  /** 打开某一篇并跳到这一处标记 */
  private async openMark(row: MarkRow) {
    const book = this.library.byPath.get(row.path);
    if (!book) {
      new Notice(`找不到这篇：${row.path}`);
      return;
    }
    // 同一段文字在一篇里可能出现多次：数一下这是第几处，阅读器按序对号入座
    const entry = this.plugin.marksIndex.entries().find((e) => e.path === row.path);
    const nth = (entry?.spans ?? [])
      .filter((s) => s.kind === row.span.kind && s.text === row.span.text)
      .findIndex((s) => s.open[0] === row.span.open[0]);
    await this.plugin.activateReader(book, {
      mark: encodeMarkTarget({ kind: row.span.kind, text: row.span.text, nth: Math.max(0, nth) }),
    });
  }

  private async openBookAt(path: string) {
    const book = this.library.byPath.get(path);
    if (!book) {
      new Notice(`找不到这篇：${path}`);
      return;
    }
    await this.plugin.activateReader(book);
  }

  /** 把勾选的标记从各自的原文里去掉（每篇一次写盘） */
  private async removePickedMarks() {
    const picked = this.marksRows.filter((r) => this.marksPicked.has(r.key));
    if (!picked.length) return;
    const byPath = new Map<string, MarkRow[]>();
    for (const row of picked) {
      const list = byPath.get(row.path) ?? [];
      list.push(row);
      byPath.set(row.path, list);
    }

    let removed = 0;
    let missed = 0;
    const touched: string[] = [];
    for (const [path, rows] of byPath) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) {
        missed += rows.length;
        continue;
      }
      let raw = "";
      try {
        raw = await this.app.vault.read(file);
      } catch {
        missed += rows.length;
        continue;
      }
      const drop = new Uint8Array(raw.length);
      let hit = 0;
      for (const row of rows) {
        const cuts = this.cutsFor(raw, row.span);
        if (!cuts) {
          missed++;
          continue;
        }
        for (const [s, e] of cuts) {
          for (let i = Math.max(0, s); i < Math.min(raw.length, e); i++) drop[i] = 1;
        }
        hit++;
      }
      if (!hit) {
        missed += rows.length;
        continue;
      }
      let next = "";
      for (let i = 0; i < raw.length; i++) if (!drop[i]) next += raw[i];
      try {
        await this.app.vault.modify(file, next);
      } catch (e) {
        console.warn("[Living Stone] 写入失败", path, e);
        missed += rows.length;
        continue;
      }
      removed += hit;
      touched.push(path);
      // 剩下的标记就是重新扫一遍的结果，省一次读盘
      this.plugin.marksIndex.set(path, scanFormats(next));
    }

    this.marksPicked.clear();
    if (removed) {
      this.plugin.noteBookEdited();
      this.plugin.refreshReaderFor(touched);
    }
    new Notice(
      removed
        ? `已取消 ${removed} 处标记，正文文字保留${missed ? `；${missed} 处对不上已跳过` : ""}`
        : "这些标记在原文里对不上，没有改动"
    );
    this.renderMarksList();
  }

  /** 标记在原文里的两段切口；文件被改过、位置对不上时按内容再找一次 */
  private cutsFor(raw: string, span: FormatSpan): Array<[number, number]> | null {
    const pair = FORMAT_MARK[span.kind];
    const [os, oe] = span.open;
    const [cs, ce] = span.close;
    if (raw.slice(os, oe) === pair.open && raw.slice(cs, ce) === pair.close) {
      return [
        [os, oe],
        [cs, ce],
      ];
    }
    const res = removeFormatAt(raw, span.kind, span.text, os / Math.max(1, raw.length));
    return res ? res.cuts.map((c) => [c.start, c.end] as [number, number]) : null;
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
    const entries: NowEntry[] = [];
    for (const path of keep) {
      const book = this.library.byPath.get(path);
      if (book) {
        entries.push({ path, title: book.title, book });
        continue;
      }
      const node = (this.app.vault as unknown as VaultLike).getAbstractFileByPath?.(path);
      if (!node) continue;
      // TFolder 的标志是 children 数组；文件夹不会打开正文，单击只回书库定位
      if (!Array.isArray(node.children)) continue;
      entries.push({ path, title: node.path.split("/").pop() || path, folder: node });
    }
    if (!entries.length) return;

    const size = this.plugin.settings.coverSize ?? "m";
    const wrap = parent.createDiv({ cls: `lsb-now lsb-now-${size}` });
    const head = wrap.createDiv({ cls: "lsb-now-head" });
    const caret = head.createSpan({ cls: "lsb-caret" + (this.nowOpen ? " is-open" : "") });
    setPluginIcon(caret, "chevron-right", "▸");
    head.createSpan({ cls: "lsb-now-title", text: "正在阅读" });
    head.createSpan({ cls: "lsb-now-count", text: String(entries.length) });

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

    for (const entry of entries) this.renderNowCard(rail, entry);
  }

  private renderNowCard(rail: HTMLElement, entry: NowEntry) {
    const isFolder = !entry.book;
    const card = rail.createDiv({
      cls: "lsb-now-card" + (isFolder ? " is-folder" : ""),
      attr: {
        "data-path": entry.path,
        title: isFolder
          ? `${entry.title}\n单击在书库中显示这个文件夹（整夹算一本）`
          : `${entry.title}\n单击阅读 · 长按在新标签页打开`,
      },
    });
    const cover = card.createDiv({
      cls: "lsb-now-cover" + (isFolder ? " is-folder" : ""),
    });
    card.createDiv({ cls: "lsb-now-name", text: entry.title, attr: { title: entry.title } });
    // 正在读的那本在书架上也要标出来
    if ((this.plugin.activeReaderPath?.() ?? "") === entry.path) card.addClass("is-current");

    const x = card.createEl("button", {
      cls: "lsb-now-x clickable-icon",
      attr: { "aria-label": `移出「正在阅读」：${entry.title}`, title: "移出正在阅读" },
    });
    setPluginIcon(x, "x", "×");
    for (const evt of ["pointerdown", "pointerup", "click"]) {
      x.addEventListener(evt, (e: Event) => e.stopPropagation());
    }
    x.addEventListener("click", (e) => {
      e.preventDefault();
      void this.plugin.toggleReadingNow(entry.path);
    });

    if (isFolder) {
      const icon = cover.createSpan({ cls: "lsb-now-folder-icon" });
      setPluginIcon(icon, "folder-open", "📁");
      const reveal = () => void this.plugin.revealInLibrary?.(entry.path, true);
      bindLongPress(card, reveal, reveal);
    } else {
      bindLongPress(
        card,
        () => void this.plugin.openInNewTab(entry.book!),
        () => void this.plugin.activateReader(entry.book)
      );
      void this.fillCover(cover, entry.book!);
    }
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
          if (file) {
            // 优先用 vault.getResourcePath：移动端 / 桌面端都会给出可用的 app:// 资源地址；
            // adapter 兜底给旧版本或测试桩用
            try {
              if (typeof this.app.vault.getResourcePath === "function") {
                info.img = this.app.vault.getResourcePath(file);
              }
            } catch {
              /* 退回适配器解析 */
            }
            if (!info.img) {
              try {
                info.img = this.app.vault.adapter.getResourcePath(file.path);
              } catch {
                /* 找不到资源就按文字封面显示 */
              }
            }
          }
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

  /** 只渲染视口附近的展平行：DOM 行数与书目总量无关 */
  private renderTreeWindow() {
    const tree = this.treeEl;
    const win = this.treeWindowEl;
    if (!tree || !win) return;
    const total = this.flatRows.length;
    if (!total) {
      win.replaceChildren();
      this.updatePin(-1);
      return;
    }
    const start = Math.max(0, Math.floor(tree.scrollTop / ROW_H) - OVERSCAN);
    const end = Math.min(total, start + Math.ceil((tree.clientHeight || 520) / ROW_H) + OVERSCAN * 2);
    const frag = createFragment();
    for (let i = start; i < end; i++) frag.appendChild(this.createFlatRow(this.flatRows[i], i));
    win.replaceChildren(frag);
    // 刚定位过的行：窗口重画后按行号把高亮贴回去
    const pending = this.revealRow;
    if (pending && Date.now() < pending.until) this.markRevealRow(pending.index);
    this.updatePin(Math.max(0, Math.min(total - 1, Math.floor(tree.scrollTop / ROW_H))));
  }

  /**
   * 目录树吸顶条：视口最上面一行属于某个书库 / 文件夹（书、子文件夹、空文件夹都算）时，
   * 把它钉在树顶部——各个书库和文件夹都能吸顶。
   * 它自己那行已经滚到视口上面才显示；点一下折叠它并回到它的位置。
   */
  private updatePin(first: number) {
    const slot = this.pinSlotEl;
    const pin = this.pinEl;
    if (!slot || !pin) return;
    const tree = this.treeEl;
    const hide = () => {
      this.pinTarget = null;
      this.pinSig = "";
      slot.toggleClass("is-shown", false);
    };
    // 刚点了吸顶条折叠完：让折叠后的目录行露出来，滚动一下再按常规判断
    if (tree && this.pinMutedTop >= 0 && tree.scrollTop === this.pinMutedTop) {
      hide();
      return;
    }
    this.pinMutedTop = -1;
    const row = first >= 0 ? this.flatRows[first] : undefined;
    const ownerIdx = row ? row.folder : -1;
    const owner = ownerIdx >= 0 && ownerIdx < first ? this.flatRows[ownerIdx] : undefined;
    // 书库行和文件夹行都能吸顶
    if (!owner || (owner.kind !== "dir" && owner.kind !== "lib")) {
      hide();
      return;
    }
    const key = owner.kind === "lib" ? owner.group.key : owner.node.rel;
    const name = owner.kind === "lib" ? owner.group.name : owner.node.name;
    const count = owner.kind === "lib" ? owner.group.tree.count : owner.node.count;
    this.pinTarget = { index: ownerIdx, key };
    slot.toggleClass("is-shown", true);
    const sig = `${ownerIdx}|${key}`;
    if (this.pinSig !== sig) {
      this.pinSig = sig;
      pin.empty();
      const caret = pin.createSpan({ cls: "lsb-caret is-open" });
      setPluginIcon(caret, "chevron-right", "▸");
      pin.createSpan({ cls: "lsb-pin-name", text: name });
      pin.createSpan({ cls: "lsb-pin-count", text: String(count) });
    }
    const full =
      owner.kind === "lib"
        ? owner.group.path || owner.group.name
        : key.split("/").filter(Boolean).join(" / ") || name;
    pin.setAttr("aria-label", `折叠「${full}」`);
    pin.setAttr("title", `点击折叠「${full}」`);
  }

  /** 点吸顶条：折叠它并把这行滚到视口顶部，让折叠结果直接看得见 */
  private collapsePinned() {
    const target = this.pinTarget;
    if (!target || !this.expanded.has(target.key)) return;
    this.expanded.delete(target.key);
    void this.persistExpanded();
    this.flatRows = this.flattenTreeRows();
    this.syncTreeHeight();
    const tree = this.treeEl;
    if (tree) {
      const last = Math.max(0, this.flatRows.length - 1);
      tree.scrollTop = Math.max(0, Math.min(target.index, last) * ROW_H);
      this.scrollMemo.tree = tree.scrollTop;
      this.pinMutedTop = tree.scrollTop;
    }
    this.renderTreeWindow();
  }

  private createFlatRow(row: FlatRow, index: number): HTMLElement {
    const el = createDiv({ cls: "lsb-vrow" });
    el.style.top = index * ROW_H + "px";
    el.setAttr("data-row-index", String(index));
    this.rowData.set(el, row);

    if (row.kind === "book") {
      el.addClass("lsb-book");
      // 视觉缩进按目录深度算，data-depth 记成下一层，便于按层级判断父子关系
      el.setAttr("data-depth", String(row.depth + 1));
      el.style.paddingLeft = 18 + row.depth * 12 + "px";
      this.decorateBookRow(el, row.book);
      return el;
    }

    if (row.kind === "lib") {
      el.addClass("lsb-dir", "lsb-lib");
      el.setAttr("data-row", "lib");
      el.setAttr("data-depth", "0");
      el.setAttr("data-group-key", row.group.key);
      el.setAttr("data-root-index", String(row.group.index));
      if (this.expanded.has(row.group.key)) el.addClass("is-open");
      const caret = el.createSpan({ cls: "lsb-caret" });
      setPluginIcon(caret, "chevron-right", "▸");
      if (this.expanded.has(row.group.key)) caret.addClass("is-open");
      el.createSpan({
        cls: "lsb-dir-name",
        text: row.group.name,
        attr: { title: row.group.path || row.group.name },
      });
      el.createSpan({ cls: "lsb-count", text: String(row.group.tree.count) });
      return el;
    }

    el.addClass("lsb-dir");
    el.setAttr("data-row", row.kind);
    el.setAttr("data-depth", String(row.depth));
    el.setAttr("data-rel", row.node.rel);
    el.setAttr("data-root-index", String(row.rootIndex));
    if (row.kind === "empty") {
      el.addClass("lsb-dir-empty");
      el.style.paddingLeft = 6 + row.depth * 12 + 20 + "px";
      el.setAttribute("title", "空文件夹（没有 Markdown 文档）");
    } else {
      el.style.paddingLeft = 6 + row.depth * 12 + "px";
      if (this.expanded.has(row.node.rel)) el.addClass("is-open");
    }
    if (row.kind === "dir") {
      const caret = el.createSpan({ cls: "lsb-caret" });
      setPluginIcon(caret, "chevron-right", "▸");
      if (this.expanded.has(row.node.rel)) caret.addClass("is-open");
    }
    el.createSpan({ cls: "lsb-dir-name", text: row.node.name });
    el.createSpan({ cls: "lsb-count", text: String(row.node.count) });
    const more = el.createEl("button", {
      cls: "lsb-dir-more clickable-icon",
      attr: {
        "aria-label": `更多操作：${row.node.name}`,
        title: row.kind === "empty" ? "更多操作" : "更多操作：整包分享 / 忽略",
      },
    });
    setPluginIcon(more, "more-horizontal", "⋯");
    return el;
  }

  private flashRow(row: HTMLElement) {
    row.addClass("is-open");
    window.setTimeout(() => row.removeClass("is-open"), 600);
  }

  /**
   * 展开 / 折叠一行：把被点的那一行钉在原来的位置。
   * 子行增减会改变整棵树的长度，浏览器会按新高度重算滚动范围，
   * 只重画窗口不锁锚点的话，列表会自己跳（常见是跳回最上面）。
   */
  private toggleFlatKey(key: string, rowEl?: HTMLElement | null) {
    const tree = this.treeEl;
    // 行顶相对视口顶的距离：换完子行后用它把这一行放回原处
    const index = Number(rowEl?.getAttribute("data-row-index"));
    const offset = tree && Number.isFinite(index) ? index * ROW_H - tree.scrollTop : 0;

    if (this.expanded.has(key)) this.expanded.delete(key);
    else this.expanded.add(key);
    void this.persistExpanded();
    this.flatRows = this.flattenTreeRows();
    // 总高度跟着行数走，否则滚动范围还停在展开前的长度
    this.syncTreeHeight();

    if (tree) {
      const next = Number.isFinite(index) ? this.indexOfKey(key) : -1;
      if (next >= 0) tree.scrollTop = Math.max(0, next * ROW_H - offset);
      this.scrollMemo.tree = tree.scrollTop;
    }
    this.renderTreeWindow();
  }

  /** 行在展平后列表里的位置；被折叠的父行自己还在，所以总能找到 */
  private indexOfKey(key: string): number {
    return this.flatRows.findIndex((r) =>
      r.kind === "lib" ? r.group.key === key : r.kind === "book" ? false : r.node.rel === key
    );
  }

  /** 占位层的高度 = 总行数 × 行高；展开/折叠后必须同步，否则滚动条长度是假的 */
  private syncTreeHeight() {
    const spacer = this.spacerEl;
    if (!spacer) return;
    spacer.style.height = this.flatRows.length * ROW_H + "px";
    spacer.setAttr("data-total-rows", String(this.flatRows.length));
  }

  /** 滚动 + 点击全部委托在容器上；虚拟行随滚随建，不保留旧监听器 */
  private bindTreeEvents(tree: HTMLElement) {
    const clearTimer = () => {
      if (this.press.timer) window.clearTimeout(this.press.timer);
      this.press.timer = 0;
    };

    tree.addEventListener(
      "scroll",
      () => {
        // 手指还按着时列表开始滚动 = 用户在滑列表，不是长按 / 点选：
        // 取消长按计时并标成滑动，松手后若补发 click 也不会误切书
        if (this.press.row) {
          this.press.moved = true;
          clearTimer();
        }
        if (this.treeScrollRaf) return;
        this.treeScrollRaf = window.requestAnimationFrame(() => {
          this.treeScrollRaf = 0;
          this.renderTreeWindow();
        });
      },
      { passive: true }
    );

    const bookFrom = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (!t || t.closest("button")) return null;
      const row = t.closest<HTMLElement>(".lsb-book");
      if (!row) return null;
      const book = this.library.byPath.get(row.getAttribute("data-path") ?? "");
      return book ? { row, book } : null;
    };

    tree.addEventListener("pointerdown", (e: PointerEvent) => {
      // 右键交给 contextmenu 弹「更多」，别让右键按住 450ms 误触「另开标签页」
      if (e.button !== 0) return;
      this.suppressClick = false;
      const hit = bookFrom(e);
      if (!hit) {
        clearTimer();
        this.press.row = null;
        return;
      }
      clearTimer();
      this.press = { row: hit.row, timer: 0, fired: false, moved: false, x: e.clientX, y: e.clientY };
      this.press.timer = window.setTimeout(() => {
        this.press.timer = 0;
        if (this.press.moved) return;
        this.press.fired = true;
        void this.plugin.openInNewTab(hit.book);
      }, 450);
    });
    tree.addEventListener("pointermove", (e: PointerEvent) => {
      if (!this.press.row) return;
      if (Math.abs(e.clientX - this.press.x) + Math.abs(e.clientY - this.press.y) > 8) {
        this.press.moved = true;
        clearTimer();
      }
    });
    tree.addEventListener("pointerup", () => {
      if (this.press.row && this.press.moved) this.suppressClick = true;
      clearTimer();
      this.press.row = null;
    });
    tree.addEventListener("pointercancel", () => {
      if (this.press.row) this.suppressClick = true;
      clearTimer();
      this.press.row = null;
    });
    tree.addEventListener("pointerleave", () => {
      if (this.press.row) this.press.moved = true;
      clearTimer();
    });
    tree.addEventListener("contextmenu", (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || t.closest("button")) return;
      const row = t.closest<HTMLElement>(".lsb-book, .lsb-dir");
      if (!row || !tree.contains(row)) return;
      // 右键 = 行末「更多」按钮：书行、目录行都是同一套菜单，菜单也贴在那个按钮旁
      let anchor: HTMLElement | null = null;
      let open: (() => void) | null = null;
      if (row.classList.contains("lsb-book")) {
        const book = this.library.byPath.get(row.getAttribute("data-path") ?? "");
        if (book) {
          anchor = row.querySelector<HTMLElement>(".lsb-book-more") ?? row;
          open = () => this.openBookMenu(anchor!, book);
        }
      } else {
        const data = this.rowData.get(row);
        if (data && (data.kind === "dir" || data.kind === "empty")) {
          anchor = row.querySelector<HTMLElement>(".lsb-dir-more") ?? row;
          open = () => this.openDirMenu(anchor!, data.node, data.rootPath);
        }
      }
      if (!open) return;
      e.preventDefault();
      clearTimer();
      this.press = { row: null, timer: 0, fired: false, moved: false, x: 0, y: 0 };
      open();
    });

    tree.addEventListener("click", (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      // 滑动 / 滚动收尾时补发的 click：直接吞掉，别把书切走、也别弹菜单
      if (this.suppressClick) {
        this.suppressClick = false;
        return;
      }
      const btn = t.closest("button") as HTMLElement | null;
      if (btn) {
        e.preventDefault();
        const row = btn.closest<HTMLElement>(".lsb-book, .lsb-dir");
        if (!row) return;
        if (btn.classList.contains("lsb-book-more")) {
          const book = this.library.byPath.get(row.getAttribute("data-path") ?? "");
          if (book) this.openBookMenu(btn, book);
          return;
        }
        if (btn.classList.contains("lsb-dir-more")) {
          const data = this.rowData.get(row);
          if (!data || (data.kind !== "dir" && data.kind !== "empty")) return;
          this.openDirMenu(btn, data.node, data.rootPath);
        }
        return;
      }

      const bookRow = t.closest<HTMLElement>(".lsb-book");
      if (bookRow && bookRow.getAttribute("data-path")) {
        const book = this.library.byPath.get(bookRow.getAttribute("data-path")!);
        if (!book) return;
        if (this.press.fired) {
          this.press.fired = false;
          return;
        }
        if (e.button === 1 || e.metaKey || e.ctrlKey) void this.plugin.openInNewTab(book);
        else void this.plugin.activateReader(book);
        this.flashRow(bookRow);
        return;
      }

      const libRow = t.closest<HTMLElement>('.lsb-lib[data-row="lib"]');
      if (libRow) {
        const data = this.rowData.get(libRow);
        if (data && data.kind === "lib") this.toggleFlatKey(data.group.key, libRow);
        return;
      }
      const dirRow = t.closest<HTMLElement>('.lsb-dir[data-row="dir"]');
      if (dirRow) {
        const data = this.rowData.get(dirRow);
        if (data && data.kind === "dir") this.toggleFlatKey(data.node.rel, dirRow);
      }
    });
  }

  private renderTree() {
    const box = this.treeEl;
    if (!box) return;
    box.empty();
    this.ignoredEl?.empty();
    this.flatRows = [];
    this.treeWindowEl = null;
    this.spacerEl = null;
    this.pinSlotEl = null;
    this.pinEl = null;
    this.pinSig = "";
    this.pinTarget = null;
    this.pinMutedTop = -1;

    // 还没配置任何书库：跟「有书库但里面没文档」是两回事，别让人以为是路径写错
    if (!(this.plugin.settings.dataRoots ?? []).length) {
      const box2 = box.createDiv({ cls: "lsb-empty lsb-empty-nolib" });
      box2.createDiv({ cls: "lsb-empty-title", text: "还没有添加书库" });
      box2.createDiv({
        cls: "lsb-empty-text",
        text: "先指定一个放 md 文档的文件夹，书才会出现在这里。",
      });
      const btn = box2.createEl("button", { cls: "lsb-empty-btn mod-cta", text: "添加书库" });
      btn.addEventListener("click", () => this.openLibPanel(true));
      return;
    }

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
    this.flatRows = this.flattenTreeRows();
    const pinSlot = box.createDiv({ cls: "lsb-pin-slot" });
    const pinBtn = pinSlot.createEl("button", { cls: "lsb-pin", attr: { type: "button" } });
    pinBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.collapsePinned();
    });
    this.pinSlotEl = pinSlot;
    this.pinEl = pinBtn;
    this.pinSig = "";
    this.pinTarget = null;
    const spacer = box.createDiv({ cls: "lsb-virtual-spacer" });
    this.spacerEl = spacer;
    this.treeWindowEl = spacer.createDiv({ cls: "lsb-window" });
    box.setAttr("data-row-height", String(ROW_H));
    this.syncTreeHeight();
    this.renderTreeWindow();
    if (this.ignoredEl) this.renderIgnored(this.ignoredEl);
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

  /**
   * 筛选结果：书库 → 分类 → 书。
   * 每组默认展开先画一小组，组末按类加载更多；收起某组只清掉它自己的书行，
   * 其他组的书始终直接可见，也不用先点开分类才看到书。
   */
  private renderFlat(box: HTMLElement) {
    const q = this.libFilter.toLowerCase();
    const hits = this.library.books.filter((b) =>
      (b.title + " " + b.rel).toLowerCase().includes(q)
    );
    if (!hits.length) {
      box.createDiv({ cls: "lsb-empty", text: `没有匹配「${this.libFilter}」的书名。` });
      return;
    }
    // 换词重新决定默认展开方式；同一个词继续输入则保留用户点开过的分类
    if (q !== this.flatQuery) {
      this.flatQuery = q;
      this.filterCollapsed.clear();
      this.filterPages.clear();
    }
    const current = this.plugin.activeReaderPath?.() ?? "";
    const groups = this.flatGroups()
      .map((g) => ({
        ...g,
        books: hits.filter((b) => {
          const i = this.library.rootIndexOf(b);
          return g.index < 0 ? i < 0 : i === g.index;
        }),
      }))
      .filter((g) => g.books.length);
    let catCount = 0;
    for (const g of groups) {
      catCount += new Set(g.books.map((b) => b.cat || "（未分类）")).size;
    }
    box.createDiv({ cls: "lsb-flat-head", text: `找到 ${hits.length} 篇 · ${catCount} 类` });

    for (const g of groups) {
      const rootRow = box.createDiv({ cls: "lsb-dir lsb-lib lsb-filter-root" });
      setPluginIcon(rootRow.createSpan({ cls: "lsb-caret" }), "chevron-right", "▸");
      const rootName = rootRow.createSpan({
        cls: "lsb-dir-name",
        attr: { title: g.path || g.name },
      });
      appendHit(rootName, g.name, this.libFilter);
      rootRow.createSpan({ cls: "lsb-count", text: String(g.books.length) });
      const rootKids = box.createDiv({ cls: "lsb-kids" });
      this.bindFilterFold(rootRow, rootKids, g.key);

      const byCat = new Map<string, BookMeta[]>();
      for (const b of g.books) {
        const cat = b.cat || "（未分类）";
        const arr = byCat.get(cat);
        if (arr) arr.push(b);
        else byCat.set(cat, [b]);
      }
      for (const cat of Array.from(byCat.keys()).sort(naturalCompare)) {
        const books = byCat.get(cat) ?? [];
        const key = g.key + "|" + cat;
        const catRow = rootKids.createDiv({ cls: "lsb-dir lsb-filter-cat" });
        setPluginIcon(catRow.createSpan({ cls: "lsb-caret" }), "chevron-right", "▸");
        appendHit(catRow.createSpan({ cls: "lsb-dir-name" }), cat, this.libFilter);
        catRow.createSpan({ cls: "lsb-count", text: String(books.length) });
        const kids = rootKids.createDiv({ cls: "lsb-kids" });
        const fill = () => {
          kids.empty();
          const page = this.filterPages.get(key) ?? FLAT_CAT_PAGE;
          for (const b of books.slice(0, page)) {
            const row = kids.createDiv({ cls: "lsb-book lsb-flat lsb-filter-book" });
            this.decorateBookRow(row, b, current, this.libFilter);
          }
          if (books.length > page) {
            const more = kids.createDiv({
              cls: "lsb-more",
              text: `继续显示本类剩余 ${books.length - page} 本`,
            });
            more.addEventListener("click", (e) => {
              e.stopPropagation();
              this.filterPages.set(key, page + FLAT_CAT_PAGE);
              fill();
            });
          }
        };
        this.bindFilterFold(catRow, kids, key, fill);
      }
    }
  }

  /**
   * 筛选结果里一行标题的开合。带 fill 的分类按需画书：
   * 收起时把书行从 DOM 摘掉，点开再画，大分类才不会一直占着渲染量。
   */
  private bindFilterFold(row: HTMLElement, kids: HTMLElement, key: string, fill?: () => void) {
    const apply = () => {
      const open = !this.filterCollapsed.has(key);
      row.toggleClass("is-open", open);
      row.querySelector(".lsb-caret")?.toggleClass("is-open", open);
      kids.toggleClass("lsb-hidden", !open);
      if (!open && fill) kids.empty();
      else if (open && fill && !kids.children.length) {
        if (!this.filterPages.has(key)) this.filterPages.set(key, FLAT_CAT_PAGE);
        fill();
      }
    };
    row.addEventListener("click", () => {
      if (this.filterCollapsed.has(key)) this.filterCollapsed.delete(key);
      else this.filterCollapsed.add(key);
      apply();
    });
    apply();
  }

  private decorateBookRow(
    row: HTMLElement,
    book: BookMeta,
    current = this.plugin.activeReaderPath?.() ?? "",
    query = ""
  ) {
    row.setAttr("data-path", book.path);
    row.setAttr("data-row", "book");
    this.rowData.set(row, { kind: "flat-book", book });
    row.createSpan({ cls: "lsb-book-icon" }).setText("•");
    const main = row.createDiv({ cls: "lsb-book-main" });
    appendHit(main.createDiv({ cls: "lsb-book-title" }), book.title, query);
    // 第二行始终占位：没有分组的书也保留行位，保证虚拟列表里每行高度一致
    const meta = main.createDiv({ cls: "lsb-book-meta" });
    if (book.group) appendHit(meta, book.group, query);
    row.setAttribute("title", "单击切换书籍 · 长按在新标签页打开 · 右键更多操作");

    // 右侧「更多」：加入正在阅读 / 分享 / 另开 / 忽略，都收在这一个入口里。
    // 点击和长按都委托在 .lsb-tree 上，虚拟行随滚随重建，不再逐行绑监听器。
    const moreBtn = row.createEl("button", {
      cls: "lsb-book-more clickable-icon",
      attr: { "aria-label": `更多操作：${book.title}`, title: "更多操作" },
    });
    setPluginIcon(moreBtn, "more-horizontal", "⋯");

    // 多标签时标出当前正在看的那本（侧栏重绘后也能认出来）
    row.toggleClass("is-current", !!current && current === book.path);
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
        icon: "folder",
        label: "在文件列表中定位",
        onClick: () => this.revealInFiles(book.path, book.title),
      },
      {
        icon: "pencil",
        label: "重命名",
        hint: "文件名",
        onClick: () => this.renameBook(book),
      },
      {
        icon: "eye-off",
        label: "忽略这本书",
        onClick: () => void this.ignoreBook(book),
      },
      {
        icon: "trash",
        label: "删除这本书",
        danger: true,
        sep: true,
        onClick: () => void this.deleteBooks([book], `《${book.title}》`),
      },
    ];
    showPopup(anchor, items, book.title, book.group || book.path);
  }

  /** vault 里的真实文件对象（测试桩用普通对象，按 path 认） */
  private fileOfPath(path: string): VaultFileLike | null {
    const vault = this.app.vault as unknown as VaultLike;
    const f = vault.getAbstractFileByPath?.(path);
    return f && f.path === path ? f : null;
  }

  private fileOf(book: BookMeta): VaultFileLike | null {
    return this.fileOfPath(book.path);
  }

  // ---------------------------------------------------------------- 重命名

  /**
   * 输入框校验：返回错误文案或 null。
   * 去掉首尾空白后按「同目录 + 新名 + 原扩展名」拼出新路径，撞名就当场拦下。
   */
  private checkNewName(value: string, dir: string, ext: string, oldPath: string): string | null {
    if (!value) return "名字不能为空";
    if (BAD_NAME_RE.test(value)) return '名字里不能用 \\ / : * ? " < > | # ^ [ ] 这些字符';
    if (value === "." || value === "..") return "这个名字不能用";
    if (/^[.\s]|[.\s]$/.test(value)) return "名字首尾不能是空格或点";
    const next = `${dir}${value}${ext}`;
    if (next === oldPath) return null;
    if (this.fileOfPath(next)) return "这个位置已经有同名的文件或文件夹了";
    return null;
  }

  /** 书行的「重命名」：改的是磁盘上的 md 文件名，扩展名保持 .md */
  private renameBook(book: BookMeta) {
    const file = this.fileOf(book);
    if (!file) {
      new Notice("找不到对应的文件，可能已被移动或删除");
      return;
    }
    const oldPath = book.path;
    const slash = oldPath.lastIndexOf("/");
    const dir = slash >= 0 ? oldPath.slice(0, slash + 1) : "";
    const name = oldPath.slice(slash + 1).replace(/\.md$/i, "");
    new PromptModal(this.app, {
      title: "重命名文档",
      label: dir ? `位置：${dir}` : "位置：书库根目录",
      initial: name,
      confirmText: "重命名",
      validate: (v) => this.checkNewName(v, dir, ".md", oldPath),
      onSubmit: async (v) => {
        if (v === name) return;
        await this.applyRename(file, `${dir}${v}.md`);
      },
    }).open();
  }

  /** 目录行的「重命名」：整只文件夹改名（子目录、书、其他文件跟着走） */
  private renameFolder(node: TreeNode, rootPath = "") {
    const path = rootPath ? `${rootPath}/${node.rel}` : node.rel;
    const folder = this.fileOfPath(path);
    if (!folder) {
      new Notice(`找不到文件夹：${path}`);
      return;
    }
    const slash = path.lastIndexOf("/");
    const dir = slash >= 0 ? path.slice(0, slash + 1) : "";
    new PromptModal(this.app, {
      title: "重命名文件夹",
      label: dir ? `位置：${dir}` : "位置：书库根目录",
      initial: node.name,
      confirmText: "重命名",
      validate: (v) => this.checkNewName(v, dir, "", path),
      onSubmit: async (v) => {
        if (v === node.name) return;
        await this.applyRename(folder, `${dir}${v}`);
      },
    }).open();
  }

  /**
   * 真正改名：优先走 fileManager.renameFile（Obsidian 会顺带修好库内链接），
   * 再退到 vault.rename。改名后索引与书库都要重建，所以统一 scheduleRebuild。
   */
  private async applyRename(file: VaultFileLike, nextPath: string) {
    const vault = this.app.vault as unknown as VaultLike;
    const manager = (this.app as unknown as { fileManager?: FileManagerLike }).fileManager;
    try {
      if (typeof manager?.renameFile === "function") await manager.renameFile(file, nextPath);
      else if (typeof vault.rename === "function") await vault.rename(file, nextPath);
      else throw new Error("当前 Obsidian 版本不支持重命名");
      new Notice(`已重命名为「${nextPath.split("/").pop()}」`);
      this.scheduleRebuild();
      this.plugin.refreshViews?.();
    } catch (e) {
      console.warn("[Living Stone] 重命名失败", file.path, nextPath, e);
      new Notice("重命名失败：可能存在同名文件或没有写入权限");
    }
  }

  /** 给文件列表里的目标行（及其父目录）加临时标记 */
  private markRevealed(el: HTMLElement, target: boolean) {
    const cls = target ? "ls-reveal-flash" : "ls-reveal-parent";
    el.removeClass(target ? "ls-reveal-parent" : "ls-reveal-flash");
    const prev = this.revealTimers.get(el);
    if (prev) window.clearTimeout(prev);
    el.addClass(cls);
    this.revealMarked.add(el);
    const timer = window.setTimeout(() => {
      el.removeClass(cls);
      this.revealTimers.delete(el);
      this.revealMarked.delete(el);
    }, 4000);
    this.revealTimers.set(el, timer);
  }

  /** 找到文件列表真正可滚的容器；目标还没渲染出来时也能从 view 里找到 */
  private explorerScroller(explorer: FileExplorerLike, el?: HTMLElement): HTMLElement | null {
    let fallback: HTMLElement | null = null;
    if (el?.isConnected) {
      let cur: HTMLElement | null = el.parentElement;
      while (cur) {
        const overflow = window.getComputedStyle(cur).overflowY;
        if (overflow === "auto" || overflow === "scroll") {
          if (cur.clientHeight > 0) return cur;
          fallback ??= cur;
        }
        cur = cur.parentElement;
      }
    }
    if (fallback) return fallback;
    const root = explorer.containerEl;
    if (!root) return null;
    const nav = root.querySelector<HTMLElement>(".nav-files-container");
    if (nav) return nav;
    for (const candidate of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
      const overflow = window.getComputedStyle(candidate).overflowY;
      if ((overflow === "auto" || overflow === "scroll") && candidate.clientHeight > 0) {
        return candidate;
      }
    }
    return root;
  }

  /**
   * 把条目滚到可视区域中央。条目已被虚拟列表收起来时，按当前可见的 fileItems
   * 顺序估算落点，等它渲染出来再按 rect 精调 —— 只靠 scrollIntoView 在长列表里常常没反应。
   */
  private scrollRevealItem(
    el: HTMLElement,
    container: HTMLElement | null,
    items: Record<string, FileItemLike> | undefined,
    item: FileItemLike
  ) {
    if (!container) {
      el.scrollIntoView({ block: "center", inline: "nearest" });
      return;
    }
    if (el.isConnected && activeDocument.body.contains(el)) {
      const er = el.getBoundingClientRect();
      if (er.height > 0) {
        const cr = container.getBoundingClientRect();
        const wanted = er.top - cr.top + container.scrollTop - container.clientHeight / 2 + er.height / 2;
        const next = Math.max(0, wanted);
        if (Math.abs(next - container.scrollTop) > 1) container.scrollTop = next;
        return;
      }
    }
    // 虚拟列表把行卸载了：按比例估算，后续重试会把它精确居中
    if (!items) return;
    const all = Object.values(items);
    const visible = all.filter((it) => {
      let p = it.parent;
      while (p) {
        if (p.collapsed) return false;
        p = p.parent;
      }
      return true;
    });
    const idx = visible.indexOf(item);
    if (idx < 0) return;
    const inner = container.firstElementChild as HTMLElement | null;
    const total = inner
      ? parseFloat(inner.style.minHeight) || inner.scrollHeight || container.scrollHeight
      : container.scrollHeight;
    const ratio = idx / Math.max(1, visible.length - 1);
    container.scrollTop = Math.max(0, ratio * total - container.clientHeight / 2);
  }

  /**
   * 跳到左侧文件列表里的对应文件 / 文件夹，标出目标并滚到可见处；不打开文件正文。
   * 优先用文件列表内部的 fileItems（展开父目录 + 自己算滚动位置），
   * 拿不到再退回核心插件的 revealInFolder —— 两条路都不会打开书。
   */
  private revealInFiles(path: string, label: string, folder = false) {
    // 新一轮定位：撤掉旧标记，并让上一轮还在排队的重试全部作废
    const token = ++this.revealToken;
    for (const el of Array.from(this.revealMarked)) {
      window.clearTimeout(this.revealTimers.get(el) ?? 0);
      el.removeClass("ls-reveal-flash");
      el.removeClass("ls-reveal-parent");
      this.revealTimers.delete(el);
    }
    this.revealMarked.clear();

    const file = this.fileOfPath(path);
    if (!file) {
      new Notice(`找不到${folder ? "文件夹" : "文件"}：${path}`);
      return;
    }
    const ws = this.app.workspace as unknown as WorkspaceLike;
    const leaves = ws.getLeavesOfType?.("file-explorer") ?? [];
    // 多窗口时优先用看得见的那个文件列表
    const visible = (leaf: { containerEl?: HTMLElement }) =>
      !!leaf.containerEl?.isConnected && window.getComputedStyle(leaf.containerEl).display !== "none";
    const ordered = leaves.slice().sort((a, b) => Number(visible(b)) - Number(visible(a)));
    for (const leaf of ordered) {
      // 视图可能还是占位（首次启动还没渲染），也要先把侧栏切过去，
      // 真正的文件列表会在切换后建起来，由 revealInExplorer 的重试接着做。
      if (!leaf) continue;
      ws.revealLeaf?.(leaf);
      // 刚启动、还没切到文件列表时，这个视图可能只是占位：fileItems 与行元素都要等
      // 侧栏真正渲染出来才有。所以重试里每次重新读 leaf.view，别抱着首次拿到的对象。
      this.revealInExplorer(leaf, path, file, token);
      new Notice(`已在文件列表定位：${label}`);
      return;
    }
    new Notice("没有找到文件列表，请先打开左侧文件列表再定位");
  }

  /**
   * 在（可能还没渲染完的）文件列表里定位。
   * 首次打开 Obsidian 时，文件列表视图是在 revealLeaf 之后才真正建起来的：
   * 这时候 fileItems 是空的、行元素还不存在，只在当下做一次定位会什么都没发生，
   * 用户得再点一次。这里按时间表反复尝试，直到目标行真的被渲染出来并标亮。
   */
  private revealInExplorer(
    leaf: { view?: FileExplorerLike; containerEl?: HTMLElement },
    path: string,
    file: VaultFileLike,
    token: number
  ) {
    // 行元素会被虚拟列表换掉：换了一行就重新贴一次高亮，别停在旧元素上
    let markedEl: HTMLElement | null = null;
    // 文件列表自己的 revealInFolder 只在开头几次调用：它能正确处理折叠层级，
    // 但反复调用会跟我们的居中滚动互相拉扯
    let reveals = 0;
    const attempt = () => {
      if (token !== this.revealToken) return;
      // 视图可能刚被替换成真正的文件列表，每轮都重新取
      const explorer = leaf?.view;
      if (!explorer) return;
      const known = explorer.fileItems?.[path] ?? null;
      const knownEl = known?.selfEl ?? null;
      if (known && knownEl && knownEl === markedEl && knownEl.isConnected) return;
      if (reveals < 3) {
        reveals++;
        // 树还没建好时这条也是唯一能做的一步：先让核心插件把路径带进视野
        try {
          explorer.revealInFolder?.(file);
        } catch {
          /* 视图还没就绪，下一轮再来 */
        }
      }
      // revealInFolder 可能刚刚才把条目补进 fileItems，这里要重新取
      const item = explorer.fileItems?.[path] ?? null;
      if (!item) return;
      try {
        explorer.tree?.setFocusedItem?.(item, true);
      } catch (e) {
        console.warn("[Living Stone] 文件列表聚焦失败", path, e);
      }
      let p = item.parent;
      while (p) {
        p.setCollapsed?.(false);
        const parentEl = p.selfEl;
        if (parentEl && parentEl !== item.selfEl) this.markRevealed(parentEl, false);
        p = p.parent;
      }
      const el = item.selfEl ?? null;
      // 侧栏刚打开时容器可能还是 0 高，也要在每次重试里重新找可滚容器
      const container = this.explorerScroller(explorer, el ?? undefined);
      // 目标还没被虚拟列表渲染出来时也要先滚，否则永远等不到它出现
      if (el) this.scrollRevealItem(el, container, explorer.fileItems, item);
      if (!el || !el.isConnected || !activeDocument.body.contains(el)) return;
      if (el === markedEl) return;
      markedEl = el;
      this.markRevealed(el, true);
    };
    // 立刻试一次，之后覆盖「侧栏刚切过去 → 视图建好 → 虚拟列表渲染出目标」这段过程
    attempt();
    for (const delay of [40, 90, 160, 260, 400, 650, 1000, 1500]) {
      window.setTimeout(attempt, delay);
    }
  }

  private confirmDelete(title: string, message: string, confirmText: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      new ConfirmModal(this.app, {
        title,
        message,
        confirmText,
        danger: true,
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      }).open();
    });
  }

  /** 删除书籍：先二次确认，再把文件移进回收站（不做永久删除） */
  private async deleteBooks(books: BookMeta[], label: string) {
    const files = books
      .map((b) => this.fileOf(b))
      .filter((f): f is VaultFileLike => !!f);
    if (!files.length) {
      new Notice("找不到对应的 md 文件，可能已被移动或删除");
      return;
    }
    const ok = await this.confirmDelete(
      `删除${label}`,
      `确定要删除${label}吗？共 ${books.length} 篇文档。\n文件会移到系统回收站（不可用时移入书库内的 .trash），可以从回收站恢复；文件夹会保留。`,
      `删除 ${books.length} 篇`
    );
    if (!ok) return;
    let done = 0;
    const vault = this.app.vault as unknown as VaultLike;
    const manager = (this.app as unknown as { fileManager?: FileManagerLike }).fileManager;
    for (const file of files) {
      try {
        if (typeof vault.trash === "function") await vault.trash(file, true);
        else if (typeof manager?.trashFile === "function") await manager.trashFile(file);
        else await vault.delete?.(file, true);
        done++;
      } catch (e) {
        console.warn("[Living Stone] 删除失败", file.path, e);
      }
    }
    new Notice(done ? `已删除 ${done} 篇，可在回收站恢复` : "删除失败，请检查文件权限");
    this.scheduleRebuild();
    this.plugin.refreshViews?.();
  }

  /**
   * 删除文件夹：把对应的真实文件夹连同里面所有文件一起移入回收站。
   * 与「删除这本书」不同，这里不做逐篇枚举 —— 文件夹里可能还有非 md、子目录，
   * 交给 vault.trash 递归处理，才能做到「删掉整个文件夹」。
   * bookCount 为 0 时（空文件夹、只剩空子文件夹）文案不吹「N 篇文档」。
   */
  private async deleteFolder(node: TreeNode, rootPath: string, bookCount: number) {
    const path = rootPath ? `${rootPath}/${node.rel}` : node.rel;
    const vault = this.app.vault as unknown as VaultLike;
    const folder = vault.getAbstractFileByPath?.(path);
    if (!folder) {
      new Notice(`找不到文件夹：${path}`);
      return;
    }
    const ok = await this.confirmDelete(
      bookCount ? `删除整个分类「${node.name}」` : `删除文件夹「${node.name}」`,
      bookCount
        ? `确定要删除分类「${node.name}」吗？\n整个文件夹「${path}」以及里面的 ${bookCount} 篇文档和其他所有文件都会一起移到系统回收站（不可用时移入书库内的 .trash），可以从回收站恢复。`
        : `确定要删除文件夹「${node.name}」吗？\n整个文件夹「${path}」以及里面的所有文件都会一起移到系统回收站（不可用时移入书库内的 .trash），可以从回收站恢复。`,
      bookCount ? `删除文件夹（${bookCount} 篇）` : "删除文件夹"
    );
    if (!ok) return;
    const manager = (this.app as unknown as { fileManager?: FileManagerLike }).fileManager;
    try {
      if (typeof vault.trash === "function") await vault.trash(folder, true);
      else if (typeof manager?.trashFolder === "function") await manager.trashFolder(folder);
      else await vault.delete?.(folder, true);
      new Notice("已删除整个文件夹，可在回收站恢复");
      this.scheduleRebuild();
      this.plugin.refreshViews?.();
    } catch (e) {
      console.warn("[Living Stone] 删除分类文件夹失败", path, e);
      new Notice("删除失败，请检查文件权限");
    }
  }

  /** 分类下的全部书（含子分类），打包分享用 */
  private booksOf(node: TreeNode): BookMeta[] {
    const out: BookMeta[] = [...node.books];
    for (const child of node.children) out.push(...this.booksOf(child));
    return out;
  }

  /**
   * 分类行的「更多」菜单：整包分享 + 定位 + 忽略 + 删除。
   * 没有 md 的文件夹（纯空目录、只有空子文件夹、只有非 md 文件）同样要能定位和删除，
   * 否则这里会退化成一个只有「忽略」的菜单，用户就没法把它从磁盘上清掉了。
   */
  private openDirMenu(anchor: HTMLElement, node: TreeNode, rootPath = "") {
    const books = this.booksOf(node);
    const folderPath = rootPath ? `${rootPath}/${node.rel}` : node.rel;
    const items: PopupItem[] = [];
    if (books.length) {
      items.push({
        icon: "book-plus",
        label: "加入「正在阅读」",
        // 大部头常被拆成多篇 md：整个文件夹只算一本，点书架卡片回书库看位置
        hint: "整个文件夹（1 本）",
        onClick: () => void this.plugin.addReadingNow([folderPath]),
      });
      items.push({
        icon: "share",
        label: "分享整个分类",
        hint: `${books.length} 篇打包`,
        onClick: () => void this.plugin.shareBooks(books, node.name),
      });
    }
    // 没有 md 时也要能定位：文件夹本身在磁盘上是存在的
    const kids = this.childCountOf(folderPath);
    const hint = node.children.length
      ? "含子文件夹"
      : kids > 0
        ? "含其他文件"
        : "空文件夹";
    items.push({
      icon: "folder",
      label: "在文件列表中定位",
      hint: books.length ? `${books.length} 篇` : "文件夹",
      onClick: () => this.revealInFiles(folderPath, node.name, true),
    });
    items.push({
      icon: "pencil",
      label: "重命名文件夹",
      hint: "文件夹名",
      onClick: () => this.renameFolder(node, rootPath),
    });
    items.push({
      icon: "eye-off",
      label: "忽略此文件夹",
      danger: true,
      onClick: () => void this.ignoreDir(node.rel),
    });
    // 「删除」永远是最后一项：危险操作放末尾，不会被顺手点到
    items.push({
      icon: "trash",
      label: books.length ? "删除整个分类" : "删除文件夹",
      hint: books.length ? `${books.length} 篇 + 文件夹` : hint,
      danger: true,
      sep: true,
      onClick: () => void this.deleteFolder(node, rootPath, books.length),
    });
    // 顶层目录的 rel 和名字一样，就别在菜单头里重复一遍
    showPopup(anchor, items, node.name, node.rel === node.name ? "" : node.rel);
  }

  /** 真实文件夹里还有几项（空目录返回 0）；用于菜单提示 */
  private childCountOf(path: string): number {
    const folder = (this.app.vault as unknown as VaultLike).getAbstractFileByPath?.(path);
    const kids = folder?.children;
    return Array.isArray(kids) ? kids.length : 0;
  }
}
