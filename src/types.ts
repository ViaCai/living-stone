export interface BookMeta {
  /** 库内绝对路径（vault 相对） */
  path: string;
  /** 相对书库根目录的路径 */
  rel: string;
  /** 一级分类，如「04 倪集」 */
  cat: string;
  /** 分类下的子目录，用「 / 」连接，没有则为空串 */
  group: string;
  /** 显示标题 = 文件名去扩展名 */
  title: string;
  size: number;
  mtime: number;
}

/** 书库目录树节点：分类 → 子分类 → 子子分类 → 书 */
export interface TreeNode {
  /** 目录名 */
  name: string;
  /** 相对书库根的路径，根节点为空串 */
  rel: string;
  children: TreeNode[];
  books: BookMeta[];
  /** 子树内的书目总数 */
  count: number;
}

export interface TocEntry {
  /** 1-6 为 markdown 标题级别；0 表示「卷」这类伪标题 */
  level: number;
  text: string;
  /** 在清洗后文本中的行号，用于定位 */
  line: number;
  id: string;
  /**
   * heading：原文的 # 标题
   * volume：卷/部 伪标题（居中大字）
   * chapter：原文没打 # 的「第X章 / 第X篇」伪标题
   */
  kind: "heading" | "volume" | "chapter";
  /** 同一行文字在正文里第几次出现（0 起）：书前目录页与正文同名，靠它对准段落 */
  occ?: number;
}

/** 片段内的高亮区间（相对 snippet 起点） */
export interface MarkRange {
  start: number;
  length: number;
}

export interface SearchHit {
  book: BookMeta;
  /** 命中的小节标题（若有） */
  heading?: string;
  /** 纯文本片段，不含任何标记字符；高亮位置见 ranges */
  snippet: string;
  /** 片段内所有关键词的位置，多关键词时会有多段 */
  ranges: MarkRange[];
  /** 全文里所有关键词出现次数之和 */
  count: number;
  /** 主命中在扁平全文中的字符位置 */
  offset: number;
  /** = ranges[0].start，兼容旧代码 */
  matchStart: number;
  matchLength: number;
  /** 命中处在 prepare 清洗后正文中的行号，供阅读器直接定位（不传则退回关键词匹配） */
  line?: number;
}

/** 「正在阅读」书架上封面的尺寸档位 */
export type CoverSize = "s" | "m" | "l";

export interface LibrarySettings {
  /** 旧版单根目录，保留字段只为迁移；实际以 dataRoots 为准 */
  dataRoot: string;
  /** 书库根目录，可以多个；每个根目录里的 md 都会并入同一个书库树 */
  dataRoots: string[];
  /**
   * 与 dataRoots 一一对应的书库名。老版本没有这个字段，
   * 空名字按根目录末段兜底；书库侧栏优先显示这里的名字。
   */
  dataRootNames: string[];
  fontSize: number;
  lineHeight: number;
  /** 段间距，单位 em */
  paragraphGap: number;
  contentWidth: number;
  /** 不限制行宽：正文横跨整个标签页（忽略 contentWidth） */
  fullWidth: boolean;
  /** 正文左侧显示行号（按段落/标题等自然段编号，复制时不会带上号码） */
  lineNumbers: boolean;
  indent: boolean;
  /** 阅读器内目录面板是否展开 */
  tocVisible: boolean;
  /** 右侧滑轨上是否显示纲目圆点（与目录面板展开状态无关） */
  railDots: boolean;
  /** 全局大纲面板 / 横条纲目卡片的字号（px） */
  outlineFontSize: number;
  /** 点全局大纲标题跳转后是否保持大纲面板打开 */
  outlineKeepOpen: boolean;
  /** 全局大纲里过长的标题是否换行显示全文（关则单行省略） */
  outlineFullTitle: boolean;
  /** 全局大纲里标题与标题之间是否显示分割线 */
  outlineDivider: boolean;
  /**
   * 标记列表（侧栏「标记」页、阅读器目录里的「标记」页签）是否也列加粗。
   * 默认只列高亮与下划线：加粗在长文里太常见，列出来会把列表淹掉。
   */
  noteBold: boolean;
  /** 标记列表是否也列删除线（同上，默认关） */
  noteStrike: boolean;
  /** 底部状态栏：总字数 */
  statusChars: boolean;
  /** 底部状态栏：全文进度 */
  statusOverall: boolean;
  /** 底部状态栏：当前章节进度 */
  statusChapter: boolean;
  /** 阅读进度/历史最多保留几本书 */
  historyLimit: number;
  /**
   * 检索范围：空数组表示全库；否则为若干目录 rel（可多选，取并集）。
   * 老版本存的是单个字符串 searchScope，onload 时会迁移过来。
   */
  searchScopes: string[];
  /**
   * 忽略的文件夹（相对书库根，可多个）。
   * 被忽略目录下的 Markdown 不进索引：左侧书库看不到，检索也不会命中。
   */
  ignoreFolders: string[];
  /**
   * 单独忽略的书：存 vault 相对路径（BookMeta.path），全局唯一。
   * 目录用「相对书库根的路径」，书用完整路径，多个书库里有同名文件时不会串台。
   */
  ignoreBooks: string[];
  /**
   * 「正在阅读」书架里的书（vault 相对路径，按加入顺序）。
   * 侧栏顶部横向铺开，点封面直接翻开。
   */
  readingNow: string[];
  /** 「正在阅读」封面大小：s 小 / m 中 / l 大 */
  coverSize: CoverSize;
  /** 书库树中展开的目录 rel 列表 */
  expanded: string[];
  /** 是否已经做过一次「首次展开一级分类」，用户主动全部折叠后不再自动展开 */
  treeInitialized: boolean;
  /** 是否已迁移过「书库名」这一层（老用户的分组默认展开一次） */
  rootGroupsInitialized: boolean;
  /** 每次启动 Obsidian 自动检查一次云端版本 */
  autoCheckUpdate: boolean;
  /** 上一次运行时的插件版本：升级后据此判断要不要弹「已更新」说明 */
  lastVersion: string;
  /** 上一次自动检查更新的时间戳（同一会话内去重用） */
  lastUpdateCheckAt: number;
  /** 用户点过「不再提醒」的版本：该版本不再自动弹出更新通知 */
  dismissedVersion: string;
  /**
   * 新手引导是否已经看过：首次安装自动弹一次，看完（或跳过、关掉）就置为 true。
   * 老版本没有这个字段，onload 时按「有没有使用痕迹」判定，避免升级用户被拦一道。
   */
  onboardingDone: boolean;
}

export const DEFAULT_SETTINGS: LibrarySettings = {
  // 新装不预置任何书库：目录因人而异，第一次由用户在引导或侧栏里自己指定
  dataRoot: "",
  dataRoots: [],
  dataRootNames: [],
  fontSize: 17,
  lineHeight: 1.9,
  paragraphGap: 0.85,
  contentWidth: 720,
  fullWidth: false,
  lineNumbers: false,
  indent: true,
  tocVisible: true,
  railDots: true,
  outlineFontSize: 12,
  outlineKeepOpen: false,
  outlineFullTitle: true,
  outlineDivider: true,
  noteBold: false,
  noteStrike: false,
  statusChars: true,
  statusOverall: true,
  statusChapter: true,
  historyLimit: 40,
  searchScopes: [],
  ignoreFolders: [],
  ignoreBooks: [],
  readingNow: [],
  coverSize: "m",
  expanded: [],
  treeInitialized: false,
  rootGroupsInitialized: false,
  autoCheckUpdate: true,
  lastVersion: "",
  lastUpdateCheckAt: 0,
  dismissedVersion: "",
  onboardingDone: false,
};

/** 排版默认值（字号 px / 行距 / 段距 em）：三个 ↺ 各自回自己的默认值 */
export const TYPO_DEFAULTS = {
  fontSize: DEFAULT_SETTINGS.fontSize,
  lineHeight: DEFAULT_SETTINGS.lineHeight,
  paragraphGap: DEFAULT_SETTINGS.paragraphGap,
} as const;

export type TypographyField = keyof typeof TYPO_DEFAULTS;


/** 一条阅读记录：既是「上次读到这里」的进度，也是历史列表里的一项。 */
export interface ReadingRecord {
  path: string;
  /** 最近一次阅读时间（毫秒） */
  at: number;
  /** 当时正文容器的 scrollTop（像素） */
  scroll: number;
  /** 当时可滚动的最大距离；记录它才能换字号/行宽后按比例还原 */
  maxScroll: number;
  /** 视口顶部离所在标题起点的距离（0 = 标题正好贴在视口顶部） */
  headingDy: number;
  /** 视口顶部所在标题的 id（找不到时按比例还原） */
  heading: string;
}

export interface IndexRecord {
  version: number;
  root: string;
  /** 多根目录；老缓存只有 root，读取时迁移成 [root] */
  roots?: string[];
  books: BookMeta[];
  /** 建这份索引时用的忽略目录清单；和当前设置不一致就必须重建 */
  ignore?: string[];
  /** 建这份索引时单独忽略的书（vault 相对路径）；老缓存没有这个字段 */
  ignoreBooks?: string[];
}
