import { BookMeta, MarkRange, SearchHit, TocEntry } from "./types";
import { prepare } from "./markdown";
import { getPrepared, putPrepared } from "./prepared-cache";

const sleep = (ms = 0) => new Promise<void>((r) => window.setTimeout(r, ms));

/** 关键词分隔：半角/全角空格、制表符、换行都算 */
const TERM_SPLIT = /[\s\u3000]+/;

/** 「神 爱」→ ["神","爱"]；忽略大小写去重，最多 8 个 */
export function parseTerms(query: string, max = 8): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const piece of String(query ?? "").split(TERM_SPLIT)) {
    const t = piece.trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

export interface SnippetInfo {
  /** 纯文本片段（不含任何标记字符） */
  snippet: string;
  /** 主命中在扁平全文中的绝对位置 */
  offset: number;
  /** 片段起点在扁平全文中的绝对位置 */
  windowStart: number;
  /** 片段内所有关键词的位置（相对 snippet） */
  ranges: MarkRange[];
  /** 全文中所有关键词出现次数之和 */
  count: number;
  /** 主命中对应的关键词（小写） */
  term: string;
}

/** 在 [from,to) 内找出全部关键词的位置；重叠时保留靠前且更长的那个 */
export function collectRanges(
  low: string,
  terms: string[],
  from = 0,
  to = low.length
): MarkRange[] {
  const raw: MarkRange[] = [];
  for (const t of terms) {
    if (!t) continue;
    let i = low.indexOf(t, from);
    while (i >= 0 && i + t.length <= to) {
      raw.push({ start: i, length: t.length });
      // +1 允许重叠命中（如 "aaa" 里找 "aa"）
      i = low.indexOf(t, i + 1);
    }
  }
  raw.sort((a, b) => a.start - b.start || b.length - a.length);
  const out: MarkRange[] = [];
  let cursor = -1;
  for (const r of raw) {
    if (r.start < cursor) continue;
    out.push(r);
    cursor = r.start + r.length;
  }
  return out;
}

/**
 * 取命中处前后文。多关键词时以「最早出现」的那个为主命中，
 * 窗口内其余关键词也一并标出来。
 */
export function buildSnippet(
  flat: string,
  queryOrTerms: string | string[],
  radius = 48
): SnippetInfo | null {
  const terms = (Array.isArray(queryOrTerms) ? queryOrTerms : parseTerms(queryOrTerms))
    .map((t) => t.toLowerCase())
    .filter(Boolean);
  if (!terms.length) return null;

  const low = flat.toLowerCase();

  let primary = -1;
  let primaryTerm = "";
  for (const t of terms) {
    const i = low.indexOf(t);
    if (i >= 0 && (primary < 0 || i < primary)) {
      primary = i;
      primaryTerm = t;
    }
  }
  if (primary < 0) return null;

  let count = 0;
  for (const t of terms) {
    let i = low.indexOf(t);
    while (i >= 0) {
      count++;
      i = low.indexOf(t, i + t.length);
      if (count > 9999) break;
    }
  }

  const start = Math.max(0, primary - radius);
  const end = Math.min(flat.length, primary + primaryTerm.length + radius);
  const head = start > 0 ? "…" : "";
  const tail = end < flat.length ? "…" : "";
  const snippet = head + flat.slice(start, end) + tail;
  // 片段内位置 = 全文位置 - 窗口起点 + 省略号长度
  const shift = head.length - start;
  const ranges = collectRanges(low, terms, start, end).map((r) => ({
    start: r.start + shift,
    length: r.length,
  }));

  return { snippet, offset: primary, windowStart: start, ranges, count, term: primaryTerm };
}

/** 片段 → 文本段与高亮段；调用方用 createEl 拼 DOM，避免 innerHTML */
export function snippetParts(
  snippet: string,
  ranges: MarkRange[]
): { text: string; mark: boolean }[] {
  const out: { text: string; mark: boolean }[] = [];
  let last = 0;
  for (const r of ranges) {
    if (r.start < last || r.start >= snippet.length) continue;
    if (r.start > last) out.push({ text: snippet.slice(last, r.start), mark: false });
    out.push({ text: snippet.slice(r.start, r.start + r.length), mark: true });
    last = r.start + r.length;
  }
  if (last < snippet.length) out.push({ text: snippet.slice(last), mark: false });
  return out;
}

export function searchTitles(books: BookMeta[], query: string, limit = 300): SearchHit[] {
  const terms = parseTerms(query);
  if (!terms.length) return [];
  const needles = terms.map((t) => t.toLowerCase());
  const hits: SearchHit[] = [];
  for (const b of books) {
    const low = `${b.title} ${b.group} ${b.cat}`.toLowerCase();
    // 多个关键词必须全部命中（AND）
    if (!needles.every((n) => low.includes(n))) continue;
    hits.push({
      book: b,
      snippet: "",
      ranges: [],
      count: 1,
      offset: 0,
      matchStart: 0,
      matchLength: 0,
    });
    if (hits.length >= limit) break;
  }
  return hits;
}

function lineOfOffset(text: string, offset: number): number {
  let line = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function headingForLine(toc: TocEntry[], line: number): string | undefined {
  let label: string | undefined;
  for (const t of toc) {
    if (t.line > line) break;
    if (t.kind === "heading") label = t.text;
  }
  return label;
}

export interface FullSearchHooks {
  onProgress?: (done: number, total: number) => void;
  /**
   * 边搜边给：每读若干篇就把「目前已命中的全部结果」给一份快照。
   * 面板据此先显示已有结果，不必等整轮扫完（几千篇时差别很明显）。
   */
  onHits?: (hits: SearchHit[], done: number, total: number) => void;
  cancelled?: () => boolean;
  limit?: number;
  /** 并发读取数，默认 10 */
  concurrency?: number;
  /** 每批处理多少文件后让出主线程 */
  chunk?: number;
}

/** 只做一次空白折叠，用于命中判定；比 prepare() 便宜得多 */
function flatten(raw: string): string {
  return raw.replace(/\r\n?/g, "\n").replace(/\n+/g, " ");
}

export async function fullTextSearch(
  query: string,
  books: BookMeta[],
  read: (b: BookMeta) => Promise<string>,
  hooks: FullSearchHooks = {}
): Promise<SearchHit[]> {
  const terms = parseTerms(query);
  if (!terms.length) return [];
  const needles = terms.map((t) => t.toLowerCase());
  const limit = hooks.limit ?? 300;
  const total = books.length;
  const concurrency = Math.max(1, hooks.concurrency ?? 10);
  const hits: SearchHit[] = [];

  let cursor = 0;
  let done = 0;
  let stopped = false;
  /** 上一批之后有没有新命中：有就立刻推一份快照，让第一条结果尽快出现 */
  let fresh = false;
  /** 已经推过至少一次快照：之后按固定间隔推，不必每条命中都复制一次数组 */
  let pushed = false;

  const worker = async () => {
    while (!stopped) {
      // 关键词一改就立刻停手：不再读新文件
      if (hooks.cancelled?.()) {
        stopped = true;
        break;
      }
      const i = cursor++;
      if (i >= total) break;
      const book = books[i];
      try {
        const raw = await read(book);
        // 读文件期间可能已经被新的一次检索取代，读完立刻再查一次
        if (hooks.cancelled?.()) {
          stopped = true;
          break;
        }
        const plain = flatten(raw);
        const low = plain.toLowerCase();
        // 便宜判定：所有关键词都出现才算命中（AND）
        if (needles.every((n) => low.includes(n))) {
          const info = buildSnippet(plain, terms);
          if (info) {
            // 命中才做完整清洗：用于定位所属小节，并缓存下来给打开时复用。
            // 大文档清洗一遍很贵，检索和打开不该各做一次。
            const cached = getPrepared(book.path, book.mtime, book.size, raw);
            const prepared = cached ?? prepare(raw);
            if (!cached) putPrepared(book.path, book.mtime, book.size, raw, prepared);
            // 在清洗后的正文上按同一组词定位主命中：口径与阅读器渲染的文本一致，
            // 行号可以直接拿去跳，不必等整篇渲染完再全文重扫一遍。
            const lowPrepared = prepared.text.toLowerCase();
            let at = -1;
            for (const t of needles) {
              const j = lowPrepared.indexOf(t);
              if (j >= 0 && (at < 0 || j < at)) at = j;
            }
            const line = at < 0 ? 0 : lineOfOffset(prepared.text, at);
            hits.push({
              book,
              heading: headingForLine(prepared.toc, line),
              snippet: info.snippet,
              ranges: info.ranges,
              count: info.count,
              offset: info.offset,
              matchStart: info.ranges[0]?.start ?? 0,
              matchLength: info.ranges[0]?.length ?? 0,
              line,
            });
            fresh = true;
            if (hits.length >= limit) stopped = true;
          }
        }
      } catch (e) {
        // 单篇读取失败不应中断整次检索
        console.warn("[Living Stone] 读取失败", book.path, e);
      }
      done++;
      // 第一次命中立刻推；之后每 4 篇推一次。面板那侧还有节流，不必逐条复制数组
      if (done % 4 === 0 || stopped || (fresh && !pushed)) {
        fresh = false;
        pushed = true;
        hooks.onProgress?.(done, total);
        hooks.onHits?.(hits.slice(), done, total);
        await sleep(0);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, total || 1) }, worker));
  hooks.onProgress?.(done, total);
  hooks.onHits?.(hits.slice(), done, total);
  return hits.sort((a, b) => b.count - a.count);
}

export class SearchCache {
  private map = new Map<string, SearchHit[]>();
  constructor(private max = 8) {}

  get(key: string): SearchHit[] | undefined {
    const v = this.map.get(key);
    if (v) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }

  set(key: string, value: SearchHit[]) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.max) {
      const first = this.map.keys().next().value;
      if (first === undefined) break;
      this.map.delete(first);
    }
  }

  clear() {
    this.map.clear();
  }
}
