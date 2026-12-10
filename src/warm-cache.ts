/**
 * 渲染缓存预热。
 *
 * 打开一本书后，趁空闲把「正在阅读」书架上的下一本提前渲染并存进缓存，
 * 用户连续读书时下一本就是秒开。只在浏览器空闲时跑一本，且随时可取消：
 * 用户切书 / 关插件时立即让手上的渲染结果作废，不干扰前台。
 *
 * 与阅读器走同一条路径：prepare 复用、轻量渲染判定、原生渲染取 innerHTML，
 * 保证预热出来的 HTML 和真正打开时完全一致。
 */

import { App, Component, MarkdownRenderer } from "obsidian";
import { prepare } from "./markdown";
import { getPrepared, putPrepared } from "./prepared-cache";
import { fingerprintOf, type RenderCache } from "./render-cache";
import { canRenderPlain } from "./plain-render";
import { cacheableHtml } from "./bible-refs";
import type { BookMeta } from "./types";

export interface WarmContext {
  app: App;
  cache: RenderCache;
  /** 读原文，和阅读器用同一个入口 */
  read: (book: BookMeta) => Promise<string>;
  /** 当前正在打开的路径，跳过它免得和前台渲染打架 */
  activePath: () => string | null;
}

type IdleHandle = number;

export class CacheWarmer extends Component {
  private queue: BookMeta[] = [];
  private running = false;
  private token = 0;
  private idleId: IdleHandle | null = null;
  private idleCallback: ((cb: () => void, opts?: { timeout: number }) => IdleHandle) | null;
  private cancelIdle: ((id: IdleHandle) => void) | null;

  constructor(private ctx: WarmContext) {
    super();
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => IdleHandle;
      cancelIdleCallback?: (id: IdleHandle) => void;
    };
    this.idleCallback = w.requestIdleCallback?.bind(w) ?? null;
    this.cancelIdle = w.cancelIdleCallback?.bind(w) ?? null;
  }

  /** 排一批书等候预热；已在队列或已缓存的不重复排 */
  enqueue(books: BookMeta[], limit = 3): void {
    this.queue = books
      .filter((b) => !!b?.path && !b.path.endsWith("/"))
      .slice(0, limit)
      .map((b) => b);
    if (!this.queue.length) return;
    this.schedule();
  }

  /** 用户开始读别的书：取消当前与排队中的预热 */
  cancel(): void {
    this.token++;
    this.queue = [];
    this.running = false;
    if (this.idleId !== null) {
      this.cancelIdle?.(this.idleId);
      this.idleId = null;
    }
  }

  private schedule(): void {
    if (this.running || !this.queue.length) return;
    this.running = true;
    const run = () => {
      this.idleId = null;
      void this.drain();
    };
    this.idleId = this.idleCallback
      ? this.idleCallback(run, { timeout: 1500 })
      : window.setTimeout(run, 600);
  }

  private async drain(): Promise<void> {
    const myToken = this.token;
    while (this.queue.length && myToken === this.token) {
      const book = this.queue.shift()!;
      if (book.path === this.ctx.activePath()) continue;
      try {
        await this.warmOne(book, myToken);
      } catch {
        /* 单本预热失败不影响其余 */
      }
      if (myToken !== this.token) break;
      // 让出主线程，一次只预热一本
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }
    this.running = false;
    if (this.queue.length && myToken === this.token) this.schedule();
  }

  private async warmOne(book: BookMeta, myToken: number): Promise<void> {
    const { cache, read, app } = this.ctx;
    let raw: string;
    try {
      raw = await read(book);
    } catch {
      return;
    }
    if (myToken !== this.token || book.path === this.ctx.activePath()) return;

    const fp = fingerprintOf(book.mtime, book.size, raw);
    // 已经缓存过就跳过，别重复渲染
    if (await cache.get(book.path, fp)) return;
    if (myToken !== this.token) return;

    const cached =
      getPrepared(book.path, book.mtime, book.size, raw) ??
      prepare(raw, {
        exists: (target) => !!app.metadataCache.getFirstLinkpathDest(target, book.path),
      });
    if (!getPrepared(book.path, book.mtime, book.size, raw)) {
      putPrepared(book.path, book.mtime, book.size, raw, cached);
    }
    if (myToken !== this.token) return;

    // 离屏容器：必须挂进 body 才能让内嵌内容正常渲染，但不参与布局
    const sink = activeDocument.createElement("div");
    sink.className = "lsr-render-sink";
    activeDocument.body.appendChild(sink);
    try {
      if (cached.text.length >= 100_000 && canRenderPlain(cached.text)) {
        // 轻量书本来就秒开，不值得预热，直接跳过
        return;
      }
      await MarkdownRenderer.render(app, cached.text, sink, book.path, this);
      if (myToken !== this.token) return;
      await cache.put(book.path, fp, cacheableHtml(sink), cached.text.length);
    } finally {
      sink.remove();
    }
  }
}
