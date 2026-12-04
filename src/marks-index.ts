/**
 * 全库标记（高亮 / 加粗 / 删除线 / 下划线）索引。
 *
 * 为什么要单独扫一遍：检索用的是布隆签名，只够判断「这篇有没有这些字」，
 * 看不出哪里加了标记。侧栏的「标记」页要列出几千篇里的每一处，
 * 只能把正文读一遍、按行内标记扫出来。
 *
 * 所以这里做成「按需开始 + 边扫边出结果 + 记在内存里」：
 * 不进启动流程，用户第一次点开「标记」页才开扫；扫完一次之后切页、重绘都不再读盘。
 */

import type { BookMeta } from "./types";
import { FormatKind, FormatSpan, NOTE_KINDS_DEFAULT, scanFormats } from "./annotate";
import type { MarksCacheEntry, MarksCacheStore } from "./marks-cache";

/** 一篇书的标记 */
export interface BookMarks {
  path: string;
  title: string;
  spans: FormatSpan[];
}

export interface MarksStatus {
  /** 已扫过的篇数 / 总篇数 */
  scanned: number;
  total: number;
  /** 一轮扫完了没有 */
  done: boolean;
  /** 扫出来的标记总处数 */
  marks: number;
  /** 这一轮有多少篇是直接吃缓存、没真的读盘 */
  reused: number;
}

/** 同时读几篇：NAS 上读盘主要是等延迟，多开几条够快也不至于把带宽打满 */
const CONCURRENCY = 12;
/** 扫的过程中每隔多少篇推一次进度（重画整个列表很贵，不能每篇都推） */
const EMIT_STEP = 16;
/** 缓存落盘的防抖：连着改几篇只写一次 */
const SAVE_DELAY = 1500;

/** 扫一篇就能得到的全部格式（缓存只存其中一部分时，靠它判断缺了什么） */
const ALL_KINDS: FormatKind[] = ["bold", "strike", "highlight", "underline"];

/** a 是否覆盖 b 里所有的格式 */
function covers(a: ReadonlySet<FormatKind>, b: ReadonlySet<FormatKind>): boolean {
  for (const k of b) if (!a.has(k)) return false;
  return true;
}

export class MarksIndex {
  private byPath = new Map<string, BookMarks>();
  private listeners = new Set<() => void>();
  private scanned = 0;
  private total = 0;
  private running = false;
  private reused = 0;
  /** 每开一轮 +1：旧的一轮读到结果发现号变了就自己停手 */
  private stamp = 0;
  /** 落盘缓存（未接时就是纯内存，行为和以前一样） */
  private cacheMap: Record<string, MarksCacheEntry> = {};
  /** 这份缓存可信地覆盖了哪几种格式（勾上「加粗」时靠它判断要不要重扫） */
  private cacheKinds: ReadonlySet<FormatKind> | null = null;
  private saveTimer = 0;
  private saving = false;

  /**
   * @param kinds 当前要列出来的格式（设置里可开关加粗 / 删除线）。
   *   扫描照样把四种全扫出来存着，这里只决定「看起来有多少」——
   *   改设置时不用重扫几千篇，重画一次列表就够。
   * @param cache 上次扫出来的结果（按 mtime / size 认领），可选
   */
  constructor(
    private books: () => BookMeta[],
    private read: (b: BookMeta) => Promise<string>,
    private kinds: () => ReadonlySet<FormatKind> = () => new Set(NOTE_KINDS_DEFAULT),
    private cache: MarksCacheStore | null = null
  ) {}

  /** 这篇里属于当前显示范围的那些标记 */
  private visible(spans: FormatSpan[]): FormatSpan[] {
    const kinds = this.kinds();
    return spans.filter((s) => kinds.has(s.kind));
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    for (const fn of Array.from(this.listeners)) fn();
  }

  /** 扫过没有（哪怕是上一轮扫的） */
  get started(): boolean {
    return this.stamp > 0;
  }

  status(): MarksStatus {
    // 只数当前显示范围内的：改设置时数字跟着变，不用重扫
    const kinds = this.kinds();
    let marks = 0;
    for (const b of this.byPath.values()) {
      for (const s of b.spans) if (kinds.has(s.kind)) marks++;
    }
    return {
      scanned: this.scanned,
      total: this.total,
      done: !this.running && this.total > 0,
      marks,
      reused: this.reused,
    };
  }

  /** 按书库顺序列出有标记的书（没有标记的不占地方） */
  entries(): BookMarks[] {
    const out: BookMarks[] = [];
    for (const b of this.books()) {
      const hit = this.byPath.get(b.path);
      if (!hit) continue;
      const spans = this.visible(hit.spans);
      if (spans.length) out.push({ path: hit.path, title: hit.title, spans });
    }
    return out;
  }

  /** 从头扫一遍（第一次打开标记页、或用户点「重新扫描」） */
  start() {
    this.running = true;
    this.byPath.clear();
    this.scanned = 0;
    this.reused = 0;
    this.total = this.books().length;
    const stamp = ++this.stamp;
    this.emit();
    void this.run(stamp);
  }

  private async run(stamp: number) {
    const books = this.books();
    this.total = books.length;
    // 先拿上次扫出来的结果：mtime 与 size 都没变就直接认领，不再读盘
    const loaded = this.cache ? await this.cache.load() : { entries: {}, kinds: null };
    if (stamp !== this.stamp) return;
    const cur = this.kinds();
    let cached = loaded.entries;
    let known = loaded.kinds;
    if (!known || !covers(known, cur)) {
      // 缓存里没存过当前要显示的格式（用户在设置里刚勾上「加粗」）：那一层是空白，
      // 不能当成「一处都没有」，整份作废重扫一轮
      cached = {};
      known = null;
    }
    this.cacheKinds = known;
    // 边扫边有单篇重扫时（rescanPath / set）也要落到缓存里，所以先铺一层底
    this.cacheMap = { ...cached };
    const next: Record<string, MarksCacheEntry> = {};

    let cursor = 0;
    const worker = async () => {
      while (true) {
        if (stamp !== this.stamp) return;
        const i = cursor++;
        if (i >= books.length) return;
        const book = books[i];
        const hit = cached[book.path];
        if (hit && hit.mtime === book.mtime && hit.size === book.size) {
          // 命中缓存：连 scanFormats 都省了，几千篇也就是排一遍队
          next[book.path] = hit;
          if (hit.spans.length) {
            this.byPath.set(book.path, { path: book.path, title: book.title, spans: hit.spans });
          }
          this.reused++;
        } else {
          try {
            const raw = await this.read(book);
            if (stamp !== this.stamp) return;
            const spans = scanFormats(raw);
            next[book.path] = { mtime: book.mtime, size: book.size, spans };
            if (spans.length) {
              this.byPath.set(book.path, { path: book.path, title: book.title, spans });
            }
          } catch (e) {
            // 单篇读失败（文件被锁 / 已删除）不该中断整轮，也不写进缓存
            console.warn("[Living Stone] 标记扫描跳过", book.path, e);
          }
        }
        this.scanned++;
        if (this.scanned % EMIT_STEP === 0) {
          this.emit();
          await new Promise((r) => window.setTimeout(r, 0));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, books.length || 1) }, worker));
    if (stamp !== this.stamp) return;
    this.running = false;
    // 这一轮每篇都现读过 → 内存里连加粗都在，改设置不用重扫；
    // 全靠吃缓存时内存里只有缓存存过的那几种，cacheKinds 照实记着
    if (this.scanned - this.reused >= books.length) this.cacheKinds = new Set(ALL_KINDS);
    Object.assign(this.cacheMap, next);
    // 删掉 / 改名 / 移出书库的篇不要一直留在缓存里（否则缓存只会变胖）
    const alive = new Set(books.map((b) => b.path));
    for (const key of Object.keys(this.cacheMap)) if (!alive.has(key)) delete this.cacheMap[key];
    this.scheduleSave();
    this.emit();
  }

  /** 删除标记之后直接改内存里的那一篇，省一次读盘 */
  set(path: string, spans: FormatSpan[]) {
    const book = this.books().find((b) => b.path === path);
    if (!spans.length) this.byPath.delete(path);
    else this.byPath.set(path, { path, title: book?.title ?? path, spans });
    if (book) this.cacheMap[path] = { mtime: book.mtime, size: book.size, spans };
    else delete this.cacheMap[path];
    this.scheduleSave();
    this.emit();
  }

  /** 某篇的正文变了（划词改格式、外部编辑）：重读它自己，别等一整轮 */
  async rescanPath(path: string) {
    const book = this.books().find((b) => b.path === path);
    if (!book) {
      this.byPath.delete(path);
      delete this.cacheMap[path];
      this.scheduleSave();
      this.emit();
      return;
    }
    try {
      const raw = await this.read(book);
      this.set(path, scanFormats(raw));
    } catch {
      this.byPath.delete(path);
      this.scheduleSave();
      this.emit();
    }
  }

  /**
   * 设置里改了「标记也认加粗 / 删除线」。
   * 关掉某几种：缓存里多的那些不碍事，重画一版就行；
   * 新开了一种：磁盘上根本没存过这一层，得重扫一轮（后台进行，不挡界面）。
   * @returns 是否动了重扫
   */
  kindsChanged(): boolean {
    if (!this.started) return false;
    const cur = this.kinds();
    if (this.cacheKinds && covers(this.cacheKinds, cur)) {
      this.emit();
      return false;
    }
    this.start();
    return true;
  }

  /** 落盘时按「当前显示范围 ∩ 内存里可信范围」过滤：既不写用不上的格式，也不谎报存过 */
  private saveKinds(): ReadonlySet<FormatKind> {
    const cur = this.kinds();
    if (!this.cacheKinds) return cur;
    const out = new Set<FormatKind>();
    for (const k of cur) if (this.cacheKinds.has(k)) out.add(k);
    return out;
  }

  /** 缓存落盘：合并成一次写，别每个改动都写 200KB */
  private scheduleSave() {
    if (!this.cache) return;
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = 0;
      void this.flushCache();
    }, SAVE_DELAY);
  }

  /** 立刻写一次（卸载 / 测试用；平时走上面的防抖） */
  async flush() {
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = 0;
    }
    await this.flushCache();
  }

  private async flushCache() {
    if (!this.cache || this.saving) return;
    this.saving = true;
    try {
      await this.cache.save(this.cacheMap, this.saveKinds());
    } finally {
      this.saving = false;
    }
  }

  /** 插件卸载：让在跑的那一轮自己停手，别再读盘；缓存能写就写一次 */
  destroy() {
    this.stamp++;
    this.running = false;
    this.listeners.clear();
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = 0;
      void this.flushCache();
    }
  }
}
