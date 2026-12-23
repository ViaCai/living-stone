/* 大文档专用轻量渲染。
   有些书（生命读经等）经统计只有「### 标题 + 一段一行 + 空行分隔」，
   没有任何复杂行内语法。这类文档交给 Obsidian 的 MarkdownRenderer 逐篇解析，
   几 MB 的正文要花好几秒；这里直接拼出等价的 h/p，解析成本降到毫秒级。
   只用于「体量大 且 确认没有复杂行内语法」的文档，其余仍走原生渲染。 */

import { HEADING_RE } from "./markdown";

/** 轻量渲染支持的成对行内标记：写回高亮 / 加粗 / 删除线 / 下划线后仍能走这条路 */
const INLINE_TOKENS: ReadonlyArray<{
  open: string;
  close: string;
  tag: "mark" | "strong" | "del" | "u";
}> = [
  { open: "<u>", close: "</u>", tag: "u" },
  { open: "==", close: "==", tag: "mark" },
  { open: "**", close: "**", tag: "strong" },
  { open: "~~", close: "~~", tag: "del" },
];

/** 出现这些语法就说明不是纯文本排版，交回 Obsidian 原生渲染 */
const UNSUPPORTED_RE = /\[\[|\]\(|\[\^|`|__/;
/** 独占一行的嵌入（封面图、插图、音视频） */
const EMBED_LINE_RE = /^\s*(!\[\[[^\]]+\]\]|!\[[^\]]*\]\([^)]*\))\s*$/;
/** 能在阅读区直接显示成 img / audio / video 的嵌入目标；笔记嵌页等仍按旧逻辑跳过 */
const EMBED_MEDIA_RE =
  /\.(?:jpe?g|png|webp|gif|svg|bmp|avif|mp3|m4a|wav|ogg|oga|flac|aac|opus|weba|mp4|m4v|webm|ogv|mov|mkv)$/i;
interface PlainEmbed {
  target: string;
  alias: string;
}
/** 解析独占一行的 `![[图.jpg|别名]]` / `![别名](图.jpg)`；非媒体嵌入返回 null */
function parseEmbedLine(line: string): PlainEmbed | null {
  const m = EMBED_LINE_RE.exec(line);
  if (!m) return null;
  const token = m[1];
  if (token.startsWith("![[")) {
    const inner = token.slice(3, -2);
    const bar = inner.indexOf("|");
    const target = (bar >= 0 ? inner.slice(0, bar) : inner).split("#")[0].trim();
    const alias = bar >= 0 ? inner.slice(bar + 1).trim() : "";
    if (!target || !EMBED_MEDIA_RE.test(target)) return null;
    return { target, alias };
  }
  const md = /^!\[([^\]]*)\]\(([^)]*)\)$/.exec(token);
  if (!md) return null;
  const target = md[2]
    .trim()
    .replace(/^<|>$/g, "")
    .replace(/\s+["'][^"']*["']\s*$/, "")
    .split("#")[0]
    .trim();
  if (!target || !EMBED_MEDIA_RE.test(target)) return null;
  return { target, alias: md[1].trim() };
}
/** 转义反引号 \` ：书里是字形符号（OCR/转写残留），不是 Markdown 代码 */
const ESCAPED_TICK_RE = /\\`/g;

/**
 * 删掉不成对的孤立反引号（OCR 残留符号）。
 * 成对的行内代码 `x` 与三连代码块 ``` 会原样保留，继续触发原生渲染。
 */
function stripLoneTicks(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "`") {
      out += text[i];
      i++;
      continue;
    }
    const next = text.indexOf("`", i + 1);
    // 找不到配对、或配到别的行去（行内代码不跨行）→ 这是孤立符号
    if (next < 0 || text.slice(i + 1, next).includes("\n")) {
      i++;
      continue;
    }
    out += "``";
    i = next + 1;
  }
  return out;
}
/** 连续三个及以上的下划线：答题填空线，不是加粗语法（真加粗 __词__ 内部是文字） */
const FILL_BLANK_RE = /_{3,}/g;
/** 坏掉的斜体 `_A__l__p__h__a_`：字母间夹双下划线，是转换残留，不是加粗 */
const BROKEN_ITALIC_RE = /_[A-Za-z](?:__[A-Za-z])+_/g;

export function canRenderPlain(text: string): boolean {
  // 先把独立嵌入行摘掉再判：书前那张封面不该让整篇失去轻量渲染资格
  const withoutEmbeds = text
    .split("\n")
    .filter((line) => !EMBED_LINE_RE.test(line))
    .join("\n");
  // 再剔除这三类 OCR/转换残留的噪音。真正的行内代码 `x` / ``` 代码块、
  // 成对包裹实质文字的 __加粗__ 都不在这里，仍会命中 UNSUPPORTED_RE 交回原生。
  const cleaned = stripLoneTicks(
    withoutEmbeds
      .replace(ESCAPED_TICK_RE, "")
      .replace(FILL_BLANK_RE, "")
      .replace(BROKEN_ITALIC_RE, "")
  );
  return !UNSUPPORTED_RE.test(cleaned);
}

/** Markdown 用反斜杠转义的标点：`\*` 是字面星号（EPUB 转写的词条标记），不是强调 */
const TEXT_ESCAPE_RE = /[\\`*_{}[\]()#+\-.!>~|]/;
/** 写入纯文本：把 `\*` 这类转义还原成字面字符，其它反斜杠原样保留 */
function appendPlain(parent: HTMLElement, raw: string): void {
  if (!raw) return;
  const doc = parent.ownerDocument ?? activeDocument;
  if (!raw.includes("\\")) {
    parent.appendChild(doc.createTextNode(raw));
    return;
  }
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "\\" && i + 1 < raw.length && TEXT_ESCAPE_RE.test(raw[i + 1])) {
      out += raw[i + 1];
      i++;
    } else {
      out += ch;
    }
  }
  parent.appendChild(doc.createTextNode(out));
}
/** 找成对标记的闭括号：跳过被反斜杠转义的那些（`**a \*\* b**` 里的 `\*\*` 不算闭括号） */
function findClose(text: string, needle: string, from: number): number {
  let at = text.indexOf(needle, from);
  while (at >= 0) {
    let slashes = 0;
    for (let j = at - 1; j >= 0 && text[j] === "\\"; j--) slashes++;
    if (slashes % 2 === 0) return at;
    at = text.indexOf(needle, at + 1);
  }
  return -1;
}

/** 把一段正文里的成对标记展开成 mark/strong/del/u，其余按纯文本写入 */
function appendInline(text: string, parent: HTMLElement): void {
  let i = 0;
  let plainStart = 0;
  while (i < text.length) {
    // `\*` 这类转义整体跳过，不参与强调配对
    if (text[i] === "\\" && i + 1 < text.length && TEXT_ESCAPE_RE.test(text[i + 1])) {
      i += 2;
      continue;
    }
    let best: { token: (typeof INLINE_TOKENS)[number]; at: number; closeAt: number } | null = null;
    for (const token of INLINE_TOKENS) {
      if (!text.startsWith(token.open, i)) continue;
      const closeAt = findClose(text, token.close, i + token.open.length);
      if (closeAt < 0) continue;
      if (!best || i < best.at) best = { token, at: i, closeAt };
    }
    if (!best) {
      i++;
      continue;
    }
    if (best.at > plainStart) {
      appendPlain(parent, text.slice(plainStart, best.at));
    }
    const el = createEl(best.token.tag);
    appendInline(text.slice(best.at + best.token.open.length, best.closeAt), el);
    parent.appendChild(el);
    i = best.closeAt + best.token.close.length;
    plainStart = i;
  }
  if (plainStart < text.length) {
    appendPlain(parent, text.slice(plainStart));
  }
}

/**
 * 整篇写进容器：先在一个文档片段里建好所有块，最后一次挂上去。
 * 每个块带 data-lsr-line（清洗后正文的行号），检索命中据此直接滚到位，
 * 不必等整篇渲染完再全文找一遍。返回渲染出的块数。
 */
export function renderPlain(text: string, host: HTMLElement): number {
  const lines = text.split("\n");
  const frag = createFragment();
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    // 独占一行的图片 / 音视频留一个占位块，由阅读器解析成 vault 里的真实资源；
    // 以前整行跳过，大书的封面与插图就都不见了
    const embed = parseEmbedLine(line);
    if (embed) {
      const box = createDiv({ cls: "lsr-embed", attr: { "data-lsr-embed": embed.target } });
      if (embed.alias) box.setAttr("data-lsr-embed-alias", embed.alias);
      box.dataset.lsrLine = String(i);
      frag.appendChild(box);
      count++;
      continue;
    }
    if (EMBED_LINE_RE.test(line)) continue;
    const trimmed = line.trim();
    const h = HEADING_RE.exec(trimmed);
    const level = Math.min(6, Math.max(1, h?.[1].length ?? 1)) as 1 | 2 | 3 | 4 | 5 | 6;
    const el = h ? createEl(`h${level}`) : createEl("p");
    // 转义反引号在 Obsidian 里显示成字面反引号，轻量渲染也照此还原，别把反斜杠画出来
    appendInline((h ? h[2].trim() : line).replace(ESCAPED_TICK_RE, "`"), el);
    el.dataset.lsrLine = String(i);
    frag.appendChild(el);
    count++;
  }
  host.empty();
  host.appendChild(frag);
  return count;
}
