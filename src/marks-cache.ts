/**
 * 全库标记的落盘缓存。
 *
 * 标记索引原本只放内存：每次启动后第一次打开「标记」页都要把几千篇正文重新读一遍，
 * 库放在 NAS 上时这一步要好几分钟。实际上绝大多数篇一辈子都不会变——
 * 只要按「路径 + mtime + size」记住上次扫出来的结果，下次只有改过的篇需要真读。
 *
 * 缓存写在插件目录下的 marks-cache.json（不是 data.json：那份是设置与书目，
 * 每次保存都整份重写，不该跟着几千条标记一起变大）。
 *
 * 只存「用户当前要看的那几种格式」：设置里默认只认高亮与下划线，
 * 加粗与删除线要专门勾选。书库里 `**标题**` 这类原生加粗动辄几万处，
 * 全存下来能让这份缓存涨到 3MB 以上，而用户一条也看不到。
 * 存了哪几种记在顶层 `mk` 里，改设置时据此判断能不能接着用。
 */

import type { FormatKind, FormatSpan } from "./annotate";

export interface MarksCacheEntry {
  mtime: number;
  size: number;
  spans: FormatSpan[];
}

export interface MarksCacheLoad {
  entries: Record<string, MarksCacheEntry>;
  /**
   * 这份缓存可信地覆盖了哪几种格式。
   * null 表示文件里没记（不该出现），调用方当作「只覆盖当前设置的那几种」处理。
   */
  kinds: ReadonlySet<FormatKind> | null;
}

export interface MarksCacheStore {
  load(): Promise<MarksCacheLoad>;
  save(map: Record<string, MarksCacheEntry>, kinds: ReadonlySet<FormatKind>): Promise<void>;
}

/**
 * 扫法 / 存法变了就换版本号。
 * v1 → v2：只存当前要显示的格式。v1 是全量存的，读的时候按全量认领，
 * 不必作废重扫（否则用户升级后要白等几分钟）。
 */
const CACHE_VERSION = 2;

type WireSpan = [string, string, number, number, number, number, number];
type WireEntry = [number, number, WireSpan[]];

const KIND_CODE: Record<FormatKind, string> = {
  bold: "b",
  strike: "s",
  highlight: "h",
  underline: "u",
};
const CODE_KIND: Record<string, FormatKind> = {
  b: "bold",
  s: "strike",
  h: "highlight",
  u: "underline",
};

/** v1 的缓存里四种格式都在 */
const ALL_KINDS: FormatKind[] = ["bold", "strike", "highlight", "underline"];

function encodeKinds(kinds: ReadonlySet<FormatKind>): string {
  let out = "";
  for (const kind of ALL_KINDS) if (kinds.has(kind)) out += KIND_CODE[kind];
  return out;
}

function decodeKinds(mk: string): Set<FormatKind> {
  const set = new Set<FormatKind>();
  for (const ch of mk) {
    const kind = CODE_KIND[ch];
    if (kind) set.add(kind);
  }
  return set;
}

export function encodeMarksCache(
  map: Record<string, MarksCacheEntry>,
  kinds: ReadonlySet<FormatKind>
): string {
  const books: Record<string, WireEntry> = {};
  for (const [path, e] of Object.entries(map)) {
    const spans: WireSpan[] = [];
    for (const s of e.spans) {
      // 不在显示范围内的格式一律不落盘：加粗能占全库标记的九成以上
      if (!kinds.has(s.kind)) continue;
      spans.push([KIND_CODE[s.kind] ?? "h", s.text, s.open[0], s.open[1], s.close[0], s.close[1], s.line]);
    }
    books[path] = [e.mtime, e.size, spans];
  }
  return JSON.stringify({ v: CACHE_VERSION, mk: encodeKinds(kinds), books });
}

export function decodeMarksCache(text: string): MarksCacheLoad {
  const out: MarksCacheLoad = { entries: {}, kinds: null };
  if (!text) return out;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return out;
  }
  const bag = data as { v?: unknown; mk?: unknown; books?: unknown };
  if (!bag || typeof bag !== "object") return out;
  // v1 是全量缓存：认它，只是按「四种都有」标，省掉一次全库重扫
  const legacy = bag.v === 1;
  if (bag.v !== CACHE_VERSION && !legacy) return out;
  const books = bag.books;
  if (!books || typeof books !== "object") return out;

  for (const [path, raw] of Object.entries(books as Record<string, unknown>)) {
    if (!Array.isArray(raw) || raw.length < 3) continue;
    const [mtime, size, spans] = raw as WireEntry;
    if (typeof mtime !== "number" || typeof size !== "number" || !Array.isArray(spans)) continue;
    const list: FormatSpan[] = [];
    for (const s of spans) {
      if (!Array.isArray(s) || s.length < 7) continue;
      const kind = CODE_KIND[String(s[0])];
      if (!kind) continue;
      list.push({
        kind,
        text: String(s[1] ?? ""),
        open: [Number(s[2]) || 0, Number(s[3]) || 0],
        close: [Number(s[4]) || 0, Number(s[5]) || 0],
        line: Number(s[6]) || 0,
      });
    }
    out.entries[path] = { mtime, size, spans: list };
  }
  if (legacy) out.kinds = new Set(ALL_KINDS);
  else if (typeof bag.mk === "string") out.kinds = decodeKinds(bag.mk);
  return out;
}

/** 只需要 adapter 的这几个方法：换成测试替身也好写 */
export interface CacheAdapter {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
}

export function fileMarksCache(adapter: CacheAdapter, path: string): MarksCacheStore {
  return {
    async load() {
      try {
        if (!(await adapter.exists(path))) return { entries: {}, kinds: null };
        return decodeMarksCache(await adapter.read(path));
      } catch (e) {
        console.warn("[Living Stone] 标记缓存读取失败，按全量重扫处理", e);
        return { entries: {}, kinds: null };
      }
    },
    async save(map, kinds) {
      try {
        await adapter.write(path, encodeMarksCache(map, kinds));
      } catch (e) {
        // 缓存写不进去（目录只读 / 磁盘满）不影响功能，最多下次多扫一遍
        console.warn("[Living Stone] 标记缓存写入失败", e);
      }
    },
  };
}

/** 测试用的内存版 */
export class MemoryMarksCache implements MarksCacheStore {
  data: Record<string, MarksCacheEntry> = {};
  kinds: ReadonlySet<FormatKind> | null = null;
  saves = 0;
  async load(): Promise<MarksCacheLoad> {
    return { entries: this.data, kinds: this.kinds };
  }
  async save(map: Record<string, MarksCacheEntry>, kinds: ReadonlySet<FormatKind>) {
    const keep: Record<string, MarksCacheEntry> = {};
    for (const [path, e] of Object.entries(map)) {
      keep[path] = {
        mtime: e.mtime,
        size: e.size,
        spans: e.spans.filter((s) => kinds.has(s.kind)),
      };
    }
    this.data = JSON.parse(JSON.stringify(keep)) as Record<string, MarksCacheEntry>;
    this.kinds = new Set(kinds);
    this.saves++;
  }
}
