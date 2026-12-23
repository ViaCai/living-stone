import { TocEntry } from "./types";

/** 「上一篇 回目录 下一篇」这类导航行，必须整行精确匹配，避免误删正文 */
const NAV_VOCAB = ["上一篇", "下一篇", "回目录", "回页首", "返回目录", "返回页首", "回书目", "上一篇", "下一篇"];
const NAV_RE = new RegExp(
  "^\\s*(?:(?:" + NAV_VOCAB.join("|") + ")\\|?[\\s\\u3000]*)+$"
);

/**
 * 这一行是不是真的「导航行」。
 *
 * 只有整行都是导航词还不够：很多书的正文里就孤零零一行「回目录」（作者本想做成
 * 链接，仓库里却是纯文本），按导航删掉就等于吞掉了原文——原生视图里它明明在。
 * 所以再加一条：至少两个词（「上一篇 回目录 下一篇」），或带链接语法。
 */
function isNavLine(trimmed: string): boolean {
  if (!NAV_RE.test(trimmed)) return false;
  if (/\[\[[^\]]*\]\]|\[[^\]]*\]\([^)]*\)/.test(trimmed)) return true;
  return trimmed.split(/[|\s\u3000]+/).filter(Boolean).length >= 2;
}

/** 电子书站夹带的广告 / 引流行（转换残留，不是书的内容；还会把大书挤去慢速原生渲染） */
const AD_LINE_RES = [
  /读累了记得休息一会/,
  /^(?:\*\*)?公众号[:：]\s*古德猫宁李/,
  /^\+\s*(?:电子书(?:搜索下载|打包资源分享)|书单分享|书友学习交流|学习资源分享)\s*$/,
  /沉金书屋|chenjin5\.com/,
  /布克书屋|bukebook\.cn/,
];
function isAdLine(trimmed: string): boolean {
  return AD_LINE_RES.some((re) => re.test(trimmed));
}

const WIKI_EMBED_RE = /^\s*!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*$/;
const MD_EMBED_RE = /^\s*!\[[^\]]*\]\(([^)]+)\)\s*$/;
/**
 * 目录文本按「正文渲染后的样子」来显示，和 DOM 里的标题文字一致。
 *
 * 两层处理，顺序很重要：
 *  1. 先去掉 markdown 行内标记（**粗体**、==高亮==、`代码`、[文字](链接) 等）。
 *     很多书的标题写作 `# **版权信息**`，渲染出来是「版权信息」，目录若留着星号
 *     既难看，也会让「按文字对齐 DOM 段落」失败。先去标记是为了保护 `\*` 这种
 *     转义写法——它带反斜杠，不会被当成一对定界符吃掉。
 *  2. 再把转义标点还原（`\(己\)` → `(己)`），保持和 Obsidian 渲染结果一致。
 *
 * 像 `[61]` 这种脚注编号是正文可见文字，不能一并去掉，否则同样对不齐 DOM。
 */
const ESCAPED_PUNCT_RE = /\\([\\`*_{}[\]()#+\-.!>~|])/g;
const MD_LINK_RE = /!?\[([^\]]*)\]\([^)]*\)/g;
// 只吃成对的定界符；不收单个 * —— 那样会把转义的 \* 当成一对吃掉。
// 全库标题里没有单独使用的 *，去掉它既够用又安全。
const MD_INLINE_RE = /(\*\*|__|~~|==|`)(.+?)\1/g;
function tocText(raw: string): string {
  return raw
    .replace(MD_LINK_RE, "$1")
    .replace(MD_INLINE_RE, "$2")
    .replace(ESCAPED_PUNCT_RE, "$1")
    .trim();
}

/** 标题叫「目录 / 目次 / 内容提要」的小节：其下章节名是目录条目 */
const TOC_SECTION_RE = /^(?:\*\*)?\s*(?:目\s*录|目\s*次|contents?)\s*(?:\*\*)?$/i;

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
/**
 * 卷/部 伪标题。只认「卷」：`卷一 灵魂体的总论`、`第一卷 …`。
 * 刻意不收「第X篇」——书前自带的目录页常有成串「第一篇／第二篇」纯文本行，
 * 全库统计有 4,539 条，误判会把正文的目录页渲染成居中的大字标题。
 * 真正以篇为单位的地方，原文都带有 `##` 标题，不需要这里兜底。
 */
const VOLUME_RE =
  /^(?:卷\s*[一二三四五六七八九十百千零〇\d]+|第\s*[一二三四五六七八九十百千零〇\d]+\s*卷)[\s\u3000]+\S/;

/**
 * 章/篇/讲/课/节 伪标题：很多书的章节在原文里是纯文本（没打 #），
 * 例如「第一章 全本圣经的一幅图画」「第一篇、序言」「第 一课 圣经」。
 * 这里只在「同一行看起来就是个短标题」时认定，且要求 `第一章` 后面真的跟着标题文字。
 */
const CHAPTER_RE =
  /^第\s*[一二三四五六七八九十百千零〇\d]+\s*(部分|部|章|篇|讲|课|节)\s*[\u3000 \t:：、.．,，·—–\-－]*\s*(\S.*)$/;
/**
 * 排除以虚词开头的「第一章是…」这类正文句子（真的标题不会这么起头）。
 * 只作用于「第X章」后面紧贴文字、没有分隔符的情况。
 */
const CHAPTER_STOP_RE =
  /^[是的中里有着把被将就都也又还而并或但却很太更最不没无要会能可应如若因所]|^(?:里|中|上|下)(?:的|所|有)/;

/** 章节行最长多少个字符还当标题看待（超过就是正文句子） */
const CHAPTER_MAX = 40;
/**
 * 圣经经节行：`1Co 1:1 …`（和合本）、`创 1:1 …`（恢复本）。
 * 书名缩写可能是数字开头的英文简写，也可能是 1-3 个汉字，两种都要认。
 */
const VERSE_RE = /^([1-3]?[A-Za-z]{2,3}|[\u4e00-\u9fff]{1,3})\s+(\d+):(\d+)\s/;

export interface PrepareOptions {
  /** 判断嵌入目标是否存在，不存在则整行剔除（书库里的封面 jpg 多已缺失） */
  exists?: (target: string) => boolean;
}

export interface Prepared {
  text: string;
  toc: TocEntry[];
  /** 正文字数（不含空白） */
  chars: number;
  /** 正文实际起始行号（清洗后），供阅读进度使用 */
  verseStyle: boolean;
}

/** 章节/卷级标题行：只有它们才值得去掉尾随的「书名：…」噪声 */
const TITLE_PREFIX_RE =
  /^(?:第\s*[一二三四五六七八九十百千零〇\d]+\s*(?:部分|部|章|篇|讲|课|节)|卷\s*[一二三四五六七八九十百千零〇\d]+|第\s*[一二三四五六七八九十百千零〇\d]+\s*卷)/;

function stripTrailingBookName(line: string): string {
  // 「第一章 灵与魂与身子书名：属灵人（上册）」这类尾随书名噪声，只对短行处理
  if (line.length > 60) return line;
  const m = /书名[:：]([^。]*)$/.exec(line);
  if (!m) return line;
  const head = line.slice(0, m.index);
  // 只认「第X章 / 第X篇 / 卷X」这种标题行。其它行（「序书名：…」「引言书名：…」）
  // 在原生视图里本来就是完整一行，删掉半截等于改原文。
  if (!TITLE_PREFIX_RE.test(head.trim())) return line;
  const kept = head.replace(/[\s\u3000]+$/, "");
  // 去掉后只剩一两个字（「序」）的，留着更忠实
  if (kept.length < 4) return line;
  return kept;
}

export function prepare(raw: string, opts: PrepareOptions = {}): Prepared {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  const flatMap: number[] = []; // 清洗后行号 → 原始行号（这里用不上，保留结构清晰）

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (trimmed === "") {
      out.push("");
      flatMap.push(i);
      continue;
    }

    if (isNavLine(trimmed)) continue;
    if (isAdLine(trimmed)) continue;

    const wiki = WIKI_EMBED_RE.exec(trimmed);
    if (wiki) {
      const target = wiki[1].trim();
      if (opts.exists && !opts.exists(target)) continue;
      out.push(rawLine);
      flatMap.push(i);
      continue;
    }
    const mdimg = MD_EMBED_RE.exec(trimmed);
    if (mdimg) {
      const target = mdimg[1].trim();
      if (opts.exists && !opts.exists(target)) continue;
      out.push(rawLine);
      flatMap.push(i);
      continue;
    }

    out.push(stripTrailingBookName(rawLine));
    flatMap.push(i);
  }

  // 折叠连续空行
  const cleaned: string[] = [];
  let blank = 0;
  for (const line of out) {
    if (line.trim() === "") {
      blank++;
      if (blank > 1) continue;
      cleaned.push("");
    } else {
      blank = 0;
      cleaned.push(line);
    }
  }

  const toc: TocEntry[] = [];
  let headingCount = 0;
  let verseLines = 0;
  /** 当前是否处在「目录」小节里：这下面成串的章节名是目录，不是章首 */
  let inTocSection = false;
  // 书前目录页：全书标题之后、第一篇正文标题之前，那一串「第X篇、…」纯文本行
  // 是书自带的目录，不是章节起点。它们在正文里另有 `### 第X篇 …` 标题，
  // 两边写法不同（顿号 vs 空格），靠同名去重拦不住，只能按位置整段跳过。
  let frontToc = false;
  const chapterMarks: { text: string; line: number; num: number }[] = [];

  type Vol = { text: string; line: number; occ: number; norm: string };
  const volumes: Vol[] = [];
  const chapters: (Vol & { level: number })[] = [];
  /** 同一行文字（去空白后）在正文里出现的次序：用来把目录项精确对到段落上 */
  const seen = new Map<string, number>();
  // 用与目录显示一致的清理结果做对齐：标题原文带 ** 时，渲染后的 DOM 段落
  // 已没有星号，occ 计数与去重键也必须去掉，否则目录对不到正文段落。
  const norm = (t: string) => tocText(t).replace(/[\s\u3000]/g, "");
  const bumpOcc = (key: string) => {
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return n;
  };

  for (let i = 0; i < cleaned.length; i++) {
    const line = cleaned[i];
    const trimmed = line.trim();
    if (!trimmed) continue;

    const h = HEADING_RE.exec(trimmed);
    if (h) {
      const level = h[1].length;
      const rawTitle = h[2].trim();
      const text = tocText(rawTitle);
      if (text) {
        toc.push({
          level,
          text,
          line: i,
          id: `ls-h-${headingCount++}`,
          kind: "heading",
        });
      }
      // 第一个标题通常是书名（如「马太福音生命读经」）：从这里进入书前目录区，
      // 直到第一篇正文标题（### 第X篇 …）出现才结束。
      if (frontToc && (CHAPTER_RE.test(text) || VOLUME_RE.test(text))) frontToc = false;
      else if (headingCount === 1 && !CHAPTER_RE.test(text) && !VOLUME_RE.test(text)) frontToc = true;
      inTocSection = TOC_SECTION_RE.test(text);
      continue;
    }

    if (VERSE_RE.test(trimmed)) verseLines++;

    if (trimmed.length <= 30 && VOLUME_RE.test(trimmed)) {
      volumes.push({ text: trimmed, line: i, occ: bumpOcc(norm(trimmed)), norm: norm(trimmed) });
      continue;
    }

    // 章/篇/讲/课：原文没打 # 时靠这一行识别
    const ch = trimmed.length <= CHAPTER_MAX ? CHAPTER_RE.exec(trimmed) : null;
    // 书前目录区的「第X篇、…」不是章节起点，正文里另有对应的 ### 标题
    if (ch && frontToc) continue;
    if (ch && !inTocSection && !CHAPTER_STOP_RE.test(ch[2])) {
      const unit = ch[1];
      chapters.push({
        text: trimmed,
        line: i,
        occ: bumpOcc(norm(trimmed)),
        norm: norm(trimmed),
        // 「部分/部」是更高一层；章、篇、讲、课作为普通章节
        level: unit === "部分" || unit === "部" ? 2 : 3,
      });
      continue;
    }

    // 无标题的圣经类文档：用「Mat 1:1」这类首节行切章
    const v = VERSE_RE.exec(trimmed);
    if (v && v[3] === "1") {
      chapterMarks.push({ text: `第 ${v[2]} 章`, line: i, num: parseInt(v[2], 10) });
    }
  }

  for (const v of volumes) {
    toc.push({ level: 0, text: tocText(v.text), line: v.line, id: `ls-v-${v.line}`, kind: "volume", occ: v.occ });
  }

  // ---- 章节裁决：书前目录页里成串的同名行不能当标题
  // 规则：同一行文字（去空白后）只保留最后一次出现。
  // 原文按「正文在前、目录在后」的顺序排，因此书前的目录页条目会被丢掉，
  // 真正的章节起始行留下；两本书各有一个「第一章」但标题不同，互不影响。
  if (chapters.length >= 1) {
    const lastAt = new Map<string, number>();
    chapters.forEach((c, i) => lastAt.set(c.norm, i));
    const headingNorms = new Set(
      toc.filter((t) => t.kind === "heading").map((t) => norm(t.text))
    );
    const kept = chapters.filter(
      (c, i) => lastAt.get(c.norm) === i && !headingNorms.has(c.norm)
    );
    // 至少两章才当目录用：孤立的一行更可能是正文里的引用
    if (kept.length >= 2) {
      for (const c of kept) {
        toc.push({
          level: c.level,
          text: tocText(c.text),
          line: c.line,
          id: `ls-ch-${c.line}`,
          kind: "chapter",
          occ: c.occ,
        });
      }
    }
  }

  // 只在完全没有标题、且能识别出多章时，才用经文章号兜底
  if (toc.length === 0 && chapterMarks.length >= 2) {
    for (const c of chapterMarks) {
      toc.push({ level: 0, text: c.text, line: c.line, id: `ls-c-${c.num}`, kind: "volume" });
    }
  }

  toc.sort((a, b) => a.line - b.line);

  const text = cleaned.join("\n");
  const chars = text.replace(/\s/g, "").length;

  return { text, toc, chars, verseStyle: verseLines > 20 };
}

export { VERSE_RE, HEADING_RE, NAV_RE, CHAPTER_RE, VOLUME_RE, TOC_SECTION_RE, isNavLine };
