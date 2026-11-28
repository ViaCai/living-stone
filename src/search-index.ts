/* 本地全文索引：每篇正文只留一份 512 字节的布隆签名，全库约 2 MB。
   查询时先用签名把候选从几千篇压到几十篇，再对候选读正文做整句精确匹配。
   建索引与查询共用「相邻字符对」规则，布隆只有误报没有漏报，整句不会被漏掉。
   索引存 IndexedDB，不往用户库里写任何文件。 */

import { BookMeta } from "./types";

const BLOOM_BYTES = 512;
const BLOOM_MASK = BLOOM_BYTES * 8 - 1;
const SEEDS = [0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
const INDEX_VERSION = 1;
/** 查询最多取 64 个字符对：正文若含整句，必然含这些前缀片段，不会漏 */
const PAIR_CAP = 64;

/** 只有 ASCII 大写需要折叠成小写；中文原样 */
function fold(code: number): number {
  return code >= 65 && code <= 90 ? code + 32 : code;
}

function isGap(code: number): boolean {
  return code <= 32 || code === 0x3000 || code === 0xa0;
}

/**
 * 查询用的相邻字符对：先按空格拆词，只在词内部取片段。
 * 正文若含这些词，必然含它们内部的片段；跨空格的字不能拼成片段，否则会漏搜。
 */
function queryPairs(query: string): [number, number][] {
  const out: [number, number][] = [];
  const seen = new Set<number>();
  for (const piece of String(query ?? "").split(/[\s\u3000]+/)) {
    if (!piece) continue;
    let prev = -1;
    for (let i = 0; i < piece.length; i++) {
      const c = fold(piece.charCodeAt(i));
      if (isGap(c)) {
        prev = -1;
        continue;
      }
      if (prev >= 0) {
        const key = (prev << 16) | c;
        if (!seen.has(key)) {
          seen.add(key);
          out.push([prev, c]);
        }
      }
      prev = c;
      // 正文含整句/整词就含它的前缀片段，截前 64 个足够，且能压住长句的开销
      if (out.length >= PAIR_CAP) return out;
    }
  }
  return out;
}

function bitOf(a: number, b: number, seed: number): number {
  let h = seed >>> 0;
  h = Math.imul(h ^ a, 0x01000193) >>> 0;
  h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h & BLOOM_MASK;
}

/** 全库正文逐字扫一遍，只写位，不生成临时字符串 —— 7 MB 的单篇也不会撑爆内存 */
function addText(bits: Uint8Array, text: string) {
  let prev = -1;
  for (let i = 0; i < text.length; i++) {
    const c = fold(text.charCodeAt(i));
    if (isGap(c)) {
      prev = -1;
      continue;
    }
    if (prev >= 0) {
      for (const seed of SEEDS) {
        const bit = bitOf(prev, c, seed);
        bits[bit >>> 3] |= 1 << (bit & 7);
      }
    }
    prev = c;
  }
}

function hasPair(bits: Uint8Array, a: number, b: number): boolean {
  for (const seed of SEEDS) {
    const bit = bitOf(a, b, seed);
    if (!(bits[bit >>> 3] & (1 << (bit & 7)))) return false;
  }
  return true;
}

export interface IndexDoc {
  path: string;
  mtime: number;
  size: number;
  bloom: Uint8Array;
}

export interface IndexMeta {
  version: number;
  fingerprint: string;
  builtAt: number;
}

export interface IndexSnapshot {
  meta: IndexMeta | null;
  docs: IndexDoc[];
}

/** 存储层抽象：生产用 IndexedDB，测试用内存实现 */
export interface SearchIndexStore {
  load(): Promise<IndexSnapshot>;
  save(meta: IndexMeta, docs: IndexDoc[]): Promise<void>;
  clear(): Promise<void>;
}

const DB_NAME = "living-stone-search";

export class IdbSearchIndexStore implements SearchIndexStore {
  private db: IDBDatabase | null = null;

  /** 库名参与 DB 名：手机上多个库共用 WebView 同源，不能让 A 库的签名串到 B 库 */
  constructor(private dbName: string = DB_NAME) {}

  private async open(): Promise<IDBDatabase> {
    if (this.db) return this.db;
    if (typeof indexedDB === "undefined") throw new Error("IndexedDB 不可用");
    this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(this.dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
        if (!db.objectStoreNames.contains("docs")) db.createObjectStore("docs", { keyPath: "path" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error(String(req.error ?? "IndexedDB 打开失败")));
    });
    return this.db;
  }

  private static req<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error(String(request.error ?? "IndexedDB 读取失败")));
    });
  }

  async load(): Promise<IndexSnapshot> {
    const db = await this.open();
    const tx = db.transaction(["meta", "docs"], "readonly");
    const meta = await IdbSearchIndexStore.req<IndexMeta | undefined>(
      tx.objectStore("meta").get("meta") as IDBRequest<IndexMeta | undefined>
    );
    const docs = await IdbSearchIndexStore.req<IndexDoc[]>(
      tx.objectStore("docs").getAll() as IDBRequest<IndexDoc[]>
    );
    return { meta: meta ?? null, docs: docs ?? [] };
  }

  async save(meta: IndexMeta, docs: IndexDoc[]): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(["meta", "docs"], "readwrite");
    const store = tx.objectStore("docs");
    store.clear();
    for (const doc of docs) store.put(doc);
    tx.objectStore("meta").put(meta, "meta");
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error(String(tx.error ?? "IndexedDB 写入失败")));
      tx.onabort = () => reject(new Error(String(tx.error ?? "IndexedDB 写入中断")));
    });
  }

  async clear(): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(["meta", "docs"], "readwrite");
    tx.objectStore("docs").clear();
    tx.objectStore("meta").delete("meta");
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error(String(tx.error ?? "IndexedDB 清空失败")));
      tx.onabort = () => reject(new Error(String(tx.error ?? "IndexedDB 清空中断")));
    });
  }
}

/** 索引状态，供界面显示「正在建 / 已就绪」，避免用户不知道索引有没有建好 */
export interface SearchIndexStatus {
  state: "idle" | "building" | "ready" | "unavailable";
  done: number;
  total: number;
  docs: number;
  /** 索引占用的大致空间（字节） */
  bytes: number;
  /** 上次完整写入的时间戳，0 表示还没建过 */
  builtAt: number;
}

/** 把体积和时间拼成一行给用户看，两处状态显示共用同一套措辞 */
export function formatIndexInfo(s: SearchIndexStatus): string {
  if (!s.bytes || !s.builtAt) return "";
  const mb = s.bytes >= 1048576;
  const size = mb
    ? `${(s.bytes / 1048576).toFixed(1)} MB`
    : `${Math.max(1, Math.round(s.bytes / 1024))} KB`;
  const d = new Date(s.builtAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const when = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `，约 ${size}，更新于 ${when}`;
}

/** 仅供测试使用 */
export class MemorySearchIndexStore implements SearchIndexStore {
  private meta: IndexMeta | null = null;
  private docs: IndexDoc[] = [];
  async load(): Promise<IndexSnapshot> {
    return {
      meta: this.meta,
      docs: this.docs.map((d) => ({ ...d, bloom: new Uint8Array(d.bloom) })),
    };
  }
  async save(meta: IndexMeta, docs: IndexDoc[]) {
    this.meta = { ...meta };
    this.docs = docs.map((d) => ({ ...d, bloom: new Uint8Array(d.bloom) }));
  }
  async clear() {
    this.meta = null;
    this.docs = [];
  }
}

export class SearchIndex {
  ready = false;
  building = false;
  /** clear() 要等正在跑的 ensure 结束，否则它最后那次写盘会把旧索引写回来 */
  private buildDone: Promise<void> | null = null;
  private finishBuild: (() => void) | null = null;
  /** 存储清不掉时也要强制全量重建，不能拿旧签名凑数 */
  private forceFull = false;
  private docs = new Map<string, IndexDoc>();
  private bytes = 0;
  private builtAt = 0;
  private status: SearchIndexStatus = {
    state: "idle",
    done: 0,
    total: 0,
    docs: 0,
    bytes: 0,
    builtAt: 0,
  };
  private listeners = new Set<(status: SearchIndexStatus) => void>();

  constructor(
    private store: SearchIndexStore,
    private read: (book: BookMeta) => Promise<string>
  ) {}

  getStatus(): SearchIndexStatus {
    return { ...this.status };
  }

  /** 订阅状态变化；订阅时立刻收到当前状态，返回取消订阅函数 */
  subscribe(fn: (status: SearchIndexStatus) => void): () => void {
    this.listeners.add(fn);
    fn(this.getStatus());
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** 512 字节签名 + 路径与时间戳的粗略开销，够给用户看个量级 */
  private measure(): number {
    let out = 0;
    for (const d of this.docs.values()) out += BLOOM_BYTES + d.path.length * 2 + 48;
    return out;
  }

  private emit(patch: Partial<SearchIndexStatus>) {
    this.status = { ...this.status, bytes: this.bytes, builtAt: this.builtAt, ...patch };
    const snapshot = { ...this.status };
    for (const fn of this.listeners) fn(snapshot);
  }

  private static stamp(book: BookMeta): { mtime: number; size: number } {
    return { mtime: book.mtime ?? 0, size: book.size ?? 0 };
  }

  /** 后台建索引：指纹变了全量重建，否则只重建修改过的书 */
  async ensure(
    books: BookMeta[],
    fingerprint: string,
    onProgress?: (done: number, total: number) => void
  ): Promise<void> {
    if (this.building || books.length === 0) return;
    this.building = true;
    this.buildDone = new Promise<void>((resolve) => {
      this.finishBuild = resolve;
    });
    this.emit({ state: "building", done: 0, total: books.length, docs: this.docs.size });
    try {
      const { meta, docs } = await this.store.load();
      const usable =
        !this.forceFull &&
        !!meta &&
        meta.version === INDEX_VERSION &&
        meta.fingerprint === fingerprint &&
        docs.length > 0;
      const loaded = new Map<string, IndexDoc>();
      if (usable) {
        for (const doc of docs) loaded.set(doc.path, doc);
      }
      this.docs = loaded;
      this.builtAt = usable && meta ? meta.builtAt : 0;
      this.bytes = this.measure();

      const wanted = new Set(books.map((b) => b.path));
      let pruned = 0;
      for (const path of Array.from(this.docs.keys())) {
        if (!wanted.has(path)) {
          this.docs.delete(path);
          pruned++;
        }
      }
      const dirty = usable
        ? books.filter((b) => {
            const old = this.docs.get(b.path);
            const now = SearchIndex.stamp(b);
            return !old || old.mtime !== now.mtime || old.size !== now.size;
          })
        : books.slice();

      this.emit({ state: "building", done: 0, total: dirty.length, docs: this.docs.size });
      // 只删书、没有新增/修改时也要落盘，否则旧签名会一直留在 IndexedDB
      if (dirty.length || pruned > 0) {
        for (let i = 0; i < dirty.length; i++) {
          const book = dirty[i];
          const now = SearchIndex.stamp(book);
          try {
            const raw = await this.read(book);
            const bloom = new Uint8Array(BLOOM_BYTES);
            addText(bloom, raw);
            this.docs.set(book.path, { path: book.path, ...now, bloom });
          } catch (e) {
            // 单篇读失败不能毁掉整份索引；下次查询会把它当候选读原文兜底
            this.docs.delete(book.path);
            console.warn("[Living Stone] 搜索索引跳过", book.path, e);
          }
          onProgress?.(i + 1, dirty.length);
          this.bytes = this.measure();
          this.emit({
            state: "building",
            done: i + 1,
            total: dirty.length,
            docs: this.docs.size,
          });
          if (i % 16 === 15) await new Promise<void>((r) => window.setTimeout(r, 0));
        }
        const next: IndexMeta = { version: INDEX_VERSION, fingerprint, builtAt: Date.now() };
        await this.store.save(next, Array.from(this.docs.values()));
        this.builtAt = next.builtAt;
        this.bytes = this.measure();
        this.forceFull = false;
      }
      this.ready = true;
      onProgress?.(dirty.length, dirty.length);
      this.emit({
        state: "ready",
        done: this.docs.size,
        total: this.docs.size,
        docs: this.docs.size,
      });
    } catch (e) {
      // IndexedDB 不可用 / 隐私模式：安静退回原来的全库扫描
      this.ready = false;
      this.builtAt = 0;
      this.bytes = 0;
      this.emit({ state: "unavailable", done: 0, total: 0, docs: 0 });
      console.warn("[Living Stone] 搜索索引不可用，改用全库扫描", e);
    } finally {
      this.building = false;
      this.buildDone = null;
      this.finishBuild?.();
      this.finishBuild = null;
    }
  }

  /**
   * 返回可能命中的书路径；null 表示索引没建好或关键词太短，调用方应扫全库。
   * 文件已改动但索引还没重建时，一并放进候选，宁可多读也不能漏。
   */
  candidates(query: string, books: BookMeta[]): Set<string> | null {
    // 空索引不能当「零命中」用：启动瞬间书目可能还没扫完，那时要退回全库扫描
    if (!this.ready || !this.docs.size) return null;
    const pairs = queryPairs(query);
    if (!pairs.length) return null;
    const out = new Set<string>();
    for (const book of books) {
      const doc = this.docs.get(book.path);
      const now = SearchIndex.stamp(book);
      if (!doc || doc.mtime !== now.mtime || doc.size !== now.size) {
        out.add(book.path);
        continue;
      }
      let ok = true;
      for (const [a, b] of pairs) {
        if (!hasPair(doc.bloom, a, b)) {
          ok = false;
          break;
        }
      }
      if (ok) out.add(book.path);
    }
    return out;
  }

  /** 真正的「重建」：连持久化的签名一起清掉，下一次 ensure 全量重建 */
  async clear() {
    if (this.buildDone) await this.buildDone;
    this.docs.clear();
    this.ready = false;
    this.forceFull = true;
    this.builtAt = 0;
    this.bytes = 0;
    this.emit({ state: "idle", done: 0, total: 0, docs: 0 });
    try {
      await this.store.clear();
    } catch (e) {
      console.warn("[Living Stone] 清空搜索索引失败，下次将强制全量重建", e);
    }
  }
}
