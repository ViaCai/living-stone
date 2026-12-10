/**
 * 与 Bible Search and Reader 的衔接。
 *
 * 圣经插件通过 MarkdownPostProcessor 把正文里的经文出处变成可点 span。
 * 阅读器有两条路径不经过 Obsidian 原生解析：
 *   ① 大文档的轻量渲染（plain-render）→ 后处理器根本没跑，出处只是普通文字；
 *   ② 渲染缓存回放 → 缓存的是 HTML 字符串，span 的类名/data 回来了，
 *      但 addEventListener 绑的点击回调不会跟着序列化，于是"认出来了却点不动"。
 * 这里在两条路径上主动借用圣经插件实例补一次后处理；插件没装 / 版本对不上时静默跳过。
 *
 * 标记策略：只标记"正在看的"那一段。
 * 插件对该书的上下文（最近书卷/章号）会保留在实例上；每次聚焦时先归零，
 * 再从目标前面一小段开始扫描把上下文喂回来，然后只给视口范围内的块留下 span。
 * 离开视野的块把 span 摊回纯文本，DOM 始终只有一屏左右的标记，
 * 不会像以前那样越积越多、滚动越来越卡。
 */

import type { App } from "obsidian";

const PLUGIN_ID = "bible-search-reader";
const REF_CLASS = "bible-inline-ref";
const BLOCK_SELECTOR = "p, h1, h2, h3, h4, h5, h6, li, blockquote, pre";
/** 视口上下各多留几块，滚动时不会看到"刚要出现还是纯文本" */
const BUFFER = 6;
/** 为目标前方补多少块，用来还原"只写章/节不写书卷"的引用上下文 */
const LEAD = 24;

interface BibleBridge {
  allItems?: unknown[];
  allBookNames?: unknown[];
  loadBibleData?: () => Promise<unknown>;
  buildVerseIndex?: () => void;
  refCtxReset?: (docPath: string | null, lineNo: number | null) => void;
  highlightBibleReferences?: (
    element: HTMLElement,
    docPath: string | null,
    lineNo: number | null
  ) => void;
}

interface RefJob {
  plugin: BibleBridge;
  root: HTMLElement;
  path: string;
  blocks: HTMLElement[];
  marked: Uint8Array;
  lastFrom: number;
  lastTo: number;
}

function bridge(app: App | undefined): BibleBridge | null {
  if (!app) return null;
  const holder = app as App & { plugins?: { plugins?: Record<string, unknown> } };
  const candidate = holder.plugins?.plugins?.[PLUGIN_ID];
  if (!candidate || typeof candidate !== "object") return null;
  const p = candidate as BibleBridge;
  return typeof p.highlightBibleReferences === "function" ? p : null;
}

/** 把 DOM 里的经文引用 span 摊回纯文本（用于缓存副本与离开视野的块） */
export function stripBibleRefs(root: HTMLElement): void {
  const spans = Array.from(root.querySelectorAll<HTMLElement>(`.${REF_CLASS}`));
  for (const span of spans) {
    const parent = span.parentNode;
    if (!parent) continue;
    parent.replaceChild(root.ownerDocument.createTextNode(span.textContent ?? ""), span);
  }
}

/** 取一份没有引用 span 的 HTML 字符串，供渲染缓存保存 */
export function cacheableHtml(root: HTMLElement): string {
  const clone = root.cloneNode(true) as HTMLElement;
  stripBibleRefs(clone);
  return clone.innerHTML;
}

/** 取需要标记的正文块；块里的子块（如 blockquote 里的 p）不重复处理 */
function collectBlocks(root: HTMLElement): HTMLElement[] {
  const all = Array.from(root.querySelectorAll<HTMLElement>(BLOCK_SELECTOR));
  const kept: HTMLElement[] = [];
  const keptSet = new Set<Element>();
  for (const el of all) {
    if (!(el.textContent ?? "").trim()) continue;
    let nested = false;
    for (let a = el.parentElement; a && a !== root; a = a.parentElement) {
      if (keptSet.has(a)) {
        nested = true;
        break;
      }
    }
    if (nested) continue;
    kept.push(el);
    keptSet.add(el);
  }
  return kept;
}

/** 正文所在的滚动容器；阅读器里就是 .lsr-reader */
function scrollerOf(root: HTMLElement): HTMLElement | null {
  const near = root.closest<HTMLElement>(".lsr-reader");
  if (near) return near;
  for (let el = root.parentElement; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight + 1) return el;
  }
  return null;
}

/** 块按文档顺序排列，二分找纵坐标越过 target 的第一块 */
function firstPast(blocks: HTMLElement[], target: number, edge: "top" | "bottom"): number {
  let lo = 0;
  let hi = blocks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const rect = blocks[mid].getBoundingClientRect();
    const y = edge === "bottom" ? rect.bottom : rect.top;
    if (y < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function enclosingBlock(anchor: HTMLElement | null, root: HTMLElement): HTMLElement | null {
  for (let el: HTMLElement | null = anchor; el && el !== root; el = el.parentElement) {
    if (el.matches?.(BLOCK_SELECTOR)) return el;
  }
  return null;
}

/** 新的一次渲染会让上一本书的标记状态作废 */
let activeJob: RefJob | null = null;
let loading: Promise<unknown> | null = null;

function isLive(job: RefJob): boolean {
  return activeJob === job && job.root.isConnected;
}

/** 把某个块上的引用 span 撤掉，正文一个字不动 */
function unmark(job: RefJob, i: number): void {
  if (!job.marked[i]) return;
  stripBibleRefs(job.blocks[i]);
  job.marked[i] = 0;
}

function mark(job: RefJob, i: number, keep: boolean): void {
  const block = job.blocks[i];
  if (!block.isConnected) return;
  const line = Number(block.dataset.lsrLine ?? i);
  try {
    job.plugin.highlightBibleReferences?.(block, job.path, Number.isFinite(line) ? line : i);
  } catch (e) {
    console.warn("[Living Stone] 经文出处标记失败", e);
    return;
  }
  if (keep) job.marked[i] = 1;
  else stripBibleRefs(block);
}

/**
 * 给不经过 MarkdownRenderer 的正文补上可点击的经文出处。
 * 只处理数据加载这一件事；真正标记由 focusBibleRefs 按视口来做。
 */
export function applyBibleRefs(app: App | undefined, root: HTMLElement, path: string): void {
  const p = bridge(app);
  if (!p || !p.allBookNames?.length) return;

  const blocks = collectBlocks(root);
  if (!blocks.length) return;
  const job: RefJob = {
    plugin: p,
    root,
    path,
    blocks,
    marked: new Uint8Array(blocks.length),
    lastFrom: -1,
    lastTo: -1,
  };
  activeJob = job;

  const start = () => {
    if (!isLive(job)) return;
    try {
      p.buildVerseIndex?.();
    } catch (e) {
      console.warn("[Living Stone] 经文索引构建失败", e);
    }
    focusBibleRefs(root);
  };

  if (!p.allItems?.length && typeof p.loadBibleData === "function") {
    if (!loading) loading = p.loadBibleData();
    void loading.then(start).catch((e: unknown) => {
      loading = null;
      console.warn("[Living Stone] 经文数据加载失败", e);
    });
  } else {
    start();
  }
}

/**
 * 目录跳转 / 滚动时调用：撤掉视野外的标记，只标记当前看到的块。
 * anchor 传目录目标元素；不传则按当前滚动位置计算。
 */
export function focusBibleRefs(root: HTMLElement, anchor?: HTMLElement | null): void {
  const job = activeJob;
  if (!job || job.root !== root || !isLive(job)) return;
  const total = job.blocks.length;

  let from = -1;
  let to = -1;
  const target = anchor ? enclosingBlock(anchor, root) : null;
  const idx = target ? job.blocks.indexOf(target) : -1;
  if (idx >= 0) {
    from = Math.max(0, idx - BUFFER);
    to = Math.min(total - 1, idx + BUFFER);
  } else {
    const scroller = scrollerOf(root);
    if (scroller) {
      const box = scroller.getBoundingClientRect();
      from = firstPast(job.blocks, box.top, "bottom");
      to = firstPast(job.blocks, box.bottom, "top") - 1;
      if (to < from) to = from;
      from = Math.max(0, from - BUFFER);
      to = Math.min(total - 1, to + BUFFER);
    } else {
      from = 0;
      to = Math.min(total - 1, BUFFER * 2);
    }
  }
  if (from === job.lastFrom && to === job.lastTo) return;
  job.lastFrom = from;
  job.lastTo = to;

  // 先把离开视野的标记撤掉，DOM 里的 span 数量始终跟着视口走
  for (let i = 0; i < total; i++) {
    if (i < from || i > to) unmark(job, i);
  }

  try {
    // 上下文按行号累积，每次聚焦先归零，再从前方一段扫回来
    job.plugin.refCtxReset?.(job.path, -1);
  } catch (e) {
    console.warn("[Living Stone] 经文上下文重置失败", e);
  }
  const leadFrom = Math.max(0, from - LEAD);
  for (let i = leadFrom; i <= to; i++) {
    if (i < from) mark(job, i, false); // 只用来喂上下文，不留标记
    else if (!job.marked[i]) mark(job, i, true);
  }
}
