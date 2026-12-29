import { Modal, setIcon } from "obsidian";
import { lsFoldSearchText } from "./fold-char.js";

/* Living Stone 全库全文检索
 *
 * 性能设计（用户库可达数千本 EPUB、放在 NAS 上）：
 * 1. 第一阶段只给每本书留 16 KB「相邻字符对」布隆签名（索引独立存 IndexedDB，
 *    不往用户库写文件，也不进 data.json）。一本 1 MB 的 EPUB 只需解压 XHTML、
 *    正则剥标签，不渲染图片、不排版；签名约 48 MB / 3000 本。小签名对中文书的
 *    字符对种类太容易饱和（误报率接近 100%，导致几乎每本都要解包），16 KB 可把
 *    候选压掉一个数量级。索引空闲时一本一本地建，随时可暂停/取消，重启后接着建。
 * 2. 第二阶段只对布隆命中的候选做「与阅读器完全同口径」的精确正文抽取：
 *    复用阅读器自己的 extract*，按 p,h1..h4 取块，因此块号可直接用于 jumpToBlock。
 *    精确块按 路径+mtime+size 缓存在 IndexedDB，LRU 限长，重复检索不再解书。
 * 3. 点击结果复用阅读器已有的 CSS Custom Highlight 高亮关键词，不改 DOM、不重排。
 */

const INDEX_VER = 4;
const BLOOM_BYTES = 16384;
const BLOOM_MASK = BLOOM_BYTES * 8 - 1;
const SEEDS = [0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
/** 查询最多取 64 个字符对：正文若含整句，必然含这些前缀片段，不会漏 */
const PAIR_CAP = 64;
const MAX_PER_BOOK = 12;
const HITS_PAGE_SIZE = 50;
const BLOCKS_CACHE_MAX = 400;
const SEARCH_CONCURRENCY = 2;

function fold(code) {
  return code >= 65 && code <= 90 ? code + 32 : code;
}

function isGap(code) {
  return code <= 32 || code === 0x3000 || code === 0xa0;
}

function queryPairs(query) {
  const out = [];
  const seen = new Set();
  for (const piece of lsFoldSearchText(query).split(/[\s\u3000]+/)) {
    if (!piece) continue;
    let prev = -1;
    for (let i = 0; i < piece.length; i++) {
      const c = fold(piece.charCodeAt(i));
      if (isGap(c)) { prev = -1; continue; }
      if (prev >= 0) {
        const key = (prev << 16) | c;
        if (!seen.has(key)) { seen.add(key); out.push([prev, c]); }
      }
      prev = c;
      if (out.length >= PAIR_CAP) return out;
    }
  }
  return out;
}

function bitOf(a, b, seed) {
  let h = seed >>> 0;
  h = Math.imul(h ^ a, 0x01000193) >>> 0;
  h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h & BLOOM_MASK;
}

/** 浏览器支持时 scheduler.yield() 无 4ms 钳制，比 setTimeout(0) 更顺滑 */
function yieldUi() {
  if (typeof window.scheduler?.yield === "function") return window.scheduler.yield();
  return yieldFrame();
}

function hasPair(bits, a, b) {
  for (const seed of SEEDS) {
    const bit = bitOf(a, b, seed);
    if (!(bits[bit >>> 3] & (1 << (bit & 7)))) return false;
  }
  return true;
}

function bookStamp(file) {
  return { mtime: (file.stat && file.stat.mtime) || 0, size: (file.stat && file.stat.size) || 0 };
}

function yieldFrame() {
  return new Promise((r) => window.setTimeout(r, 0));
}

/** 单阶段硬超时：坏 EPUB / 挂载的 NAS 卡住时，绝不能让整个检索永远停在一本上 */
function withDeadline(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(label || "book timeout")), ms);
    Promise.resolve(promise).then(
      (v) => { window.clearTimeout(timer); resolve(v); },
      (e) => { window.clearTimeout(timer); reject(e); }
    );
  });
}

/** Worker 单本看门狗：超时直接 terminate 重建，坏书绝不会拖死主线程 */
const WORKER_BASE_MS = 8000;
/** 整本书（含 readBinary / IndexedDB / Worker）总超时，保证计数必然推进 */
const BOOK_PIPELINE_MS = 18000;
/** 单次 vault 读取、缓存读写的上限；卡住时只跳过缓存或本书，不阻塞整个检索 */
const READ_TIMEOUT_MS = 10000;
const CACHE_TIMEOUT_MS = 4000;
/** 单本超过此秒数就在状态栏标出书名与阶段，方便定位卡在哪本书、哪一步 */
const SLOW_BOOK_MS = 2500;
const PROBE_INTERVAL_MS = 400;
/** 整次检索无任何进展的上限：主线程定时器 + Worker 心跳双路驱动，绝不永久停在 N-1/N */
const STALL_MS = 15000;
/** 超过此体积的书直接跳过，避免坏文件把整页解压成几百 MB */
const MAX_BOOK_BYTES = 80 * 1024 * 1024;

/* 运行时诊断环形日志：不靠猜，记录检索与 UI 的每一次状态迁移。
 * 书库「全文」状态行旁的「诊断」按钮可一键复制，异常时也会打印到控制台。 */
const DIAG_MAX = 260;
const diagLog = [];
const diagT0 = performance.now();
export function lsAllDiag(tag, data = {}) {
  const row = { t: Math.round(performance.now() - diagT0), tag, ...data };
  diagLog.push(row);
  if (diagLog.length > DIAG_MAX) diagLog.shift();
  return row;
}
export function lsAllDiagDump() {
  return diagLog.map((r) => {
    const { t, tag, ...rest } = r;
    const extra = Object.entries(rest)
      .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
      .join(" ");
    return `[${t}ms] ${tag} ${extra}`.trimEnd();
  }).join("\n");
}

function embeddedWorkerCode() {
  return typeof __ALL_SEARCH_WORKER_CODE__ === "string" ? __ALL_SEARCH_WORKER_CODE__ : "";
}

/** 一条独立的检索 Worker 通道（两路并发各占一条，杀掉一条不影响另一条） */
class LsSearchLane {
  constructor(code, factory) {
    this.code = code;
    this.factory = factory || null;
    this.worker = null;
    this.url = null;
    this.seq = 0;
    this.pending = new Map();
    this.dead = false;
    this.errors = 0;
    this.onTick = null;
  }

  ensure() {
    if (this.worker || this.dead) return this.worker;
    try {
      if (this.factory) {
        this.worker = this.factory(this.code);
      } else {
        if (!this.code) { this.dead = true; return null; }
        this.url = URL.createObjectURL(new Blob([this.code], { type: "application/javascript" }));
        this.worker = new Worker(this.url);
      }
      this.worker.onmessage = (e) => {
        const msg = e && e.data;
        if (msg && msg.op === "tick") {
          try { this.onTick?.(); } catch { /* ignore */ }
          return;
        }
        const p = msg && this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        window.clearTimeout(p.timer);
        if (msg.ok) p.resolve(msg.res);
        else p.reject(new Error(msg.error || "worker failed"));
      };
      this.worker.onerror = (e) => {
        this.errors++;
        if (this.errors >= 3) {
          console.warn("[Living Stone] 全文检索 Worker 连续失败，退回主线程外跳过", e);
          this.dropWorker();
          this.dead = true;
          return;
        }
        this.restart();
      };
      return this.worker;
    } catch (e) {
      this.dead = true;
      console.warn("[Living Stone] 全文检索 Worker 启动失败", e);
      return null;
    }
  }

  scan(req, timeoutMs = WORKER_BASE_MS) {
    if (!this.ensure()) return Promise.reject(new Error("worker unavailable"));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        lsAllDiag("lane:timeout", { lane: this.name, id, timeoutMs });
        this.restart(); // 卡在同步解压/死循环也一并杀掉，主线程立刻继续
        reject(new Error(`worker timeout ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.worker.postMessage({ ...req, op: "scan", id }, [req.buf]);
      } catch (e) {
        this.pending.delete(id);
        window.clearTimeout(timer);
        reject(e);
      }
    });
  }

  restart() {
    this.dropWorker();
    this.ensure();
  }

  dropWorker() {
    if (this.worker) {
      try { this.worker.terminate(); } catch { /* ignore */ }
      this.worker = null;
    }
    if (this.url) {
      try { URL.revokeObjectURL(this.url); } catch { /* ignore */ }
      this.url = null;
    }
    for (const p of this.pending.values()) {
      window.clearTimeout(p.timer);
      try { p.reject(new Error("worker restarted")); } catch { /* ignore */ }
    }
    this.pending.clear();
  }
}

/** 主线程只负责读文件，解包/剥标签/取块全在 Worker；buf 转移所有权，零拷贝。
 *  readBinary 也带硬超时：NAS 挂载卡住时 Obsidian 的读文件 Promise 可能永远不 settle，
 *  看门狗必须覆盖它，否则 done 会永久停在最后一本。 */
async function scanBuffer(book, lane, buf, opts = {}) {
  const size = (book.stat && book.stat.size) || 0;
  const timeout = Math.min(16000, WORKER_BASE_MS + Math.round(size / 2 / 1048576) * 1000);
  return lane.scan({
    buf,
    ext: String(book.extension || "").toLowerCase(),
    needles: opts.needles || [],
    needBloom: !!opts.needBloom,
    needCheck: !!opts.needCheck,
    needBlocks: !!opts.needBlocks
  }, timeout);
}

async function scanBook(book, lane, app, opts = {}) {
  const size = (book.stat && book.stat.size) || 0;
  if (size > MAX_BOOK_BYTES) throw new Error(`文件过大 ${(size / 1048576).toFixed(0)} MB，已跳过`);
  const buf = await withDeadline(app.vault.readBinary(book), READ_TIMEOUT_MS, `文件读取超时 ${READ_TIMEOUT_MS}ms`);
  return scanBuffer(book, lane, buf, opts);
}

function vaultDbName(app) {
  let id = "";
  try {
    id = (app.vault && (app.vault.getName ? app.vault.getName() : "")) || "";
    const base = app.vault && app.vault.adapter && app.vault.adapter.basePath;
    if (!id && base) id = String(base);
  } catch { /* fallback */ }
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  return `living-stone-all-search-${h.toString(16)}`;
}

/** IndexedDB 存储：bloom 每本 16KB，blocks 只保留最近搜过的若干本 */
class LsAllSearchStore {
  constructor(dbName) {
    this.dbName = dbName;
    this.db = null;
    this.memBloom = new Map();
    this.memBlocks = new Map();
    this.memVersion = 0;
    this.failed = false;
  }

  async open() {
    if (this.db || this.failed) return this.db;
    if (typeof indexedDB === "undefined") { this.failed = true; return null; }
    try {
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(this.dbName, 2);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
          if (!db.objectStoreNames.contains("bloom")) db.createObjectStore("bloom", { keyPath: "path" });
          const blocks = db.objectStoreNames.contains("blocks")
            ? req.transaction.objectStore("blocks")
            : db.createObjectStore("blocks", { keyPath: "path" });
          if (!blocks.indexNames.contains("at")) blocks.createIndex("at", "at", { unique: false });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
      });
    } catch (e) {
      this.failed = true;
      console.warn("[Living Stone] 全库检索索引不可用，改用内存缓存", e);
    }
    return this.db;
  }

  static req(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("IndexedDB request failed"));
    });
  }

  async loadBlooms() {
    const db = await this.open();
    if (!db) return { version: this.memVersion, docs: this.memBloom };
    try {
      const tx = db.transaction(["meta", "bloom"], "readonly");
      const ver = await LsAllSearchStore.req(tx.objectStore("meta").get("version"));
      const rows = await LsAllSearchStore.req(tx.objectStore("bloom").getAll());
      const docs = new Map();
      for (const r of rows || []) docs.set(r.path, r);
      return { version: (ver && ver.value) || 0, docs };
    } catch (e) {
      console.warn("[Living Stone] 读取全库检索索引失败", e);
      return { version: this.memVersion, docs: this.memBloom };
    }
  }

  async putBloom(doc) {
    this.memBloom.set(doc.path, doc);
    const db = await this.open();
    if (!db) return;
    try {
      const tx = db.transaction("bloom", "readwrite");
      tx.objectStore("bloom").put(doc);
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } catch (e) { console.warn("[Living Stone] 写入检索签名失败", e); }
  }

  async deleteBloom(path) {
    this.memBloom.delete(path);
    const db = await this.open();
    if (!db) return;
    try {
      const tx = db.transaction("bloom", "readwrite");
      tx.objectStore("bloom").delete(path);
    } catch (e) { console.warn("[Living Stone] 清理检索签名失败", e); }
  }

  async saveVersion(version) {
    this.memVersion = version;
    const db = await this.open();
    if (!db) return;
    try {
      const tx = db.transaction("meta", "readwrite");
      tx.objectStore("meta").put({ key: "version", value: version }, "version");
    } catch (e) { console.warn("[Living Stone] 写入索引版本失败", e); }
  }

  async getBlocks(path) {
    const hit = this.memBlocks.get(path);
    if (hit) return hit;
    const db = await this.open();
    if (!db) return null;
    try {
      const tx = db.transaction("blocks", "readonly");
      const row = await LsAllSearchStore.req(tx.objectStore("blocks").get(path));
      if (row) this.memBlocks.set(path, row);
      return row || null;
    } catch { return null; }
  }

  async putBlocks(entry) {
    this.memBlocks.set(entry.path, entry);
    const db = await this.open();
    if (!db) return;
    try {
      const tx = db.transaction("blocks", "readwrite");
      const store = tx.objectStore("blocks");
      store.put(entry);
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      // 限长：只在超出上限 + 缓冲时按 at 索引游标删最旧的，避免每写一本都
      // getAll() 读回全部正文（NAS 上这是极重的重复 IO）。
      const tx2 = db.transaction("blocks", "readonly");
      const count = await LsAllSearchStore.req(tx2.objectStore("blocks").count());
      if (count > BLOCKS_CACHE_MAX + 20) {
        const tx3 = db.transaction("blocks", "readwrite");
        const idx = tx3.objectStore("blocks").index("at");
        let toDelete = count - BLOCKS_CACHE_MAX;
        await new Promise((resolve, reject) => {
          const cur = idx.openCursor();
          cur.onsuccess = () => {
            const c = cur.result;
            if (!c || toDelete <= 0) return resolve();
            this.memBlocks.delete(c.value.path);
            c.delete();
            toDelete--;
            c.continue();
          };
          cur.onerror = () => reject(cur.error || new Error("cursor failed"));
        });
      }
      if (this.memBlocks.size > BLOCKS_CACHE_MAX + 20) {
        const old = [...this.memBlocks.values()].sort((a, b) => (b.at || 0) - (a.at || 0));
        for (const r of old.slice(BLOCKS_CACHE_MAX)) this.memBlocks.delete(r.path);
      }
    } catch (e) { console.warn("[Living Stone] 写入正文缓存失败", e); }
  }

  /** 超时/损坏书黑名单：避免每次检索到最后一本都重踩同一个坑，重建索引时清空 */
  async getPoison() {
    const db = await this.open();
    if (!db) return [];
    try {
      const tx = db.transaction("meta", "readonly");
      const row = await LsAllSearchStore.req(tx.objectStore("meta").get("poison"));
      return Array.isArray(row && row.value) ? row.value : [];
    } catch { return []; }
  }

  async addPoison(entry) {
    const db = await this.open();
    if (!db) return;
    try {
      const list = (await this.getPoison()).filter((p) => p.path !== entry.path);
      list.push(entry);
      while (list.length > 100) list.shift();
      const tx = db.transaction("meta", "readwrite");
      tx.objectStore("meta").put({ key: "poison", value: list }, "poison");
    } catch { /* ignore */ }
  }

  async clear() {
    this.memBloom.clear();
    this.memBlocks.clear();
    this.memVersion = 0;
    const db = await this.open();
    if (!db) return;
    try {
      const tx = db.transaction(["meta", "bloom", "blocks"], "readwrite");
      tx.objectStore("meta").clear();
      tx.objectStore("bloom").clear();
      tx.objectStore("blocks").clear();
    } catch (e) { console.warn("[Living Stone] 清空检索索引失败", e); }
  }
}

export function t(lang, zh, en, ru) {
  if (lang === "en") return en;
  if (lang === "ru") return ru;
  return zh;
}

/** 文件夹名 → 文件名自然序（全库候选与结果都按此顺序展示） */
function bookOrder(a, b) {
  const pa = String(a.path || "").split("/");
  const pb = String(b.path || "").split("/");
  const fa = pa.slice(0, -1).join("/");
  const fb = pb.slice(0, -1).join("/");
  return fa.localeCompare(fb, "zh", { numeric: true }) ||
    (pa[pa.length - 1] || "").localeCompare(pb[pb.length - 1] || "", "zh", { numeric: true });
}

export class LsAllSearchIndex {
  constructor(plugin, hooks) {
    this.plugin = plugin;
    this.hooks = hooks; // { extractBlocks, displayConv, workerFactory }
    this.code = embeddedWorkerCode();
    this.lanes = Array.from({ length: SEARCH_CONCURRENCY }, () => new LsSearchLane(this.code, hooks && hooks.workerFactory));
    this.store = new LsAllSearchStore(vaultDbName(plugin.app));
    this.docs = new Map();
    this.status = { state: "idle", done: 0, total: 0, docs: 0, bytes: 0, building: false };
    this.listeners = new Set();
    this.building = false;
    this.cancelRequested = false;
    this.searching = false;
    this.blocksMemory = new Map();
  }

  t(zh, en, ru) {
    return t((this.plugin.settings && this.plugin.settings.language) || "zh", zh, en, ru);
  }

  subscribe(fn) {
    this.listeners.add(fn);
    fn(this.getStatus());
    return () => this.listeners.delete(fn);
  }

  getStatus() {
    return { ...this.status };
  }

  emit(patch = {}) {
    this.status = { ...this.status, ...patch };
    const snap = { ...this.status };
    for (const fn of this.listeners) fn(snap);
  }

  measure() {
    return this.docs.size * (BLOOM_BYTES + 64);
  }

  /** books = plugin.bookFiles()；PDF 默认不进索引（pdf.js 逐页解析太慢，可在设置里开启）。
   *  建索引时每本书都会刷状态，缓存 1s 避免反复遍历整个 vault 文件树。 */
  scopeBooks() {
    const now = Date.now();
    if (this._scopeCache && now - this._scopeAt < 1000 && this._scopePdf === (this.plugin.settings.lsAllSearchPdf === true)) {
      return this._scopeCache;
    }
    const includePdf = this.plugin.settings.lsAllSearchPdf === true;
    const list = this.plugin.bookFiles().filter((f) => {
      const ext = String(f.extension || "").toLowerCase();
      return ext === "epub" || ext === "fb2" || ext === "fbz" || ext === "md" || (includePdf && ext === "pdf");
    }).sort(bookOrder);
    this._scopeCache = list;
    this._scopeAt = now;
    this._scopePdf = includePdf;
    return list;
  }

  async init() {
    if (this.initialized) return;
    this.initialized = true;
    const { version, docs } = await this.store.loadBlooms();
    if (version !== INDEX_VER) {
      this.docs = new Map();
      await this.store.clear();
      await this.store.saveVersion(INDEX_VER);
    } else {
      this.docs = docs;
    }
    this.emit({ docs: this.docs.size, bytes: this.measure() });
  }

  /** 后台增量建索引：Worker 里一次解包只做布隆，随时可取消，完成后持久化 */
  async ensure({ force = false } = {}) {
    // 检索进行中暂停后台建索引：两条 Worker 通道与 NAS IO 全部让给检索，
    // 避免双路并发互相抢车道把「最后一本」拖死。检索结束后由书库自然触发续建。
    if (this.building || this.searching) return;
    await this.init();
    if (force) {
      this.cancelRequested = false;
      await this.store.clear();
      this.docs.clear();
      await this.store.saveVersion(INDEX_VER);
    }
    const books = this.scopeBooks();
    const wanted = new Set(books.map((b) => b.path));
    for (const path of Array.from(this.docs.keys())) {
      if (!wanted.has(path)) {
        this.docs.delete(path);
        await this.store.deleteBloom(path);
      }
    }
    const dirty = books.filter((b) => {
      const old = this.docs.get(b.path);
      if (!old || !old.bloom) return true;
      const now = bookStamp(b);
      return old.mtime !== now.mtime || old.size !== now.size;
    });
    if (!dirty.length) {
      this.emit({ state: "ready", done: this.docs.size, total: this.docs.size, docs: this.docs.size, bytes: this.measure(), building: false });
      return;
    }
    // 建索引也按文件夹/文件名顺序，和检索结果展示一致
    dirty.sort(bookOrder);
    this.building = true;
    this.cancelRequested = false;
    this.emit({ state: "building", done: 0, total: dirty.length, docs: this.docs.size, bytes: this.measure(), building: true });
    try {
      for (let i = 0; i < dirty.length; i++) {
        if (this.cancelRequested) break;
        const book = dirty[i];
        const now = bookStamp(book);
        try {
          const ext = String(book.extension || "").toLowerCase();
          let bloom = null;
          if (ext === "epub" || ext === "fb2" || ext === "fbz" || ext === "md") {
            const res = await scanBook(book, this.lanes[i % this.lanes.length], this.plugin.app, { needBloom: true });
            bloom = res.bloom || null;
          }
          const doc = { path: book.path, mtime: now.mtime, size: now.size, bloom };
          this.docs.set(book.path, doc);
          await withDeadline(this.store.putBloom(doc), CACHE_TIMEOUT_MS, "bloom write timeout").catch(() => {});
          this.blocksMemory.delete(book.path);
        } catch (e) {
          console.warn("[Living Stone] 全库检索跳过", book.path, e);
        }
        this.emit({ state: "building", done: i + 1, total: dirty.length, docs: this.docs.size, bytes: this.measure(), building: true });
        await yieldUi();
      }
      if (!this.cancelRequested) await this.store.saveVersion(INDEX_VER);
      this.emit({
        state: this.cancelRequested ? "idle" : "ready",
        done: this.cancelRequested ? 0 : dirty.length,
        total: dirty.length,
        docs: this.docs.size,
        bytes: this.measure(),
        building: false
      });
    } finally {
      this.building = false;
    }
  }

  cancel() {
    this.cancelRequested = true;
  }

  async rebuild() {
    if (this.building) this.cancel();
    while (this.building) await yieldFrame();
    await this.ensure({ force: true });
  }

  /** 布隆候选：无签名的书全部纳入（范围内每本都检索），统一按文件夹/文件名排序 */
  candidates(query, books) {
    const pairs = queryPairs(query);
    const out = [];
    for (const b of books) {
      const doc = this.docs.get(b.path);
      const now = bookStamp(b);
      if (!doc || !doc.bloom || doc.mtime !== now.mtime || doc.size !== now.size) {
        out.push(b);
        continue;
      }
      let ok = true;
      for (const [a, c] of pairs) {
        if (!hasPair(doc.bloom, a, c)) { ok = false; break; }
      }
      if (ok) out.push(b);
    }
    return out.sort(bookOrder);
  }

  async cachedBlocks(book) {
    const now = bookStamp(book);
    const mem = this.blocksMemory.get(book.path);
    if (mem && mem.mtime === now.mtime && mem.size === now.size) return mem.blocks;
    const cached = await this.store.getBlocks(book.path);
    if (cached && cached.mtime === now.mtime && cached.size === now.size && Array.isArray(cached.blocks)) {
      this.blocksMemory.set(book.path, cached);
      return cached.blocks;
    }
    return null;
  }

  async saveBlocks(book, blocks) {
    const now = bookStamp(book);
    const entry = { path: book.path, mtime: now.mtime, size: now.size, at: Date.now(), blocks };
    this.blocksMemory.set(book.path, entry);
    await this.store.putBlocks(entry);
    return blocks;
  }

  /** 精确正文块（含标题标签），Worker 无 epub.js 解析，带持久化缓存 */
  async exactBlocks(book, lane) {
    const cached = await this.cachedBlocks(book);
    if (cached) return cached;
    const ext = String(book.extension || "").toLowerCase();
    let blocks = null;
    if (ext === "pdf") {
      if (this.hooks.extractBlocks) {
        blocks = await withDeadline(Promise.resolve().then(() => this.hooks.extractBlocks(book)), 25000, "pdf timeout");
      }
    } else {
      const res = await scanBook(book, lane || this.lanes[0], this.plugin.app, { needBlocks: true });
      blocks = res.blocks;
    }
    if (!blocks || !blocks.length) return null;
    return this.saveBlocks(book, blocks);
  }

  /** 检索：边搜边推结果，不阻塞界面；hooks.books 可将范围限定为书库内的一组书。
   *  hooks.resume 传入上次中断的断点对象（cands/hits/done），可从断点继续而不重复检查 */
  async search(query, hooks = {}) {
    const terms = parseTerms(query);
    if (!terms.length) return [];
    const searchId = ++this._searchSeq || (this._searchSeq = 1);
    lsAllDiag("search:start", { id: searchId, q: terms.join(" "), resumeDone: hooks.resume?.done ?? 0, resumeTotal: hooks.resume?.total ?? 0 });
    await this.init();
    const books = hooks.books || this.scopeBooks();
    const resume = hooks.resume || null;
    let cands = resume && Array.isArray(resume.cands) && resume.cands.length ? resume.cands : null;
    if (!cands) {
      cands = this.candidates(query, books);
      if (resume) resume.cands = cands;
    } else {
      cands = cands.slice().sort(bookOrder);
      if (resume) resume.cands = cands;
    }
    // 关键词统一折成简体：繁简混排的正文与查询等价，且折叠等长，高亮区间不会错位
    const needle = terms.map((s) => lsFoldSearchText(s.toLowerCase()));
    // 按候选下标分桶存放结果，避免每搜完一本就对上万条命中做一次全量排序
    const byCand = [];
    if (resume && Array.isArray(resume.hits)) {
      for (const h of resume.hits) {
        const idx = h.order | 0;
        (byCand[idx] || (byCand[idx] = [])).push(h);
      }
    }
    const flattenHits = () => {
      const out = [];
      for (const bucket of byCand) if (bucket) for (const h of bucket) out.push(h);
      return out;
    };
    let hits = flattenHits();
    // 并发下「已完成」不是连续前缀，用下标集合记录断点，续检时绝不漏掉慢的那本
    const finished = new Set(resume && Array.isArray(resume.finished) ? resume.finished : []);
    const skippedBooks = resume && Array.isArray(resume.skippedBooks) ? resume.skippedBooks.slice() : [];
    let done = finished.size;
    if (resume) {
      resume.hits = hits;
      resume.total = cands.length;
      resume.done = done;
      resume.finished = Array.from(finished);
      resume.skippedBooks = skippedBooks;
    }
    let next = 0;
    const poison = new Map();
    for (const p of await this.store.getPoison()) poison.set(p.path, p);
    const pushHits = () => {
      if (resume) {
        resume.hits = hits;
        resume.done = done;
        resume.finished = Array.from(finished);
        resume.skippedBooks = skippedBooks;
      }
      try { hooks.onHits?.(hits, done, cands.length, skippedBooks.length, skippedBooks); }
      catch (e) { console.warn("[Living Stone] 全库检索结果刷新失败", e); }
    };
    // 两路 Worker 并行：一次 readBinary + 一次 JSZip 解包同时完成精确预筛与正文块；
    // 每路独立看门狗，坏书超时直接 terminate 该 Worker，计数必然走完。
    // 不设命中上限：范围内每本候选都要检查完毕；界面只渲染当前页，避免结果多时卡住。
    const scanNeedles = needle;
    const inFlight = new Map(); // laneIdx -> { path, stage, t0 }
    let lastProgress = performance.now();
    let stalled = false;
    let resolveStall = null;
    const stalledPromise = new Promise((r) => { resolveStall = r; });
    const emitProbe = () => {
      if (!hooks.onProbe) return;
      const slow = [];
      const now = performance.now();
      for (const info of inFlight.values()) {
        if (now - info.t0 >= SLOW_BOOK_MS) {
          slow.push({
            path: info.path,
            basename: String(info.path).split("/").pop() || info.path,
            stage: info.stage,
            secs: Math.max(1, Math.round((now - info.t0) / 1000))
          });
        }
      }
      try { hooks.onProbe(slow); } catch { /* ignore */ }
    };
    const probeTimer = hooks.onProbe ? window.setInterval(emitProbe, PROBE_INTERVAL_MS) : null;
    // 双路停滞看门狗：主线程 setInterval + Worker 独立心跳。
    // 只要连续 STALL_MS 没有任何候选完成，就把剩余候选全部计入 finished 并收尾，
    // 即使 readBinary/IndexedDB/Worker 任一环永久 pending，也不会停在 N-1/N。
    const checkStall = () => {
      if (stalled) return;
      if (performance.now() - lastProgress < STALL_MS) return;
      stalled = true;
      const inFlightPaths = [...inFlight.values()].map((v) => `${v.path}（${v.stage}）`);
      lsAllDiag("search:stall", { id: searchId, done, total: cands.length, inFlight: inFlightPaths.join(" | ") });
      console.warn("[Living Stone] 全库检索停滞超过", STALL_MS + "ms，强制结束剩余候选", inFlightPaths);
      for (const lane of this.lanes) lane.dropWorker();
      for (let i = 0; i < cands.length; i++) {
        if (finished.has(i)) continue;
        const b = cands[i];
        const reason = `检索停滞 ${STALL_MS / 1000}s`;
        const bad = { path: b.path, stage: "停滞兜底", reason, mtime: 0, size: 0 };
        poison.set(b.path, bad);
        void this.store.addPoison(bad);
        if (!skippedBooks.some((s) => s.path === b.path)) skippedBooks.push({ path: b.path, stage: "停滞兜底", reason });
        finished.add(i);
      }
      done = finished.size;
      hits = flattenHits();
      pushHits();
      resolveStall?.();
    };
    const stallTimer = window.setInterval(checkStall, 500);
    for (const lane of this.lanes) lane.onTick = () => { checkStall(); emitProbe(); };
    const worker = async (laneIdx) => {
      const lane = this.lanes[laneIdx];
      while (true) {
        if (stalled || (hooks.cancelled && hooks.cancelled())) break;
        const i = next++;
        if (i >= cands.length) break;
        if (finished.has(i)) continue;
        const book = cands[i];
        const stamp = bookStamp(book);
        const bad = poison.get(book.path);
        if (bad && bad.mtime === stamp.mtime && bad.size === stamp.size) {
          if (!skippedBooks.some((s) => s.path === book.path)) skippedBooks.push({ path: book.path, stage: "黑名单", reason: bad.reason });
          finished.add(i);
          done = finished.size;
          pushHits();
          continue;
        }
        const t0 = performance.now();
        let stage = "读取文件";
        inFlight.set(laneIdx, { path: book.path, stage, t0 });
        try {
          console.debug("[Living Stone] 全库检索检查", book.path);
          // 整本流水线（readBinary + 缓存读写 + Worker）统一加硬超时：
          // 任意一个 await 永远不 settle，也必须把这一本计入 finished，绝不卡在最后一本
          await withDeadline((async () => {
            const ext = String(book.extension || "").toLowerCase();
            if (ext === "pdf") {
              // PDF 需 pdf.js 逐页解析，仅当设置里开启 PDF 索引时才会出现在候选里
              stage = "PDF 解析";
              inFlight.set(laneIdx, { path: book.path, stage, t0 });
              const blocks = await this.exactBlocks(book, lane);
              if (blocks && blocks.length) {
                byCand[i] = findBlocks(blocks, needle, MAX_PER_BOOK, this.hooks.displayConv).map((f) => ({ order: i, book, ...f }));
              }
            } else {
              const skipFast = hooks.fastContains === false;
              // IndexedDB 卡住只丢缓存，不影响本次检索能否出结果
              stage = "读取正文缓存";
              inFlight.set(laneIdx, { path: book.path, stage, t0 });
              const cached = await withDeadline(this.cachedBlocks(book), CACHE_TIMEOUT_MS, "cache read timeout").catch(() => null);
              stage = "读取文件";
              inFlight.set(laneIdx, { path: book.path, stage, t0 });
              const size = (book.stat && book.stat.size) || 0;
              if (size > MAX_BOOK_BYTES) throw new Error(`文件过大 ${(size / 1048576).toFixed(0)} MB`);
              const buf = await withDeadline(this.plugin.app.vault.readBinary(book), READ_TIMEOUT_MS, `文件读取超时 ${READ_TIMEOUT_MS}ms`);
              stage = "Worker 解包检索";
              inFlight.set(laneIdx, { path: book.path, stage, t0 });
              const res = await scanBuffer(book, lane, buf, {
                needles: skipFast ? [] : scanNeedles,
                needCheck: !skipFast,
                needBlocks: !cached || skipFast
              });
              if (skipFast || res.contains) {
                let blocks = cached;
                if (!blocks && res.blocks && res.blocks.length) {
                  blocks = res.blocks;
                  void withDeadline(this.saveBlocks(book, res.blocks), CACHE_TIMEOUT_MS, "cache write timeout").catch(() => {});
                }
                if (blocks && blocks.length) {
                  stage = "提取命中段落";
                  inFlight.set(laneIdx, { path: book.path, stage, t0 });
                  byCand[i] = findBlocks(blocks, needle, MAX_PER_BOOK, this.hooks.displayConv).map((f) => ({ order: i, book, ...f }));
                }
              }
            }
          })(), BOOK_PIPELINE_MS, `整本超时 ${BOOK_PIPELINE_MS}ms`);
        } catch (e) {
          const ms = Math.round(performance.now() - t0);
          const msg = String(e && e.message || e);
          const reason = /timeout|超时|restarted/i.test(msg) ? `${stage}超时 ${ms}ms` : `${stage}失败：${msg}`;
          lsAllDiag("search:skip", { id: searchId, i, path: book.path, stage, reason });
          console.warn("[Living Stone] 全库检索跳过异常书籍", book.path, reason);
          poison.set(book.path, { path: book.path, mtime: stamp.mtime, size: stamp.size, stage, reason, at: Date.now() });
          void this.store.addPoison({ path: book.path, mtime: stamp.mtime, size: stamp.size, stage, reason, at: Date.now() });
          if (!skippedBooks.some((s) => s.path === book.path)) skippedBooks.push({ path: book.path, stage, reason });
        } finally {
          inFlight.delete(laneIdx);
        }
        const ms = Math.round(performance.now() - t0);
        if (ms > 3000) console.warn("[Living Stone] 全库检索慢书", book.path, stage, ms + "ms");
        finished.add(i);
        lastProgress = performance.now();
        done = finished.size;
        hits = flattenHits();
        lsAllDiag("search:cand", { id: searchId, i, done, total: cands.length, path: book.path, ms });
        pushHits();
        if (done % 3 === 0 || skippedBooks.length >= 3) await yieldFrame();
      }
    };
    this.searching = true;
    try {
      await Promise.race([
        Promise.all(Array.from({ length: Math.min(this.lanes.length, cands.length) }, (_, k) => worker(k))),
        stalledPromise
      ]);
    } finally {
      this.searching = false;
      for (const lane of this.lanes) lane.onTick = null;
      if (probeTimer) window.clearInterval(probeTimer);
      window.clearInterval(stallTimer);
      try { hooks.onProbe?.([]); } catch { /* ignore */ }
    }
    // 非主动取消时，保证 done 一定走到 total；任何意外提前退出都不留下「N-1/N」
    if (!stalled && !(hooks.cancelled && hooks.cancelled()) && finished.size < cands.length) {
      for (let i = 0; i < cands.length; i++) {
        if (finished.has(i)) continue;
        const b = cands[i];
        const reason = "检索提前收尾";
        if (!skippedBooks.some((s) => s.path === b.path)) skippedBooks.push({ path: b.path, stage: "提前收尾", reason });
        finished.add(i);
      }
      done = finished.size;
    }
    hits = flattenHits();
    if (resume) {
      resume.hits = hits;
      resume.done = done;
      resume.total = cands.length;
      resume.finished = Array.from(finished);
      resume.skippedBooks = skippedBooks;
    }
    const cancelled = !!(hooks.cancelled && hooks.cancelled());
    lsAllDiag("search:end", { id: searchId, done, total: cands.length, stalled, cancelled, hits: hits.length });
    try { hooks.onHits?.(hits, done, cands.length, skippedBooks.length, skippedBooks); }
    catch (e) { lsAllDiag("search:onHitsError", { id: searchId, err: String(e) }); console.warn("[Living Stone] 全库检索结果刷新失败", e); }
    return hits;
  }

  async clearAll() {
    await this.store.clear();
    this.docs.clear();
    this.blocksMemory.clear();
    this.emit({ state: "idle", done: 0, total: 0, docs: 0, bytes: 0, building: false });
  }

  destroy() {
    for (const lane of this.lanes) lane.dropWorker();
  }
}

export function parseTerms(query) {
  const out = [];
  const seen = new Set();
  for (const piece of String(query ?? "").split(/[\s\u3000]+/)) {
    const s = piece.trim();
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= 8) break;
  }
  return out;
}

/** 在精确块里找出所有关键词都出现的段落；匹配用繁简折叠串，展示文本可按设置转简/转繁 */
function findBlocks(blocks, needles, cap, displayConv = null) {
  const out = [];
  const ns = needles.map((n) => lsFoldSearchText(n));
  const maxLen = Math.max(1, ...ns.map((n) => n.length));
  for (let i = 0; i < blocks.length && out.length < cap; i++) {
    const raw = blocks[i];
    const text = typeof raw === "string" ? raw : raw.t;
    const heading = typeof raw === "string" ? "" : raw.h;
    if (!text) continue;
    // 折叠严格 1:1，low 与 text 的下标逐字符对齐，原文片段可直接套用高亮区间
    const low = lsFoldSearchText(text.toLowerCase());
    let at = -1;
    for (const n of ns) {
      const j = low.indexOf(n);
      if (j < 0) { at = -2; break; }
      if (at === -1 || j < at) at = j;
    }
    if (at < 0) continue;
    const radius = 44;
    const start = Math.max(0, at - radius);
    const end = Math.min(text.length, at + maxLen + radius + 20);
    const ellipsis = start > 0 ? "\u2026" : "";
    const rawSnippet = ellipsis + text.slice(start, end) + (end < text.length ? "\u2026" : "");
    // displayConv 为等长替换（OpenCC 仅在长度不变时生效），高亮区间无需偏移
    const snippet = displayConv ? displayConv(rawSnippet) : rawSnippet;
    const shift = ellipsis.length - start;
    const ranges = [];
    for (const n of ns) {
      let k = low.indexOf(n, start);
      while (k >= 0 && k + n.length <= end) {
        ranges.push({ start: k + shift, length: n.length });
        k = low.indexOf(n, k + 1);
      }
    }
    ranges.sort((a, b) => a.start - b.start || b.length - a.length);
    const merged = [];
    let cursor = -1;
    for (const r of ranges) {
      if (r.start < cursor) continue;
      merged.push(r);
      cursor = r.start + r.length;
    }
    out.push({ block: i, snippet, ranges: merged, heading: displayConv && heading ? displayConv(heading) : heading });
  }
  return out;
}

export class LsAllSearchModal extends Modal {
  constructor(app, plugin, index, initialQuery = "") {
    super(app);
    this.plugin = plugin;
    this.index = index;
    this.initialQuery = initialQuery;
    this.query = "";
    this.runToken = 0;
    this.closed = false;
    this.unsub = null;
    this.inputTimer = null;
    this.hits = [];
    this.painter = null;
    this.page = 1;
  }

  lang(zh, en, ru) {
    return t((this.plugin.settings && this.plugin.settings.language) || "zh", zh, en, ru);
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("ls-all-search");
    this.setTitle(this.lang("全库全文检索", "Search all books", "Поиск по всей библиотеке"));
    const head = contentEl.createDiv("ls-all-bar");
    const box = head.createDiv("ls-all-input-wrap");
    const ic = box.createDiv("ls-all-input-ic");
    setIcon(ic, "search");
    this.input = box.createEl("input", {
      cls: "ls-all-input",
      attr: { type: "text", placeholder: this.lang("输入关键词，检索全部书籍正文…", "Search the text of every book…", "Искать во всех книгах…"), spellcheck: "false" }
    });
    this.input.value = this.initialQuery;
    this.input.addEventListener("input", () => {
      window.clearTimeout(this.inputTimer);
      this.inputTimer = window.setTimeout(() => this.run(), 220);
    });
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); window.clearTimeout(this.inputTimer); this.run(); }
    });
    const rebuildBtn = head.createDiv("ls-all-rebuild");
    rebuildBtn.setAttribute("role", "button");
    rebuildBtn.setAttribute("tabindex", "0");
    rebuildBtn.setAttribute("aria-label", this.lang("重建全文索引", "Rebuild search index", "Перестроить индекс"));
    setIcon(rebuildBtn, "refresh-cw");
    const doRebuild = async () => {
      await this.index.rebuild();
      this.run();
    };
    rebuildBtn.addEventListener("click", doRebuild);
    rebuildBtn.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); doRebuild(); } });

    this.statusEl = contentEl.createDiv("ls-all-status");
    this.listEl = contentEl.createDiv("ls-all-list");
    this.unsub = this.index.subscribe(() => this.paintStatus());
    // 打开检索框即开始后台建索引（增量，随时可停）
    void this.index.ensure();
    if (this.initialQuery) this.run();
    window.setTimeout(() => { try { this.input.focus(); } catch { /* ignore */ } }, 60);
  }

  paintStatus() {
    lsPaintAllStatus(this.statusEl, this.index, this.lang);
  }

  async run() {
    const token = ++this.runToken;
    this.painter?.cancel();
    const q = (this.input && this.input.value || "").trim();
    this.query = q;
    this.listEl.empty();
    if (q.length < 2) {
      this.listEl.createDiv("ls-all-empty").setText(this.lang("至少输入 2 个字符", "Enter at least 2 characters", "Введите хотя бы 2 символа"));
      return;
    }
    const wait = this.listEl.createDiv("ls-all-empty");
    wait.setText(this.lang("正在检索全部书籍…", "Searching all books…", "Поиск по всем книгам…"));
    const scopeCount = this.index.scopeBooks().length;
    this.page = 1;
    this.resume = { query: q, scopeKey: "", scopeCount, done: 0, total: 0, cands: null, hits: [], finished: [] };
    this.painter = lsMakePainter((hits, done, total) => this.paintHits(hits, done, total, scopeCount));
    void this.index.ensure();
    await this.index.search(q, {
      resume: this.resume,
      cancelled: () => token !== this.runToken || this.closed,
      onHits: (hits, done, total) => {
        if (token !== this.runToken) return;
        this.hits = hits;
        if (done >= total) {
          // 终态直接绘制，不能只 flush 上一次的 pending（会停在 N-1/N）
          this.painter.cancel();
          this.paintHits(hits, done, total, scopeCount);
        } else this.painter.push(hits, done, total);
      }
    });
    if (token === this.runToken) this.paintHits(this.hits, this.resume?.total || 0, this.resume?.total || 0, scopeCount);
    this.painter?.cancel();
  }

  paintHits(hits, done, total, scopeCount = 0) {
    this.lastPaint = { hits, done, total, scopeCount };
    const conv = this.index.hooks.displayConv;
    const shown = conv && hits.length
      ? hits.map((h) => h.book ? { ...h, book: { ...h.book, displayBasename: conv(h.book.basename || "") } } : h)
      : hits;
    lsPaintAllHits(this.listEl, shown, this.query, (path, block, q) => {
      // 点击结果立即终止剩余检索并暂停后台建索引，断点交给书库，返回后自动续检
      if (this.resume && this.resume.done < this.resume.total) this.plugin._lsAllResume = this.resume;
      this.runToken++;
      this.painter?.cancel();
      this.index.cancel();
      this.close();
      void this.plugin.openBookAt(path, block, undefined, q);
    }, this.lang, done, total, scopeCount, this.page, (p) => {
      this.page = p;
      const s = this.lastPaint;
      if (s) this.paintHits(s.hits, s.done, s.total, s.scopeCount);
    }, false, this.resume?.skippedBooks?.length || 0);
  }

  onClose() {
    this.closed = true;
    this.runToken++;
    this.painter?.cancel();
    window.clearTimeout(this.inputTimer);
    try { this.unsub && this.unsub(); } catch { /* ignore */ }
    this.unsub = null;
    this.contentEl.empty();
  }
}

/** 索引状态行：书库内联全文面板与独立弹窗共用 */
export function lsPaintAllStatus(statusEl, index, lang, scopeLabel = "") {
  if (!statusEl) return;
  const s = index.getStatus();
  const books = index.scopeBooks().length;
  statusEl.empty();
  if (scopeLabel) {
    statusEl.createSpan("ls-all-scope").setText(lang(`范围：${scopeLabel}`, `Scope: ${scopeLabel}`, `Область: ${scopeLabel}`));
  }
  const info = statusEl.createSpan("ls-all-status-txt");
  if (s.building) {
    info.setText(lang(
      `正在建立全文索引 ${s.done} / ${s.total}`,
      `Indexing ${s.done} / ${s.total}`,
      `Индексация ${s.done} / ${s.total}`
    ));
    const pct = s.total ? Math.round(s.done / s.total * 100) : 0;
    statusEl.createEl("progress", { cls: "ls-all-progress", attr: { max: "100", value: String(pct) } });
    const stop = statusEl.createSpan("ls-all-stop");
    stop.setText(lang("暂停", "Pause", "Пауза"));
    stop.setAttribute("role", "button");
    stop.addEventListener("click", () => index.cancel());
  } else if (s.docs >= books && books > 0) {
    const mb = s.bytes >= 1048576 ? (s.bytes / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(s.bytes / 1024)) + " KB";
    info.setText(lang(
      `全库索引已就绪：${s.docs} 本书，约 ${mb}`,
      `All books indexed: ${s.docs} books, ~${mb}`,
      `Индекс всех книг готов: ${s.docs} книг, ~${mb}`
    ));
  } else {
    info.setText(lang(
      `已索引 ${s.docs} / ${books} 本书 · 继续在后台建立，边建边搜`,
      `${s.docs} / ${books} books indexed · building in background, search anytime`,
      `${s.docs} / ${books} книг проиндексировано · поиск работает во время индексации`
    ));
  }
}

/** 结果列表高频推送时合并重绘：每 ~150ms 最多重建一次 DOM，防止搜索期间界面卡顿 */
export function lsMakePainter(fn, gap = 150) {
  let last = 0;
  let timer = null;
  let pending = null;
  const apply = () => {
    if (timer) { window.clearTimeout(timer); timer = null; }
    if (!pending) return;
    const args = pending;
    pending = null;
    last = performance.now();
    fn(...args);
  };
  return {
    push(...args) {
      pending = args;
      const now = performance.now();
      if (now - last >= gap) apply();
      else if (!timer) timer = window.setTimeout(apply, gap - (now - last));
    },
    flush: apply,
    cancel() { if (timer) { window.clearTimeout(timer); timer = null; } pending = null; }
  };
}

/** 命中结果行：按书分组、每页 50 条、关键词高亮、点击由 onPick(path, block, query) 跳转。
 *  paused=true 表示本次检索因点击结果暂停，返回书库后会自动从断点续检。
 *  状态栏/结果区/分页条常驻不重建，配合每页 DOM 缓存，翻页与高频推送都不卡。 */
export function lsPaintAllHits(listEl, hits, query, onPick, lang, done, total, scopeCount = 0, page = 1, onPage = null, paused = false, skipped = 0, probe = null) {
  try {
    return lsPaintAllHitsInner(listEl, hits, query, onPick, lang, done, total, scopeCount, page, onPage, paused, skipped, probe);
  } catch (e) {
    // 绘制异常绝不能冒泡回检索 worker，否则「最后一本」的计数永远无法收尾
    console.warn("[Living Stone] 全库检索结果绘制异常，降级为纯文本", e);
    if (!listEl) return;
    listEl.empty();
    const n = Array.isArray(skipped) ? skipped.length : skipped;
    const last = Array.isArray(skipped) && skipped.length ? skipped[skipped.length - 1] : null;
    listEl.createDiv("ls-all-count").setText(`找到 ${hits.length} 处匹配（已检查 ${done} / ${total}，跳过 ${n} 本${last ? "：" + String(last.path).split("/").pop() + "（" + (last.stage || last.reason) + "）" : ""}）`);
    const slice = hits.slice(Math.max(0, page - 1) * 50, page * 50);
    for (const h of slice) {
      const row = listEl.createDiv("ls-all-hit");
      row.setText(`${(h.book && h.book.basename) || ""}：${h.snippet || ""}`);
      row.addEventListener("click", () => { if (h.book) onPick(h.book.path, h.block, query); });
    }
  }
}

function lsPaintAllHitsInner(listEl, hits, query, onPick, lang, done, total, scopeCount = 0, page = 1, onPage = null, paused = false, skipped = 0, probe = null) {
  if (!listEl) return;
  // 书库内全文面板：「找到 N 处匹配」与分页条都从滚动结果区里拿出来，
  // 固定在「全库索引已就绪」状态行正下方，滚动条只出现在下方的结果列表上；
  // 既不贴底被手机悬浮胶囊遮挡，也不用为分页条空出大块底部空间。
  // 独立检索弹窗没有状态行，仍保持原有的列表内计数 + 列表末尾分页条。
  const host = listEl.parentNode || listEl;
  const statusRow = host.querySelector?.(":scope > .ls-all-statusrow");
  const countParent = statusRow ? host : listEl;
  let st = listEl._lsAllPaint;
  if (!st || st.countEl.parentNode !== countParent || st.resultsEl.parentNode !== listEl || st.pagerEl.parentNode !== host) {
    listEl.empty();
    if (st && st.countEl && st.countEl.parentNode) st.countEl.remove();
    if (st && st.pagerEl && st.pagerEl.parentNode) st.pagerEl.remove();
    st = {
      countEl: countParent.createDiv("ls-all-count"),
      resultsEl: listEl.createDiv("ls-all-results"),
      pagerEl: host.createDiv("ls-all-pager"),
      pageCache: new Map(),
      lastSig: "",
      lastStatus: "",
      lastEmpty: "",
      lastInfo: "",
      cur: 1,
      maxPage: 1,
      onPage: null,
      btns: {}
    };
    if (statusRow) {
      statusRow.insertAdjacentElement("afterend", st.countEl);
      st.countEl.insertAdjacentElement("afterend", st.pagerEl);
    }
    listEl._lsAllPaint = st;
    const goPage = (target) => {
      const max = st.maxPage;
      const p = Math.min(max, Math.max(1, Math.round(Number(target) || 1)));
      if (!st.onPage || p <= 0) return;
      st.onPage(p);
      // 翻页后回到结果列表顶部，从新页第一本书开始看；分页条常驻顶部，可继续翻页
      listEl.scrollTop = 0;
      const scroller = listEl.closest?.(".er-lib-fullpanel, .modal-content");
      if (scroller && scroller !== listEl) scroller.scrollTop = 0;
    };
    st.goPage = goPage;
    const mkBtn = (key, symbol, label, cls = "") => {
      const el = st.pagerEl.createSpan({ cls: `ls-all-pager-btn ${cls}`.trim(), text: symbol });
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", label);
      el.setAttribute("title", label);
      el.addEventListener("click", () => goPage(st.btns[key].target));
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goPage(st.btns[key].target); } });
      st.btns[key] = { el, target: 1 };
    };
    mkBtn("first", "«", lang("首页", "First", "Первая"), "ls-all-pager-edge");
    mkBtn("prev", "‹", lang("上一页", "Prev", "Назад"));
    st.pagerInfo = st.pagerEl.createSpan({ cls: "ls-all-pager-info" });
    st.pagerPrefix = st.pagerInfo.createSpan({ text: lang("第 ", "Page ", "Стр. ") });
    st.pagerInput = st.pagerInfo.createEl("input", {
      cls: "ls-all-pager-input",
      attr: { type: "number", min: "1", step: "1", inputmode: "numeric", spellcheck: "false" }
    });
    st.pagerInput.setAttribute("aria-label", lang("页码，直接输入数字跳转", "Page number, type to jump", "Номер страницы, введите для перехода"));
    st.pagerMax = st.pagerInfo.createSpan({ text: "" });
    st.pagerInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); window.clearTimeout(st.inputTimer); goPage(st.pagerInput.value); }
    });
    st.pagerInput.addEventListener("change", () => { window.clearTimeout(st.inputTimer); goPage(st.pagerInput.value); });
    // 直接改 N 即跳到该页（输入停顿 300ms 后生效，不用再点按钮）
    st.pagerInput.addEventListener("input", () => {
      window.clearTimeout(st.inputTimer);
      st.inputTimer = window.setTimeout(() => {
        const n = Number(st.pagerInput.value);
        if (Number.isInteger(n) && n >= 1 && n <= st.maxPage && n !== st.cur) goPage(n);
      }, 300);
    });
    mkBtn("next", "›", lang("下一页", "Next", "Вперёд"));
    mkBtn("last", "»", lang("末页", "Last", "Последняя"), "ls-all-pager-edge");
  }
  st.onPage = onPage;
  st.onPick = onPick;
  st.query = query;
  const searching = done < total && !paused;
  const skippedArr = Array.isArray(skipped) ? skipped : [];
  const skippedN = Array.isArray(skipped) ? skipped.length : skipped;
  const lastBad = skippedArr.length ? skippedArr[skippedArr.length - 1] : null;
  const skippedTxt = skippedN
    ? lang(
      lastBad ? `，已跳过 ${skippedN} 本：${String(lastBad.path).split("/").pop()}（${lastBad.stage || lastBad.reason}）` : `，已跳过 ${skippedN} 本超时/异常书`,
      lastBad ? `, ${skippedN} timed-out/unreadable books skipped: ${String(lastBad.path).split("/").pop()} (${lastBad.stage || lastBad.reason})` : `, ${skippedN} timed-out/unreadable books skipped`,
      lastBad ? `, пропущено ${skippedN} книг: ${String(lastBad.path).split("/").pop()} (${lastBad.stage || lastBad.reason})` : `, пропущено ${skippedN} книг`
    )
    : "";
  const probeTxt = searching && Array.isArray(probe) && probe.length
    ? "；" + probe.map((p) => lang(
      `正在检查 ${p.basename}（${p.stage} ${p.secs}s）`,
      `checking ${p.basename} (${p.stage} ${p.secs}s)`,
      `проверка ${p.basename} (${p.stage} ${p.secs}s)`
    )).join("、")
    : "";
  let detail = paused
    ? lang(`已暂停：已检查 ${done} / ${total} 本候选${scopeCount ? "，范围内共 " + scopeCount + " 本" : ""}${skippedTxt}，返回书库后自动继续`,
      `Paused: ${done} / ${total} candidates checked${scopeCount ? " of " + scopeCount + " books in scope" : ""}${skippedTxt}, will resume on return`,
      `Пауза: проверено ${done} / ${total} кандидатов${scopeCount ? " из " + scopeCount + " книг" : ""}${skippedTxt}, продолжится при возврате`)
    : searching
      ? lang(`已检查 ${done} / ${total} 本候选${scopeCount ? "，范围内共 " + scopeCount + " 本" : ""}${skippedTxt}，仍在检索…`,
        `Checked ${done} / ${total} candidates${scopeCount ? " of " + scopeCount + " books in scope" : ""}${skippedTxt}, searching…`,
        `Проверено кандидатов ${done} / ${total}${scopeCount ? " из " + scopeCount + " книг" : ""}${skippedTxt}, поиск…`)
      : lang(`范围内 ${scopeCount || total} 本，已精确检查候选 ${total} 本，检索完成${skippedTxt}`,
        `${scopeCount || total} books in scope, ${total} candidates checked, done${skippedTxt}`,
        `${scopeCount || total} книг в области, проверено кандидатов ${total}, готово${skippedTxt}`);
  detail += probeTxt;
  const statusText = hits.length
    ? lang(`找到 ${hits.length} 处匹配（${detail}）`, `${hits.length} matches (${detail})`, `${hits.length} совпадений (${detail})`)
    : "";
  if (statusText !== st.lastStatus) {
    st.countEl.setText(statusText);
    st.countEl.toggleClass("er-hidden", !statusText);
    st.lastStatus = statusText;
  }
  const maxPage = Math.max(1, Math.ceil(hits.length / HITS_PAGE_SIZE));
  const cur = Math.min(Math.max(1, page), maxPage);
  st.maxPage = maxPage;
  st.cur = cur;
  const showPager = hits.length > 0 && maxPage > 1 && !!onPage;
  if (showPager) {
    const suffix = lang(` / ${maxPage} 页`, ` / ${maxPage}`, ` / ${maxPage}`);
    if (suffix !== st.lastInfo) { st.pagerMax.setText(suffix); st.lastInfo = suffix; }
    const setBtn = (key, target, disabled) => {
      const b = st.btns[key];
      b.target = target;
      if (disabled) { b.el.setAttribute("aria-disabled", "true"); b.el.removeAttribute("tabindex"); }
      else { b.el.removeAttribute("aria-disabled"); b.el.setAttribute("tabindex", "0"); }
    };
    setBtn("first", 1, cur <= 1);
    setBtn("prev", cur - 1, cur <= 1);
    setBtn("next", cur + 1, cur >= maxPage);
    setBtn("last", maxPage, cur >= maxPage);
    st.pagerInput.max = String(maxPage);
    if (listEl.ownerDocument?.activeElement !== st.pagerInput && st.pagerInput.value !== String(cur)) st.pagerInput.value = String(cur);
  }
  st.pagerEl.toggleClass("er-hidden", !showPager);
  // 结果区只有在「页码 / 命中条数 / 关键词」变化时才重建；翻回已看过的页直接复用缓存节点
  const sig = hits.length ? `${cur}|${hits.length}|${query}` : `__empty|${done}|${total}|${paused}`;
  if (sig === st.lastSig) return;
  while (st.resultsEl.firstChild) st.resultsEl.removeChild(st.resultsEl.firstChild);
  st.lastSig = sig;
  let nodes = st.pageCache.get(sig);
  if (!nodes) {
    const scratch = listEl.ownerDocument.createElement("div");
    if (!hits.length) {
      const emptyText = paused
        ? lang(`已检查 ${done} / ${total} 本，暂无命中${skippedTxt}，返回书库后自动继续…`, `Checked ${done} / ${total} books, no matches yet${skippedTxt}; will resume on return…`, `Проверено ${done} / ${total}, совпадений пока нет${skippedTxt}; продолжится при возврате…`)
        : searching
          ? lang(`已检查 ${done} / ${total} 本，暂无命中…`, `Checked ${done} / ${total} books, no matches yet…`, `Проверено ${done} / ${total}, совпадений пока нет…`)
          : lang("所选范围内未找到匹配内容", "No matches in the selected scope", "Ничего не найдено в выбранной области");
      scratch.createDiv("ls-all-empty").setText(emptyText);
    } else {
      const slice = hits.slice((cur - 1) * HITS_PAGE_SIZE, cur * HITS_PAGE_SIZE);
      const perBook = new Map();
      for (const h of slice) perBook.set(h.book.path, (perBook.get(h.book.path) || 0) + 1);
      let currentGroup = null;
      let card = null;
      for (const h of slice) {
        const path = h.book.path;
        if (path !== currentGroup) {
          currentGroup = path;
          card = scratch.createDiv("ls-all-bookcard");
          const g = card.createDiv("ls-all-group");
          g.createDiv("ls-all-book").setText(h.book.displayBasename || h.book.basename);
          const folder = String(path).split("/").slice(0, -1).join("/");
          if (folder) g.createDiv("ls-all-folder").setText(folder);
          g.createSpan({ cls: "ls-all-book-n", text: String(perBook.get(path)) });
        }
        const row = card.createDiv("ls-all-hit");
        row.setAttribute("role", "button");
        row.setAttribute("tabindex", "0");
        if (h.heading) row.createDiv("ls-all-heading").setText(h.heading);
        const line = row.createDiv("ls-all-text");
        const snippet = h.snippet;
        let last = 0;
        for (const r of (h.ranges || []).slice().sort((a, b) => a.start - b.start)) {
          if (r.start < last || r.start >= snippet.length) continue;
          if (r.start > last) line.createSpan({ text: snippet.slice(last, r.start) });
          const end = Math.min(snippet.length, r.start + r.length);
          line.createSpan({ cls: "ls-all-mark", text: snippet.slice(r.start, end) });
          last = end;
        }
        if (last < snippet.length) line.createSpan({ text: snippet.slice(last) });
        const go = () => st.onPick(path, h.block, st.query);
        row.addEventListener("click", go);
        row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
      }
    }
    nodes = Array.from(scratch.childNodes);
    st.pageCache.set(sig, nodes);
    while (st.pageCache.size > 12) st.pageCache.delete(st.pageCache.keys().next().value);
  }
  for (const n of nodes) st.resultsEl.appendChild(n);
}

/** 安装入口：命令面板与全库检索实例；入口由调用方挂到书库头部 */
export function lsInstallAllSearch(plugin, hooks) {
  const index = new LsAllSearchIndex(plugin, hooks);
  plugin._lsAllSearchIndex = index;
  plugin.addCommand({
    id: "search-all-books",
    name: "全库全文检索（检索所有书籍的内容）",
    callback: () => new LsAllSearchModal(plugin.app, plugin, index).open()
  });
  return index;
}

export function lsOpenAllSearch(plugin, initialQuery = "") {
  const index = plugin._lsAllSearchIndex;
  if (!index) return;
  new LsAllSearchModal(plugin.app, plugin, index, initialQuery).open();
}
