import { App, TFile } from "obsidian";
import { BookMeta, IndexRecord, TreeNode } from "./types";

const INDEX_VERSION = 3;

const CN_DIGIT: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};
const CN_UNIT: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };
const CN_WEEKDAY: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };

/** 「一百零八」→108、「十二」→12；不认识的字返回 null，交给原样比较 */
function chineseNumber(raw: string): number | null {
  let total = 0;
  let section = 0;
  let digit = 0;
  let seen = false;
  for (const ch of raw) {
    if (ch in CN_DIGIT) {
      digit = CN_DIGIT[ch];
      seen = true;
    } else if (ch in CN_UNIT) {
      section += (digit || 1) * CN_UNIT[ch];
      digit = 0;
      seen = true;
    } else if (ch === "万") {
      total += (section + digit) * 10000;
      section = 0;
      digit = 0;
      seen = true;
    } else {
      return null;
    }
  }
  return seen ? total + section + digit : null;
}

/**
 * 只把明确的中文序数/星期写法换成等价数字：第X篇、第X章、周X、星期X。
 * 「一二三」这种普通词不动，避免把书名里的字硬当成数字。
 */
function normalizeCnOrder(input: string): string {
  return input
    .replace(/第([零〇一二两三四五六七八九十百千万]+)/g, (match, raw: string) => {
      const n = chineseNumber(raw);
      return n === null ? match : `第${n}`;
    })
    .replace(/星期([一二三四五六日天])/g, (_m, d: string) => `周${CN_WEEKDAY[d]}`)
    .replace(/周([一二三四五六日天])/g, (_m, d: string) => `周${CN_WEEKDAY[d]}`);
}

/** 自然排序：让「第1册」排在「第10册」前面，「2001」排在「2002」前面；中文序数与星期同样按数值排 */
export function naturalCompare(a: string, b: string): number {
  a = normalizeCnOrder(a);
  b = normalizeCnOrder(b);
  const ax = a.match(/(\d+|\D+)/g) ?? [];
  const bx = b.match(/(\d+|\D+)/g) ?? [];
  const n = Math.min(ax.length, bx.length);
  for (let i = 0; i < n; i++) {
    const x = ax[i];
    const y = bx[i];
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) {
      const d = parseInt(x, 10) - parseInt(y, 10);
      if (d !== 0) return d;
      if (x.length !== y.length) return x.length - y.length;
    } else {
      const d = x.localeCompare(y, "zh-Hans-CN");
      if (d !== 0) return d;
    }
  }
  return ax.length - bx.length;
}

export function normalizeRoot(root: string): string {
  return root.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

/** 把单个字符串或字符串数组统一成规范化、去重、去空的根目录列表 */
export function normalizeRoots(input: string | string[] | undefined | null): string[] {
  const raw = Array.isArray(input) ? input : typeof input === "string" ? [input] : [];
  const out: string[] = [];
  for (const r of raw) {
    if (typeof r !== "string") continue;
    const n = normalizeRoot(r);
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

/** 根目录列表的稳定指纹，用于判断缓存是否同一套根目录建出来的（顺序无关） */
export function rootsKey(input: string | string[] | undefined | null): string {
  return normalizeRoots(input).slice().sort().join("\u0000");
}

/** 书库显示名：优先用设置里起的名字，没起就用根目录末段兜底 */
export function rootDisplayName(root: string, name?: string): string {
  const custom = (name ?? "").trim();
  if (custom) return custom;
  const segs = normalizeRoot(root).split("/").filter(Boolean);
  return segs.length ? segs[segs.length - 1] : "书库";
}

/**
 * 规范化忽略清单：去空白/首尾斜杠、去重，
 * 并把「已经被父目录覆盖的子目录」丢掉 —— 父目录被忽略时子目录本来就不存在了，
 * 留着只会让清单变长、还容易让人误以为要逐个关掉。
 */
export function normalizeIgnore(list: string[] | undefined): string[] {
  const cleaned: string[] = [];
  for (const raw of list ?? []) {
    if (typeof raw !== "string") continue;
    const rel = normalizeRoot(raw.trim());
    if (!rel) continue;
    if (!cleaned.includes(rel)) cleaned.push(rel);
  }
  // 短的先处理：父目录在列表里时，后面的子目录全部丢掉
  cleaned.sort((a, b) => a.length - b.length || a.localeCompare(b));
  const out: string[] = [];
  for (const rel of cleaned) {
    if (out.some((p) => rel === p || rel.startsWith(p + "/"))) continue;
    out.push(rel);
  }
  return out.sort((a, b) => naturalCompare(a, b));
}

/** 忽略清单的稳定指纹，用于判断缓存是不是同一套规则建出来的 */
export function ignoreKey(list: string[] | undefined): string {
  return normalizeIgnore(list).join("\u0000");
}

/** 规范化「单独忽略的书」：用 vault 相对路径，去空格、去首尾斜杠、去重 */
export function normalizeIgnoreBooks(list: string[] | undefined): string[] {
  const out: string[] = [];
  for (const raw of list ?? []) {
    if (typeof raw !== "string") continue;
    const path = normalizeRoot(raw.trim());
    if (path && !out.includes(path)) out.push(path);
  }
  return out.sort((a, b) => naturalCompare(a, b));
}

/** 单书忽略清单的稳定指纹（顺序无关） */
export function ignoreBooksKey(list: string[] | undefined): string {
  return normalizeIgnoreBooks(list).slice().sort().join("\u0000");
}

export class Library {
  private app: App;
  /** 书库根目录（可多个）。rel 一律相对它命中的那个根目录计算。 */
  roots: string[] = [];
  /** 兼容旧调用方：单根时等价于 roots[0]，多根时取第一个 */
  get root(): string {
    return this.roots[0] ?? "";
  }
  books: BookMeta[] = [];
  byPath = new Map<string, BookMeta>();
  cats: string[] = [];
  /** 被忽略的目录（相对书库根）；其下文档不进索引，也就不出现在书库与检索里 */
  ignore: string[] = [];
  /** 单独忽略的书（vault 相对路径）；与目录清单独立，便于只拿掉一本书 */
  ignoreBooks: string[] = [];
  /** 本次扫描失败/为空时置为 true，界面给出提示 */
  empty = true;

  constructor(app: App) {
    this.app = app;
  }

  /** 设置忽略清单；只影响后续 build / loadFrom，树在下次取的时候重建 */
  setIgnore(list: string[] | undefined) {
    const next = normalizeIgnore(list);
    if (next.join("\u0000") === this.ignore.join("\u0000")) return;
    this.ignore = next;
    this.tree = null;
    this.emptyDirsCache = null;
  }

  /** rel（相对书库根，文件或目录）是否落在被忽略的目录里 */
  isIgnored(rel: string): boolean {
    if (!this.ignore.length) return false;
    const r = rel.replace(/\\/g, "/");
    for (const dir of this.ignore) {
      if (r === dir || r.startsWith(dir + "/")) return true;
    }
    return false;
  }

  /** 设置单独忽略的书；和目录清单一样，只影响后续索引与树 */
  setIgnoreBooks(list: string[] | undefined) {
    const next = normalizeIgnoreBooks(list);
    if (next.join("\u0000") === this.ignoreBooks.join("\u0000")) return;
    this.ignoreBooks = next;
    this.tree = null;
    this.emptyDirsCache = null;
  }

  /** 某一本（或某个 vault 路径）是否被单独忽略 */
  isBookPathIgnored(path: string): boolean {
    if (!this.ignoreBooks.length) return false;
    const p = normalizeRoot(path);
    return this.ignoreBooks.includes(p);
  }

  isBookIgnored(book: BookMeta): boolean {
    return this.isBookPathIgnored(book.path);
  }

  /**
   * 用 vault 现成的文件列表建索引，不读正文，成本极低。
   * 支持传单个根目录（旧接口）或多个；一个文件若同时落在多个根下
   * （例如根之间有嵌套），按最长、最具体的那个根计算 rel，且不重复收录。
   */
  build(rootRaw: string | string[]): BookMeta[] {
    const roots = normalizeRoots(rootRaw);
    this.roots = roots;
    const prefixes = roots.map((r) => (r ? r + "/" : ""));

    const seen = new Set<string>();
    const books: BookMeta[] = [];
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "md" || seen.has(f.path)) continue;
      // 嵌套根时选最长前缀，rel 更短、分类更准确
      let prefix = "";
      let matched = false;
      for (const p of prefixes) {
        if (f.path.startsWith(p) && p.length > prefix.length) {
          prefix = p;
          matched = true;
        }
      }
      if (!matched) continue;
      seen.add(f.path);

      const rel = f.path.slice(prefix.length);
      if (this.isIgnored(rel) || this.isBookPathIgnored(f.path)) continue;
      const parts = rel.split("/");
      const filename = parts[parts.length - 1].replace(/\.md$/i, "");
      const groups = parts.slice(1, parts.length - 1);
      books.push({
        path: f.path,
        rel,
        cat: parts.length > 1 ? parts[0] : "",
        group: groups.join(" / "),
        title: filename,
        size: f.stat?.size ?? 0,
        mtime: f.stat?.mtime ?? 0,
      });
    }

    books.sort((a, b) => naturalCompare(a.cat, b.cat) || naturalCompare(a.rel, b.rel));
    this.setBooks(books);
    return this.books;
  }

  /** 直接装载缓存索引；必须同时把 roots 复原，否则下次保存会把根目录写成空导致缓存永久失效 */
  loadFrom(record: IndexRecord, rootRaw: string | string[]) {
    const roots = normalizeRoots(rootRaw);
    // 老缓存只存了单个 root，用当前根目录列表兜底（调用方传的就是当前设置）
    this.roots = roots.length ? roots : normalizeRoots(record.roots ?? record.root);
    // 缓存可能是旧忽略清单建出来的，读进来时按当前清单再筛一遍
    this.setBooks(
      (record.books ?? []).filter((b) => !this.isIgnored(b.rel) && !this.isBookIgnored(b))
    );
  }

  setBooks(books: BookMeta[]) {
    const list =
      this.ignore.length || this.ignoreBooks.length
        ? books.filter((b) => !this.isIgnored(b.rel) && !this.isBookIgnored(b))
        : books;
    this.books = list;
    this.byPath = new Map(list.map((b) => [b.path, b]));
    const cats: string[] = [];
    const seen = new Set<string>();
    for (const b of list) {
      const c = b.cat || "（未分类）";
      if (!seen.has(c)) {
        seen.add(c);
        cats.push(c);
      }
    }
    cats.sort(naturalCompare);
    this.cats = cats;
    this.empty = list.length === 0;
    this.tree = null;
    this.emptyDirsCache = null;
  }

  private tree: TreeNode | null = null;
  /** 每个根目录下的空目录（递归没有任何 Markdown），按根索引缓存 */
  private emptyDirsCache: string[][] | null = null;

  /** 一本书属于第几个根目录（按当前 roots；嵌套根取最具体的），-1 表示不属于任何根 */
  rootIndexOf(book: BookMeta): number {
    let best = -1;
    let bestLen = -1;
    for (let i = 0; i < this.roots.length; i++) {
      const r = this.roots[i];
      const prefix = r ? r + "/" : "";
      if (book.path.startsWith(prefix) && prefix.length > bestLen) {
        best = i;
        bestLen = prefix.length;
      }
    }
    return best;
  }

  /**
   * 每个根目录下「递归没有任何 Markdown」的真实文件夹（相对该根），按根索引。
   * 这些目录本来会被书目树漏掉；用户希望书库也能看到完整目录结构。
   * vault 还没扫完（getAllLoadedFiles 不可用/为空）时返回空，不臆造目录。
   */
  private computeEmptyDirs(): string[][] {
    const byRoot: string[][] = this.roots.map(() => []);
    const vault = this.app.vault as unknown as {
      getFiles?: () => TFile[];
      getAllLoadedFiles?: () => { path?: string; children?: unknown }[];
    };
    if (typeof vault.getAllLoadedFiles !== "function") return byRoot;

    const prefixes = this.roots.map((r) => (r ? r + "/" : ""));
    const withMd = this.roots.map(() => new Set<string>());

    // 1) 递归有 Markdown 的目录：从每个文件的每一级祖先往上标
    for (const f of vault.getFiles?.() ?? []) {
      if (f.extension !== "md") continue;
      let idx = -1;
      let len = -1;
      for (let i = 0; i < this.roots.length; i++) {
        if (f.path.startsWith(prefixes[i]) && prefixes[i].length > len) {
          idx = i;
          len = prefixes[i].length;
        }
      }
      if (idx < 0) continue;
      const parts = f.path.slice(prefixes[idx].length).split("/");
      parts.pop();
      let cur = "";
      for (const seg of parts) {
        cur = cur ? cur + "/" + seg : seg;
        withMd[idx].add(cur);
      }
    }

    // 2) 枚举真实文件夹：不在 withMd 里的就是空目录（被忽略的子树不显示）
    const seen = new Set<string>();
    for (const f of vault.getAllLoadedFiles()) {
      if (!f || typeof f.path !== "string" || f.children === undefined) continue;
      let idx = -1;
      let len = -1;
      for (let i = 0; i < this.roots.length; i++) {
        const r = this.roots[i];
        const hit = r ? f.path === r || f.path.startsWith(r + "/") : true;
        if (hit && r.length > len) {
          idx = i;
          len = r.length;
        }
      }
      if (idx < 0) continue;
      const rel = this.roots[idx] ? f.path.slice(this.roots[idx].length + 1) : f.path;
      if (!rel) continue; // 根本身
      const key = idx + "\u0000" + rel;
      if (seen.has(key)) continue;
      seen.add(key);
      if (withMd[idx].has(rel) || this.isIgnored(rel)) continue;
      byRoot[idx].push(rel);
    }
    for (const list of byRoot) list.sort(naturalCompare);
    return byRoot;
  }

  /** 某个根目录下的空文件夹（相对该根） */
  emptyDirsOf(rootIndex: number): string[] {
    if (!this.emptyDirsCache) this.emptyDirsCache = this.computeEmptyDirs();
    return this.emptyDirsCache[rootIndex] ?? [];
  }

  /** 所有根目录下的空文件夹（rel 合并去重），给全库总览树用 */
  emptyDirs(): string[] {
    if (!this.emptyDirsCache) this.emptyDirsCache = this.computeEmptyDirs();
    const out: string[] = [];
    for (const list of this.emptyDirsCache) {
      for (const rel of list) if (!out.includes(rel)) out.push(rel);
    }
    return out.sort(naturalCompare);
  }

  /**
   * 按目录层级建树。库里的目录最深三层
   * （如「01 圣经/和合本圣经/和合本圣经新约/xx.md」），每一层都作为独立子分类。
   */
  buildTree(): TreeNode {
    if (this.tree) return this.tree;
    this.tree = this.buildTreeOf(this.books, this.emptyDirs());
    return this.tree;
  }

  /**
   * 只拿指定的书建树（书库侧栏按根目录分组时用），不写缓存。
   * extraDirs 是没有书的真实文件夹，也按层级补进树里（count 保持 0）。
   */
  buildTreeOf(books: BookMeta[], extraDirs: string[] = []): TreeNode {
    const root: TreeNode = { name: "", rel: "", children: [], books: [], count: 0 };
    const dirs = new Map<string, TreeNode>();
    dirs.set("", root);

    for (const b of books) {
      const parts = b.rel.split("/");
      parts.pop(); // 去掉文件名，剩下目录段
      let cur = root;
      let rel = "";
      for (const seg of parts) {
        rel = rel ? rel + "/" + seg : seg;
        let node = dirs.get(rel);
        if (!node) {
          node = { name: seg, rel, children: [], books: [], count: 0 };
          dirs.set(rel, node);
          cur.children.push(node);
        }
        cur = node;
      }
      cur.books.push(b);
    }

    // 空文件夹：逐级补齐父节点，叶子节点没有书也没有子节点
    for (const raw of extraDirs) {
      const parts = raw.split("/").filter(Boolean);
      if (!parts.length || this.isIgnored(raw)) continue;
      let cur = root;
      let rel = "";
      for (const seg of parts) {
        rel = rel ? rel + "/" + seg : seg;
        let node = dirs.get(rel);
        if (!node) {
          node = { name: seg, rel, children: [], books: [], count: 0 };
          dirs.set(rel, node);
          cur.children.push(node);
        }
        cur = node;
      }
    }

    const finish = (n: TreeNode): number => {
      n.children.sort((a, b) => naturalCompare(a.name, b.name));
      n.books.sort((a, b) => naturalCompare(a.title, b.title));
      let total = n.books.length;
      for (const c of n.children) total += finish(c);
      n.count = total;
      return total;
    };
    finish(root);
    return root;
  }

  /** 搜索范围下拉：全部 + 每个目录节点（含子分类），按层级缩进显示在界面上 */
  scopeNodes(): TreeNode[] {
    const out: TreeNode[] = [];
    const walk = (n: TreeNode) => {
      for (const c of n.children) {
        // 空文件夹只用于展示目录结构，不作为检索范围
        if (c.count === 0) continue;
        out.push(c);
        walk(c);
      }
    };
    walk(this.buildTree());
    return out;
  }

  /** 取某个范围下的全部书目；scope 为空串表示全库 */
  booksInScope(scope: string): BookMeta[] {
    if (!scope) return this.books;
    const prefix = scope + "/";
    return this.books.filter((b) => b.rel.startsWith(prefix));
  }

  /**
   * 库内**真实存在**的所有目录（含当前被忽略的），并给出各目录下 md 篇数。
   * 设置页选「要忽略哪个文件夹」用它 —— 被忽略的目录已经从树里消失了，
   * 只看 scopeNodes() 的话就没法再核对它到底藏了多少篇。
   */
  dirsOf(): { rel: string; count: number }[] {
    const prefixes = this.roots.map((r) => (r ? r + "/" : ""));
    const map = new Map<string, number>();
    const seenFiles = new Set<string>();
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "md" || seenFiles.has(f.path)) continue;
      const prefix = prefixes.find((p) => f.path.startsWith(p));
      if (prefix === undefined) continue;
      seenFiles.add(f.path);
      const parts = f.path.slice(prefix.length).split("/");
      parts.pop();
      let cur = "";
      for (const seg of parts) {
        cur = cur ? cur + "/" + seg : seg;
        map.set(cur, (map.get(cur) ?? 0) + 1);
      }
    }
    const out = Array.from(map.entries()).map(([rel, count]) => ({ rel, count }));
    // 空文件夹也列出来：设置页的忽略清单才能显示「0 篇」，而不是误报「目录不存在」
    for (const rel of this.emptyDirs()) {
      if (!map.has(rel)) out.push({ rel, count: 0 });
    }
    return out.sort((a, b) => naturalCompare(a.rel, b.rel));
  }

  /**
   * 库内真实存在的所有 Markdown（包括被单独忽略、被目录忽略的书）。
   * 设置页用它挑「要忽略哪一本」—— 已经从索引里拿掉的书，不能反过来选不到了。
   */
  allBooks(): BookMeta[] {
    const prefixes = this.roots.map((r) => (r ? r + "/" : ""));
    const seen = new Set<string>();
    const out: BookMeta[] = [];
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "md" || seen.has(f.path)) continue;
      // 嵌套根取最长前缀，和 build() 的 rel 算法保持一致
      let prefix = "";
      let matched = false;
      for (const p of prefixes) {
        if (f.path.startsWith(p) && p.length > prefix.length) {
          prefix = p;
          matched = true;
        }
      }
      if (!matched) continue;
      seen.add(f.path);
      const rel = f.path.slice(prefix.length);
      const parts = rel.split("/");
      const filename = parts.pop()!.replace(/\.md$/i, "");
      out.push({
        path: f.path,
        rel,
        cat: parts.length ? parts[0] : "",
        group: parts.slice(1).join(" / "),
        title: filename,
        size: f.stat?.size ?? 0,
        mtime: f.stat?.mtime ?? 0,
      });
    }
    out.sort((a, b) => naturalCompare(a.rel, b.rel));
    return out;
  }

  /** 多选范围取并集；传空数组表示全库 */
  booksInScopes(scopes: string[] | undefined): BookMeta[] {
    const list = (scopes ?? []).filter((s) => !!s);
    if (!list.length) return this.books;
    const prefixes = list.map((s) => s + "/");
    const out: BookMeta[] = [];
    const seen = new Set<string>();
    for (const b of this.books) {
      if (seen.has(b.path)) continue;
      if (prefixes.some((p) => b.rel.startsWith(p))) {
        seen.add(b.path);
        out.push(b);
      }
    }
    return out;
  }

  /**
   * 缓存能不能直接拿来用。
   * 只校验「是不是同一个库」（版本 + 根目录）——启动瞬间 vault 还没扫完，
   * getFiles() 是空的，若在这里要求文件清单逐一对上，缓存必然被判无效，
   * 于是出现「每次启动都识别不到数据」。文件清单等 vault 就绪后用 build() 校淮。
   */
  canUseCache(cached: IndexRecord | undefined, rootRaw: string | string[]): boolean {
    if (!cached || cached.version !== INDEX_VERSION) return false;
    if (!Array.isArray(cached.books) || cached.books.length === 0) return false;
    // 忽略清单一改，旧索引里的书目就多算了，必须重建
    if (ignoreKey(cached.ignore) !== ignoreKey(this.ignore)) return false;
    if (ignoreBooksKey(cached.ignoreBooks) !== ignoreBooksKey(this.ignoreBooks)) return false;
    // 老缓存只有 root 字段，迁移成单元素列表再比；根目录有增减就必须重建
    const cachedRoots = cached.roots ?? (cached.root ? [cached.root] : []);
    return rootsKey(cachedRoots) === rootsKey(rootRaw);
  }

  /** 记录与当前 vault 状态是否一致：路径集合、mtime、size 全一致才算命中缓存 */
  isCacheValid(cached: IndexRecord | undefined, rootRaw: string | string[]): boolean {
    if (!cached || cached.version !== INDEX_VERSION) return false;
    if (ignoreKey(cached.ignore) !== ignoreKey(this.ignore)) return false;
    if (ignoreBooksKey(cached.ignoreBooks) !== ignoreBooksKey(this.ignoreBooks)) return false;
    const cachedRoots = cached.roots ?? (cached.root ? [cached.root] : []);
    if (rootsKey(cachedRoots) !== rootsKey(rootRaw)) return false;
    const prefixes = normalizeRoots(rootRaw).map((r) => (r ? r + "/" : ""));
    const seen = new Set<string>();
    const files: TFile[] = [];
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "md" || seen.has(f.path)) continue;
      const prefix = prefixes.find((p) => f.path.startsWith(p));
      if (prefix === undefined) continue;
      seen.add(f.path);
      if (
        !this.isIgnored(f.path.slice(prefix.length)) &&
        !this.isBookPathIgnored(f.path)
      ) files.push(f);
    }
    if (files.length !== cached.books.length) return false;
    const map = new Map(cached.books.map((b) => [b.path, b]));
    for (const f of files) {
      const c = map.get(f.path);
      if (!c) return false;
      if (c.mtime !== (f.stat?.mtime ?? 0) || c.size !== (f.stat?.size ?? 0)) return false;
    }
    return true;
  }

  toRecord(): IndexRecord {
    return {
      version: INDEX_VERSION,
      root: this.root,
      roots: this.roots.slice(),
      books: this.books,
      ignore: this.ignore.slice(),
      ignoreBooks: this.ignoreBooks.slice(),
    };
  }

  booksOf(cat: string): BookMeta[] {
    const key = cat === "（未分类）" ? "" : cat;
    return this.books.filter((b) => (b.cat || "" ) === key && b.title);
  }

  /** 分类 → 子目录 → 书 */
  groupsOf(cat: string): { name: string; books: BookMeta[] }[] {
    const list = this.booksOf(cat);
    const map = new Map<string, BookMeta[]>();
    for (const b of list) {
      const g = b.group || "";
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(b);
    }
    const names = Array.from(map.keys()).sort(naturalCompare);
    return names.map((name) => ({
      name,
      books: map.get(name)!.slice().sort((a, b) => naturalCompare(a.title, b.title)),
    }));
  }

  async read(book: BookMeta): Promise<string> {
    const file = this.app.vault.getAbstractFileByPath(book.path);
    if (!(file instanceof TFile)) throw new Error("文件不存在：" + book.path);
    return await this.app.vault.cachedRead(file);
  }
}
