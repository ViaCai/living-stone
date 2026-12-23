/**
 * 把原来一股脑塞在 data.json 里的运行状态拆成独立文件：
 * - data.json         设置（书库路径、排版、开关、展开状态、更新/引导标记等）
 * - history.json      阅读历史 + 阅读进度（ReadingRecord[]）
 * - reading-now.json  「正在阅读」书架列表（按加入顺序）
 * - library-index.json 书目索引缓存（原来 data.json 里那 1MB 的大头）
 * - marks-cache.json  已有，全库标记落盘缓存
 *
 * data.json 仍由 Obsidian 的 loadData / saveData 管；其余文件走 vault adapter 读写。
 * 旧版本只有一个 data.json：读不到新文件时由 main.ts 回退读旧字段，写一次就完成迁移。
 */

import type { IndexRecord, LibrarySettings, ReadingRecord } from "./types";

export const HISTORY_FILE = "history.json";
export const READING_NOW_FILE = "reading-now.json";
export const LIBRARY_INDEX_FILE = "library-index.json";

const HISTORY_VERSION = 1;
const READING_NOW_VERSION = 1;

export interface StoreAdapter {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
}

export interface SplitLoad {
  history: ReadingRecord[] | null;
  readingNow: string[] | null;
  index: IndexRecord | null;
}

export interface SplitDataStore {
  load(): Promise<SplitLoad>;
  writeHistory(records: ReadingRecord[]): Promise<void>;
  writeReadingNow(paths: string[]): Promise<void>;
  writeIndex(record: IndexRecord): Promise<void>;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function encodeHistory(records: ReadingRecord[]): string {
  return JSON.stringify({
    version: HISTORY_VERSION,
    records: records.map((r) => ({
      path: r.path,
      at: num(r.at),
      scroll: num(r.scroll),
      maxScroll: num(r.maxScroll),
      headingDy: num(r.headingDy),
      heading: typeof r.heading === "string" ? r.heading : "",
    })),
  });
}

export function decodeHistory(text: string): ReadingRecord[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const bag = data as { version?: unknown; records?: unknown } | null;
  if (!bag || typeof bag !== "object") return null;
  if (bag.version !== HISTORY_VERSION || !Array.isArray(bag.records)) return null;
  const out: ReadingRecord[] = [];
  for (const raw of bag.records) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.path !== "string" || !r.path) continue;
    out.push({
      path: r.path,
      at: num(r.at),
      scroll: num(r.scroll),
      maxScroll: num(r.maxScroll),
      headingDy: num(r.headingDy),
      heading: typeof r.heading === "string" ? r.heading : "",
    });
  }
  return out;
}

export function encodeReadingNow(paths: string[]): string {
  return JSON.stringify({
    version: READING_NOW_VERSION,
    paths: paths.filter((p) => typeof p === "string" && p),
  });
}

export function decodeReadingNow(text: string): string[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const bag = data as { version?: unknown; paths?: unknown } | null;
  if (!bag || typeof bag !== "object") return null;
  if (bag.version !== READING_NOW_VERSION || !Array.isArray(bag.paths)) return null;
  return bag.paths.filter((p): p is string => typeof p === "string" && !!p);
}

export function encodeIndex(record: IndexRecord): string {
  return JSON.stringify(record);
}

export function decodeIndex(text: string): IndexRecord | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const bag = data as Partial<IndexRecord> | null;
  if (!bag || typeof bag !== "object") return null;
  if (typeof bag.version !== "number" || !Array.isArray(bag.books)) return null;
  return {
    version: bag.version,
    root: typeof bag.root === "string" ? bag.root : "",
    roots: Array.isArray(bag.roots)
      ? bag.roots.filter((r): r is string => typeof r === "string")
      : undefined,
    books: bag.books.filter(
      (b) => !!b && typeof b === "object" && typeof (b as { path?: unknown }).path === "string"
    ),
    ignore: Array.isArray(bag.ignore) ? bag.ignore.filter((s): s is string => typeof s === "string") : [],
    ignoreBooks: Array.isArray(bag.ignoreBooks)
      ? bag.ignoreBooks.filter((s): s is string => typeof s === "string")
      : [],
  };
}

/** data.json 只保存设置：正在阅读单独进 reading-now.json，不在这里重复存一份 */
export function settingsForDisk(settings: LibrarySettings): Partial<LibrarySettings> {
  const out = { ...settings } as Partial<LibrarySettings>;
  delete out.readingNow;
  return out;
}

/**
 * 插件目录下的拆分数据文件。
 * 内容没变就不重写（阅读进度每分钟可能落盘好几次，设置和索引没必要跟着刷）；
 * 读写失败只警告不抛：数据都在内存里，不能让磁盘问题打断阅读。
 */
export function fileDataStore(adapter: StoreAdapter, dir: string): SplitDataStore {
  const base = dir.replace(/\/+$/, "");
  const pathOf = (file: string) => `${base}/${file}`;
  const last = new Map<string, string>();

  const readText = async (file: string): Promise<string | null> => {
    const path = pathOf(file);
    try {
      if (!(await adapter.exists(path))) return null;
      const text = await adapter.read(path);
      last.set(file, text);
      return text;
    } catch (e) {
      console.warn(`[Living Stone] 读取 ${file} 失败，按不存在处理`, e);
      return null;
    }
  };

  const writeText = async (file: string, text: string): Promise<void> => {
    if (last.get(file) === text) return;
    try {
      await adapter.write(pathOf(file), text);
      last.set(file, text);
    } catch (e) {
      console.warn(`[Living Stone] 写入 ${file} 失败，稍后重试`, e);
    }
  };

  return {
    async load(): Promise<SplitLoad> {
      const [h, r, i] = await Promise.all([
        readText(HISTORY_FILE),
        readText(READING_NOW_FILE),
        readText(LIBRARY_INDEX_FILE),
      ]);
      return {
        history: h === null ? null : decodeHistory(h),
        readingNow: r === null ? null : decodeReadingNow(r),
        index: i === null ? null : decodeIndex(i),
      };
    },
    async writeHistory(records: ReadingRecord[]): Promise<void> {
      await writeText(HISTORY_FILE, encodeHistory(records));
    },
    async writeReadingNow(paths: string[]): Promise<void> {
      await writeText(READING_NOW_FILE, encodeReadingNow(paths));
    },
    async writeIndex(record: IndexRecord): Promise<void> {
      await writeText(LIBRARY_INDEX_FILE, encodeIndex(record));
    },
  };
}
