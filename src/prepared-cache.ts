/* 清洗结果缓存：检索命中时算过一次，打开同一篇时直接复用。
   大文档（几 MB）逐行正则清洗本身就要几百毫秒，读盘 + 清洗两遍很浪费。
   按 path + mtime + size + 原文头尾 做指纹，文件一改就自然失效。只留最近几篇。 */

import { Prepared } from "./markdown";

interface PreparedEntry {
  mtime: number;
  size: number;
  rawLength: number;
  rawHead: string;
  rawTail: string;
  prepared: Prepared;
}

const MAX_ENTRIES = 6;
const cache = new Map<string, PreparedEntry>();
const HEAD = 200;

function sameFile(
  entry: PreparedEntry,
  mtime: number,
  size: number,
  raw: string
): boolean {
  return (
    entry.mtime === mtime &&
    entry.size === size &&
    entry.rawLength === raw.length &&
    entry.rawHead === raw.slice(0, HEAD) &&
    entry.rawTail === raw.slice(Math.max(0, raw.length - HEAD))
  );
}

/** 原文指纹一致就返回上次的清洗结果；不一致或没缓存过返回 null */
export function getPrepared(
  path: string,
  mtime: number,
  size: number,
  raw: string
): Prepared | null {
  const hit = cache.get(path);
  if (!hit || !sameFile(hit, mtime, size, raw)) return null;
  // 命中提到队尾，别被最近的几篇挤掉
  cache.delete(path);
  cache.set(path, hit);
  return hit.prepared;
}

export function putPrepared(
  path: string,
  mtime: number,
  size: number,
  raw: string,
  prepared: Prepared
): void {
  cache.delete(path);
  cache.set(path, {
    mtime,
    size,
    rawLength: raw.length,
    rawHead: raw.slice(0, HEAD),
    rawTail: raw.slice(Math.max(0, raw.length - HEAD)),
    prepared,
  });
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** 文件被删或改名时清掉，别留着旧内容 */
export function dropPrepared(path: string): void {
  cache.delete(path);
}

export function clearPrepared(): void {
  cache.clear();
}
