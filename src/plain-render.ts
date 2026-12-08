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
/** 独占一行的嵌入（封面图等）：轻量渲染画不出来，跳过，不当成正文文字 */
const EMBED_LINE_RE = /^\s*!\[\[[^\]]+\]\]\s*$|^\s*!\[[^\]]*\]\([^)]*\)\s*$/;

export function canRenderPlain(text: string): boolean {
  // 先把独立嵌入行摘掉再判：书前那张封面不该让整篇失去轻量渲染资格
  const withoutEmbeds = text
    .split("\n")
    .filter((line) => !EMBED_LINE_RE.test(line))
    .join("\n");
  return !UNSUPPORTED_RE.test(withoutEmbeds);
}

/** 把一段正文里的成对标记展开成 mark/strong/del/u，其余按纯文本写入 */
function appendInline(text: string, parent: HTMLElement): void {
  const doc = parent.ownerDocument ?? activeDocument;
  let i = 0;
  let plainStart = 0;
  while (i < text.length) {
    let best: { token: (typeof INLINE_TOKENS)[number]; at: number; closeAt: number } | null = null;
    for (const token of INLINE_TOKENS) {
      if (!text.startsWith(token.open, i)) continue;
      const closeAt = text.indexOf(token.close, i + token.open.length);
      if (closeAt < 0) continue;
      if (!best || i < best.at) best = { token, at: i, closeAt };
    }
    if (!best) {
      i++;
      continue;
    }
    if (best.at > plainStart) {
      parent.appendChild(doc.createTextNode(text.slice(plainStart, best.at)));
    }
    const el = createEl(best.token.tag);
    appendInline(text.slice(best.at + best.token.open.length, best.closeAt), el);
    parent.appendChild(el);
    i = best.closeAt + best.token.close.length;
    plainStart = i;
  }
  if (plainStart < text.length) {
    parent.appendChild(doc.createTextNode(text.slice(plainStart)));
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
    if (!line.trim() || EMBED_LINE_RE.test(line)) continue;
    const trimmed = line.trim();
    const h = HEADING_RE.exec(trimmed);
    const level = Math.min(6, Math.max(1, h?.[1].length ?? 1)) as 1 | 2 | 3 | 4 | 5 | 6;
    const el = h ? createEl(`h${level}`) : createEl("p");
    appendInline(h ? h[2].trim() : line, el);
    el.dataset.lsrLine = String(i);
    frag.appendChild(el);
    count++;
  }
  host.empty();
  host.appendChild(frag);
  return count;
}
