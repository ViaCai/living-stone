/**
 * 原生渲染结果缓存。
 *
 * Obsidian 整篇 Markdown 解析是打开大文档的主要耗时（几 MB 要几秒）。
 * 纯文本书已经走轻量渲染；带脚注/链接的书必须走原生，于是重复打开仍慢。
 * 这里把渲染好的 HTML 按文件指纹存进 IndexedDB，下次打开直接拼回 DOM。
 *
 * 为什么按整篇而不是按块：脚注引用与定义必须同一次渲染才能配对
 * （毛泽东选集 2263 处引用、一条开往中国的船 181 处定义），切开脚注会全坏。
 * 代价是划词改动会让整篇缓存失效一次，但纯文本书走轻量渲染、不受影响。
 *
 * 存的是 Obsidian 渲染出的 HTML，不是我们自己的简化解析——语法、样式、
 * 内部链接和脚注跳转与原生完全一致，不存在"轻量渲染丢内容"的问题。
 */

const DB_NAME = "living-stone-render";
const STORE = "html";
const DB_VERSION = 1;
/**
 * 渲染/装饰逻辑变了就 +1：旧 HTML 结构可能对不上新代码，整库作废重建。
 * v2：旧版把圣经插件的 .bible-inline-ref span 连同步进缓存，回放后点击回调丢失。
 */
export const RENDER_CACHE_VERSION = 2;

export interface RenderCacheEntry {
  fingerprint: string;
  version: number;
  html: string;
  savedAt: number;
  /** 正文字符数，用于统计与体积估算 */
  chars: number;
}

export interface RenderCache {
  get(path: string, fingerprint: string): Promise<string | null>;
  put(path: string, fingerprint: string, html: string, chars: number): Promise<void>;
  drop(path: string): Promise<void>;
  clear(): Promise<void>;
  /** 只保留最近 N 篇，按 savedAt 淘汰；0 表示不限制 */
  trim(max: number): Promise<void>;
  /** 已缓存的条数，预热与统计用 */
  count(): Promise<number>;
}

/** 全库共用的指纹：mtime + size + 原文长度 + 头尾，和 prepared-cache 同口径 */
export function fingerprintOf(mtime: number, size: number, raw: string): string {
  const head = raw.slice(0, 200);
  const tail = raw.slice(Math.max(0, raw.length - 200));
  // djb2 变体，把头尾与元信息搓成一个短串；只用于比对，不要求抗碰撞
  let h = 5381;
  const s = `${mtime}|${size}|${raw.length}|${head}|${tail}`;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return `${mtime}.${size}.${raw.length}.${h.toString(36)}`;
}

/** 内存版：测试与 IndexedDB 不可用时的兜底，接口和持久化版完全一致 */
export class MemoryRenderCache implements RenderCache {
  private map = new Map<string, RenderCacheEntry>();

  async get(path: string, fingerprint: string): Promise<string | null> {
    const e = this.map.get(path);
    if (!e || e.version !== RENDER_CACHE_VERSION || e.fingerprint !== fingerprint) return null;
    return e.html;
  }

  async put(path: string, fingerprint: string, html: string, chars: number): Promise<void> {
    this.map.set(path, {
      fingerprint,
      version: RENDER_CACHE_VERSION,
      html,
      chars,
      savedAt: Date.now(),
    });
  }

  async drop(path: string): Promise<void> {
    this.map.delete(path);
  }

  async clear(): Promise<void> {
    this.map.clear();
  }

  async count(): Promise<number> {
    return this.map.size;
  }

  async trim(max: number): Promise<void> {
    if (max <= 0 || this.map.size <= max) return;
    const all = Array.from(this.map.entries()).sort((a, b) => a[1].savedAt - b[1].savedAt);
    for (const [path] of all.slice(0, all.length - max)) this.map.delete(path);
  }
}

function req<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB 请求失败"));
  });
}

export class IdbRenderCache implements RenderCache {
  private db: IDBDatabase | null = null;

  /** 库名带 vault 标识：多个库共用 WebView 同源时不能互相串缓存 */
  constructor(private dbName: string = DB_NAME) {}

  private async open(): Promise<IDBDatabase> {
    if (this.db) return this.db;
    if (typeof indexedDB === "undefined") throw new Error("IndexedDB 不可用");
    this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(this.dbName, DB_VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "path" });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error ?? new Error("IndexedDB 打开失败"));
    });
    return this.db;
  }

  async get(path: string, fingerprint: string): Promise<string | null> {
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, "readonly");
      const entry = await req<RenderCacheEntry & { path: string } | undefined>(
        tx.objectStore(STORE).get(path) as IDBRequest<RenderCacheEntry & { path: string } | undefined>
      );
      if (!entry || entry.version !== RENDER_CACHE_VERSION) return null;
      if (entry.fingerprint !== fingerprint) return null;
      return entry.html;
    } catch {
      // 缓存只是加速，任何失败都当作未命中，交回正常渲染
      return null;
    }
  }

  async put(path: string, fingerprint: string, html: string, chars: number): Promise<void> {
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, "readwrite");
      const entry: RenderCacheEntry & { path: string } = {
        path,
        fingerprint,
        version: RENDER_CACHE_VERSION,
        html,
        chars,
        savedAt: Date.now(),
      };
      tx.objectStore(STORE).put(entry);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB 写入失败"));
      });
    } catch {
      // 写不进去（无痕模式 / 配额满）不影响阅读
    }
  }

  async drop(path: string): Promise<void> {
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(path);
    } catch {
      /* 忽略 */
    }
  }

  async clear(): Promise<void> {
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
    } catch {
      /* 忽略 */
    }
  }

  async count(): Promise<number> {
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, "readonly");
      return await req<number>(tx.objectStore(STORE).count());
    } catch {
      return 0;
    }
  }

  async trim(max: number): Promise<void> {
    if (max <= 0) return;
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, "readonly");
      const all = await req<(RenderCacheEntry & { path: string })[]>(
        tx.objectStore(STORE).getAll() as IDBRequest<(RenderCacheEntry & { path: string })[]>
      );
      if (all.length <= max) return;
      all.sort((a, b) => a.savedAt - b.savedAt);
      const w = db.transaction(STORE, "readwrite");
      const store = w.objectStore(STORE);
      for (const e of all.slice(0, all.length - max)) store.delete(e.path);
    } catch {
      /* 忽略 */
    }
  }

  close(): void {
    this.db?.close();
    this.db = null;
  }
}
