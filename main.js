"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => LivingStonePlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian13 = require("obsidian");

// src/library.ts
var import_obsidian = require("obsidian");
var INDEX_VERSION = 3;
var CN_DIGIT = {
  \u96F6: 0,
  "\u3007": 0,
  \u4E00: 1,
  \u4E8C: 2,
  \u4E24: 2,
  \u4E09: 3,
  \u56DB: 4,
  \u4E94: 5,
  \u516D: 6,
  \u4E03: 7,
  \u516B: 8,
  \u4E5D: 9
};
var CN_UNIT = { \u5341: 10, \u767E: 100, \u5343: 1e3 };
var CN_WEEKDAY = { \u4E00: 1, \u4E8C: 2, \u4E09: 3, \u56DB: 4, \u4E94: 5, \u516D: 6, \u65E5: 7, \u5929: 7 };
function chineseNumber(raw) {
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
    } else if (ch === "\u4E07") {
      total += (section + digit) * 1e4;
      section = 0;
      digit = 0;
      seen = true;
    } else {
      return null;
    }
  }
  return seen ? total + section + digit : null;
}
function normalizeCnOrder(input) {
  return input.replace(/第([零〇一二两三四五六七八九十百千万]+)/g, (match, raw) => {
    const n = chineseNumber(raw);
    return n === null ? match : `\u7B2C${n}`;
  }).replace(/星期([一二三四五六日天])/g, (_m, d) => `\u5468${CN_WEEKDAY[d]}`).replace(/周([一二三四五六日天])/g, (_m, d) => `\u5468${CN_WEEKDAY[d]}`);
}
function naturalCompare(a, b) {
  var _a, _b;
  a = normalizeCnOrder(a);
  b = normalizeCnOrder(b);
  const ax = (_a = a.match(/(\d+|\D+)/g)) != null ? _a : [];
  const bx = (_b = b.match(/(\d+|\D+)/g)) != null ? _b : [];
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
function normalizeRoot(root) {
  return root.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}
function normalizeRoots(input) {
  const raw = Array.isArray(input) ? input : typeof input === "string" ? [input] : [];
  const out = [];
  for (const r of raw) {
    if (typeof r !== "string") continue;
    const n = normalizeRoot(r);
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}
function rootsKey(input) {
  return normalizeRoots(input).slice().sort().join("\0");
}
function rootDisplayName(root, name) {
  const custom = (name != null ? name : "").trim();
  if (custom) return custom;
  const segs = normalizeRoot(root).split("/").filter(Boolean);
  return segs.length ? segs[segs.length - 1] : "\u4E66\u5E93";
}
function normalizeIgnore(list) {
  const cleaned = [];
  for (const raw of list != null ? list : []) {
    if (typeof raw !== "string") continue;
    const rel = normalizeRoot(raw.trim());
    if (!rel) continue;
    if (!cleaned.includes(rel)) cleaned.push(rel);
  }
  cleaned.sort((a, b) => a.length - b.length || a.localeCompare(b));
  const out = [];
  for (const rel of cleaned) {
    if (out.some((p) => rel === p || rel.startsWith(p + "/"))) continue;
    out.push(rel);
  }
  return out.sort((a, b) => naturalCompare(a, b));
}
function ignoreKey(list) {
  return normalizeIgnore(list).join("\0");
}
function normalizeIgnoreBooks(list) {
  const out = [];
  for (const raw of list != null ? list : []) {
    if (typeof raw !== "string") continue;
    const path = normalizeRoot(raw.trim());
    if (path && !out.includes(path)) out.push(path);
  }
  return out.sort((a, b) => naturalCompare(a, b));
}
function ignoreBooksKey(list) {
  return normalizeIgnoreBooks(list).slice().sort().join("\0");
}
var Library = class {
  constructor(app) {
    /** 书库根目录（可多个）。rel 一律相对它命中的那个根目录计算。 */
    this.roots = [];
    this.books = [];
    this.byPath = /* @__PURE__ */ new Map();
    this.cats = [];
    /** 被忽略的目录（相对书库根）；其下文档不进索引，也就不出现在书库与检索里 */
    this.ignore = [];
    /** 单独忽略的书（vault 相对路径）；与目录清单独立，便于只拿掉一本书 */
    this.ignoreBooks = [];
    /** 本次扫描失败/为空时置为 true，界面给出提示 */
    this.empty = true;
    this.tree = null;
    /** 每个根目录下的空目录（递归没有任何 Markdown），按根索引缓存 */
    this.emptyDirsCache = null;
    this.app = app;
  }
  /** 兼容旧调用方：单根时等价于 roots[0]，多根时取第一个 */
  get root() {
    var _a;
    return (_a = this.roots[0]) != null ? _a : "";
  }
  /** 设置忽略清单；只影响后续 build / loadFrom，树在下次取的时候重建 */
  setIgnore(list) {
    const next = normalizeIgnore(list);
    if (next.join("\0") === this.ignore.join("\0")) return;
    this.ignore = next;
    this.tree = null;
    this.emptyDirsCache = null;
  }
  /** rel（相对书库根，文件或目录）是否落在被忽略的目录里 */
  isIgnored(rel) {
    if (!this.ignore.length) return false;
    const r = rel.replace(/\\/g, "/");
    for (const dir of this.ignore) {
      if (r === dir || r.startsWith(dir + "/")) return true;
    }
    return false;
  }
  /** 设置单独忽略的书；和目录清单一样，只影响后续索引与树 */
  setIgnoreBooks(list) {
    const next = normalizeIgnoreBooks(list);
    if (next.join("\0") === this.ignoreBooks.join("\0")) return;
    this.ignoreBooks = next;
    this.tree = null;
    this.emptyDirsCache = null;
  }
  /** 某一本（或某个 vault 路径）是否被单独忽略 */
  isBookPathIgnored(path) {
    if (!this.ignoreBooks.length) return false;
    const p = normalizeRoot(path);
    return this.ignoreBooks.includes(p);
  }
  isBookIgnored(book) {
    return this.isBookPathIgnored(book.path);
  }
  /**
   * 用 vault 现成的文件列表建索引，不读正文，成本极低。
   * 支持传单个根目录（旧接口）或多个；一个文件若同时落在多个根下
   * （例如根之间有嵌套），按最长、最具体的那个根计算 rel，且不重复收录。
   */
  build(rootRaw) {
    var _a, _b, _c, _d;
    const roots = normalizeRoots(rootRaw);
    this.roots = roots;
    const prefixes = roots.map((r) => r ? r + "/" : "");
    const seen = /* @__PURE__ */ new Set();
    const books = [];
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "md" || seen.has(f.path)) continue;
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
        size: (_b = (_a = f.stat) == null ? void 0 : _a.size) != null ? _b : 0,
        mtime: (_d = (_c = f.stat) == null ? void 0 : _c.mtime) != null ? _d : 0
      });
    }
    books.sort((a, b) => naturalCompare(a.cat, b.cat) || naturalCompare(a.rel, b.rel));
    this.setBooks(books);
    return this.books;
  }
  /** 直接装载缓存索引；必须同时把 roots 复原，否则下次保存会把根目录写成空导致缓存永久失效 */
  loadFrom(record, rootRaw) {
    var _a, _b;
    const roots = normalizeRoots(rootRaw);
    this.roots = roots.length ? roots : normalizeRoots((_a = record.roots) != null ? _a : record.root);
    this.setBooks(
      ((_b = record.books) != null ? _b : []).filter((b) => !this.isIgnored(b.rel) && !this.isBookIgnored(b))
    );
  }
  setBooks(books) {
    const list = this.ignore.length || this.ignoreBooks.length ? books.filter((b) => !this.isIgnored(b.rel) && !this.isBookIgnored(b)) : books;
    this.books = list;
    this.byPath = new Map(list.map((b) => [b.path, b]));
    const cats = [];
    const seen = /* @__PURE__ */ new Set();
    for (const b of list) {
      const c = b.cat || "\uFF08\u672A\u5206\u7C7B\uFF09";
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
  /** 一本书属于第几个根目录（按当前 roots；嵌套根取最具体的），-1 表示不属于任何根 */
  rootIndexOf(book) {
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
  computeEmptyDirs() {
    var _a, _b;
    const byRoot = this.roots.map(() => []);
    const vault = this.app.vault;
    if (typeof vault.getAllLoadedFiles !== "function") return byRoot;
    const prefixes = this.roots.map((r) => r ? r + "/" : "");
    const withMd = this.roots.map(() => /* @__PURE__ */ new Set());
    for (const f of (_b = (_a = vault.getFiles) == null ? void 0 : _a.call(vault)) != null ? _b : []) {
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
    const seen = /* @__PURE__ */ new Set();
    for (const f of vault.getAllLoadedFiles()) {
      if (!f || typeof f.path !== "string" || f.children === void 0) continue;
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
      if (!rel) continue;
      const key = idx + "\0" + rel;
      if (seen.has(key)) continue;
      seen.add(key);
      if (withMd[idx].has(rel) || this.isIgnored(rel)) continue;
      byRoot[idx].push(rel);
    }
    for (const list of byRoot) list.sort(naturalCompare);
    return byRoot;
  }
  /** 某个根目录下的空文件夹（相对该根） */
  emptyDirsOf(rootIndex) {
    var _a;
    if (!this.emptyDirsCache) this.emptyDirsCache = this.computeEmptyDirs();
    return (_a = this.emptyDirsCache[rootIndex]) != null ? _a : [];
  }
  /** 所有根目录下的空文件夹（rel 合并去重），给全库总览树用 */
  emptyDirs() {
    if (!this.emptyDirsCache) this.emptyDirsCache = this.computeEmptyDirs();
    const out = [];
    for (const list of this.emptyDirsCache) {
      for (const rel of list) if (!out.includes(rel)) out.push(rel);
    }
    return out.sort(naturalCompare);
  }
  /**
   * 按目录层级建树。库里的目录最深三层
   * （如「01 圣经/和合本圣经/和合本圣经新约/xx.md」），每一层都作为独立子分类。
   */
  buildTree() {
    if (this.tree) return this.tree;
    this.tree = this.buildTreeOf(this.books, this.emptyDirs());
    return this.tree;
  }
  /**
   * 只拿指定的书建树（书库侧栏按根目录分组时用），不写缓存。
   * extraDirs 是没有书的真实文件夹，也按层级补进树里（count 保持 0）。
   */
  buildTreeOf(books, extraDirs = []) {
    const root = { name: "", rel: "", children: [], books: [], count: 0 };
    const dirs = /* @__PURE__ */ new Map();
    dirs.set("", root);
    for (const b of books) {
      const parts = b.rel.split("/");
      parts.pop();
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
    const finish = (n) => {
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
  scopeNodes() {
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        if (c.count === 0) continue;
        out.push(c);
        walk(c);
      }
    };
    walk(this.buildTree());
    return out;
  }
  /** 取某个范围下的全部书目；scope 为空串表示全库 */
  booksInScope(scope) {
    if (!scope) return this.books;
    const prefix = scope + "/";
    return this.books.filter((b) => b.rel.startsWith(prefix));
  }
  /**
   * 库内**真实存在**的所有目录（含当前被忽略的），并给出各目录下 md 篇数。
   * 设置页选「要忽略哪个文件夹」用它 —— 被忽略的目录已经从树里消失了，
   * 只看 scopeNodes() 的话就没法再核对它到底藏了多少篇。
   */
  dirsOf() {
    var _a;
    const prefixes = this.roots.map((r) => r ? r + "/" : "");
    const map = /* @__PURE__ */ new Map();
    const seenFiles = /* @__PURE__ */ new Set();
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "md" || seenFiles.has(f.path)) continue;
      const prefix = prefixes.find((p) => f.path.startsWith(p));
      if (prefix === void 0) continue;
      seenFiles.add(f.path);
      const parts = f.path.slice(prefix.length).split("/");
      parts.pop();
      let cur = "";
      for (const seg of parts) {
        cur = cur ? cur + "/" + seg : seg;
        map.set(cur, ((_a = map.get(cur)) != null ? _a : 0) + 1);
      }
    }
    const out = Array.from(map.entries()).map(([rel, count]) => ({ rel, count }));
    for (const rel of this.emptyDirs()) {
      if (!map.has(rel)) out.push({ rel, count: 0 });
    }
    return out.sort((a, b) => naturalCompare(a.rel, b.rel));
  }
  /**
   * 库内真实存在的所有 Markdown（包括被单独忽略、被目录忽略的书）。
   * 设置页用它挑「要忽略哪一本」—— 已经从索引里拿掉的书，不能反过来选不到了。
   */
  allBooks() {
    var _a, _b, _c, _d;
    const prefixes = this.roots.map((r) => r ? r + "/" : "");
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "md" || seen.has(f.path)) continue;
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
      const filename = parts.pop().replace(/\.md$/i, "");
      out.push({
        path: f.path,
        rel,
        cat: parts.length ? parts[0] : "",
        group: parts.slice(1).join(" / "),
        title: filename,
        size: (_b = (_a = f.stat) == null ? void 0 : _a.size) != null ? _b : 0,
        mtime: (_d = (_c = f.stat) == null ? void 0 : _c.mtime) != null ? _d : 0
      });
    }
    out.sort((a, b) => naturalCompare(a.rel, b.rel));
    return out;
  }
  /** 多选范围取并集；传空数组表示全库 */
  booksInScopes(scopes) {
    const list = (scopes != null ? scopes : []).filter((s) => !!s);
    if (!list.length) return this.books;
    const prefixes = list.map((s) => s + "/");
    const out = [];
    const seen = /* @__PURE__ */ new Set();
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
  canUseCache(cached, rootRaw) {
    var _a;
    if (!cached || cached.version !== INDEX_VERSION) return false;
    if (!Array.isArray(cached.books) || cached.books.length === 0) return false;
    if (ignoreKey(cached.ignore) !== ignoreKey(this.ignore)) return false;
    if (ignoreBooksKey(cached.ignoreBooks) !== ignoreBooksKey(this.ignoreBooks)) return false;
    const cachedRoots = (_a = cached.roots) != null ? _a : cached.root ? [cached.root] : [];
    return rootsKey(cachedRoots) === rootsKey(rootRaw);
  }
  /** 记录与当前 vault 状态是否一致：路径集合、mtime、size 全一致才算命中缓存 */
  isCacheValid(cached, rootRaw) {
    var _a, _b, _c, _d, _e;
    if (!cached || cached.version !== INDEX_VERSION) return false;
    if (ignoreKey(cached.ignore) !== ignoreKey(this.ignore)) return false;
    if (ignoreBooksKey(cached.ignoreBooks) !== ignoreBooksKey(this.ignoreBooks)) return false;
    const cachedRoots = (_a = cached.roots) != null ? _a : cached.root ? [cached.root] : [];
    if (rootsKey(cachedRoots) !== rootsKey(rootRaw)) return false;
    const prefixes = normalizeRoots(rootRaw).map((r) => r ? r + "/" : "");
    const seen = /* @__PURE__ */ new Set();
    const files = [];
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "md" || seen.has(f.path)) continue;
      const prefix = prefixes.find((p) => f.path.startsWith(p));
      if (prefix === void 0) continue;
      seen.add(f.path);
      if (!this.isIgnored(f.path.slice(prefix.length)) && !this.isBookPathIgnored(f.path)) files.push(f);
    }
    if (files.length !== cached.books.length) return false;
    const map = new Map(cached.books.map((b) => [b.path, b]));
    for (const f of files) {
      const c = map.get(f.path);
      if (!c) return false;
      if (c.mtime !== ((_c = (_b = f.stat) == null ? void 0 : _b.mtime) != null ? _c : 0) || c.size !== ((_e = (_d = f.stat) == null ? void 0 : _d.size) != null ? _e : 0)) return false;
    }
    return true;
  }
  toRecord() {
    return {
      version: INDEX_VERSION,
      root: this.root,
      roots: this.roots.slice(),
      books: this.books,
      ignore: this.ignore.slice(),
      ignoreBooks: this.ignoreBooks.slice()
    };
  }
  booksOf(cat) {
    const key = cat === "\uFF08\u672A\u5206\u7C7B\uFF09" ? "" : cat;
    return this.books.filter((b) => (b.cat || "") === key && b.title);
  }
  /** 分类 → 子目录 → 书 */
  groupsOf(cat) {
    const list = this.booksOf(cat);
    const map = /* @__PURE__ */ new Map();
    for (const b of list) {
      const g = b.group || "";
      if (!map.has(g)) map.set(g, []);
      map.get(g).push(b);
    }
    const names = Array.from(map.keys()).sort(naturalCompare);
    return names.map((name) => ({
      name,
      books: map.get(name).slice().sort((a, b) => naturalCompare(a.title, b.title))
    }));
  }
  async read(book) {
    const file = this.app.vault.getAbstractFileByPath(book.path);
    if (!(file instanceof import_obsidian.TFile)) throw new Error("\u6587\u4EF6\u4E0D\u5B58\u5728\uFF1A" + book.path);
    return await this.app.vault.cachedRead(file);
  }
};

// src/types.ts
var DEFAULT_SETTINGS = {
  // 新装不预置任何书库：目录因人而异，第一次由用户在引导或侧栏里自己指定
  dataRoot: "",
  dataRoots: [],
  dataRootNames: [],
  fontSize: 17,
  lineHeight: 1.9,
  paragraphGap: 0.85,
  contentWidth: 720,
  fullWidth: false,
  lineNumbers: false,
  indent: true,
  tocVisible: true,
  railDots: true,
  outlineFontSize: 12,
  outlineKeepOpen: false,
  outlineFullTitle: true,
  outlineDivider: true,
  noteBold: false,
  noteStrike: false,
  statusChars: true,
  statusOverall: true,
  statusChapter: true,
  historyLimit: 40,
  searchScopes: [],
  ignoreFolders: [],
  ignoreBooks: [],
  readingNow: [],
  coverSize: "m",
  expanded: [],
  treeInitialized: false,
  rootGroupsInitialized: false,
  autoCheckUpdate: true,
  lastVersion: "",
  lastUpdateCheckAt: 0,
  dismissedVersion: "",
  onboardingDone: false
};
var TYPO_DEFAULTS = {
  fontSize: DEFAULT_SETTINGS.fontSize,
  lineHeight: DEFAULT_SETTINGS.lineHeight,
  paragraphGap: DEFAULT_SETTINGS.paragraphGap
};

// src/views/library.ts
var import_obsidian5 = require("obsidian");

// src/icons.ts
var import_obsidian2 = require("obsidian");
function setPluginIcon(el, name, fallback) {
  let hasIcon = false;
  try {
    (0, import_obsidian2.setIcon)(el, name);
  } catch (e) {
  }
  try {
    hasIcon = el.getElementsByTagName("svg").length > 0;
  } catch (e) {
  }
  if (!hasIcon) {
    el.setText(fallback);
    el.addClass("ls-icon-fallback");
  }
}

// src/views/search-pane.ts
var import_obsidian3 = require("obsidian");

// src/markdown.ts
var NAV_VOCAB = ["\u4E0A\u4E00\u7BC7", "\u4E0B\u4E00\u7BC7", "\u56DE\u76EE\u5F55", "\u56DE\u9875\u9996", "\u8FD4\u56DE\u76EE\u5F55", "\u8FD4\u56DE\u9875\u9996", "\u56DE\u4E66\u76EE", "\u4E0A\u4E00\u7BC7", "\u4E0B\u4E00\u7BC7"];
var NAV_RE = new RegExp(
  "^\\s*(?:(?:" + NAV_VOCAB.join("|") + ")\\|?[\\s\\u3000]*)+$"
);
function isNavLine(trimmed) {
  if (!NAV_RE.test(trimmed)) return false;
  if (/\[\[[^\]]*\]\]|\[[^\]]*\]\([^)]*\)/.test(trimmed)) return true;
  return trimmed.split(/[|\s\u3000]+/).filter(Boolean).length >= 2;
}
var AD_LINE_RES = [
  /读累了记得休息一会/,
  /^(?:\*\*)?公众号[:：]\s*古德猫宁李/,
  /^\+\s*(?:电子书(?:搜索下载|打包资源分享)|书单分享|书友学习交流|学习资源分享)\s*$/,
  /沉金书屋|chenjin5\.com/,
  /布克书屋|bukebook\.cn/
];
function isAdLine(trimmed) {
  return AD_LINE_RES.some((re) => re.test(trimmed));
}
var WIKI_EMBED_RE = /^\s*!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*$/;
var MD_EMBED_RE = /^\s*!\[[^\]]*\]\(([^)]+)\)\s*$/;
var ESCAPED_PUNCT_RE = /\\([\\`*_{}[\]()#+\-.!>~|])/g;
var MD_LINK_RE = /!?\[([^\]]*)\]\([^)]*\)/g;
var MD_INLINE_RE = /(\*\*|__|~~|==|`)(.+?)\1/g;
function tocText(raw) {
  return raw.replace(MD_LINK_RE, "$1").replace(MD_INLINE_RE, "$2").replace(ESCAPED_PUNCT_RE, "$1").trim();
}
var TOC_SECTION_RE = /^(?:\*\*)?\s*(?:目\s*录|目\s*次|contents?)\s*(?:\*\*)?$/i;
var HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
var VOLUME_RE = /^(?:卷\s*[一二三四五六七八九十百千零〇\d]+|第\s*[一二三四五六七八九十百千零〇\d]+\s*卷)[\s\u3000]+\S/;
var CHAPTER_RE = /^第\s*[一二三四五六七八九十百千零〇\d]+\s*(部分|部|章|篇|讲|课|节)\s*[\u3000 \t:：、.．,，·—–\-－]*\s*(\S.*)$/;
var CHAPTER_STOP_RE = /^[是的中里有着把被将就都也又还而并或但却很太更最不没无要会能可应如若因所]|^(?:里|中|上|下)(?:的|所|有)/;
var CHAPTER_MAX = 40;
var VERSE_RE = /^([1-3]?[A-Za-z]{2,3}|[\u4e00-\u9fff]{1,3})\s+(\d+):(\d+)\s/;
var TITLE_PREFIX_RE = /^(?:第\s*[一二三四五六七八九十百千零〇\d]+\s*(?:部分|部|章|篇|讲|课|节)|卷\s*[一二三四五六七八九十百千零〇\d]+|第\s*[一二三四五六七八九十百千零〇\d]+\s*卷)/;
function stripTrailingBookName(line) {
  if (line.length > 60) return line;
  const m = /书名[:：]([^。]*)$/.exec(line);
  if (!m) return line;
  const head = line.slice(0, m.index);
  if (!TITLE_PREFIX_RE.test(head.trim())) return line;
  const kept = head.replace(/[\s\u3000]+$/, "");
  if (kept.length < 4) return line;
  return kept;
}
function prepare(raw, opts = {}) {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  const flatMap = [];
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (trimmed === "") {
      out.push("");
      flatMap.push(i);
      continue;
    }
    if (isNavLine(trimmed)) continue;
    if (isAdLine(trimmed)) continue;
    const wiki = WIKI_EMBED_RE.exec(trimmed);
    if (wiki) {
      const target = wiki[1].trim();
      if (opts.exists && !opts.exists(target)) continue;
      out.push(rawLine);
      flatMap.push(i);
      continue;
    }
    const mdimg = MD_EMBED_RE.exec(trimmed);
    if (mdimg) {
      const target = mdimg[1].trim();
      if (opts.exists && !opts.exists(target)) continue;
      out.push(rawLine);
      flatMap.push(i);
      continue;
    }
    out.push(stripTrailingBookName(rawLine));
    flatMap.push(i);
  }
  const cleaned = [];
  let blank = 0;
  for (const line of out) {
    if (line.trim() === "") {
      blank++;
      if (blank > 1) continue;
      cleaned.push("");
    } else {
      blank = 0;
      cleaned.push(line);
    }
  }
  const toc = [];
  let headingCount = 0;
  let verseLines = 0;
  let inTocSection = false;
  let frontToc = false;
  const chapterMarks = [];
  const volumes = [];
  const chapters = [];
  const seen = /* @__PURE__ */ new Map();
  const norm = (t) => tocText(t).replace(/[\s\u3000]/g, "");
  const bumpOcc = (key) => {
    var _a;
    const n = (_a = seen.get(key)) != null ? _a : 0;
    seen.set(key, n + 1);
    return n;
  };
  for (let i = 0; i < cleaned.length; i++) {
    const line = cleaned[i];
    const trimmed = line.trim();
    if (!trimmed) continue;
    const h = HEADING_RE.exec(trimmed);
    if (h) {
      const level = h[1].length;
      const rawTitle = h[2].trim();
      const text2 = tocText(rawTitle);
      if (text2) {
        toc.push({
          level,
          text: text2,
          line: i,
          id: `ls-h-${headingCount++}`,
          kind: "heading"
        });
      }
      if (frontToc && (CHAPTER_RE.test(text2) || VOLUME_RE.test(text2))) frontToc = false;
      else if (headingCount === 1 && !CHAPTER_RE.test(text2) && !VOLUME_RE.test(text2)) frontToc = true;
      inTocSection = TOC_SECTION_RE.test(text2);
      continue;
    }
    if (VERSE_RE.test(trimmed)) verseLines++;
    if (trimmed.length <= 30 && VOLUME_RE.test(trimmed)) {
      volumes.push({ text: trimmed, line: i, occ: bumpOcc(norm(trimmed)), norm: norm(trimmed) });
      continue;
    }
    const ch = trimmed.length <= CHAPTER_MAX ? CHAPTER_RE.exec(trimmed) : null;
    if (ch && frontToc) continue;
    if (ch && !inTocSection && !CHAPTER_STOP_RE.test(ch[2])) {
      const unit = ch[1];
      chapters.push({
        text: trimmed,
        line: i,
        occ: bumpOcc(norm(trimmed)),
        norm: norm(trimmed),
        // 「部分/部」是更高一层；章、篇、讲、课作为普通章节
        level: unit === "\u90E8\u5206" || unit === "\u90E8" ? 2 : 3
      });
      continue;
    }
    const v = VERSE_RE.exec(trimmed);
    if (v && v[3] === "1") {
      chapterMarks.push({ text: `\u7B2C ${v[2]} \u7AE0`, line: i, num: parseInt(v[2], 10) });
    }
  }
  for (const v of volumes) {
    toc.push({ level: 0, text: tocText(v.text), line: v.line, id: `ls-v-${v.line}`, kind: "volume", occ: v.occ });
  }
  if (chapters.length >= 1) {
    const lastAt = /* @__PURE__ */ new Map();
    chapters.forEach((c, i) => lastAt.set(c.norm, i));
    const headingNorms = new Set(
      toc.filter((t) => t.kind === "heading").map((t) => norm(t.text))
    );
    const kept = chapters.filter(
      (c, i) => lastAt.get(c.norm) === i && !headingNorms.has(c.norm)
    );
    if (kept.length >= 2) {
      for (const c of kept) {
        toc.push({
          level: c.level,
          text: tocText(c.text),
          line: c.line,
          id: `ls-ch-${c.line}`,
          kind: "chapter",
          occ: c.occ
        });
      }
    }
  }
  if (toc.length === 0 && chapterMarks.length >= 2) {
    for (const c of chapterMarks) {
      toc.push({ level: 0, text: c.text, line: c.line, id: `ls-c-${c.num}`, kind: "volume" });
    }
  }
  toc.sort((a, b) => a.line - b.line);
  const text = cleaned.join("\n");
  const chars = text.replace(/\s/g, "").length;
  return { text, toc, chars, verseStyle: verseLines > 20 };
}

// src/prepared-cache.ts
var MAX_ENTRIES = 6;
var cache = /* @__PURE__ */ new Map();
var HEAD = 200;
function sameFile(entry, mtime, size, raw) {
  return entry.mtime === mtime && entry.size === size && entry.rawLength === raw.length && entry.rawHead === raw.slice(0, HEAD) && entry.rawTail === raw.slice(Math.max(0, raw.length - HEAD));
}
function getPrepared(path, mtime, size, raw) {
  const hit = cache.get(path);
  if (!hit || !sameFile(hit, mtime, size, raw)) return null;
  cache.delete(path);
  cache.set(path, hit);
  return hit.prepared;
}
function putPrepared(path, mtime, size, raw, prepared) {
  cache.delete(path);
  cache.set(path, {
    mtime,
    size,
    rawLength: raw.length,
    rawHead: raw.slice(0, HEAD),
    rawTail: raw.slice(Math.max(0, raw.length - HEAD)),
    prepared
  });
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === void 0) break;
    cache.delete(oldest);
  }
}

// src/search.ts
var sleep = (ms = 0) => new Promise((r) => window.setTimeout(r, ms));
var TERM_SPLIT = /[\s\u3000]+/;
function parseTerms(query, max = 8) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const piece of String(query != null ? query : "").split(TERM_SPLIT)) {
    const t = piece.trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
function collectRanges(low, terms, from = 0, to = low.length) {
  const raw = [];
  for (const t of terms) {
    if (!t) continue;
    let i = low.indexOf(t, from);
    while (i >= 0 && i + t.length <= to) {
      raw.push({ start: i, length: t.length });
      i = low.indexOf(t, i + 1);
    }
  }
  raw.sort((a, b) => a.start - b.start || b.length - a.length);
  const out = [];
  let cursor = -1;
  for (const r of raw) {
    if (r.start < cursor) continue;
    out.push(r);
    cursor = r.start + r.length;
  }
  return out;
}
function buildSnippet(flat, queryOrTerms, radius = 48) {
  const terms = (Array.isArray(queryOrTerms) ? queryOrTerms : parseTerms(queryOrTerms)).map((t) => t.toLowerCase()).filter(Boolean);
  if (!terms.length) return null;
  const low = flat.toLowerCase();
  let primary = -1;
  let primaryTerm = "";
  for (const t of terms) {
    const i = low.indexOf(t);
    if (i >= 0 && (primary < 0 || i < primary)) {
      primary = i;
      primaryTerm = t;
    }
  }
  if (primary < 0) return null;
  let count = 0;
  for (const t of terms) {
    let i = low.indexOf(t);
    while (i >= 0) {
      count++;
      i = low.indexOf(t, i + t.length);
      if (count > 9999) break;
    }
  }
  const start = Math.max(0, primary - radius);
  const end = Math.min(flat.length, primary + primaryTerm.length + radius);
  const head = start > 0 ? "\u2026" : "";
  const tail = end < flat.length ? "\u2026" : "";
  const snippet = head + flat.slice(start, end) + tail;
  const shift = head.length - start;
  const ranges = collectRanges(low, terms, start, end).map((r) => ({
    start: r.start + shift,
    length: r.length
  }));
  return { snippet, offset: primary, windowStart: start, ranges, count, term: primaryTerm };
}
function snippetParts(snippet, ranges) {
  const out = [];
  let last = 0;
  for (const r of ranges) {
    if (r.start < last || r.start >= snippet.length) continue;
    if (r.start > last) out.push({ text: snippet.slice(last, r.start), mark: false });
    out.push({ text: snippet.slice(r.start, r.start + r.length), mark: true });
    last = r.start + r.length;
  }
  if (last < snippet.length) out.push({ text: snippet.slice(last), mark: false });
  return out;
}
function lineOfOffset(text, offset) {
  let line = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}
function headingForLine(toc, line) {
  let label;
  for (const t of toc) {
    if (t.line > line) break;
    if (t.kind === "heading") label = t.text;
  }
  return label;
}
function flatten(raw) {
  return raw.replace(/\r\n?/g, "\n").replace(/\n+/g, " ");
}
async function fullTextSearch(query, books, read, hooks = {}) {
  var _a, _b, _c, _d;
  const terms = parseTerms(query);
  if (!terms.length) return [];
  const needles = terms.map((t) => t.toLowerCase());
  const limit = (_a = hooks.limit) != null ? _a : 300;
  const total = books.length;
  const concurrency = Math.max(1, (_b = hooks.concurrency) != null ? _b : 10);
  const hits = [];
  let cursor = 0;
  let done = 0;
  let stopped = false;
  let fresh = false;
  let pushed = false;
  const worker = async () => {
    var _a2, _b2, _c2, _d2, _e, _f, _g, _h;
    while (!stopped) {
      if ((_a2 = hooks.cancelled) == null ? void 0 : _a2.call(hooks)) {
        stopped = true;
        break;
      }
      const i = cursor++;
      if (i >= total) break;
      const book = books[i];
      try {
        const raw = await read(book);
        if ((_b2 = hooks.cancelled) == null ? void 0 : _b2.call(hooks)) {
          stopped = true;
          break;
        }
        const plain = flatten(raw);
        const low = plain.toLowerCase();
        if (needles.every((n) => low.includes(n))) {
          const info = buildSnippet(plain, terms);
          if (info) {
            const cached = getPrepared(book.path, book.mtime, book.size, raw);
            const prepared = cached != null ? cached : prepare(raw);
            if (!cached) putPrepared(book.path, book.mtime, book.size, raw, prepared);
            const lowPrepared = prepared.text.toLowerCase();
            let at = -1;
            for (const t of needles) {
              const j = lowPrepared.indexOf(t);
              if (j >= 0 && (at < 0 || j < at)) at = j;
            }
            const line = at < 0 ? 0 : lineOfOffset(prepared.text, at);
            hits.push({
              book,
              heading: headingForLine(prepared.toc, line),
              snippet: info.snippet,
              ranges: info.ranges,
              count: info.count,
              offset: info.offset,
              matchStart: (_d2 = (_c2 = info.ranges[0]) == null ? void 0 : _c2.start) != null ? _d2 : 0,
              matchLength: (_f = (_e = info.ranges[0]) == null ? void 0 : _e.length) != null ? _f : 0,
              line
            });
            fresh = true;
            if (hits.length >= limit) stopped = true;
          }
        }
      } catch (e) {
        console.warn("[Living Stone] \u8BFB\u53D6\u5931\u8D25", book.path, e);
      }
      done++;
      if (done % 4 === 0 || stopped || fresh && !pushed) {
        fresh = false;
        pushed = true;
        (_g = hooks.onProgress) == null ? void 0 : _g.call(hooks, done, total);
        (_h = hooks.onHits) == null ? void 0 : _h.call(hooks, hits.slice(), done, total);
        await sleep(0);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, total || 1) }, worker));
  (_c = hooks.onProgress) == null ? void 0 : _c.call(hooks, done, total);
  (_d = hooks.onHits) == null ? void 0 : _d.call(hooks, hits.slice(), done, total);
  return hits.sort((a, b) => b.count - a.count);
}

// src/ui.ts
function appendHit(el, text, query) {
  const terms = String(query != null ? query : "").trim().split(/[\s\u3000]+/).filter(Boolean).map((t) => t.toLowerCase());
  if (!terms.length) {
    el.setText(text);
    return;
  }
  const low = text.toLowerCase();
  const ranges = [];
  for (const term of terms) {
    let from = 0;
    while (from <= low.length - term.length) {
      const i = low.indexOf(term, from);
      if (i < 0) break;
      ranges.push([i, i + term.length]);
      from = i + term.length;
    }
  }
  if (!ranges.length) {
    el.setText(text);
    return;
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start < cursor) continue;
    if (start > cursor) el.appendText(text.slice(cursor, start));
    el.createEl("mark", { cls: "ls-hit", text: text.slice(start, end) });
    cursor = end;
  }
  if (cursor < text.length) el.appendText(text.slice(cursor));
}
function bindLongPress(el, onLong, onTap) {
  let timer = 0;
  let fired = false;
  let startX = 0;
  let startY = 0;
  const clear = () => {
    if (timer) window.clearTimeout(timer);
    timer = 0;
  };
  el.addEventListener("pointerdown", (e) => {
    var _a, _b;
    if ((_b = (_a = e.target) == null ? void 0 : _a.closest) == null ? void 0 : _b.call(_a, "button")) return;
    fired = false;
    startX = e.clientX;
    startY = e.clientY;
    clear();
    timer = window.setTimeout(() => {
      timer = 0;
      fired = true;
      onLong();
    }, 450);
  });
  el.addEventListener("pointermove", (e) => {
    if (timer && Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 10) clear();
  });
  el.addEventListener("pointerup", clear);
  el.addEventListener("pointercancel", clear);
  el.addEventListener("pointerleave", clear);
  el.addEventListener("contextmenu", (e) => {
    var _a, _b;
    if ((_b = (_a = e.target) == null ? void 0 : _a.closest) == null ? void 0 : _b.call(_a, "button")) return;
    e.preventDefault();
    clear();
    fired = true;
    onLong();
  });
  el.addEventListener("click", (ev) => {
    if (fired) {
      fired = false;
      return;
    }
    if (ev.button === 1 || ev.metaKey || ev.ctrlKey) {
      clear();
      onLong();
      return;
    }
    onTap();
  });
}
function attachClearButton(parent, input) {
  const btn = parent.createEl("button", {
    cls: "ls-input-clear",
    attr: { type: "button", "aria-label": "\u6E05\u7A7A", title: "\u6E05\u7A7A" }
  });
  const ic = btn.createSpan({ cls: "ls-input-clear-ic" });
  setPluginIcon(ic, "x", "\xD7");
  const sync = () => {
    btn.toggleClass("is-shown", input.value.length > 0);
  };
  sync();
  input.addEventListener("input", sync);
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!input.value) return;
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  });
  return sync;
}

// src/float.ts
var EDGE = 8;
var GAP = 4;
function openFloat(opts) {
  const doc = activeDocument;
  const el = doc.body.createDiv({ cls: `ls-float ${opts.cls}` });
  if (opts.label) {
    el.setAttr("role", "dialog");
    el.setAttr("aria-label", opts.label);
  }
  let closed = false;
  let guards = null;
  const position = () => {
    var _a, _b, _c;
    const anchor = opts.anchor;
    if (closed || !anchor.isConnected) return;
    const vw = doc.documentElement.clientWidth || window.innerWidth;
    const vh = doc.documentElement.clientHeight || window.innerHeight;
    const r = anchor.getBoundingClientRect();
    const maxHeight = (_a = opts.maxHeight) != null ? _a : 520;
    const min = (_b = opts.minHeight) != null ? _b : 200;
    const width = Math.min((_c = opts.width) != null ? _c : 316, Math.max(200, vw - 16));
    const below = vh - r.bottom - GAP - EDGE;
    const above = r.top - GAP - EDGE;
    const sheet = below < min && above < min;
    const openUp = !sheet && below < min && above > below;
    const left = Math.max(EDGE, Math.min(r.right - width, vw - width - EDGE));
    const room = Math.max(0, vh - EDGE * 2);
    let height;
    let top = "";
    let bottom = "";
    if (sheet) {
      height = room;
      top = `${EDGE}px`;
    } else if (openUp) {
      height = Math.min(above, maxHeight);
      bottom = `${Math.round(Math.max(EDGE, vh - r.top + GAP))}px`;
    } else {
      height = Math.min(below, maxHeight);
      top = `${Math.round(Math.max(EDGE, r.bottom + GAP))}px`;
    }
    el.style.width = `${Math.round(width)}px`;
    el.style.left = `${Math.round(left)}px`;
    el.style.maxHeight = `${Math.round(Math.max(0, height))}px`;
    el.style.top = top;
    el.style.bottom = bottom;
    el.toggleClass("is-sheet", sheet);
    const box = el.getBoundingClientRect();
    if (box.height <= 0) return;
    const over = box.bottom - (vh - GAP);
    if (over > 1) {
      el.style.maxHeight = `${Math.round(Math.max(0, box.height - over))}px`;
    } else if (box.top < GAP) {
      el.style.top = `${GAP}px`;
      el.style.maxHeight = `${Math.round(Math.max(0, vh - GAP * 2))}px`;
    }
  };
  const isInside = (node) => {
    var _a, _b;
    if (!node) return false;
    if (el.contains(node)) return true;
    if (opts.anchor.contains(node)) return true;
    for (const extra of (_b = (_a = opts.inside) == null ? void 0 : _a.call(opts)) != null ? _b : []) {
      if (extra && extra.contains(node)) return true;
    }
    return false;
  };
  const out = (ev) => {
    if (isInside(ev.target)) return;
    close();
  };
  const key = (ev) => {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    ev.stopPropagation();
    close();
  };
  const move = () => {
    const anchor = opts.anchor;
    const r = anchor.isConnected ? anchor.getBoundingClientRect() : null;
    const vw = doc.documentElement.clientWidth || window.innerWidth;
    const vh = doc.documentElement.clientHeight || window.innerHeight;
    if (!r || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) {
      close();
      return;
    }
    position();
  };
  function close() {
    var _a;
    if (closed) return;
    closed = true;
    if (guards) {
      doc.removeEventListener("pointerdown", guards.out, true);
      doc.removeEventListener("keydown", guards.key, true);
      window.removeEventListener("resize", guards.move);
      window.removeEventListener("scroll", guards.move, true);
      guards = null;
    }
    el.remove();
    (_a = opts.onClose) == null ? void 0 : _a.call(opts);
  }
  position();
  window.setTimeout(() => {
    if (closed) return;
    guards = { out, key, move };
    doc.addEventListener("pointerdown", out, true);
    doc.addEventListener("keydown", key, true);
    window.addEventListener("resize", move);
    window.addEventListener("scroll", move, true);
  }, 0);
  return { el, reposition: position, close };
}

// src/views/search-pane.ts
var DEFAULT_SORT = "lib";
var PAGE_SIZE = 50;
var PARTIAL_MAX = 400;
var DEBOUNCE_FULL = 350;
var SearchPane = class {
  constructor(plugin) {
    this.plugin = plugin;
    this.sort = DEFAULT_SORT;
    this.query = "";
    /** 可多选：空数组 = 全库，否则取并集 */
    this.scopes = [];
    this.results = null;
    this.page = 1;
    /** 每次开跑 +1；旧检索发现令牌变了就自己停手，结果也不会被渲染 */
    this.token = 0;
    this.runTimer = 0;
    this.root = null;
    this.listEl = null;
    this.progressEl = null;
    /** 结果统计 + 翻页：固定在结果列表上方，不随滚动移动 */
    this.fixedEl = null;
    /** 顶部索引状态条：只留一句话，详情放设置页 */
    this.indexEl = null;
    /** 边搜边显：上一次增量重绘的时间，用来节流（每 8 篇一次回调也不必每次都重画） */
    this.partialAt = 0;
    /** 检索尚未结束时手上已有的命中：排序 / 重绘时不能把它当成「没结果」清空 */
    this.partialHits = null;
    this.partialInfo = null;
    this.indexStatus = {
      state: "idle",
      done: 0,
      total: 0,
      docs: 0,
      bytes: 0,
      builtAt: 0
    };
    this.unsubIndex = null;
    this.progressLabel = null;
    this.progressFill = null;
    /** 右下角「↓ 还有 N 条」：检索中列表还在长，用它代替自动跟随 */
    this.moreEl = null;
    // 范围选择：按钮在侧栏搜索框右边（视图创建后交进来），面板是挂 body 的浮窗
    this.scopeAnchorEl = null;
    this.scopeBadgeEl = null;
    this.scopeChipsEl = null;
    this.scopePanelEl = null;
    this.scopeFilterEl = null;
    this.scopeListEl = null;
    this.scopeSumEl = null;
    this.scopeResetEl = null;
    this.scopeRows = /* @__PURE__ */ new Map();
    /** 书库分组头的三态勾选框：一点全选 / 取消整个书库 */
    this.scopeGroupBoxes = [];
    /** 打开面板时取一次目录树：每敲一个字都重建整棵树太浪费 */
    this.scopeNodeCache = [];
    /** 目录树按书库切开后的分组（顺序即设置里的书库顺序） */
    this.scopeGroupsCache = [];
    /** 目录树的父子索引，跟着 scopeNodeCache 一起失效 */
    this.scopeTree = null;
    this.scopeOpen = false;
    this.scopeFilter = "";
    /** 展开过的目录；每次打开面板都清空，从一级重新收起 */
    this.scopeExpanded = /* @__PURE__ */ new Set();
    /** 浮窗由 float.ts 统一管理（定位 / 点外面关闭 / 矮窗口撑满） */
    this.scopeFloat = null;
    const saved = plugin.settings.searchScopes;
    this.scopes = Array.isArray(saved) ? saved.slice() : [];
  }
  // ---------------------------------------------------------------- 生命周期
  mount(parent, initialQuery) {
    var _a, _b, _c;
    if (initialQuery !== void 0) this.query = initialQuery;
    this.root = parent.createDiv({ cls: "lss lss-inline" });
    (_a = this.unsubIndex) == null ? void 0 : _a.call(this);
    this.unsubIndex = (_c = (_b = this.plugin.searchIndex) == null ? void 0 : _b.subscribe((status) => {
      this.indexStatus = status;
      this.renderIndexStatus();
    })) != null ? _c : null;
    this.render();
  }
  unmount() {
    var _a, _b;
    window.clearTimeout(this.runTimer);
    (_a = this.unsubIndex) == null ? void 0 : _a.call(this);
    this.unsubIndex = null;
    this.indexEl = null;
    this.token++;
    this.closeScopePanel();
    (_b = this.root) == null ? void 0 : _b.remove();
    this.root = null;
    this.listEl = null;
    this.progressEl = null;
    this.fixedEl = null;
    this.progressLabel = null;
    this.progressFill = null;
    this.moreEl = null;
    this.scopeAnchorEl = null;
    this.scopeBadgeEl = null;
    this.scopeChipsEl = null;
    this.scopeFilterEl = null;
    this.scopeListEl = null;
    this.scopeSumEl = null;
    this.scopeResetEl = null;
    this.scopeRows.clear();
    this.scopeGroupBoxes = [];
    this.scopeNodeCache = [];
    this.scopeGroupsCache = [];
    this.scopeTree = null;
  }
  refresh() {
    if (!this.root) return;
    this.render();
  }
  // ---------------------------------------------------------------- 关键词
  /** 输入过程中调用：防抖 + 立刻作废旧检索 + 先显示「正在检索」 */
  onQueryChange(next) {
    window.clearTimeout(this.runTimer);
    const changed = next.trim() !== this.query.trim();
    this.query = next;
    if (!changed) return;
    this.page = 1;
    this.invalidate();
    if (!this.query.trim()) {
      this.results = null;
      this.renderResults();
      return;
    }
    this.results = null;
    this.showPending();
    this.runTimer = window.setTimeout(() => void this.run(), DEBOUNCE_FULL);
  }
  /** 回车等「立刻要结果」的场合：不防抖，直接开跑 */
  runNow(next) {
    window.clearTimeout(this.runTimer);
    if (next !== void 0) this.query = next;
    this.page = 1;
    this.invalidate();
    if (!this.query.trim()) {
      this.results = null;
      this.renderResults();
      return;
    }
    void this.run();
  }
  focusScopeFilter() {
    window.setTimeout(() => {
      var _a;
      return (_a = this.scopeFilterEl) == null ? void 0 : _a.focus();
    }, 0);
  }
  /** 让正在进行的检索立刻作废（不再读文件、不再刷进度、结果不渲染） */
  invalidate() {
    var _a, _b;
    this.token++;
    this.resetScroll();
    this.partialAt = 0;
    this.partialHits = null;
    this.partialInfo = null;
    (_a = this.progressEl) == null ? void 0 : _a.addClass("lsr-hidden");
    if (this.progressFill) this.progressFill.style.removeProperty("width");
    (_b = this.progressLabel) == null ? void 0 : _b.setText("");
  }
  /**
   * 新一轮检索：整条链路回到顶部。
   * 不能指望「清空内容后浏览器自己把 scrollTop 归零」—— 列表刚被清空、新结果又马上填回来时
   * 浏览器还没走过一次布局，滚动位置会原样留着，看起来就像还停在上一次搜索的地方。
   * 有的主题让外层（view-content 等）承担滚动，所以一路往上都复位，别只清列表自己。
   */
  resetScroll() {
    let el = this.listEl;
    while (el) {
      if (el.scrollTop) el.scrollTop = 0;
      el = el.parentElement;
    }
  }
  /** 内容还没铺满视口时不算「在底部」：没有可滚的，更没什么可跟随的 */
  canScroll(box) {
    return box.scrollHeight - box.clientHeight >= 40;
  }
  showPending() {
    var _a;
    const box = this.listEl;
    if (!box) return;
    box.empty();
    (_a = this.fixedEl) == null ? void 0 : _a.empty();
    box.scrollTop = 0;
    this.syncMorePill();
    const q = this.query.trim();
    box.createDiv({ cls: "lss-hint", text: `\u6B63\u5728\u68C0\u7D22\u300C${q}\u300D\u2026` });
  }
  // ---------------------------------------------------------------- 渲染
  render() {
    const root = this.root;
    if (!root) return;
    window.clearTimeout(this.runTimer);
    this.token++;
    this.partialAt = 0;
    this.partialHits = null;
    this.partialInfo = null;
    this.closeScopePanel();
    root.empty();
    this.pruneScopes();
    this.scopeRows.clear();
    this.scopeListEl = null;
    this.scopeSumEl = null;
    this.scopeResetEl = null;
    this.indexEl = root.createDiv({ cls: "lss-index-status" });
    this.renderIndexStatus();
    this.progressEl = root.createDiv({ cls: "lss-progress lsr-hidden" });
    this.progressLabel = this.progressEl.createDiv({ cls: "lss-progress-label", text: "" });
    const track = this.progressEl.createDiv({ cls: "lss-progress-track" });
    this.progressFill = track.createDiv({ cls: "lss-progress-fill" });
    this.fixedEl = root.createDiv({ cls: "lss-fixed" });
    this.listEl = root.createDiv({ cls: "lss-results" });
    this.moreEl = root.createDiv({ cls: "lss-more lsr-hidden" });
    this.moreEl.addEventListener("click", () => this.scrollToBottom());
    this.listEl.addEventListener("scroll", () => this.syncMorePill());
    this.renderResults();
    if (this.query.trim() && !this.results) window.setTimeout(() => void this.run(), 0);
  }
  /**
   * 索引状态条：侧栏很窄，只说「建好没 / 多少篇」。
   * 体积、更新时间与更新按钮都放设置页，不在这里堆一长串。
   */
  renderIndexStatus() {
    const el = this.indexEl;
    if (!el) return;
    const s = this.indexStatus;
    let text;
    let extra = "";
    if (s.state === "building") {
      const pct = s.total ? Math.round(s.done / s.total * 100) : 0;
      text = `\u6B63\u5728\u5EFA\u7ACB\u7D22\u5F15\uFF1A${s.done} / ${s.total}\uFF08${pct}%\uFF09`;
      extra = " is-building";
    } else if (s.state === "ready") {
      text = `\u2713 \u7D22\u5F15\u5DF2\u5C31\u7EEA\uFF08${s.docs} \u7BC7\uFF09`;
      extra = " is-ready";
    } else if (s.state === "unavailable") {
      text = "\u7D22\u5F15\u4E0D\u53EF\u7528\uFF0C\u68C0\u7D22\u4F1A\u626B\u63CF\u5168\u5E93";
      extra = " is-off";
    } else {
      text = "\u7D22\u5F15\u51C6\u5907\u4E2D\u2026\uFF08\u540E\u53F0\u81EA\u52A8\u5EFA\u7ACB\uFF09";
    }
    el.className = "lss-index-status" + extra;
    el.setText(text);
  }
  // ---------------------------------------------------------------- 范围（多选）
  /**
   * 按书库分别建树，顺序跟左侧书库一致；同名目录只算一个范围。
   * 面板只展示分组，范围本身仍按 rel 记账，老设置无需迁移。
   */
  scopeGroups() {
    var _a, _b;
    const roots = (_a = this.plugin.settings.dataRoots) != null ? _a : [];
    const names = (_b = this.plugin.settings.dataRootNames) != null ? _b : [];
    const groups = [];
    const seen = /* @__PURE__ */ new Set();
    const collect = (books, label) => {
      const tree = this.plugin.library.buildTreeOf(books);
      const nodes = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (c.count === 0) continue;
          if (!seen.has(c.rel)) {
            seen.add(c.rel);
            nodes.push(c);
          }
          walk(c);
        }
      };
      walk(tree);
      if (nodes.length) groups.push({ name: label, nodes });
    };
    roots.forEach((root, i) => {
      collect(
        this.plugin.library.books.filter((b) => this.plugin.library.rootIndexOf(b) === i),
        rootDisplayName(root, names[i])
      );
    });
    const orphans = this.plugin.library.books.filter(
      (b) => this.plugin.library.rootIndexOf(b) < 0
    );
    if (orphans.length) collect(orphans, "\u5176\u4ED6");
    return groups;
  }
  /** 去掉已经不存在的目录（改过库结构后老设置可能失效），顺手把嵌套范围收成最上层 */
  pruneScopes() {
    const groups = this.scopeGroups();
    this.scopeGroupsCache = groups;
    const nodes = groups.reduce((all, g) => all.concat(g.nodes), []);
    this.scopeNodeCache = nodes;
    this.scopeTree = null;
    const valid = new Set(nodes.map((n) => n.rel));
    const kept = this.scopes.filter((s) => valid.has(s));
    const next = this.collapseScopes(this.checkedSet(kept));
    if (next.join("\n") !== this.scopes.join("\n")) this.scopes = next;
  }
  books() {
    return this.plugin.library.booksInScopes(this.scopes);
  }
  scopeLabel() {
    var _a;
    const n = this.scopes.length;
    if (!n) return "\u5168\u5E93";
    if (n === 1) return (_a = this.scopes[0].split("/").pop()) != null ? _a : this.scopes[0];
    return `${n} \u4E2A\u8303\u56F4`;
  }
  /**
   * 视图把搜索框右边的「范围」图标按钮交进来。
   * 面板贴它弹出，徽标与选中态也都画在它身上。
   */
  bindScopeButton(anchor, badge) {
    if (this.scopeAnchorEl && this.scopeAnchorEl !== anchor) this.closeScopePanel();
    this.scopeAnchorEl = anchor;
    this.scopeBadgeEl = badge != null ? badge : null;
    this.syncScopeButton();
  }
  /** 点图标按钮：开／关浮窗 */
  toggleScopePanel(anchor) {
    if (this.scopeOpen) {
      this.closeScopePanel();
      return;
    }
    if (anchor) this.scopeAnchorEl = anchor;
    this.openScopePanel();
  }
  /**
   * 浮窗挂在 activeDocument.body 上、position: fixed：
   * 侧栏再矮、再窄也挤不到它，也不会被侧栏的 overflow 裁掉。
   * 定位（贴按钮 / 翻到上方 / 矮窗口撑满）统一由 float.ts 处理。
   */
  openScopePanel() {
    var _a;
    const anchor = this.scopeAnchorEl;
    if (!anchor || !anchor.isConnected) return;
    (_a = this.scopeFloat) == null ? void 0 : _a.close();
    const float = openFloat({
      anchor,
      cls: "lss-scope-pop",
      label: "\u68C0\u7D22\u8303\u56F4",
      width: 316,
      onClose: () => this.resetScopePanel()
    });
    this.scopeFloat = float;
    this.scopePanelEl = float.el;
    this.scopeOpen = true;
    this.scopeExpanded.clear();
    this.scopeFilter = "";
    this.fillScopePanel();
    float.reposition();
    if (!import_obsidian3.Platform.isMobile) this.focusScopeFilter();
    this.syncScopeButton();
  }
  closeScopePanel() {
    if (this.scopeFloat) {
      this.scopeFloat.close();
      return;
    }
    this.resetScopePanel();
  }
  /** 浮窗已从 DOM 摘掉：把引用与状态收拾干净（按钮高亮也跟着变） */
  resetScopePanel() {
    const had = this.scopeOpen || !!this.scopePanelEl;
    this.scopeFloat = null;
    this.scopeOpen = false;
    this.scopePanelEl = null;
    this.scopeChipsEl = null;
    this.scopeFilterEl = null;
    this.scopeListEl = null;
    this.scopeSumEl = null;
    this.scopeResetEl = null;
    this.scopeRows.clear();
    this.scopeGroupBoxes = [];
    this.scopeFilter = "";
    if (had) this.syncScopeButton();
  }
  /** 已选范围：浮窗下方的一排标签，× 摘掉其中一个；空的时候整行收起 */
  renderChips() {
    const chips = this.scopeChipsEl;
    if (!chips) return;
    chips.empty();
    chips.toggleClass("is-empty", !this.scopes.length);
    for (const rel of this.scopes) {
      const chip = chips.createSpan({ cls: "lss-chip", attr: { title: rel } });
      chip.createSpan({ cls: "lss-chip-name", text: rel.split("/").pop() || rel });
      const x = chip.createEl("button", {
        cls: "lss-chip-x clickable-icon",
        attr: { "aria-label": `\u628A\u300C${rel}\u300D\u79FB\u51FA\u68C0\u7D22\u8303\u56F4`, title: "\u79FB\u51FA\u8303\u56F4" }
      });
      setPluginIcon(x, "x", "\xD7");
      x.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.commitScopes(this.scopes.filter((s) => s !== rel));
      });
    }
  }
  /** 篇数、合计、「全库」是否可点、按钮上的徽标：改完范围统一刷这几处 */
  syncScopeChrome() {
    const n = this.scopes.length;
    const count = n ? this.books().length : this.plugin.library.books.length;
    if (this.scopeSumEl) {
      this.scopeSumEl.setText(n ? `\u5DF2\u9009 ${n} \u4E2A\u76EE\u5F55 \xB7 ${count} \u7BC7` : `\u5168\u5E93 \xB7 ${count} \u7BC7`);
    }
    if (this.scopeResetEl) this.scopeResetEl.disabled = n === 0;
    this.syncScopeButton();
  }
  /** 搜索框右边那个图标按钮：选中态、徽标数字、无障碍标签 */
  syncScopeButton() {
    const n = this.scopes.length;
    const count = n ? this.books().length : this.plugin.library.books.length;
    if (this.scopeBadgeEl) {
      this.scopeBadgeEl.setText(n > 9 ? "9+" : String(n));
      this.scopeBadgeEl.toggleClass("is-empty", n === 0);
    }
    const btn = this.scopeAnchorEl;
    if (!btn) return;
    btn.toggleClass("is-active", n > 0);
    btn.setAttr("aria-expanded", this.scopeOpen ? "true" : "false");
    const label = n ? `\u68C0\u7D22\u8303\u56F4\uFF1A${n} \u4E2A\u76EE\u5F55\uFF0C\u5171 ${count} \u7BC7` : `\u68C0\u7D22\u8303\u56F4\uFF1A\u5168\u5E93\uFF0C\u5171 ${count} \u7BC7`;
    btn.setAttr("aria-label", label);
    btn.setAttr("title", label);
  }
  fillScopePanel() {
    const panel = this.scopePanelEl;
    if (!panel) return;
    panel.empty();
    this.scopeRows.clear();
    const head = panel.createDiv({ cls: "lss-scope-head" });
    head.createSpan({ cls: "lss-scope-title", text: "\u68C0\u7D22\u8303\u56F4" });
    const reset = head.createEl("button", {
      cls: "lss-scope-reset",
      text: "\u5168\u5E93",
      attr: { title: "\u6E05\u7A7A\u8303\u56F4\uFF0C\u68C0\u7D22\u6574\u4E2A\u4E66\u5E93" }
    });
    reset.addEventListener("click", () => this.commitScopes([]));
    this.scopeResetEl = reset;
    const search = panel.createDiv({ cls: "lss-scope-search" });
    setPluginIcon(search.createSpan({ cls: "lss-scope-search-ic" }), "search", "\u2315");
    const filter = search.createEl("input", {
      cls: "lss-scope-filter",
      attr: { type: "text", placeholder: "\u7B5B\u9009\u5206\u7C7B\u6216\u76EE\u5F55\u2026", spellcheck: "false" }
    });
    filter.value = this.scopeFilter;
    this.scopeFilterEl = filter;
    filter.addEventListener("input", () => {
      this.scopeFilter = filter.value;
      this.renderScopeList();
    });
    filter.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      this.closeScopePanel();
    });
    attachClearButton(search, filter);
    this.scopeListEl = panel.createDiv({ cls: "lss-scope-list" });
    const picked = panel.createDiv({ cls: "lss-scope-picked" });
    this.scopeSumEl = picked.createDiv({ cls: "lss-scope-sum" });
    this.scopeChipsEl = picked.createDiv({ cls: "lss-chips" });
    this.renderChips();
    const foot = panel.createDiv({ cls: "lss-scope-foot" });
    foot.createSpan({ cls: "lss-scope-tip", text: "\u52FE\u9009\u7236\u76EE\u5F55\uFF0C\u5176\u4E0B\u5B50\u76EE\u5F55\u4E00\u5E76\u8BA1\u5165" });
    const done = foot.createEl("button", { cls: "lss-scope-done", text: "\u5B8C\u6210" });
    done.addEventListener("click", () => this.closeScopePanel());
    const groups = this.scopeGroups();
    this.scopeGroupsCache = groups;
    this.scopeNodeCache = groups.reduce((all, g) => all.concat(g.nodes), []);
    this.scopeTree = null;
    this.renderScopeList();
    this.syncScopeChrome();
  }
  /**
   * 目录树：默认只铺一级，点开才往下走；筛选时自动展开到命中项。
   * 层级靠缩进 + 三角，不再把几百个目录一次摊平 —— 那样根本看不出谁属于谁。
   */
  renderScopeList() {
    const list = this.scopeListEl;
    if (!list) return;
    const keep = list.scrollTop;
    list.empty();
    this.scopeRows.clear();
    this.scopeGroupBoxes = [];
    const nodes = this.scopeNodeCache;
    const { kids } = this.treeIndex();
    const checked = this.checkedSet();
    const q = this.scopeFilter.trim().toLowerCase();
    const shown = /* @__PURE__ */ new Set();
    if (q) {
      for (const n of nodes) {
        if (!n.rel.toLowerCase().includes(q)) continue;
        let cur = n.rel;
        while (cur) {
          shown.add(cur);
          cur = this.parentOf(cur);
        }
      }
    }
    const addRow = (host, node, depth, hasKids) => {
      const on = checked.has(node.rel);
      const row = host.createDiv({
        cls: "lss-scope-row" + (depth ? " is-child" : "") + (hasKids ? " has-kids" : "") + (on ? " is-checked" : ""),
        attr: {
          role: "checkbox",
          "aria-checked": on ? "true" : "false",
          tabindex: "0"
        }
      });
      row.style.paddingLeft = 6 + depth * 18 + "px";
      const caret = row.createSpan({ cls: "lss-scope-caret" });
      if (hasKids && !q) {
        const open = this.scopeExpanded.has(node.rel);
        setPluginIcon(caret, open ? "chevron-down" : "chevron-right", open ? "\u25BE" : "\u25B8");
        caret.setAttr("title", open ? "\u6536\u8D77\u5B50\u76EE\u5F55" : "\u5C55\u5F00\u5B50\u76EE\u5F55");
        caret.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (open) this.scopeExpanded.delete(node.rel);
          else this.scopeExpanded.add(node.rel);
          this.renderScopeList();
        });
      }
      const box = row.createDiv({ cls: "lss-scope-box" });
      box.setText(on ? "\u2713" : "");
      row.createSpan({ cls: "lss-scope-name", text: node.name });
      row.createSpan({ cls: "lss-scope-count", text: String(node.count) });
      row.addEventListener("click", () => this.toggleScope(node.rel));
      row.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        this.toggleScope(node.rel);
      });
      this.scopeRows.set(node.rel, { row, box });
    };
    const walk = (host, items, depth) => {
      var _a, _b;
      for (const node of items) {
        if (q && !shown.has(node.rel)) continue;
        const childCount = ((_a = kids.get(node.rel)) != null ? _a : []).length;
        addRow(host, node, depth, childCount > 0);
        if (childCount && (q || this.scopeExpanded.has(node.rel))) {
          walk(host, (_b = kids.get(node.rel)) != null ? _b : [], depth + 1);
        }
      }
    };
    const groups = this.scopeGroupsCache.length ? this.scopeGroupsCache : [{ name: "\u4E66\u5E93", nodes }];
    const allRels = new Set(nodes.map((n) => n.rel));
    let shownGroups = 0;
    for (const g of groups) {
      if (q && !g.nodes.some((n) => shown.has(n.rel))) continue;
      const tops = g.nodes.filter((n) => !allRels.has(this.parentOf(n.rel)));
      const rels = /* @__PURE__ */ new Set();
      for (const n of tops.length ? tops : g.nodes) {
        rels.add(n.rel);
        for (const d of this.descendants(n.rel)) rels.add(d);
      }
      const ids = Array.from(rels);
      const state = this.scopeGroupState(ids, checked);
      const head = list.createDiv({
        cls: "lss-scope-root" + (shownGroups++ ? "" : " is-first") + (state === "all" ? " is-checked" : state === "some" ? " is-partial" : ""),
        attr: {
          role: "checkbox",
          "aria-checked": state === "all" ? "true" : state === "some" ? "mixed" : "false",
          tabindex: "0",
          title: state === "all" ? "\u53D6\u6D88\u6574\u4E2A\u4E66\u5E93" : "\u5168\u9009\u6574\u4E2A\u4E66\u5E93"
        }
      });
      const box = head.createDiv({ cls: "lss-scope-root-box" });
      box.setText(state === "all" ? "\u2713" : state === "some" ? "\u2013" : "");
      head.createSpan({ cls: "lss-scope-root-name", text: g.name });
      head.createSpan({
        cls: "lss-scope-root-count",
        text: `${g.nodes.length} \u7C7B`,
        attr: { title: "\u8BE5\u4E66\u5E93\u7684\u5206\u7C7B\u6570" }
      });
      head.addEventListener("click", () => this.toggleScopeGroup(ids));
      head.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        this.toggleScopeGroup(ids);
      });
      this.scopeGroupBoxes.push({ head, box, rels: ids });
      walk(list, tops, 0);
    }
    if (!list.querySelector(".lss-scope-row")) {
      list.createDiv({
        cls: "lss-hint",
        text: q ? `\u6CA1\u6709\u5339\u914D\u300C${this.scopeFilter.trim()}\u300D\u7684\u76EE\u5F55` : "\u4E66\u5E93\u91CC\u8FD8\u6CA1\u6709\u5206\u7C7B\u76EE\u5F55"
      });
    }
    list.scrollTop = keep;
  }
  parentOf(rel) {
    return rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
  }
  /** 目录树的父子索引（只含面板里真显示的目录）；换缓存时一起失效 */
  treeIndex() {
    if (!this.scopeNodeCache.length) {
      const groups = this.scopeGroups();
      this.scopeGroupsCache = groups;
      this.scopeNodeCache = groups.reduce((all, g) => all.concat(g.nodes), []);
    }
    if (this.scopeTree) return this.scopeTree;
    const kids = /* @__PURE__ */ new Map();
    const parent = /* @__PURE__ */ new Map();
    for (const n of this.scopeNodeCache) {
      const p = this.parentOf(n.rel);
      parent.set(n.rel, p);
      const arr = kids.get(p);
      if (arr) arr.push(n);
      else kids.set(p, [n]);
    }
    this.scopeTree = { kids, parent };
    return this.scopeTree;
  }
  /** 所有下级（不含自己） */
  descendants(rel) {
    const { kids } = this.treeIndex();
    const out = [];
    const walk = (r) => {
      var _a;
      for (const k of (_a = kids.get(r)) != null ? _a : []) {
        out.push(k.rel);
        walk(k.rel);
      }
    };
    walk(rel);
    return out;
  }
  /** 真正勾上的目录：scopes 展开成子树，再把「子目录全选」的父目录回卷上来 */
  checkedSet(from = this.scopes) {
    var _a;
    const { kids } = this.treeIndex();
    const on = /* @__PURE__ */ new Set();
    const add = (rel) => {
      var _a2;
      if (on.has(rel)) return;
      on.add(rel);
      for (const k of (_a2 = kids.get(rel)) != null ? _a2 : []) add(k.rel);
    };
    for (const s of from) add(s);
    const byDepth = this.scopeNodeCache.map((n) => ({ n, d: n.rel.split("/").length })).sort((a, b) => b.d - a.d);
    for (const { n } of byDepth) {
      const ks = (_a = kids.get(n.rel)) != null ? _a : [];
      if (ks.length && ks.every((k) => on.has(k.rel))) on.add(n.rel);
    }
    return on;
  }
  /** 反过来只留最上层：父目录勾上就不必再单列它的子目录，标签才不会炸成一片 */
  collapseScopes(on) {
    var _a, _b;
    const { parent } = this.treeIndex();
    const out = [];
    for (const rel of on) {
      let a = (_a = parent.get(rel)) != null ? _a : "";
      let covered = false;
      while (a) {
        if (on.has(a)) {
          covered = true;
          break;
        }
        a = (_b = parent.get(a)) != null ? _b : "";
      }
      if (!covered) out.push(rel);
    }
    return out.sort(naturalCompare);
  }
  /**
   * 勾一个目录＝整棵子树一起勾，取消也一样。
   * 之后往上核对：子目录全勾上就带上父目录，缺一个就把父目录摘掉。
   */
  toggleScope(rel) {
    var _a, _b, _c;
    const on = this.checkedSet();
    const off = on.has(rel);
    const subs = this.descendants(rel);
    for (const p of [rel, ...subs]) {
      if (off) on.delete(p);
      else on.add(p);
    }
    if (!off && subs.length) this.scopeExpanded.add(rel);
    const { kids, parent } = this.treeIndex();
    let a = (_a = parent.get(rel)) != null ? _a : "";
    while (a) {
      const ks = (_b = kids.get(a)) != null ? _b : [];
      if (ks.length && ks.every((k) => on.has(k.rel))) on.add(a);
      else on.delete(a);
      a = (_c = parent.get(a)) != null ? _c : "";
    }
    this.commitScopes(this.collapseScopes(on));
  }
  /** 整个书库的勾选状态：一个都没勾 / 勾了一部分 / 全勾 */
  scopeGroupState(rels, on) {
    const hits = rels.reduce((n, r) => n + (on.has(r) ? 1 : 0), 0);
    if (!hits) return "none";
    return hits === rels.length ? "all" : "some";
  }
  /** 点书库头：没全勾就整库选上，已经全勾就整库取消 */
  toggleScopeGroup(rels) {
    var _a, _b, _c;
    if (!rels.length) return;
    const on = this.checkedSet();
    const all = rels.every((r) => on.has(r));
    for (const r of rels) {
      if (all) on.delete(r);
      else on.add(r);
    }
    const { kids, parent } = this.treeIndex();
    const seen = /* @__PURE__ */ new Set();
    for (const r of rels) {
      let a = (_a = parent.get(r)) != null ? _a : "";
      while (a && !seen.has(a)) {
        seen.add(a);
        const ks = (_b = kids.get(a)) != null ? _b : [];
        if (ks.length && ks.every((k) => on.has(k.rel))) on.add(a);
        else on.delete(a);
        a = (_c = parent.get(a)) != null ? _c : "";
      }
    }
    this.commitScopes(this.collapseScopes(on));
  }
  syncScopePanel() {
    const on = this.checkedSet();
    for (const [rel, { row, box }] of this.scopeRows) {
      const checked = on.has(rel);
      row.toggleClass("is-checked", checked);
      row.setAttr("aria-checked", checked ? "true" : "false");
      box.setText(checked ? "\u2713" : "");
    }
    for (const { head, box, rels } of this.scopeGroupBoxes) {
      const state = this.scopeGroupState(rels, on);
      head.toggleClass("is-checked", state === "all");
      head.toggleClass("is-partial", state === "some");
      head.setAttr("aria-checked", state === "all" ? "true" : state === "some" ? "mixed" : "false");
      head.setAttr("title", state === "all" ? "\u53D6\u6D88\u6574\u4E2A\u4E66\u5E93" : "\u5168\u9009\u6574\u4E2A\u4E66\u5E93");
      box.setText(state === "all" ? "\u2713" : state === "some" ? "\u2013" : "");
    }
  }
  commitScopes(next) {
    const list = this.collapseScopes(this.checkedSet(next.filter(Boolean)));
    this.scopes = list;
    this.plugin.settings.searchScopes = list.slice();
    void this.plugin.saveSettings();
    this.renderChips();
    this.syncScopeChrome();
    this.syncScopePanel();
    this.page = 1;
    window.clearTimeout(this.runTimer);
    this.invalidate();
    if (!this.query.trim()) {
      this.results = null;
      this.renderResults();
      return;
    }
    this.results = null;
    this.showPending();
    void this.run();
  }
  // ---------------------------------------------------------------- 检索
  async run() {
    var _a, _b, _c, _d, _e, _f, _g;
    if (!this.listEl) return;
    const q = this.query.trim();
    const token = ++this.token;
    if (!q) {
      this.results = null;
      this.renderResults();
      return;
    }
    const books = this.books();
    this.partialAt = 0;
    const candidate = (_b = (_a = this.plugin.searchIndex) == null ? void 0 : _a.candidates(q, books)) != null ? _b : null;
    const scan = candidate ? books.filter((b) => candidate.has(b.path)) : books;
    this.results = null;
    this.partialHits = null;
    this.partialInfo = null;
    this.listEl.empty();
    (_c = this.fixedEl) == null ? void 0 : _c.empty();
    this.listEl.createDiv({
      cls: "lss-hint",
      text: `\u6B63\u5728\u68C0\u7D22\u300C${q}\u300D\u2026\uFF08${scan.length} \u7BC7${candidate ? "\u5019\u9009" : ""}\uFF09`
    });
    (_d = this.progressEl) == null ? void 0 : _d.removeClass("lsr-hidden");
    if (this.progressFill) this.progressFill.style.removeProperty("width");
    (_e = this.progressLabel) == null ? void 0 : _e.setText(`0 / ${scan.length}\uFF080%\uFF09`);
    const hits = await fullTextSearch(q, scan, (b) => this.plugin.library.read(b), {
      limit: 2e3,
      cancelled: () => token !== this.token,
      onProgress: (done, total) => {
        var _a2;
        if (token !== this.token) return;
        const pct = total ? Math.round(done / total * 100) : 0;
        if (this.progressFill) this.progressFill.style.width = pct + "%";
        (_a2 = this.progressLabel) == null ? void 0 : _a2.setText(`${done} / ${total}\uFF08${pct}%\uFF09`);
      },
      // 边搜边出：先把手上的命中显示出来，别让人对着进度条干等
      onHits: (partial, done, total) => {
        if (token !== this.token) return;
        this.renderPartial(partial, done, total);
      }
    });
    if (token !== this.token) return;
    if (q !== this.query.trim()) return;
    if (!((_f = this.listEl) == null ? void 0 : _f.isConnected)) return;
    (_g = this.progressEl) == null ? void 0 : _g.addClass("lsr-hidden");
    this.partialHits = null;
    this.partialInfo = null;
    this.results = hits;
    this.renderResults(void 0, true);
  }
  /**
   * 边搜边显：把手上的命中先铺出来。
   * 节流到 ~320ms（每命中一条都重排整页太费）。重绘时**不跟着新结果往下走**：
   * 停在哪条就还在哪条，底部长出来的新结果交给右下角那个「↓ 还有 N 条」——
   * 搜索还没结束时列表一直在长，自动跟随会把正在看的内容一次次顶走。
   */
  renderPartial(hits, done, total) {
    const box = this.listEl;
    if (!box || !hits.length) return;
    const now = Date.now();
    if (this.partialAt && now - this.partialAt < 320) return;
    this.partialAt = now;
    this.partialHits = hits;
    this.partialInfo = { done, total };
    this.page = 1;
    this.renderResults({ hits, done, total }, true);
  }
  /** 贴住底部：跳到底部看最新的那批结果（点「还有 N 条」时用） */
  scrollToBottom() {
    const box = this.listEl;
    if (!box) return;
    if (!this.canScroll(box)) return;
    const go = () => {
      box.scrollTop = box.scrollHeight;
    };
    go();
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => {
        if (box.isConnected) go();
        this.syncMorePill();
      });
    }
    this.syncMorePill();
  }
  /**
   * 右下角的小提示：视口下面还压着多少条。
   * 不看「跟不跟随」，只看「有没有没看到的」—— 在顶部时不显示（那是正常的长列表）。
   */
  syncMorePill() {
    const pill = this.moreEl;
    const box = this.listEl;
    if (!pill) return;
    if (!box || !this.partialInfo || !this.canScroll(box) || box.scrollTop <= 8) {
      pill.addClass("lsr-hidden");
      return;
    }
    const bottom = box.scrollTop + box.clientHeight;
    let below = 0;
    for (const row of Array.from(box.querySelectorAll(".lss-hit"))) {
      if (row.offsetTop >= bottom - 4) below++;
    }
    if (!below) {
      pill.addClass("lsr-hidden");
      return;
    }
    pill.setText(`\u2193 \u8FD8\u6709 ${below} \u6761`);
    pill.removeClass("lsr-hidden");
  }
  // ---------------------------------------------------------------- 排序
  /** 书库里的原始顺序，作为「书库顺序」与相关度并列时的次序 */
  orderIndex() {
    const map = /* @__PURE__ */ new Map();
    this.plugin.library.books.forEach((b, i) => map.set(b.path, i));
    return map;
  }
  sortedHits(hits) {
    const idx = this.orderIndex();
    const at = (h) => {
      var _a;
      return (_a = idx.get(h.book.path)) != null ? _a : Number.MAX_SAFE_INTEGER;
    };
    const list = hits.slice();
    if (this.sort === "lib") {
      list.sort((a, b) => at(a) - at(b));
    } else {
      list.sort((a, b) => b.count - a.count || at(a) - at(b));
    }
    return list;
  }
  // ---------------------------------------------------------------- 结果
  renderResults(partialArg, keepScroll = false) {
    var _a, _b, _c, _d, _e, _f;
    const box = this.listEl;
    if (!box) return;
    const anchor = keepScroll ? this.captureAnchor(box) : null;
    if (!keepScroll) this.resetScroll();
    box.empty();
    (_a = this.fixedEl) == null ? void 0 : _a.empty();
    const q = this.query.trim();
    const terms = parseTerms(q);
    const partial = partialArg != null ? partialArg : this.partialInfo && this.partialHits ? { hits: this.partialHits, done: this.partialInfo.done, total: this.partialInfo.total } : void 0;
    if (!q) {
      const noLib = !((_b = this.plugin.settings.dataRoots) != null ? _b : []).length;
      box.createDiv({
        cls: "lss-hint",
        text: noLib ? "\u8FD8\u6CA1\u6709\u6DFB\u52A0\u4E66\u5E93\u3002\u5148\u5230\u300C\u4E66\u5E93\u300D\u9875\u70B9\u53F3\u4E0A\u89D2\u9F7F\u8F6E\uFF0C\u6216\u76F4\u63A5\u5728\u5217\u8868\u91CC\u70B9\u300C\u6DFB\u52A0\u4E66\u5E93\u300D\uFF0C\u6307\u5B9A\u4E00\u4E2A\u653E md \u6587\u6863\u7684\u6587\u4EF6\u5939\uFF0C\u518D\u56DE\u6765\u68C0\u7D22\u3002" : `\u5728\u4E0A\u9762\u7684\u8F93\u5165\u6846\u91CC\u8F93\u5165\u5173\u952E\u8BCD\u5E76\u56DE\u8F66\uFF0C\u5728\u300C${this.scopeLabel()}\u300D\u5185\u68C0\u7D22\u6B63\u6587\u3002\u591A\u4E2A\u5173\u952E\u8BCD\u7528\u7A7A\u683C\u9694\u5F00\u3002`
      });
      this.syncMorePill();
      return;
    }
    const raw = partial ? partial.hits : this.results;
    if (!raw) {
      this.syncMorePill();
      return;
    }
    if (!raw.length) {
      box.createDiv({ cls: "lss-hint", text: `\u6CA1\u6709\u627E\u5230\u300C${q}\u300D\u3002` });
      if (terms.length > 1) {
        box.createDiv({
          cls: "lss-hint-dim",
          text: `\u5F53\u524D\u8981\u6C42\u540C\u65F6\u5305\u542B\uFF1A${terms.map((t) => `\u300C${t}\u300D`).join(" ")}\uFF0C\u53EF\u51CF\u5C11\u5173\u952E\u8BCD\u6216\u6362\u4E2A\u8BF4\u6CD5\u3002`
        });
      }
      this.syncMorePill();
      return;
    }
    const hits = this.sortedHits(raw);
    const pageCount = Math.max(1, Math.ceil(hits.length / PAGE_SIZE));
    if (partial) {
      this.page = 1;
    } else if (anchor) {
      this.page = Math.min(pageCount, Math.max(1, Math.floor(anchor.index / PAGE_SIZE) + 1));
    }
    if (this.page > pageCount) this.page = pageCount;
    if (this.page < 1) this.page = 1;
    const from = (this.page - 1) * PAGE_SIZE;
    const slice = partial ? hits.slice(0, PARTIAL_MAX) : hits.slice(from, from + PAGE_SIZE);
    const totalMentions = hits.reduce((s, h) => s + h.count, 0);
    const fixed = (_c = this.fixedEl) != null ? _c : box;
    const head = fixed.createDiv({ cls: "lss-results-head" });
    const info = head.createDiv({ cls: "lss-results-info" });
    info.createSpan({ cls: "lss-results-n", text: `${hits.length} \u7BC7` });
    if (partial) {
      info.createSpan({
        cls: "lss-results-live",
        text: `\u68C0\u7D22\u4E2D ${partial.done}/${partial.total}`
      });
    }
    if (totalMentions) {
      info.createSpan({ cls: "lss-results-extra", text: `${totalMentions} \u5904` });
    }
    if (terms.length > 1) {
      info.createSpan({ cls: "lss-results-extra", text: `${terms.length} \u8BCD` });
    }
    if (!partial && hits.length > PAGE_SIZE) {
      info.createSpan({
        cls: "lss-results-extra",
        text: `${from + 1}\u2013${Math.min(from + PAGE_SIZE, hits.length)}`
      });
    }
    const sortWrap = head.createDiv({
      cls: "lss-sort",
      attr: { role: "group", "aria-label": "\u6392\u5E8F\u65B9\u5F0F" }
    });
    const mkSort = (label, value, title) => {
      const b = sortWrap.createEl("button", {
        cls: "lss-sort-btn" + (this.sort === value ? " is-active" : ""),
        text: label,
        attr: { title, "aria-pressed": this.sort === value ? "true" : "false" }
      });
      b.addEventListener("click", () => {
        if (this.sort === value) return;
        this.sort = value;
        this.page = 1;
        this.resetScroll();
        this.renderResults();
      });
    };
    mkSort("\u4E66\u5E93\u5E8F", "lib", "\u6309\u5DE6\u4FA7\u4E66\u5E93\u7684\u76EE\u5F55\u4E0E\u4E66\u540D\u987A\u5E8F\uFF08\u9ED8\u8BA4\uFF09");
    mkSort("\u76F8\u5173\u5EA6", "rel", "\u547D\u4E2D\u5904\u6570\u591A\u7684\u6392\u524D\u9762\uFF0C\u540C\u5206\u6309\u4E66\u5E93\u987A\u5E8F");
    if (!partial && hits.length >= 2e3) {
      fixed.createDiv({ cls: "lss-results-warn", text: "\u5DF2\u8FBE 2000 \u7BC7\u4E0A\u9650\uFF0C\u5EFA\u8BAE\u7F29\u5C0F\u68C0\u7D22\u8303\u56F4" });
    }
    if (!partial && pageCount > 1) this.renderPager(fixed, pageCount);
    const currentPath = (_f = (_e = (_d = this.plugin).activeReaderPath) == null ? void 0 : _e.call(_d)) != null ? _f : "";
    for (const h of slice) {
      const row = box.createDiv({ cls: "lss-hit" });
      row.setAttr("data-path", h.book.path);
      row.toggleClass("is-current", !!currentPath && currentPath === h.book.path);
      appendHit(row.createDiv({ cls: "lss-hit-title" }), h.book.title, q);
      const meta = row.createDiv({ cls: "lss-hit-meta" });
      meta.createSpan({ text: h.book.cat });
      if (h.book.group) {
        meta.createSpan({ cls: "lss-dot", text: "\xB7" });
        meta.createSpan({ text: h.book.group });
      }
      if (h.heading) {
        meta.createSpan({ cls: "lss-dot", text: "\xB7" });
        meta.createSpan({ cls: "lss-hit-sec", text: h.heading });
      }
      if (h.count > 1) {
        meta.createSpan({ cls: "lss-dot", text: "\xB7" });
        meta.createSpan({ cls: "lss-hit-n", text: `${h.count} \u5904` });
      }
      if (h.snippet && h.ranges.length) {
        const sn = row.createDiv({ cls: "lss-snippet" });
        for (const part of snippetParts(h.snippet, h.ranges)) {
          if (part.mark) sn.createEl("mark", { text: part.text });
          else sn.appendText(part.text);
        }
      }
      row.setAttr("title", "\u5355\u51FB\u5207\u6362\u4E66\u7C4D \xB7 \u957F\u6309\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00");
      const opts = () => {
        var _a2;
        const first = h.ranges[0];
        const before = first ? h.snippet.slice(0, first.start).replace(/^…/, "") : "";
        return { query: q, context: before, line: (_a2 = h.line) != null ? _a2 : -1 };
      };
      const flash = () => {
        row.addClass("is-open");
        window.setTimeout(() => row.removeClass("is-open"), 800);
      };
      bindLongPress(
        row,
        () => {
          void this.plugin.openInNewTab(h.book, opts());
          flash();
        },
        () => {
          void this.plugin.activateReader(h.book, opts());
          flash();
          this.markCurrent(h.book.path);
        }
      );
    }
    if (partial && hits.length > slice.length) {
      box.createDiv({
        cls: "lss-hint-dim",
        text: `\u8FD8\u6709 ${hits.length - slice.length} \u6761\uFF0C\u68C0\u7D22\u7ED3\u675F\u540E\u53EF\u7FFB\u9875\u67E5\u770B`
      });
    }
    this.restoreAnchor(box, anchor, from);
    this.syncMorePill();
  }
  /** 记下列表视口顶部那一条是哪本书、离顶部多远（行高不一，按行算比按像素稳） */
  captureAnchor(box) {
    var _a;
    const rows = Array.from(box.querySelectorAll(".lss-hit"));
    if (!rows.length) return null;
    const top = box.scrollTop;
    if (top <= 0) return null;
    for (let i = 0; i < rows.length; i++) {
      const el = rows[i];
      if (el.offsetTop + el.offsetHeight > top) {
        return { path: (_a = el.getAttribute("data-path")) != null ? _a : "", index: i, delta: el.offsetTop - top };
      }
    }
    return null;
  }
  /**
   * 重画之后滚回原来那条。
   * `from` 是当前页起点：收尾时会切成按页显示，序号得换算成页内序号。
   */
  restoreAnchor(box, anchor, from = 0) {
    if (!anchor) return;
    const relative = anchor.index - from;
    const place = () => {
      const rows = Array.from(box.querySelectorAll(".lss-hit"));
      if (!rows.length) return;
      const byPath = anchor.path ? rows.find((r) => r.getAttribute("data-path") === anchor.path) : void 0;
      const el = byPath != null ? byPath : rows[Math.min(Math.max(0, relative), rows.length - 1)];
      if (!el) return;
      box.scrollTop = Math.max(0, el.offsetTop - anchor.delta);
    };
    place();
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => {
        if (box.isConnected) place();
        this.syncMorePill();
      });
    }
  }
  /** 切书后立刻把结果里的高亮挪过去，别等阅读器那边通知 */
  markCurrent(path) {
    var _a, _b;
    const rows = (_b = (_a = this.root) == null ? void 0 : _a.querySelectorAll(".lss-hit[data-path]")) != null ? _b : [];
    for (const row of Array.from(rows)) {
      row.toggleClass("is-current", !!path && row.getAttribute("data-path") === path);
    }
  }
  renderPager(box, pageCount) {
    const pager = box.createDiv({ cls: "lss-pager" });
    const step = (label, to, disabled, title) => {
      const b = pager.createEl("button", {
        cls: "lss-page-step" + (disabled ? " is-disabled" : ""),
        text: label,
        attr: { type: "button", title, "aria-label": title }
      });
      if (disabled) b.setAttr("disabled", "true");
      b.addEventListener("click", () => {
        if (disabled) return;
        this.goPage(to);
      });
    };
    step("\u2039", this.page - 1, this.page <= 1, "\u4E0A\u4E00\u9875");
    for (const p of this.pageWindow(pageCount)) {
      if (p === 0) {
        pager.createSpan({ cls: "lss-page-gap", text: "\u2026" });
        continue;
      }
      const b = pager.createEl("button", {
        cls: "lss-page-btn" + (p === this.page ? " is-active" : ""),
        text: String(p),
        attr: {
          type: "button",
          title: `\u7B2C ${p} \u9875`,
          "aria-label": `\u7B2C ${p} \u9875`,
          "aria-current": p === this.page ? "page" : "false"
        }
      });
      b.addEventListener("click", () => this.goPage(p));
    }
    step("\u203A", this.page + 1, this.page >= pageCount, "\u4E0B\u4E00\u9875");
  }
  /** 页码窗口：首页、末页、当前页左右各一，其余用 0 表示省略号 */
  pageWindow(pageCount) {
    const cur = this.page;
    const set = /* @__PURE__ */ new Set([1, pageCount, cur - 1, cur, cur + 1]);
    const pages = Array.from(set).filter((p) => p >= 1 && p <= pageCount).sort((a, b) => a - b);
    const out = [];
    let prev = 0;
    for (const p of pages) {
      if (prev && p - prev > 1) out.push(0);
      out.push(p);
      prev = p;
    }
    return out;
  }
  goPage(page) {
    this.page = page;
    this.renderResults();
    if (this.listEl) this.listEl.scrollTop = 0;
  }
};

// src/menu.ts
var openPop = null;
function onOutside(ev) {
  if (openPop && !openPop.contains(ev.target)) closePopup();
}
function onKey(ev) {
  if (ev.key === "Escape") closePopup();
}
function closePopup() {
  if (!openPop) return;
  openPop.remove();
  openPop = null;
  activeDocument.removeEventListener("mousedown", onOutside, true);
  activeDocument.removeEventListener("keydown", onKey, true);
  window.removeEventListener("resize", closePopup);
}
function showPopup(anchor, items, title, subtitle) {
  var _a;
  closePopup();
  if (!items.length) return;
  const pop = activeDocument.body.createDiv({ cls: "ls-pop" });
  openPop = pop;
  if (title) {
    const head = pop.createDiv({ cls: "ls-pop-head" });
    head.createDiv({ cls: "ls-pop-title", text: title });
    if (subtitle) head.createDiv({ cls: "ls-pop-sub", text: subtitle });
  }
  const list = pop.createDiv({ cls: "ls-pop-list" });
  for (const item of items) {
    if (item.sep) list.createDiv({ cls: "ls-pop-hr" });
    const row = list.createEl("button", {
      cls: "ls-pop-item" + (item.danger ? " is-danger" : ""),
      attr: { type: "button" }
    });
    setPluginIcon(row.createSpan({ cls: "ls-pop-ic" }), (_a = item.icon) != null ? _a : "dot", "\xB7");
    row.createSpan({ cls: "ls-pop-label", text: item.label });
    if (item.hint) row.createSpan({ cls: "ls-pop-hint", text: item.hint });
    row.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closePopup();
      void item.onClick();
    });
  }
  const rect = anchor.getBoundingClientRect();
  const box = pop.getBoundingClientRect();
  const vw = activeDocument.documentElement.clientWidth || window.innerWidth;
  const vh = activeDocument.documentElement.clientHeight || window.innerHeight;
  let left = rect.right - box.width;
  left = Math.max(6, Math.min(left, vw - box.width - 6));
  let top = rect.bottom + 4;
  if (top + box.height > vh - 6) top = Math.max(6, rect.top - box.height - 4);
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
  window.setTimeout(() => {
    activeDocument.addEventListener("mousedown", onOutside, true);
    activeDocument.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", closePopup);
  }, 0);
}

// src/suggest.ts
function foldersFromFiles(files, mdOnly = false) {
  var _a;
  const map = /* @__PURE__ */ new Map();
  for (const f of files) {
    if (!f || typeof f.path !== "string") continue;
    if (mdOnly && f.extension !== "md") continue;
    const parts = f.path.split("/");
    parts.pop();
    let cur = "";
    for (const seg of parts) {
      cur = cur ? cur + "/" + seg : seg;
      map.set(cur, ((_a = map.get(cur)) != null ? _a : 0) + 1);
    }
  }
  return Array.from(map.entries()).map(([path, count]) => ({ path, count })).sort((a, b) => naturalCompare(a.path, b.path));
}
function attachPathSuggest(input, host, dirs, configured = [], opts = {}) {
  var _a;
  const max = (_a = opts.max) != null ? _a : 40;
  const floating = opts.floating === true;
  const box = (floating ? activeDocument.body : host).createDiv({
    cls: "ls-path-ac lsr-hidden" + (floating ? " is-floating" : ""),
    attr: { role: "listbox" }
  });
  let items = [];
  let active = -1;
  let guarded = false;
  const onScrollAway = (ev) => {
    const target = ev.target;
    if (target && typeof target.nodeType === "number" && box.contains(target)) return;
    hide();
  };
  const dropGuards = () => {
    if (!guarded) return;
    guarded = false;
    window.removeEventListener("scroll", onScrollAway, true);
    window.removeEventListener("resize", onScrollAway);
  };
  const hide = () => {
    box.addClass("lsr-hidden");
    active = -1;
    dropGuards();
  };
  const pick = (path) => {
    input.value = path;
    hide();
    if (opts.onPick) opts.onPick(path);
    else input.dispatchEvent(new window.Event("change", { bubbles: true }));
  };
  const filter = () => {
    const added = (d) => configured.includes(d.path) ? 1 : 0;
    const q = input.value.trim().toLowerCase();
    if (!q) {
      return dirs.slice().sort((a, b) => added(a) - added(b) || naturalCompare(a.path, b.path)).slice(0, max);
    }
    const hit = [];
    for (const d of dirs) {
      const p = d.path.toLowerCase();
      const seg = p.slice(p.lastIndexOf("/") + 1);
      const rank = seg.startsWith(q) ? 0 : seg.includes(q) ? 1 : p.includes(q) ? 2 : -1;
      if (rank >= 0) hit.push({ item: d, rank });
    }
    hit.sort(
      (a, b) => a.rank - b.rank || added(a.item) - added(b.item) || naturalCompare(a.item.path, b.item.path)
    );
    return hit.slice(0, max).map((x) => x.item);
  };
  const markActive = () => {
    Array.from(box.children).forEach((el, i) => {
      const on = i === active;
      el.toggleClass("is-active", on);
      el.setAttr("aria-selected", on ? "true" : "false");
    });
    const cur = box.children[active];
    if (cur && typeof cur.scrollIntoView === "function") cur.scrollIntoView({ block: "nearest" });
  };
  const place = () => {
    if (!floating) return;
    const r = input.getBoundingClientRect();
    const h = box.getBoundingClientRect().height;
    const vw = activeDocument.documentElement.clientWidth || window.innerWidth;
    const vh = activeDocument.documentElement.clientHeight || window.innerHeight;
    const w = Math.max(180, Math.min(r.width, vw - 16));
    let top = r.top - h - 6;
    if (top < 6) top = Math.min(r.bottom + 4, vh - h - 6);
    box.style.width = `${Math.round(w)}px`;
    box.style.left = `${Math.round(Math.max(6, Math.min(r.left, vw - w - 6)))}px`;
    box.style.top = `${Math.round(Math.max(6, top))}px`;
  };
  const render = () => {
    items = filter();
    box.empty();
    if (!items.length) {
      hide();
      return;
    }
    if (active >= items.length) active = items.length - 1;
    items.forEach((d, i) => {
      const done = configured.includes(d.path);
      const row = box.createDiv({
        cls: "ls-path-ac-item" + (i === active ? " is-active" : "") + (done ? " is-configured" : ""),
        attr: {
          role: "option",
          "aria-selected": i === active ? "true" : "false",
          title: d.path
        }
      });
      setPluginIcon(row.createSpan({ cls: "ls-path-ac-ic" }), "folder", "\u25B8");
      row.createSpan({ cls: "ls-path-ac-path", text: d.path });
      row.createSpan({ cls: "ls-path-ac-count", text: done ? "\u5DF2\u6DFB\u52A0" : `${d.count} \u7BC7` });
      const take = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (box.classList.contains("lsr-hidden")) return;
        pick(d.path);
      };
      row.addEventListener("mousedown", take);
      row.addEventListener("click", take);
    });
    box.removeClass("lsr-hidden");
    place();
    if (floating && !guarded) {
      guarded = true;
      window.addEventListener("scroll", onScrollAway, true);
      window.addEventListener("resize", onScrollAway);
    }
  };
  input.addEventListener("focus", render);
  input.addEventListener("input", () => {
    active = -1;
    render();
  });
  input.addEventListener("blur", () => window.setTimeout(hide, 140));
  input.addEventListener("keydown", (e) => {
    const open = !box.classList.contains("lsr-hidden");
    if (!open) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        render();
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopImmediatePropagation();
      const step = e.key === "ArrowDown" ? 1 : -1;
      active = (active + step + items.length) % items.length;
      markActive();
    } else if (e.key === "Enter" || e.key === "Tab") {
      if (active < 0) {
        hide();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      pick(items[active].path);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      hide();
    }
  });
  return {
    hide,
    /** 输入框所在的面板被关掉/重绘时调用：把浮层和监听一起撤掉，别留在 body 上 */
    destroy: () => {
      hide();
      box.remove();
    }
  };
}

// src/cover.ts
var IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i;
function coverLink(raw) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (fm) {
    const hit = /^\s*(?:cover|封面)\s*:\s*(.+)$/im.exec(fm[1]);
    if (hit) {
      const value = hit[1].trim().replace(/^["']|["']$/g, "").trim();
      const wiki2 = /^\[\[(.+?)\]\]$/.exec(value);
      const link = (wiki2 ? wiki2[1] : value).split("|")[0].trim();
      if (link) return link;
    }
  }
  const md = /!\[[^\]]*\]\(\s*<?([^)>"\s]+)>?[^)]*\)/.exec(raw);
  if (md && IMAGE_EXT.test(md[1])) return md[1];
  const wiki = /!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/.exec(raw);
  if (wiki && IMAGE_EXT.test(wiki[1].trim())) return wiki[1].trim();
  return null;
}
function plainPreview(raw, max = 140) {
  const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  const out = [];
  for (const line of body.split(/\r?\n/)) {
    const text = line.replace(/^#{1,6}\s+/, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/!\[\[[^\]]*\]\]/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, "$2").replace(/[*_`~>]/g, "").replace(/\s+/g, " ").trim();
    if (!text || /^[-=—–·\s]+$/.test(text)) continue;
    out.push(text);
    if (out.join(" ").length >= max) break;
  }
  return out.join(" ").slice(0, max).trim();
}

// src/confirm.ts
var import_obsidian4 = require("obsidian");
var ConfirmModal = class extends import_obsidian4.Modal {
  constructor(app, opts) {
    super(app);
    this.opts = opts;
    this.settled = false;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createDiv({ cls: "ls-confirm-title", text: this.opts.title });
    contentEl.createDiv({ cls: "ls-confirm-msg", text: this.opts.message });
    const bar = contentEl.createDiv({ cls: "ls-confirm-bar" });
    const cancel = bar.createEl("button", { cls: "ls-confirm-btn", text: "\u53D6\u6D88" });
    cancel.addEventListener("click", () => this.close());
    const ok = bar.createEl("button", {
      cls: "ls-confirm-btn ls-confirm-btn" + (this.opts.danger ? " mod-warning" : " mod-cta"),
      text: this.opts.confirmText || "\u786E\u5B9A"
    });
    ok.addEventListener("click", () => {
      this.settled = true;
      this.close();
      void this.opts.onConfirm();
    });
  }
  onClose() {
    var _a, _b;
    if (!this.settled) (_b = (_a = this.opts).onCancel) == null ? void 0 : _b.call(_a);
    this.contentEl.empty();
  }
};
var PromptModal = class extends import_obsidian4.Modal {
  constructor(app, opts) {
    super(app);
    this.opts = opts;
    this.input = null;
    this.errEl = null;
  }
  onOpen() {
    var _a, _b;
    this.contentEl.addClass("ls-prompt");
    this.contentEl.createDiv({ cls: "ls-confirm-title", text: this.opts.title });
    if (this.opts.label) this.contentEl.createDiv({ cls: "ls-confirm-msg", text: this.opts.label });
    const input = this.contentEl.createEl("input", {
      cls: "ls-prompt-input",
      attr: {
        type: "text",
        spellcheck: "false",
        placeholder: (_a = this.opts.placeholder) != null ? _a : ""
      }
    });
    input.value = (_b = this.opts.initial) != null ? _b : "";
    this.input = input;
    this.errEl = this.contentEl.createDiv({ cls: "ls-confirm-err" });
    const bar = this.contentEl.createDiv({ cls: "ls-confirm-bar" });
    const cancel = bar.createEl("button", { cls: "ls-confirm-btn ls-confirm-btn", text: "\u53D6\u6D88" });
    cancel.addEventListener("click", () => this.close());
    const ok = bar.createEl("button", {
      cls: "ls-confirm-btn ls-confirm-btn mod-cta",
      text: this.opts.confirmText || "\u786E\u5B9A"
    });
    ok.addEventListener("click", () => this.submit());
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      this.submit();
    });
    window.setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
  }
  submit() {
    var _a, _b, _c, _d, _e, _f, _g;
    const value = ((_b = (_a = this.input) == null ? void 0 : _a.value) != null ? _b : "").trim();
    const bad = (_e = (_d = (_c = this.opts).validate) == null ? void 0 : _d.call(_c, value)) != null ? _e : value ? null : "\u540D\u5B57\u4E0D\u80FD\u4E3A\u7A7A";
    if (bad) {
      (_f = this.errEl) == null ? void 0 : _f.setText(bad);
      (_g = this.input) == null ? void 0 : _g.focus();
      return;
    }
    this.close();
    void this.opts.onSubmit(value);
  }
  onClose() {
    this.contentEl.empty();
  }
};

// src/search-index.ts
var BLOOM_BYTES = 512;
var BLOOM_MASK = BLOOM_BYTES * 8 - 1;
var SEEDS = [2654435769, 2246822507, 3266489909];
var INDEX_VERSION2 = 1;
var PAIR_CAP = 64;
function fold(code) {
  return code >= 65 && code <= 90 ? code + 32 : code;
}
function isGap(code) {
  return code <= 32 || code === 12288 || code === 160;
}
function queryPairs(query) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const piece of String(query != null ? query : "").split(/[\s\u3000]+/)) {
    if (!piece) continue;
    let prev = -1;
    for (let i = 0; i < piece.length; i++) {
      const c = fold(piece.charCodeAt(i));
      if (isGap(c)) {
        prev = -1;
        continue;
      }
      if (prev >= 0) {
        const key = prev << 16 | c;
        if (!seen.has(key)) {
          seen.add(key);
          out.push([prev, c]);
        }
      }
      prev = c;
      if (out.length >= PAIR_CAP) return out;
    }
  }
  return out;
}
function bitOf(a, b, seed) {
  let h = seed >>> 0;
  h = Math.imul(h ^ a, 16777619) >>> 0;
  h = Math.imul(h ^ b, 16777619) >>> 0;
  return h & BLOOM_MASK;
}
function addText(bits, text) {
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
function hasPair(bits, a, b) {
  for (const seed of SEEDS) {
    const bit = bitOf(a, b, seed);
    if (!(bits[bit >>> 3] & 1 << (bit & 7))) return false;
  }
  return true;
}
var DB_NAME = "living-stone-search";
var IdbSearchIndexStore = class _IdbSearchIndexStore {
  /** 库名参与 DB 名：手机上多个库共用 WebView 同源，不能让 A 库的签名串到 B 库 */
  constructor(dbName = DB_NAME) {
    this.dbName = dbName;
    this.db = null;
  }
  async open() {
    if (this.db) return this.db;
    if (typeof indexedDB === "undefined") throw new Error("IndexedDB \u4E0D\u53EF\u7528");
    this.db = await new Promise((resolve, reject) => {
      const req2 = indexedDB.open(this.dbName, 1);
      req2.onupgradeneeded = () => {
        const db = req2.result;
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
        if (!db.objectStoreNames.contains("docs")) db.createObjectStore("docs", { keyPath: "path" });
      };
      req2.onsuccess = () => resolve(req2.result);
      req2.onerror = () => {
        var _a;
        return reject(new Error(String((_a = req2.error) != null ? _a : "IndexedDB \u6253\u5F00\u5931\u8D25")));
      };
    });
    return this.db;
  }
  static req(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        var _a;
        return reject(new Error(String((_a = request.error) != null ? _a : "IndexedDB \u8BFB\u53D6\u5931\u8D25")));
      };
    });
  }
  async load() {
    const db = await this.open();
    const tx = db.transaction(["meta", "docs"], "readonly");
    const meta = await _IdbSearchIndexStore.req(
      tx.objectStore("meta").get("meta")
    );
    const docs = await _IdbSearchIndexStore.req(
      tx.objectStore("docs").getAll()
    );
    return { meta: meta != null ? meta : null, docs: docs != null ? docs : [] };
  }
  async save(meta, docs) {
    const db = await this.open();
    const tx = db.transaction(["meta", "docs"], "readwrite");
    const store = tx.objectStore("docs");
    store.clear();
    for (const doc of docs) store.put(doc);
    tx.objectStore("meta").put(meta, "meta");
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => {
        var _a;
        return reject(new Error(String((_a = tx.error) != null ? _a : "IndexedDB \u5199\u5165\u5931\u8D25")));
      };
      tx.onabort = () => {
        var _a;
        return reject(new Error(String((_a = tx.error) != null ? _a : "IndexedDB \u5199\u5165\u4E2D\u65AD")));
      };
    });
  }
  async clear() {
    const db = await this.open();
    const tx = db.transaction(["meta", "docs"], "readwrite");
    tx.objectStore("docs").clear();
    tx.objectStore("meta").delete("meta");
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => {
        var _a;
        return reject(new Error(String((_a = tx.error) != null ? _a : "IndexedDB \u6E05\u7A7A\u5931\u8D25")));
      };
      tx.onabort = () => {
        var _a;
        return reject(new Error(String((_a = tx.error) != null ? _a : "IndexedDB \u6E05\u7A7A\u4E2D\u65AD")));
      };
    });
  }
};
function formatIndexInfo(s) {
  if (!s.bytes || !s.builtAt) return "";
  const mb = s.bytes >= 1048576;
  const size = mb ? `${(s.bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(s.bytes / 1024))} KB`;
  const d = new Date(s.builtAt);
  const pad = (n) => String(n).padStart(2, "0");
  const when = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `\uFF0C\u7EA6 ${size}\uFF0C\u66F4\u65B0\u4E8E ${when}`;
}
var SearchIndex = class _SearchIndex {
  constructor(store, read) {
    this.store = store;
    this.read = read;
    this.ready = false;
    this.building = false;
    /** clear() 要等正在跑的 ensure 结束，否则它最后那次写盘会把旧索引写回来 */
    this.buildDone = null;
    this.finishBuild = null;
    /** 存储清不掉时也要强制全量重建，不能拿旧签名凑数 */
    this.forceFull = false;
    this.docs = /* @__PURE__ */ new Map();
    this.bytes = 0;
    this.builtAt = 0;
    this.status = {
      state: "idle",
      done: 0,
      total: 0,
      docs: 0,
      bytes: 0,
      builtAt: 0
    };
    this.listeners = /* @__PURE__ */ new Set();
  }
  getStatus() {
    return { ...this.status };
  }
  /** 订阅状态变化；订阅时立刻收到当前状态，返回取消订阅函数 */
  subscribe(fn) {
    this.listeners.add(fn);
    fn(this.getStatus());
    return () => {
      this.listeners.delete(fn);
    };
  }
  /** 512 字节签名 + 路径与时间戳的粗略开销，够给用户看个量级 */
  measure() {
    let out = 0;
    for (const d of this.docs.values()) out += BLOOM_BYTES + d.path.length * 2 + 48;
    return out;
  }
  emit(patch) {
    this.status = { ...this.status, bytes: this.bytes, builtAt: this.builtAt, ...patch };
    const snapshot = { ...this.status };
    for (const fn of this.listeners) fn(snapshot);
  }
  static stamp(book) {
    var _a, _b;
    return { mtime: (_a = book.mtime) != null ? _a : 0, size: (_b = book.size) != null ? _b : 0 };
  }
  /** 后台建索引：指纹变了全量重建，否则只重建修改过的书 */
  async ensure(books, fingerprint, onProgress) {
    var _a;
    if (this.building || books.length === 0) return;
    this.building = true;
    this.buildDone = new Promise((resolve) => {
      this.finishBuild = resolve;
    });
    this.emit({ state: "building", done: 0, total: books.length, docs: this.docs.size });
    try {
      const { meta, docs } = await this.store.load();
      const usable = !this.forceFull && !!meta && meta.version === INDEX_VERSION2 && meta.fingerprint === fingerprint && docs.length > 0;
      const loaded = /* @__PURE__ */ new Map();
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
      const dirty = usable ? books.filter((b) => {
        const old = this.docs.get(b.path);
        const now = _SearchIndex.stamp(b);
        return !old || old.mtime !== now.mtime || old.size !== now.size;
      }) : books.slice();
      this.emit({ state: "building", done: 0, total: dirty.length, docs: this.docs.size });
      if (dirty.length || pruned > 0) {
        for (let i = 0; i < dirty.length; i++) {
          const book = dirty[i];
          const now = _SearchIndex.stamp(book);
          try {
            const raw = await this.read(book);
            const bloom = new Uint8Array(BLOOM_BYTES);
            addText(bloom, raw);
            this.docs.set(book.path, { path: book.path, ...now, bloom });
          } catch (e) {
            this.docs.delete(book.path);
            console.warn("[Living Stone] \u641C\u7D22\u7D22\u5F15\u8DF3\u8FC7", book.path, e);
          }
          onProgress == null ? void 0 : onProgress(i + 1, dirty.length);
          this.bytes = this.measure();
          this.emit({
            state: "building",
            done: i + 1,
            total: dirty.length,
            docs: this.docs.size
          });
          if (i % 16 === 15) await new Promise((r) => window.setTimeout(r, 0));
        }
        const next = { version: INDEX_VERSION2, fingerprint, builtAt: Date.now() };
        await this.store.save(next, Array.from(this.docs.values()));
        this.builtAt = next.builtAt;
        this.bytes = this.measure();
        this.forceFull = false;
      }
      this.ready = true;
      onProgress == null ? void 0 : onProgress(dirty.length, dirty.length);
      this.emit({
        state: "ready",
        done: this.docs.size,
        total: this.docs.size,
        docs: this.docs.size
      });
    } catch (e) {
      this.ready = false;
      this.builtAt = 0;
      this.bytes = 0;
      this.emit({ state: "unavailable", done: 0, total: 0, docs: 0 });
      console.warn("[Living Stone] \u641C\u7D22\u7D22\u5F15\u4E0D\u53EF\u7528\uFF0C\u6539\u7528\u5168\u5E93\u626B\u63CF", e);
    } finally {
      this.building = false;
      this.buildDone = null;
      (_a = this.finishBuild) == null ? void 0 : _a.call(this);
      this.finishBuild = null;
    }
  }
  /**
   * 返回可能命中的书路径；null 表示索引没建好或关键词太短，调用方应扫全库。
   * 文件已改动但索引还没重建时，一并放进候选，宁可多读也不能漏。
   */
  candidates(query, books) {
    if (!this.ready || !this.docs.size) return null;
    const pairs = queryPairs(query);
    if (!pairs.length) return null;
    const out = /* @__PURE__ */ new Set();
    for (const book of books) {
      const doc = this.docs.get(book.path);
      const now = _SearchIndex.stamp(book);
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
      console.warn("[Living Stone] \u6E05\u7A7A\u641C\u7D22\u7D22\u5F15\u5931\u8D25\uFF0C\u4E0B\u6B21\u5C06\u5F3A\u5236\u5168\u91CF\u91CD\u5EFA", e);
    }
  }
};

// src/annotate.ts
var FORMAT_MARK = {
  bold: { open: "**", close: "**" },
  strike: { open: "~~", close: "~~" },
  highlight: { open: "==", close: "==" },
  underline: { open: "<u>", close: "</u>" }
};
var FORMAT_LABEL = {
  bold: "\u52A0\u7C97",
  strike: "\u5220\u9664\u7EBF",
  highlight: "\u9AD8\u4EAE",
  underline: "\u4E0B\u5212\u7EBF"
};
var NOTE_KINDS_DEFAULT = ["highlight", "underline"];
function noteKinds(bold, strike) {
  const set = new Set(NOTE_KINDS_DEFAULT);
  if (bold) set.add("bold");
  if (strike) set.add("strike");
  return set;
}
var LINE_PREFIX_RE = /^(?:[ \t\u3000]+|#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+)/;
var INLINE_MARK_RE = /^(\*\*|__|~~|==|`)/;
var ITALIC_MARK_RE = /^[*_]/;
var ESCAPE_RE = /^\\([\\`*_{}[\]()#+\-.!>~|])/;
var LINK_RE = /^(!?)\[([^\]]*)\]\([^)]*\)/;
var WIKI_RE = /^(!?)\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/;
var TAG_RE = /^<[^/!?][^>]*>/;
var CLOSE_TAG_RE = /^<\/[^>]+>/;
function buildPlainIndex(src) {
  var _a, _b;
  const chars = [];
  const map = [];
  let i = 0;
  let lineStart = true;
  const push = (ch, at) => {
    if (!ch) return;
    if (/\s/.test(ch)) {
      if (!chars.length) return;
      if (chars[chars.length - 1] === " ") return;
      chars.push(" ");
      map.push(at);
      return;
    }
    chars.push(ch);
    map.push(at);
  };
  while (i < src.length) {
    if (lineStart) {
      const p = LINE_PREFIX_RE.exec(src.slice(i));
      if (p && p[0]) {
        i += p[0].length;
        continue;
      }
      lineStart = false;
      continue;
    }
    const rest = src.slice(i);
    const esc = ESCAPE_RE.exec(rest);
    if (esc) {
      push(esc[1], i + 1);
      i += 2;
      continue;
    }
    const link = LINK_RE.exec(rest);
    if (link) {
      if (!link[1]) {
        const labelStart = i + link[0].indexOf("[") + 1;
        for (let k = 0; k < link[2].length; k++) push(link[2][k], labelStart + k);
      }
      i += link[0].length;
      continue;
    }
    const wiki = WIKI_RE.exec(rest);
    if (wiki) {
      if (!wiki[1]) {
        const label = (_a = wiki[3]) != null ? _a : wiki[2];
        const labelStart = i + (wiki[3] !== void 0 ? wiki[0].indexOf("|") + 1 : 2);
        for (let k = 0; k < label.length; k++) push(label[k], labelStart + k);
      }
      i += wiki[0].length;
      continue;
    }
    if (TAG_RE.test(rest) || CLOSE_TAG_RE.test(rest)) {
      const tag = (_b = TAG_RE.exec(rest)) != null ? _b : CLOSE_TAG_RE.exec(rest);
      i += tag[0].length;
      continue;
    }
    const inline = INLINE_MARK_RE.exec(rest);
    if (inline) {
      i += inline[1].length;
      continue;
    }
    if (ITALIC_MARK_RE.test(rest)) {
      i += 1;
      continue;
    }
    const ch = src[i];
    push(ch, i);
    i += 1;
    if (ch === "\n") lineStart = true;
  }
  while (chars.length && chars[chars.length - 1] === " ") {
    chars.pop();
    map.pop();
  }
  return { plain: chars.join(""), map };
}
function normalize(text) {
  return text.replace(/\s+/g, " ").trim();
}
function pickNearest(positions, ratio, total) {
  const want = Math.min(1, Math.max(0, ratio)) * total;
  let best = positions[0];
  let bestDiff = Infinity;
  for (const pos of positions) {
    const diff = Math.abs(pos - want);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = pos;
    }
  }
  return best;
}
var BLOCK_PREFIX_RE = /^([ \t\u3000]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+))/;
function wrapCore(text, mark2) {
  var _a, _b, _c, _d;
  const leading = (_b = (_a = /^\s*/.exec(text)) == null ? void 0 : _a[0]) != null ? _b : "";
  const rest = text.slice(leading.length);
  const trailing = (_d = (_c = /\s*$/.exec(rest)) == null ? void 0 : _c[0]) != null ? _d : "";
  const core = rest.slice(0, rest.length - trailing.length);
  if (!core) return text;
  return leading + mark2.open + core + mark2.close + trailing;
}
function wrapPiece(piece, mark2) {
  const lines = piece.split("\n");
  if (lines.length > 1 && lines.slice(1).some((line) => BLOCK_PREFIX_RE.test(line))) {
    return lines.map((line) => {
      var _a, _b;
      const prefix = (_b = (_a = BLOCK_PREFIX_RE.exec(line)) == null ? void 0 : _a[1]) != null ? _b : "";
      return prefix + wrapCore(line.slice(prefix.length), mark2);
    }).join("\n");
  }
  return wrapCore(piece, mark2);
}
function wrapSlice(slice, mark2) {
  const parts = [];
  let last = 0;
  const re = /\n[ \t\u3000]*\n/g;
  let m;
  while (m = re.exec(slice)) {
    parts.push(wrapPiece(slice.slice(last, m.index), mark2));
    parts.push(m[0]);
    last = m.index + m[0].length;
  }
  parts.push(wrapPiece(slice.slice(last), mark2));
  return parts.join("");
}
function stripMarker(slice, mark2) {
  let out = slice.split(mark2.open).join("");
  if (mark2.close !== mark2.open) out = out.split(mark2.close).join("");
  return out;
}
function enclosingMark(raw, spans, kind, start, end, target) {
  let best = null;
  for (const sp of spans) {
    if (sp.kind !== kind) continue;
    if (sp.open[1] > start || sp.close[0] < end) continue;
    if (normalize(stripInlineMarks(raw.slice(sp.open[1], sp.close[0]))) !== target) continue;
    if (!best || sp.open[1] > best.open[1] && sp.close[0] < best.close[0]) best = sp;
  }
  return best;
}
var PAIRS = Object.keys(FORMAT_MARK).map((kind) => ({ kind, open: FORMAT_MARK[kind].open, close: FORMAT_MARK[kind].close }));
function openAt(tail) {
  for (const p of PAIRS) if (tail.endsWith(p.open)) return { kind: p.kind, len: p.open.length };
  return null;
}
function closeAt(head) {
  for (const p of PAIRS) if (head.startsWith(p.close)) return { kind: p.kind, len: p.close.length };
  return null;
}
function removeFormatAt(raw, kind, text, anchorRatio = 0) {
  const target = normalize(text);
  if (!target) return null;
  const index = buildPlainIndex(raw);
  const positions = [];
  for (let at = index.plain.indexOf(target); at >= 0; at = index.plain.indexOf(target, at + 1)) {
    positions.push(at);
  }
  if (!positions.length) return null;
  const want = Math.min(1, Math.max(0, anchorRatio)) * index.plain.length;
  positions.sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
  for (const pos of positions) {
    const start = index.map[pos];
    const end = index.map[pos + target.length - 1] + 1;
    if (start === void 0 || end === void 0) continue;
    let s = start;
    let e = end;
    for (let depth = 0; depth < 6; depth++) {
      const left = openAt(raw.slice(Math.max(0, s - 4), s));
      const right = closeAt(raw.slice(e, e + 5));
      if (!left || !right || left.kind !== right.kind) break;
      const cutL = { start: s - left.len, end: s };
      const cutR = { start: e, end: e + right.len };
      if (left.kind === kind) {
        return {
          text: raw.slice(0, cutL.start) + raw.slice(cutL.end, cutR.start) + raw.slice(cutR.end),
          cuts: [cutL, cutR]
        };
      }
      s = cutL.start;
      e = cutR.end;
    }
  }
  return null;
}
var SCAN_TOKENS = [
  { open: "==", close: "==", kind: "highlight" },
  { open: "~~", close: "~~", kind: "strike" },
  { open: "**", close: "**", kind: "bold" }
];
function stripInlineMarks(text) {
  return text.replace(/\*\*|~~|==|<\/?u>/g, "").replace(/\s+/g, " ").trim();
}
function scanRange(raw, from, to, line, out) {
  let i = from;
  while (i < to) {
    if (raw[i] === "`") {
      const end = raw.indexOf("`", i + 1);
      i = end < 0 || end >= to ? i + 1 : end + 1;
      continue;
    }
    let hit = null;
    for (const t of SCAN_TOKENS) {
      if (raw.startsWith(t.open, i)) {
        hit = t;
        break;
      }
    }
    if (!hit) {
      i++;
      continue;
    }
    const closeAt2 = raw.indexOf(hit.close, i + hit.open.length);
    if (closeAt2 < 0 || closeAt2 + hit.close.length > to) {
      i += hit.open.length;
      continue;
    }
    const innerFrom = i + hit.open.length;
    if (!raw.slice(innerFrom, closeAt2).trim()) {
      i = closeAt2 + hit.close.length;
      continue;
    }
    out.push({
      kind: hit.kind,
      text: stripInlineMarks(raw.slice(innerFrom, closeAt2)),
      open: [i, innerFrom],
      close: [closeAt2, closeAt2 + hit.close.length],
      line
    });
    scanRange(raw, innerFrom, closeAt2, line, out);
    i = closeAt2 + hit.close.length;
  }
}
function scanUnderlines(raw, from, to, line, out) {
  let i = from;
  while (i < to) {
    if (raw[i] === "`") {
      const end = raw.indexOf("`", i + 1);
      i = end < 0 || end >= to ? i + 1 : end + 1;
      continue;
    }
    if (!raw.startsWith("<u>", i)) {
      i++;
      continue;
    }
    const innerFrom = i + 3;
    const closeAt2 = raw.indexOf("</u>", innerFrom);
    if (closeAt2 < 0 || closeAt2 + 4 > to) {
      i = innerFrom;
      continue;
    }
    const text = stripInlineMarks(raw.slice(innerFrom, closeAt2));
    if (text) {
      out.push({
        kind: "underline",
        text,
        open: [i, innerFrom],
        close: [closeAt2, closeAt2 + 4],
        line
      });
    }
    i = closeAt2 + 4;
  }
}
function scanFormats(raw) {
  var _a, _b;
  const out = [];
  if (!raw) return out;
  const lines = raw.split("\n");
  let off = 0;
  let fence = "";
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    const trimmed = line.trim();
    const mark2 = (_b = (_a = /^(```|~~~)/.exec(trimmed)) == null ? void 0 : _a[1]) != null ? _b : "";
    if (fence) {
      if (mark2 === fence) fence = "";
      off += line.length + 1;
      continue;
    }
    if (mark2) {
      fence = mark2;
      off += line.length + 1;
      continue;
    }
    const lineOut = [];
    scanUnderlines(raw, off, off + line.length, n, lineOut);
    scanRange(raw, off, off + line.length, n, lineOut);
    lineOut.sort((a, b) => a.open[0] - b.open[0]);
    for (const s of lineOut) out.push(s);
    off += line.length + 1;
  }
  return out;
}
function wrapSelection(raw, selected, kind, anchor = 0) {
  var _a;
  const mark2 = FORMAT_MARK[kind];
  const target = normalize(selected);
  if (!target) return { ok: false, reason: "\u6CA1\u6709\u9009\u4E2D\u6587\u5B57" };
  const index = buildPlainIndex(raw);
  const positions = [];
  for (let at = index.plain.indexOf(target); at >= 0; at = index.plain.indexOf(target, at + 1)) {
    positions.push(at);
  }
  if (!positions.length) {
    return {
      ok: false,
      reason: "\u8FD9\u6BB5\u6587\u5B57\u5728\u539F\u6587\u91CC\u5BF9\u4E0D\u4E0A\uFF08\u53EF\u80FD\u8DE8\u4E86\u683C\u5F0F\u6216\u56FE\u7247\uFF09\uFF0C\u6682\u65F6\u6CA1\u6CD5\u76F4\u63A5\u6539"
    };
  }
  const a = typeof anchor === "number" ? { ratio: anchor } : anchor != null ? anchor : {};
  const useOrdinal = typeof a.ordinal === "number" && Number.isFinite(a.ordinal) && a.ordinal >= 0 && (typeof a.renderedMatches !== "number" || a.renderedMatches === positions.length);
  const pos = useOrdinal ? positions[Math.min(a.ordinal, positions.length - 1)] : pickNearest(positions, (_a = a.ratio) != null ? _a : 0, index.plain.length);
  const start = index.map[pos];
  const end = index.map[pos + target.length - 1] + 1;
  const single = !/\n[ \t\u3000]*\n/.test(raw.slice(start, end));
  const spans = scanFormats(raw);
  if (single && start >= mark2.open.length && raw.slice(start - mark2.open.length, start) === mark2.open && raw.slice(end, end + mark2.close.length) === mark2.close) {
    const text = raw.slice(0, start - mark2.open.length) + raw.slice(start, end) + raw.slice(end + mark2.close.length);
    return { ok: true, text, removed: true, start, end, matches: positions.length };
  }
  if (single) {
    const outer = enclosingMark(raw, spans, kind, start, end, target);
    if (outer) {
      const text = raw.slice(0, outer.open[0]) + raw.slice(outer.open[1], outer.close[0]) + raw.slice(outer.close[1]);
      return { ok: true, text, removed: true, start, end, matches: positions.length };
    }
  }
  let s = start;
  let e = end;
  let crossing = null;
  for (const sp of spans) {
    if (sp.open[0] >= end || sp.close[1] <= start) continue;
    const io = sp.open[1];
    const ic = sp.close[0];
    if (start >= io && end <= ic) {
      if (sp.kind === kind && (start > io || end < ic)) {
        const text = raw.slice(0, sp.open[0]) + stripMarker(raw.slice(io, ic), mark2) + raw.slice(sp.close[1]);
        return {
          ok: true,
          text,
          removed: true,
          start: sp.open[0],
          end: sp.close[1],
          matches: positions.length
        };
      }
      continue;
    }
    if (start <= io && end >= ic) {
      s = Math.min(s, sp.open[0]);
      e = Math.max(e, sp.close[1]);
      continue;
    }
    crossing = sp.kind;
  }
  if (crossing) {
    const oldLabel = FORMAT_LABEL[crossing];
    const newLabel = FORMAT_LABEL[kind];
    return {
      ok: false,
      reason: `\u9009\u533A\u8DE8\u8FC7\u4E86\u5DF2\u6709\u7684\u300C${oldLabel}\u300D\u6807\u8BB0\uFF0C\u6DFB\u52A0\u300C${newLabel}\u300D\u4F1A\u8BA9\u4E24\u5BF9\u6807\u8BB0\u4EA4\u53C9\uFF1B\u8BF7\u5148\u53D6\u6D88\u300C${oldLabel}\u300D\u6216\u91CD\u65B0\u9009\u62E9\u6587\u5B57`
    };
  }
  return {
    ok: true,
    text: raw.slice(0, s) + wrapSlice(stripMarker(raw.slice(s, e), mark2), mark2) + raw.slice(e),
    start: s,
    end: e,
    matches: positions.length
  };
}
var MARK_SEP = "";
function encodeMarkTarget(target) {
  var _a;
  return [target.kind, target.text, String((_a = target.nth) != null ? _a : 0)].join(MARK_SEP);
}
function decodeMarkTarget(raw) {
  if (!raw) return null;
  const [kind, text, nth] = raw.split(MARK_SEP);
  if (!kind || !text || !(kind in FORMAT_MARK)) return null;
  return { kind, text, nth: Number(nth) || 0 };
}

// src/views/library.ts
var VIEW_TYPE_LIBRARY = "living-stone-library";
var BAD_NAME_RE = /[\\/:*?"<>|#^[\]]/;
var ROW_H = 38;
var OVERSCAN = 8;
var FLAT_CAT_PAGE = 20;
var MARKS_PAGE = 200;
var TAB_META = {
  library: { label: "\u4E66\u5E93", icon: "library", tip: "\u6309\u76EE\u5F55\u6D4F\u89C8\u4E66\u5E93" },
  search: { label: "\u641C\u7D22", icon: "search", tip: "\u5168\u6587\u68C0\u7D22\u6B63\u6587" },
  marks: { label: "\u6807\u8BB0", icon: "highlighter", tip: "\u7BA1\u7406\u5168\u5E93\u7684\u9AD8\u4EAE / \u52A0\u7C97\u7B49\u6807\u8BB0" }
};
var LibrarySidebarView = class extends import_obsidian5.ItemView {
  constructor(leaf, plugin) {
    var _a;
    super(leaf);
    /** 当前子页：书库目录 / 全文检索 */
    this.tab = "library";
    /** 书库子页的筛选词（只筛书名，不动目录结构） */
    this.libFilter = "";
    /** 筛选结果里用户手动收起的书库 / 分类，默认全展开 */
    this.filterCollapsed = /* @__PURE__ */ new Set();
    /** 分类各自已加载到第几本；收起一个大类不影响别的类 */
    this.filterPages = /* @__PURE__ */ new Map();
    /** 上次筛选词：换词时清空折叠与分页，重新按命中量决定默认展开方式 */
    this.flatQuery = "";
    /** 搜索子页的关键词，与书库筛选各记各的，切页不会互相覆盖 */
    this.searchQuery = "";
    this.pane = null;
    this.bodyEl = null;
    /** 头部副标题：书库页显示篇数/分类数，搜索页显示检索范围 */
    this.subEl = null;
    this.inputEl = null;
    /** 代码里改输入框内容后，用它刷新「清空」按钮的显隐 */
    this.syncClear = null;
    this.tabsEl = null;
    /** 「全部折叠」只在书库页有意义，搜索页隐藏 */
    this.collapseBtn = null;
    /** 搜索框右边的「检索范围」图标按钮：只用来开合浮窗，状态由检索面板同步 */
    this.scopeBtn = null;
    this.scopeBadge = null;
    /** 当前可见树的展平行；DOM 里只保留落在视口附近的一小段 */
    this.flatRows = [];
    this.treeWindowEl = null;
    /** 撑出总滚动高度的占位层；展开/折叠后要跟着行数改高度 */
    this.spacerEl = null;
    /** 吸顶文件夹条的插槽与按钮；滚进某个文件夹的书中间时把所属文件夹钉在树顶部，点一下折叠 */
    this.pinSlotEl = null;
    this.pinEl = null;
    /** 当前吸顶的是哪一行 / 哪个键；行号或键变了才重建条里的文字 */
    this.pinSig = "";
    this.pinTarget = null;
    /** 折叠后落位的那一下先不弹吸顶条，免得父文件夹盖住刚折叠好的这一行 */
    this.pinMutedTop = -1;
    this.ignoredEl = null;
    this.treeScrollRaf = 0;
    /** 行元素 → 行数据，事件委托时按它找到对应的书/目录 */
    this.rowData = /* @__PURE__ */ new WeakMap();
    /** 长按状态放在容器上，滚动重建行时不会残留旧监听器 */
    this.press = { row: null, timer: 0, fired: false, moved: false, x: 0, y: 0 };
    /** 手指滑动 / 列表滚动后，个别移动端 WebView 仍会补发一次 click：这一下不能当成点书 */
    this.suppressClick = false;
    this.treeEl = null;
    /** 「已忽略」区块是否展开：默认折叠，只留一行计数，点开才列出被拿掉的目录 */
    this.ignoreOpen = false;
    /** 书库管理面板：排序 / 添加 / 删除书库，点齿轮在侧栏之上弹浮窗 */
    this.libPanelOpen = false;
    /** 齿轮按钮：浮窗贴着它弹，重绘后要重新绑 */
    this.libBtn = null;
    this.libFloat = null;
    /** 书库管理面板里的索引状态订阅：面板关闭或重画时退订 */
    this.libIndexUnsub = null;
    /** 「添加书库」路径补全的句柄：面板关掉时要把挂 body 的列表一起撤掉 */
    this.pathSuggest = null;
    /** 「正在阅读」书架是否展开：默认展开，收起只是临时状态，不写进设置 */
    this.nowOpen = true;
    /** 封面缓存：path|mtime → 图片地址或正文预览，重绘时不再重读书 */
    this.covers = /* @__PURE__ */ new Map();
    /**
     * 重绘前记下滚动位置。加入/移出「正在阅读」也要整块重绘，
     * 不记的话书库会跳回顶部（书架是横滑的，高度不变，按像素还原就够准）。
     */
    this.scrollMemo = { tree: 0, rail: 0 };
    /** 文件列表定位的临时高亮：同一行重复定位时重置计时，别让旧计时器提前撤掉标记 */
    this.revealTimers = /* @__PURE__ */ new WeakMap();
    /** 当前正在标记的条目，换目标时先把旧标记撤掉 */
    this.revealMarked = /* @__PURE__ */ new Set();
    /** 每次定位 +1：旧定位的延迟重试看到令牌变了就不再滚动，避免把新目标挤走 */
    this.revealToken = 0;
    /** 书库树定位的目标行号：虚拟窗口每重画一次都要按行号重新贴高亮 */
    this.revealRow = null;
    /** 书库树里当前贴着高亮的那一行（换行元素时用它撤掉旧标记） */
    this.revealFlashEl = null;
    // ---- 标记子页
    /** 标记子页的筛选词（筛标记文字或书名），和另外两页各记各的 */
    this.marksFilter = "";
    /** 勾选中的标记，键是「路径#开标记位置」：重画后下标会变，用它才稳 */
    this.marksPicked = /* @__PURE__ */ new Set();
    /** 这一次画出来的行，删除时按 key 找回具体的标记 */
    this.marksRows = [];
    /** 画出来的勾选框，全选时同步它们的勾选状态 */
    this.marksBoxes = [];
    this.marksListEl = null;
    this.marksFootEl = null;
    this.marksStatusEl = null;
    /** 全库索引的订阅：离开标记页要退订，否则重画整页会白跑 */
    this.marksUnsub = null;
    this.marksRaf = 0;
    /** 上一次整体重画列表的时间：扫描途中用它限流 */
    this.marksPaintAt = 0;
    /** 现在画到第几页：滚到底就往后加一页，不用筛选也能看全 */
    this.marksLimit = MARKS_PAGE;
    /** 还有没画出来的行 */
    this.marksMore = 0;
    this.scheduleRebuild = (0, import_obsidian5.debounce)(
      () => {
        this.library.build(this.plugin.settings.dataRoots);
        this.render();
      },
      1500,
      true
    );
    this.persistExpanded = (0, import_obsidian5.debounce)(() => {
      this.plugin.settings.expanded = Array.from(this.expanded);
      void this.plugin.saveSettings();
    }, 500);
    this.plugin = plugin;
    this.library = plugin.library;
    this.expanded = new Set((_a = plugin.settings.expanded) != null ? _a : []);
  }
  /** 书库分组在展开清单里的键，和目录 rel 分开存，避免撞名 */
  rootKey(i) {
    return "@root:" + i;
  }
  /** 按设置顺序把书分到各根目录，各自建树：侧栏先显示书库名，再显示该库的分类 */
  rootGroups() {
    var _a, _b;
    const roots = (_a = this.plugin.settings.dataRoots) != null ? _a : [];
    const names = (_b = this.plugin.settings.dataRootNames) != null ? _b : [];
    const buckets = roots.map(() => []);
    for (const b of this.library.books) {
      const i = this.library.rootIndexOf(b);
      if (i >= 0 && buckets[i]) buckets[i].push(b);
    }
    const groups = roots.map((root, i) => ({
      key: this.rootKey(i),
      name: rootDisplayName(root, names[i]),
      path: root,
      index: i,
      // 空文件夹也补进树里，书库能反映真实目录结构
      tree: this.library.buildTreeOf(buckets[i], this.library.emptyDirsOf(i))
    }));
    const orphans = this.library.books.filter((b) => this.library.rootIndexOf(b) < 0);
    if (orphans.length) {
      groups.push({
        key: "@root:other",
        name: "\u5176\u4ED6",
        path: "",
        index: -1,
        tree: this.library.buildTreeOf(orphans)
      });
    }
    return groups;
  }
  /**
   * 书名筛选专用的轻量分桶：只要书库名和书，不要目录树。
   * 每敲一个字都会走这里，不能每次都 buildTreeOf 重建整棵目录。
   */
  flatGroups() {
    var _a, _b;
    const roots = (_a = this.plugin.settings.dataRoots) != null ? _a : [];
    const names = (_b = this.plugin.settings.dataRootNames) != null ? _b : [];
    const groups = roots.map((root, i) => ({
      key: this.rootKey(i),
      name: rootDisplayName(root, names[i]),
      path: root,
      index: i,
      books: []
    }));
    const orphans = [];
    for (const b of this.library.books) {
      const i = this.library.rootIndexOf(b);
      if (i >= 0 && groups[i]) groups[i].books.push(b);
      else orphans.push(b);
    }
    if (orphans.length) {
      groups.push({ key: "@root:other", name: "\u5176\u4ED6", path: "", index: -1, books: orphans });
    }
    return groups;
  }
  /** 全部展开：书库分组 + 每组的一级分类 */
  expandAll() {
    for (const g of this.rootGroups()) {
      this.expanded.add(g.key);
      for (const c of g.tree.children) this.expanded.add(c.rel);
    }
  }
  getViewType() {
    return VIEW_TYPE_LIBRARY;
  }
  getDisplayText() {
    return "Living Stone";
  }
  getIcon() {
    return "library";
  }
  async onOpen() {
    this.contentEl.addClass("lsb");
    this.registerEvent(
      this.app.vault.on("create", (f) => f.path.endsWith(".md") && this.scheduleRebuild())
    );
    this.registerEvent(this.app.vault.on("delete", () => this.scheduleRebuild()));
    this.registerEvent(this.app.vault.on("rename", () => this.scheduleRebuild()));
    this.render();
  }
  async onClose() {
    var _a, _b, _c;
    this.resetTreeRuntime();
    (_a = this.libIndexUnsub) == null ? void 0 : _a.call(this);
    this.libIndexUnsub = null;
    (_b = this.libFloat) == null ? void 0 : _b.close();
    (_c = this.pane) == null ? void 0 : _c.unmount();
    this.unmountMarks();
    this.contentEl.empty();
  }
  refresh() {
    this.library = this.plugin.library;
    this.render();
  }
  /**
   * 只把「当前这本」的高亮挪一下，不重绘整棵树。
   * 切书很频繁（每次点书行、每次走历史），整棵重绘会丢滚动位置、把展开的分类收回去。
   */
  syncCurrent() {
    var _a, _b, _c;
    const current = (_c = (_b = (_a = this.plugin).activeReaderPath) == null ? void 0 : _b.call(_a)) != null ? _c : "";
    const rows = this.contentEl.querySelectorAll(
      ".lsb-book[data-path], .lsb-now-card[data-path], .lss-hit[data-path]"
    );
    for (const row of Array.from(rows)) {
      const on = !!current && row.getAttribute("data-path") === current;
      row.toggleClass("is-current", on);
      if (on) row.setAttr("aria-current", "true");
      else row.removeAttribute("aria-current");
    }
  }
  /**
   * 在插件自己的书库树里展开到指定书籍 / 文件夹并闪一下对应行。
   * 虚拟列表只保留视口附近的行，所以必须先算出行号、滚动到位，再补标记。
   */
  revealInLibrary(path, folder = false) {
    var _a, _b;
    if (!path) return;
    if (this.tab !== "library" || this.libFilter) {
      this.tab = "library";
      this.libFilter = "";
      this.syncChrome();
      this.render();
    }
    const groups = this.rootGroups();
    const targetGroup = (_b = (_a = groups.find((g) => !!g.path && (path === g.path || path.startsWith(g.path + "/")))) != null ? _a : groups.find((g) => !g.path)) != null ? _b : null;
    if (!targetGroup) {
      new import_obsidian5.Notice(`\u4E66\u5E93\u91CC\u627E\u4E0D\u5230\uFF1A${path}`);
      return;
    }
    const rel = targetGroup.path ? path === targetGroup.path ? "" : path.slice(targetGroup.path.length + 1) : path;
    const parts = rel.split("/").filter(Boolean);
    const dirParts = folder ? parts : parts.slice(0, -1);
    this.expanded.add(targetGroup.key);
    for (let i = 1; i <= dirParts.length; i++) {
      this.expanded.add(dirParts.slice(0, i).join("/"));
    }
    void this.persistExpanded();
    this.renderTree();
    const idx = this.flatRows.findIndex((row) => {
      if (folder && rel === "") {
        return row.kind === "lib" && row.group.key === targetGroup.key;
      }
      if (folder) {
        return (row.kind === "dir" || row.kind === "empty") && row.node.rel === rel && row.rootIndex === targetGroup.index;
      }
      return row.kind === "book" && row.book.path === path;
    });
    if (idx < 0) {
      new import_obsidian5.Notice(`\u4E66\u5E93\u91CC\u627E\u4E0D\u5230\uFF1A${path}`);
      return;
    }
    const tree = this.treeEl;
    if (!tree) return;
    this.revealRow = { index: idx, until: Date.now() + 4e3 };
    const viewH = tree.clientHeight || 520;
    tree.scrollTop = Math.max(0, idx * ROW_H - viewH / 2 + ROW_H / 2);
    this.scrollMemo.tree = tree.scrollTop;
    this.renderTreeWindow();
    this.markRevealRow(idx);
  }
  /**
   * 按行号把定位高亮贴到当前窗口里的那一行。
   * 虚拟列表每次重画都会换掉行元素，标记必须跟着新元素重贴，否则只在「本来就在视口里」
   * 那种不需要滚动的情况下才看得到方框。
   */
  markRevealRow(index) {
    var _a, _b, _c;
    const el = (_a = this.treeWindowEl) == null ? void 0 : _a.querySelector(`[data-row-index="${index}"]`);
    if (!el) return;
    const prev = this.revealFlashEl;
    if (prev && prev !== el) {
      window.clearTimeout((_b = this.revealTimers.get(prev)) != null ? _b : 0);
      prev.removeClass("ls-reveal-flash");
      this.revealTimers.delete(prev);
      this.revealMarked.delete(prev);
    }
    for (const old of Array.from(this.revealMarked)) {
      if (old !== prev && !old.isConnected) {
        window.clearTimeout((_c = this.revealTimers.get(old)) != null ? _c : 0);
        this.revealMarked.delete(old);
      }
    }
    this.revealFlashEl = el;
    if (el.classList.contains("ls-reveal-flash")) return;
    this.markRevealed(el, true);
  }
  // ------------------------------------------------------------------ 渲染
  /** 重绘/关闭时把上一轮的滚动帧与长按计时作废，别让旧状态漏到新 DOM */
  resetTreeRuntime() {
    if (this.treeScrollRaf) {
      window.cancelAnimationFrame(this.treeScrollRaf);
      this.treeScrollRaf = 0;
    }
    if (this.press.timer) {
      window.clearTimeout(this.press.timer);
      this.press.timer = 0;
    }
    this.press.row = null;
    this.press.fired = false;
    this.press.moved = false;
    this.suppressClick = false;
  }
  /** 按展开态把当前可见的树摊平成行；只算数据，不建 DOM。folder 记所属目录 / 书库行的下标 */
  flattenTreeRows() {
    const out = [];
    const walk = (node, depth, rootPath, rootIndex, parent) => {
      const empty = node.count === 0 && node.children.length === 0 && node.books.length === 0;
      const self = out.length;
      out.push(
        empty ? { kind: "empty", depth, node, rootPath, rootIndex, folder: parent } : { kind: "dir", depth, node, rootPath, rootIndex, folder: parent }
      );
      if (empty || !this.expanded.has(node.rel)) return;
      for (const child of node.children) walk(child, depth + 1, rootPath, rootIndex, self);
      for (const book of node.books) out.push({ kind: "book", depth, book, folder: self });
    };
    for (const g of this.rootGroups()) {
      const self = out.length;
      out.push({ kind: "lib", depth: 0, group: g, folder: -1 });
      if (!this.expanded.has(g.key)) continue;
      for (const child of g.tree.children) walk(child, 1, g.path, g.index, self);
      for (const book of g.tree.books) out.push({ kind: "book", depth: 0, book, folder: self });
    }
    return out;
  }
  render() {
    const root = this.contentEl;
    this.resetTreeRuntime();
    this.rememberScroll();
    root.empty();
    root.addClass("lsb");
    this.ensureRootGroupsExpanded();
    this.ensureDefaultExpanded();
    const head = root.createDiv({ cls: "lsb-head" });
    const title = head.createDiv({ cls: "lsb-title" });
    title.createSpan({ cls: "lsb-brand", text: "Living Stone" });
    this.subEl = title.createSpan({ cls: "lsb-sub", text: "" });
    const collapseBtn = head.createEl("button", {
      cls: "lsb-icon-btn clickable-icon",
      attr: {
        "aria-label": this.expanded.size ? "\u5168\u90E8\u6298\u53E0" : "\u5168\u90E8\u5C55\u5F00",
        title: this.expanded.size ? "\u5168\u90E8\u6298\u53E0" : "\u5C55\u5F00\u4E00\u7EA7\u5206\u7C7B"
      }
    });
    setPluginIcon(collapseBtn, this.expanded.size ? "chevrons-down-up" : "chevrons-up-down", this.expanded.size ? "\u6298\u53E0" : "\u5C55\u5F00");
    this.collapseBtn = collapseBtn;
    collapseBtn.addEventListener("click", (e) => {
      e.preventDefault();
      if (this.expanded.size) {
        this.expanded.clear();
      } else {
        this.expandAll();
      }
      void this.persistExpanded();
      this.render();
    });
    const refreshBtn = head.createEl("button", {
      cls: "lsb-icon-btn clickable-icon",
      attr: { "aria-label": "\u91CD\u5EFA\u7D22\u5F15", title: "\u91CD\u5EFA\u7D22\u5F15" }
    });
    setPluginIcon(refreshBtn, "refresh-cw", "\u91CD\u5EFA");
    refreshBtn.addEventListener("click", (e) => {
      e.preventDefault();
      void this.plugin.rebuildIndex().then(() => this.refresh());
    });
    const libBtn = head.createEl("button", {
      cls: "lsb-icon-btn lsb-lib-btn clickable-icon" + (this.libPanelOpen ? " is-active" : ""),
      attr: {
        "aria-label": "\u4E66\u5E93\u8BBE\u7F6E",
        title: "\u4E66\u5E93\u8BBE\u7F6E\uFF1A\u6392\u5E8F\u3001\u6DFB\u52A0\u3001\u5220\u9664\u4E66\u5E93",
        "aria-expanded": this.libPanelOpen ? "true" : "false"
      }
    });
    setPluginIcon(libBtn, "settings", "\u2699");
    this.libBtn = libBtn;
    libBtn.addEventListener("click", (e) => {
      e.preventDefault();
      if (this.libPanelOpen) this.closeLibPanel();
      else this.openLibPanel();
    });
    if (this.libPanelOpen) this.openLibPanel();
    this.tabsEl = root.createDiv({ cls: "lsb-tabs", attr: { role: "tablist" } });
    for (const key of ["library", "search", "marks"]) {
      const meta = TAB_META[key];
      const b = this.tabsEl.createEl("button", {
        cls: "lsb-tab",
        attr: { role: "tab", title: meta.tip }
      });
      b.setAttr("data-tab", key);
      const ic = b.createSpan({ cls: "lsb-tab-ic" });
      setPluginIcon(ic, meta.icon, meta.label.charAt(0));
      b.createSpan({ cls: "lsb-tab-label", text: meta.label });
      b.addEventListener("click", () => this.setTab(key));
    }
    const searchWrap = root.createDiv({ cls: "lsb-search" });
    const field = searchWrap.createDiv({ cls: "lsb-search-field" });
    const input = field.createEl("input", {
      cls: "lsb-filter-input",
      attr: { type: "text", spellcheck: "false" }
    });
    this.inputEl = input;
    input.addEventListener("input", () => {
      var _a;
      if (this.tab === "search") {
        this.searchQuery = input.value;
        (_a = this.pane) == null ? void 0 : _a.onQueryChange(this.searchQuery);
      } else if (this.tab === "marks") {
        this.marksFilter = input.value;
        this.marksPicked.clear();
        this.marksLimit = MARKS_PAGE;
        this.renderMarksList();
      } else {
        this.libFilter = input.value;
        const shelf = this.contentEl.querySelector(".lsb-now");
        shelf == null ? void 0 : shelf.classList.toggle("lsr-hidden", !!this.libFilter);
        this.renderTree();
      }
    });
    input.addEventListener("keydown", (e) => {
      var _a;
      if (e.key === "Enter" && this.tab === "search") {
        e.preventDefault();
        (_a = this.pane) == null ? void 0 : _a.runNow(this.searchQuery);
      } else if (e.key === "Escape" && this.tab === "search") {
        e.preventDefault();
        this.setTab("library");
      }
    });
    this.syncClear = attachClearButton(field, input);
    const scopeBtn = searchWrap.createEl("button", {
      cls: "lsb-icon-btn lsb-scope-btn clickable-icon",
      attr: { type: "button", "aria-label": "\u68C0\u7D22\u8303\u56F4", title: "\u68C0\u7D22\u8303\u56F4" }
    });
    setPluginIcon(scopeBtn, "list-tree", "\u8303");
    const scopeBadge = scopeBtn.createSpan({ cls: "lsb-scope-badge is-empty" });
    this.scopeBtn = scopeBtn;
    this.scopeBadge = scopeBadge;
    scopeBtn.addEventListener("click", (e) => {
      var _a;
      e.preventDefault();
      e.stopPropagation();
      (_a = this.pane) == null ? void 0 : _a.toggleScopePanel(scopeBtn);
    });
    this.bodyEl = root.createDiv({ cls: "lsb-body" });
    this.syncChrome();
    this.renderBody();
  }
  /** 「添加书库」的候选目录：库里含 Markdown 的目录，篇数口径与侧栏一致 */
  folderDirs() {
    var _a, _b;
    const vault = this.app.vault;
    return foldersFromFiles((_b = (_a = vault.getFiles) == null ? void 0 : _a.call(vault)) != null ? _b : [], true);
  }
  /** 点齿轮：在侧栏之上弹一个浮窗，侧栏再矮也不占它的高度 */
  openLibPanel(focusAdd = false) {
    var _a, _b, _c;
    const anchor = this.libBtn;
    if (!anchor || !anchor.isConnected) return;
    (_a = this.libIndexUnsub) == null ? void 0 : _a.call(this);
    this.libIndexUnsub = null;
    (_b = this.libFloat) == null ? void 0 : _b.close();
    const float = openFloat({
      anchor,
      cls: "lsb-libpanel lsb-libpop",
      label: "\u4E66\u5E93\u7BA1\u7406",
      width: 320,
      // 路径补全列表挂 body，点它不算「点外面」
      inside: () => Array.from(activeDocument.querySelectorAll(".ls-path-ac")),
      onClose: () => {
        var _a2, _b2;
        (_a2 = this.libIndexUnsub) == null ? void 0 : _a2.call(this);
        this.libIndexUnsub = null;
        this.libFloat = null;
        this.libPanelOpen = false;
        (_b2 = this.pathSuggest) == null ? void 0 : _b2.destroy();
        this.pathSuggest = null;
        this.syncLibButton();
      }
    });
    this.libFloat = float;
    this.libPanelOpen = true;
    this.renderLibPanel(float.el);
    float.reposition();
    this.syncLibButton();
    if (focusAdd) {
      (_c = float.el.querySelector(".lsb-libpanel-add-path")) == null ? void 0 : _c.focus();
    }
  }
  closeLibPanel() {
    var _a;
    this.libPanelOpen = false;
    (_a = this.libFloat) == null ? void 0 : _a.close();
    this.syncLibButton();
  }
  /** 齿轮的选中态与展开状态：面板开合后统一刷这里 */
  syncLibButton() {
    const btn = this.libBtn;
    if (!btn) return;
    btn.toggleClass("is-active", this.libPanelOpen);
    btn.setAttr("aria-expanded", this.libPanelOpen ? "true" : "false");
  }
  /** 书库管理面板的内容：就地排序、改名、删除、添加，改动立即重建索引 */
  renderLibPanel(panel) {
    var _a, _b, _c, _d;
    const roots = (_a = this.plugin.settings.dataRoots) != null ? _a : [];
    const names = (_b = this.plugin.settings.dataRootNames) != null ? _b : [];
    panel.empty();
    const head = panel.createDiv({ cls: "lsb-libpanel-head" });
    head.createSpan({ cls: "lsb-libpanel-title", text: "\u4E66\u5E93\u7BA1\u7406" });
    const full = head.createEl("button", {
      cls: "lsb-libpanel-link",
      text: "\u5B8C\u6574\u8BBE\u7F6E",
      attr: { title: "\u6253\u5F00 Living Stone \u8BBE\u7F6E\u9875" }
    });
    full.addEventListener("click", () => {
      var _a2;
      const setting = this.app.setting;
      if (setting == null ? void 0 : setting.open) {
        setting.open();
        (_a2 = setting.openTabById) == null ? void 0 : _a2.call(setting, this.plugin.manifest.id);
      } else {
        new import_obsidian5.Notice("\u8BF7\u5230 \u8BBE\u7F6E \u2192 \u7B2C\u4E09\u65B9\u63D2\u4EF6 \u2192 Living Stone \u7BA1\u7406\u4E66\u5E93");
      }
    });
    const close = head.createEl("button", {
      cls: "lsb-icon-btn lsb-libpanel-close clickable-icon",
      text: "\xD7",
      attr: { "aria-label": "\u6536\u8D77\u4E66\u5E93\u8BBE\u7F6E", title: "\u6536\u8D77" }
    });
    close.addEventListener("click", () => {
      this.closeLibPanel();
    });
    const commit = async (nextRoots, nextNames) => {
      await this.plugin.setDataRoots(nextRoots, nextNames);
      this.library = this.plugin.library;
      this.render();
    };
    const countOf2 = (i) => this.library.books.filter((b) => this.library.rootIndexOf(b) === i).length;
    const move = (i, delta) => {
      const j = i + delta;
      if (j < 0 || j >= roots.length) return;
      const nextRoots = roots.slice();
      const nextNames = names.slice();
      [nextRoots[i], nextRoots[j]] = [nextRoots[j], nextRoots[i]];
      [nextNames[i], nextNames[j]] = [nextNames[j], nextNames[i]];
      void commit(nextRoots, nextNames);
    };
    const list = panel.createDiv({ cls: "lsb-libpanel-list" });
    roots.forEach((root, i) => {
      var _a2;
      const label = rootDisplayName(root, names[i]);
      const row = list.createDiv({ cls: "lsb-libpanel-row" });
      row.createSpan({ cls: "lsb-libpanel-idx", text: String(i + 1).padStart(2, "0") });
      const fields = row.createDiv({ cls: "lsb-libpanel-fields" });
      const name = fields.createEl("input", {
        cls: "lsb-libpanel-name",
        attr: {
          type: "text",
          placeholder: rootDisplayName(root),
          spellcheck: "false",
          "aria-label": `\u4E66\u5E93 ${i + 1} \u7684\u540D\u79F0`
        }
      });
      name.value = (_a2 = names[i]) != null ? _a2 : "";
      name.addEventListener("change", () => {
        const next = names.slice();
        next[i] = name.value.trim();
        void commit(roots, next);
      });
      const meta = fields.createDiv({ cls: "lsb-libpanel-meta", attr: { title: root } });
      meta.createSpan({ cls: "lsb-libpanel-path", text: root });
      meta.createSpan({ cls: "lsb-libpanel-count", text: `${countOf2(i)} \u7BC7` });
      const actions = row.createDiv({ cls: "lsb-libpanel-actions" });
      const up = actions.createEl("button", {
        cls: "lsb-libpanel-btn",
        text: "\u2191",
        attr: { "aria-label": `\u4E0A\u79FB\u4E66\u5E93\u300C${label}\u300D`, title: "\u4E0A\u79FB" }
      });
      up.disabled = i === 0;
      up.addEventListener("click", (e) => {
        e.preventDefault();
        move(i, -1);
      });
      const down = actions.createEl("button", {
        cls: "lsb-libpanel-btn",
        text: "\u2193",
        attr: { "aria-label": `\u4E0B\u79FB\u4E66\u5E93\u300C${label}\u300D`, title: "\u4E0B\u79FB" }
      });
      down.disabled = i === roots.length - 1;
      down.addEventListener("click", (e) => {
        e.preventDefault();
        move(i, 1);
      });
      const del = actions.createEl("button", {
        cls: "lsb-libpanel-btn is-danger",
        text: "\xD7",
        attr: { "aria-label": `\u79FB\u9664\u4E66\u5E93\u300C${label}\u300D`, title: "\u79FB\u9664\u8FD9\u4E2A\u4E66\u5E93\uFF08\u4E0D\u4F1A\u5220\u9664\u6587\u4EF6\uFF09" }
      });
      del.addEventListener("click", (e) => {
        e.preventDefault();
        void commit(
          roots.filter((_, j) => j !== i),
          names.filter((_, j) => j !== i)
        );
      });
    });
    if (!roots.length) {
      list.createDiv({ cls: "lsb-libpanel-empty", text: "\u8FD8\u6CA1\u6709\u4E66\u5E93\uFF0C\u5148\u5728\u4E0B\u9762\u6DFB\u52A0\u4E00\u4E2A\u3002" });
    }
    const sizeRow = panel.createDiv({ cls: "lsb-libpanel-size" });
    sizeRow.createSpan({ cls: "lsb-libpanel-size-label", text: "\u6B63\u5728\u9605\u8BFB\u5C01\u9762" });
    const sizeOpts = sizeRow.createDiv({ cls: "lsb-libpanel-size-opts" });
    const coverSize = (_c = this.plugin.settings.coverSize) != null ? _c : "m";
    for (const item of [
      { key: "s", label: "\u5C0F" },
      { key: "m", label: "\u4E2D" },
      { key: "l", label: "\u5927" }
    ]) {
      const b = sizeOpts.createEl("button", {
        cls: "lsb-libpanel-size-btn" + (coverSize === item.key ? " is-active" : ""),
        text: item.label,
        attr: { "aria-label": `\u6B63\u5728\u9605\u8BFB\u5C01\u9762\uFF1A${item.label}` }
      });
      b.addEventListener("click", (e) => {
        e.preventDefault();
        void this.plugin.setCoverSize(item.key);
      });
    }
    this.renderLibIndexActions(panel);
    const add = panel.createDiv({ cls: "lsb-libpanel-add" });
    add.createDiv({ cls: "lsb-libpanel-add-title", text: "\uFF0B \u6DFB\u52A0\u4E66\u5E93" });
    const pathField = add.createDiv({ cls: "lsb-libpanel-add-field" });
    const pathInput = pathField.createEl("input", {
      cls: "lsb-libpanel-add-path",
      attr: {
        type: "text",
        placeholder: "\u5E93\u5185\u8DEF\u5F84\uFF0C\u5982 02 \u8D44\u6E90/03 \u4E66\u5E93",
        spellcheck: "false",
        autocomplete: "off"
      }
    });
    const addRow = add.createDiv({ cls: "lsb-libpanel-add-row" });
    const nameInput = addRow.createEl("input", {
      cls: "lsb-libpanel-add-name",
      attr: { type: "text", placeholder: "\u4E66\u5E93\u540D\uFF08\u53EF\u9009\uFF09", spellcheck: "false" }
    });
    const addBtn = addRow.createEl("button", { cls: "lsb-libpanel-add-btn", text: "\u6DFB\u52A0" });
    (_d = this.pathSuggest) == null ? void 0 : _d.destroy();
    this.pathSuggest = attachPathSuggest(pathInput, pathField, this.folderDirs(), roots, {
      onPick: () => nameInput.focus(),
      // 面板是浮窗但内容区可滚，列表挂 body 上才不会被裁掉
      floating: true
    });
    const submit = () => {
      const path = normalizeRoot(pathInput.value.trim());
      if (!path) return;
      if (roots.some((r) => normalizeRoot(r) === path)) {
        new import_obsidian5.Notice("\u8FD9\u4E2A\u4E66\u5E93\u5DF2\u7ECF\u6DFB\u52A0\u8FC7\u4E86");
        return;
      }
      void commit([...roots, path], [...names, nameInput.value.trim()]);
    };
    addBtn.addEventListener("click", () => submit());
    pathInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    });
    nameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    });
  }
  /** 书库管理浮窗里的索引入口：状态一句话 + 增量更新 / 全部重建 */
  renderLibIndexActions(parent) {
    var _a, _b, _c;
    const box = parent.createDiv({ cls: "lsb-libpanel-index" });
    const head = box.createDiv({ cls: "lsb-libpanel-index-head" });
    head.createSpan({ cls: "lsb-libpanel-index-title", text: "\u6B63\u6587\u68C0\u7D22\u7D22\u5F15" });
    const actions = head.createDiv({ cls: "lsb-libpanel-index-actions" });
    const incremental = actions.createEl("button", {
      cls: "lsb-libpanel-index-btn",
      text: "\u589E\u91CF\u66F4\u65B0",
      attr: { "aria-label": "\u53EA\u66F4\u65B0\u4FEE\u6539\u8FC7\u7684\u6587\u6863", title: "\u53EA\u91CD\u65B0\u8BFB\u53D6\u4FEE\u6539\u8FC7\u7684\u6587\u6863" }
    });
    const rebuild = actions.createEl("button", {
      cls: "lsb-libpanel-index-btn",
      text: "\u5168\u90E8\u91CD\u5EFA",
      attr: { "aria-label": "\u5168\u90E8\u91CD\u65B0\u751F\u6210\u7D22\u5F15", title: "\u6E05\u7A7A\u540E\u91CD\u65B0\u8BFB\u53D6\u6240\u6709\u6B63\u6587" }
    });
    const stateEl = box.createDiv({ cls: "lsb-libpanel-index-state" });
    const unavailable = {
      state: "unavailable",
      done: 0,
      total: 0,
      docs: 0,
      bytes: 0,
      builtAt: 0
    };
    let updating = null;
    const show = (s) => {
      let text;
      if (s.state === "building") {
        const pct = s.total ? Math.round(s.done / s.total * 100) : 0;
        text = `\u6B63\u5728\u5EFA\u7ACB\uFF1A${s.done} / ${s.total}\uFF08${pct}%\uFF09\u2026`;
      } else if (s.state === "ready") {
        text = `\u5DF2\u5C31\u7EEA\uFF1A${s.docs} \u7BC7${formatIndexInfo(s)}`;
      } else if (s.state === "unavailable") {
        text = "\u4E0D\u53EF\u7528\uFF0C\u68C0\u7D22\u4F1A\u626B\u63CF\u5168\u5E93";
      } else {
        text = "\u5C1A\u672A\u5EFA\u7ACB\uFF0C\u542F\u52A8\u540E\u4F1A\u81EA\u52A8\u5EFA\u7ACB";
      }
      stateEl.setText(text);
      stateEl.className = "lsb-libpanel-index-state is-" + s.state;
      const busy = !!updating || s.state === "building";
      incremental.disabled = busy;
      rebuild.disabled = busy;
      incremental.setText(
        updating === "inc" || !updating && s.state === "building" ? "\u66F4\u65B0\u4E2D\u2026" : "\u589E\u91CF\u66F4\u65B0"
      );
      rebuild.setText(updating === "full" ? "\u91CD\u5EFA\u4E2D\u2026" : "\u5168\u90E8\u91CD\u5EFA");
    };
    const run = (mode) => {
      var _a2, _b2, _c2, _d, _e;
      if (updating || ((_b2 = (_a2 = this.plugin.searchIndex) == null ? void 0 : _a2.getStatus) == null ? void 0 : _b2.call(_a2).state) === "building") return;
      updating = mode;
      show((_e = (_d = (_c2 = this.plugin.searchIndex) == null ? void 0 : _c2.getStatus) == null ? void 0 : _d.call(_c2)) != null ? _e : unavailable);
      const task = mode === "inc" ? this.plugin.updateIndex() : this.plugin.rebuildIndex();
      void Promise.resolve(task).then(() => {
        var _a3, _b3, _c3, _d2, _e2;
        updating = null;
        this.library = this.plugin.library;
        (_b3 = (_a3 = this.plugin).refreshViews) == null ? void 0 : _b3.call(_a3);
        this.render();
        show((_e2 = (_d2 = (_c3 = this.plugin.searchIndex) == null ? void 0 : _c3.getStatus) == null ? void 0 : _d2.call(_c3)) != null ? _e2 : unavailable);
      }).catch((e) => {
        var _a3, _b3, _c3;
        console.warn(`[Living Stone] ${mode === "inc" ? "\u589E\u91CF\u66F4\u65B0" : "\u5168\u90E8\u91CD\u5EFA"}\u7D22\u5F15\u5931\u8D25`, e);
        updating = null;
        show((_c3 = (_b3 = (_a3 = this.plugin.searchIndex) == null ? void 0 : _a3.getStatus) == null ? void 0 : _b3.call(_a3)) != null ? _c3 : unavailable);
      });
    };
    incremental.addEventListener("click", (e) => {
      e.preventDefault();
      run("inc");
    });
    rebuild.addEventListener("click", (e) => {
      e.preventDefault();
      run("full");
    });
    (_a = this.libIndexUnsub) == null ? void 0 : _a.call(this);
    this.libIndexUnsub = (_c = (_b = this.plugin.searchIndex) == null ? void 0 : _b.subscribe(show)) != null ? _c : null;
    if (!this.libIndexUnsub) show(unavailable);
  }
  // ------------------------------------------------------------------ 书库 / 搜索 子页
  /** 切换子页：只重建下半部分，头部与输入框原地复用 */
  setTab(next) {
    var _a, _b;
    if (this.tab === next) {
      (_a = this.inputEl) == null ? void 0 : _a.focus();
      return;
    }
    this.tab = next;
    this.syncChrome();
    this.renderBody();
    (_b = this.inputEl) == null ? void 0 : _b.focus();
  }
  /** 分页高亮、输入框内容/占位、头部副标题、折叠按钮显隐，全部按当前子页同步 */
  syncChrome() {
    var _a, _b, _c;
    if (this.tabsEl) {
      for (const b of Array.from(this.tabsEl.querySelectorAll(".lsb-tab"))) {
        const on = b.getAttribute("data-tab") === this.tab;
        b.toggleClass("is-active", on);
        b.setAttr("aria-selected", on ? "true" : "false");
      }
    }
    if (this.inputEl) {
      const search = this.tab === "search";
      const marks = this.tab === "marks";
      this.inputEl.value = search ? this.searchQuery : marks ? this.marksFilter : this.libFilter;
      this.inputEl.placeholder = search ? "\u68C0\u7D22\u6B63\u6587\uFF0C\u7A7A\u683C\u5206\u9694\u591A\u4E2A\u5173\u952E\u8BCD\u2026" : marks ? "\u7B5B\u9009\u6807\u8BB0\u6587\u5B57\u6216\u4E66\u540D\u2026" : "\u7B5B\u9009\u4E66\u540D\u2026";
      (_a = this.syncClear) == null ? void 0 : _a.call(this);
    }
    (_b = this.collapseBtn) == null ? void 0 : _b.toggleClass("lsr-hidden", this.tab !== "library");
    (_c = this.scopeBtn) == null ? void 0 : _c.toggleClass("lsr-hidden", this.tab !== "search");
    if (this.subEl) {
      const groups = this.rootGroups();
      this.subEl.setText(
        this.tab === "search" ? "\u5168\u6587\u68C0\u7D22" : this.tab === "marks" ? this.marksSummary() : `${this.library.books.length} \u7BC7 \xB7 ${this.library.buildTree().children.length} \u7C7B` + (groups.length > 1 ? ` \xB7 ${groups.length} \u5E93` : "")
      );
    }
  }
  /** 标记页的副标题：扫描进度 / 总处数 */
  marksSummary() {
    const idx = this.plugin.marksIndex;
    if (!idx) return "\u5168\u5E93\u6807\u8BB0";
    const st = idx.status();
    if (!st.total) return "\u5168\u5E93\u6807\u8BB0";
    if (!st.done) return `\u626B\u63CF\u4E2D ${st.scanned}/${st.total} \u7BC7`;
    return `${st.marks} \u5904 \xB7 ${idx.entries().length} \u7BC7`;
  }
  renderBody() {
    var _a;
    const body = this.bodyEl;
    if (!body) return;
    this.rememberScroll();
    body.empty();
    if (this.tab !== "marks") this.unmountMarks();
    if (this.tab === "search") {
      if (!this.pane) this.pane = new SearchPane(this.plugin);
      this.pane.unmount();
      this.pane.mount(body);
      if (this.scopeBtn) this.pane.bindScopeButton(this.scopeBtn, this.scopeBadge);
      return;
    }
    (_a = this.pane) == null ? void 0 : _a.unmount();
    if (this.tab === "marks") {
      this.renderMarks(body);
      return;
    }
    if (!this.libFilter) this.renderReadingNow(body);
    this.treeEl = body.createDiv({ cls: "lsb-tree" });
    this.ignoredEl = body.createDiv({ cls: "lsb-ignored-wrap" });
    this.bindTreeEvents(this.treeEl);
    this.renderTree();
    this.restoreScroll();
  }
  /** 重绘前记录纵向（书库树）与横向（正在阅读书架）的滚动位置 */
  rememberScroll() {
    const tree = this.contentEl.querySelector(".lsb-tree");
    if (tree) this.scrollMemo.tree = tree.scrollTop;
    const rail = this.contentEl.querySelector(".lsb-now-rail");
    if (rail) this.scrollMemo.rail = rail.scrollLeft;
  }
  /** 新 DOM 建好后把位置放回去；元素不存在（如搜索页）就跳过 */
  restoreScroll() {
    var _a;
    const wanted = this.scrollMemo.tree;
    if (this.treeEl && wanted) {
      this.treeEl.scrollTop = wanted;
      this.renderTreeWindow();
      const tree = this.treeEl;
      window.requestAnimationFrame(() => {
        if (tree !== this.treeEl) return;
        if (tree.scrollTop > 1) return;
        tree.scrollTop = wanted;
        this.renderTreeWindow();
      });
    }
    const rail = (_a = this.bodyEl) == null ? void 0 : _a.querySelector(".lsb-now-rail");
    if (rail && this.scrollMemo.rail) rail.scrollLeft = this.scrollMemo.rail;
  }
  // ------------------------------------------------------------------ 标记子页
  renderMarks(body) {
    const idx = this.plugin.marksIndex;
    if (!idx) {
      body.createDiv({ cls: "lsb-marks-empty", text: "\u6807\u8BB0\u7D22\u5F15\u8FD8\u6CA1\u51C6\u5907\u597D\uFF0C\u7A0D\u540E\u518D\u6253\u5F00\u8FD9\u4E2A\u9875\u7B7E\u8BD5\u8BD5\u3002" });
      return;
    }
    const wrap = body.createDiv({ cls: "lsb-marks" });
    this.marksStatusEl = wrap.createDiv({ cls: "lsb-marks-status" });
    this.renderMarksKindHint(wrap);
    this.marksListEl = wrap.createDiv({ cls: "lsb-marks-list" });
    this.marksFootEl = wrap.createDiv({ cls: "lsb-marks-foot" });
    this.marksListEl.addEventListener(
      "scroll",
      () => {
        const list = this.marksListEl;
        if (!list || !this.marksMore) return;
        if (list.scrollTop + list.clientHeight < list.scrollHeight - 240) return;
        this.marksLimit += MARKS_PAGE;
        this.renderMarksList(true);
      },
      { passive: true }
    );
    if (!this.marksUnsub) this.marksUnsub = idx.subscribe(() => this.onMarksChanged());
    if (!idx.started) idx.start();
    this.marksLimit = MARKS_PAGE;
    this.renderMarksList();
  }
  /** 一句小声明：加粗 / 删除线默认不列，想看得去设置里打开 */
  renderMarksKindHint(parent) {
    const off = [];
    if (this.plugin.settings.noteBold !== true) off.push("\u52A0\u7C97");
    if (this.plugin.settings.noteStrike !== true) off.push("\u5220\u9664\u7EBF");
    if (!off.length) return;
    parent.createDiv({
      cls: "lsb-marks-hint",
      text: `\u9ED8\u8BA4\u53EA\u5217\u9AD8\u4EAE\u4E0E\u4E0B\u5212\u7EBF\uFF1B${off.join("\u3001")}\u53EF\u5728\u8BBE\u7F6E\u91CC\u6253\u5F00\u3002`
    });
  }
  /** 离开标记页：退订、停掉待重画，别让后台扫描一直刷别的页 */
  unmountMarks() {
    var _a;
    (_a = this.marksUnsub) == null ? void 0 : _a.call(this);
    this.marksUnsub = null;
    if (this.marksRaf) {
      window.cancelAnimationFrame(this.marksRaf);
      this.marksRaf = 0;
    }
    this.marksStatusEl = null;
    this.marksListEl = null;
    this.marksFootEl = null;
    this.marksRows = [];
    this.marksBoxes = [];
  }
  /** 扫描途中会推很多次：合并到一帧里重画，别把侧栏刷抖 */
  onMarksChanged() {
    if (this.marksRaf) return;
    const st = this.plugin.marksIndex.status();
    if (!st.done && Date.now() - this.marksPaintAt < 500) {
      this.updateMarksStatus(st);
      if (this.subEl) this.subEl.setText(this.marksSummary());
      return;
    }
    this.marksRaf = window.requestAnimationFrame(() => {
      this.marksRaf = 0;
      if (this.tab !== "marks") return;
      this.marksPaintAt = Date.now();
      this.renderMarksList(true);
      if (this.subEl) this.subEl.setText(this.marksSummary());
    });
  }
  /** 顶部那行进度 / 总数 */
  updateMarksStatus(st) {
    const status = this.marksStatusEl;
    if (!status) return;
    status.empty();
    if (!st.done && st.total) {
      const cached = st.reused ? `\uFF08\u7F13\u5B58 ${st.reused} \u7BC7\uFF09` : "";
      status.createSpan({ text: `\u6B63\u5728\u626B\u63CF\u5168\u5E93\u2026 ${st.scanned} / ${st.total} \u7BC7${cached}` });
      return;
    }
    status.createSpan({ text: `\u5168\u5E93 ${st.marks} \u5904 \xB7 ${this.plugin.marksIndex.entries().length} \u7BC7` });
    const again = status.createEl("button", {
      cls: "lsb-marks-rescan",
      text: "\u91CD\u65B0\u626B\u63CF",
      attr: { type: "button", title: "\u91CD\u65B0\u8BFB\u4E00\u904D\u5168\u5E93\u6B63\u6587\uFF0C\u627E\u51FA\u6240\u6709\u6807\u8BB0" }
    });
    again.addEventListener("click", () => this.plugin.marksIndex.start());
  }
  renderMarksList(keepScroll = false) {
    var _a, _b;
    const list = this.marksListEl;
    if (!list) return;
    const idx = this.plugin.marksIndex;
    const st = idx.status();
    this.updateMarksStatus(st);
    const top = keepScroll ? list.scrollTop : 0;
    list.empty();
    const q = this.marksFilter.trim().toLowerCase();
    const rows = [];
    for (const entry of idx.entries()) {
      for (const span of entry.spans) {
        if (q && !(span.text + " " + entry.title).toLowerCase().includes(q)) continue;
        rows.push({ key: `${entry.path}#${span.open[0]}`, path: entry.path, title: entry.title, span });
      }
    }
    const live = new Set(rows.map((r) => r.key));
    for (const k of Array.from(this.marksPicked)) if (!live.has(k)) this.marksPicked.delete(k);
    if (!rows.length) {
      this.marksRows = [];
      this.marksMore = 0;
      const empty = list.createDiv({ cls: "lsb-marks-empty" });
      empty.setText(
        !st.done && st.total ? "\u6B63\u5728\u626B\u63CF\u2026" : q ? "\u6CA1\u6709\u5339\u914D\u7684\u6807\u8BB0\u3002" : "\u8FD8\u6CA1\u6709\u4EFB\u4F55\u6807\u8BB0\u3002\u5728\u9605\u8BFB\u5668\u91CC\u9009\u4E2D\u6587\u5B57\uFF0C\u7528\u5212\u8BCD\u5DE5\u5177\u6761\u5C31\u80FD\u52A0\u4E0A\u3002"
      );
      this.syncMarksFoot();
      return;
    }
    const counts = /* @__PURE__ */ new Map();
    for (const row of rows) counts.set(row.path, ((_a = counts.get(row.path)) != null ? _a : 0) + 1);
    const drawn = [];
    this.marksBoxes = [];
    let lastPath = "";
    for (const row of rows) {
      if (drawn.length >= this.marksLimit) break;
      if (row.path !== lastPath) {
        lastPath = row.path;
        const head = list.createDiv({ cls: "lsb-mark-book", attr: { title: row.path } });
        head.createSpan({ cls: "lsb-mark-book-name", text: row.title });
        head.createSpan({ cls: "lsb-mark-book-n", text: String((_b = counts.get(row.path)) != null ? _b : 1) });
        head.addEventListener("click", () => void this.openBookAt(row.path));
      }
      const line = list.createDiv({ cls: "lsb-mark-row" });
      line.dataset.kind = row.span.kind;
      const box = line.createEl("input", {
        cls: "lsb-mark-pick",
        attr: { type: "checkbox", "aria-label": "\u9009\u4E2D\u8FD9\u5904\u6807\u8BB0" }
      });
      box.checked = this.marksPicked.has(row.key);
      for (const evt of ["click", "pointerdown"]) {
        box.addEventListener(evt, (e) => e.stopPropagation());
      }
      box.addEventListener("change", () => {
        if (box.checked) this.marksPicked.add(row.key);
        else this.marksPicked.delete(row.key);
        this.syncMarksFoot();
      });
      const main = line.createDiv({ cls: "lsb-mark-main" });
      main.createSpan({ cls: "lsb-mark-kind", text: FORMAT_LABEL[row.span.kind] });
      main.createSpan({ cls: "lsb-mark-text", text: row.span.text });
      line.setAttr(
        "title",
        `${FORMAT_LABEL[row.span.kind]}\uFF1A${row.span.text}
\u5355\u51FB\u6253\u5F00\u8FD9\u7BC7\u5E76\u8DF3\u5230\u8FD9\u4E00\u5904`
      );
      line.addEventListener("click", () => void this.openMark(row));
      this.marksBoxes.push(box);
      drawn.push(row);
    }
    this.marksRows = drawn;
    this.marksMore = rows.length - drawn.length;
    if (this.marksMore > 0) {
      const more = list.createDiv({
        cls: "lsb-marks-more",
        text: `\u5DF2\u663E\u793A ${drawn.length} / ${rows.length} \u5904 \xB7 \u7EE7\u7EED\u5411\u4E0B\u6EDA\u52A8\u52A0\u8F7D`
      });
      more.addEventListener("click", () => {
        this.marksLimit += MARKS_PAGE;
        this.renderMarksList(true);
      });
    }
    this.syncMarksFoot();
    if (keepScroll) list.scrollTop = top;
  }
  syncMarksFoot() {
    const foot = this.marksFootEl;
    if (!foot) return;
    foot.empty();
    const total = this.marksRows.length;
    const n = this.marksPicked.size;
    if (!total) return;
    const all = foot.createEl("button", {
      cls: "lsb-mark-btn",
      text: n >= total && n > 0 ? "\u53D6\u6D88\u5168\u9009" : "\u5168\u9009",
      attr: { type: "button" }
    });
    all.addEventListener("click", () => {
      const clear = this.marksPicked.size >= total;
      this.marksPicked.clear();
      if (!clear) for (const r of this.marksRows) this.marksPicked.add(r.key);
      for (const box of this.marksBoxes) box.checked = this.marksPicked.size > 0;
      this.syncMarksFoot();
    });
    const del = foot.createEl("button", {
      cls: "lsb-mark-btn lsb-mark-del",
      text: n ? `\u53D6\u6D88\u6807\u8BB0 ${n}` : "\u53D6\u6D88\u6807\u8BB0",
      attr: {
        type: "button",
        title: "\u53EA\u53BB\u6389 ==\u3001~~\u3001<u> \u8FD9\u4E9B\u6807\u8BB0\u7B26\u53F7\uFF0C\u6B63\u6587\u6587\u5B57\u4E00\u4E2A\u5B57\u90FD\u4E0D\u52A8"
      }
    });
    del.disabled = n === 0;
    del.addEventListener("click", () => void this.removePickedMarks());
  }
  /** 打开某一篇并跳到这一处标记 */
  async openMark(row) {
    var _a;
    const book = this.library.byPath.get(row.path);
    if (!book) {
      new import_obsidian5.Notice(`\u627E\u4E0D\u5230\u8FD9\u7BC7\uFF1A${row.path}`);
      return;
    }
    const entry = this.plugin.marksIndex.entries().find((e) => e.path === row.path);
    const nth = ((_a = entry == null ? void 0 : entry.spans) != null ? _a : []).filter((s) => s.kind === row.span.kind && s.text === row.span.text).findIndex((s) => s.open[0] === row.span.open[0]);
    await this.plugin.activateReader(book, {
      mark: encodeMarkTarget({ kind: row.span.kind, text: row.span.text, nth: Math.max(0, nth) })
    });
  }
  async openBookAt(path) {
    const book = this.library.byPath.get(path);
    if (!book) {
      new import_obsidian5.Notice(`\u627E\u4E0D\u5230\u8FD9\u7BC7\uFF1A${path}`);
      return;
    }
    await this.plugin.activateReader(book);
  }
  /** 把勾选的标记从各自的原文里去掉（每篇一次写盘） */
  async removePickedMarks() {
    var _a;
    const picked = this.marksRows.filter((r) => this.marksPicked.has(r.key));
    if (!picked.length) return;
    const byPath = /* @__PURE__ */ new Map();
    for (const row of picked) {
      const list = (_a = byPath.get(row.path)) != null ? _a : [];
      list.push(row);
      byPath.set(row.path, list);
    }
    let removed = 0;
    let missed = 0;
    const touched = [];
    for (const [path, rows] of byPath) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof import_obsidian5.TFile)) {
        missed += rows.length;
        continue;
      }
      let raw = "";
      try {
        raw = await this.app.vault.read(file);
      } catch (e) {
        missed += rows.length;
        continue;
      }
      const drop = new Uint8Array(raw.length);
      let hit = 0;
      for (const row of rows) {
        const cuts = this.cutsFor(raw, row.span);
        if (!cuts) {
          missed++;
          continue;
        }
        for (const [s, e] of cuts) {
          for (let i = Math.max(0, s); i < Math.min(raw.length, e); i++) drop[i] = 1;
        }
        hit++;
      }
      if (!hit) {
        missed += rows.length;
        continue;
      }
      let next = "";
      for (let i = 0; i < raw.length; i++) if (!drop[i]) next += raw[i];
      try {
        await this.app.vault.modify(file, next);
      } catch (e) {
        console.warn("[Living Stone] \u5199\u5165\u5931\u8D25", path, e);
        missed += rows.length;
        continue;
      }
      removed += hit;
      touched.push(path);
      this.plugin.marksIndex.set(path, scanFormats(next));
    }
    this.marksPicked.clear();
    if (removed) {
      this.plugin.noteBookEdited();
      this.plugin.refreshReaderFor(touched);
    }
    new import_obsidian5.Notice(
      removed ? `\u5DF2\u53D6\u6D88 ${removed} \u5904\u6807\u8BB0\uFF0C\u6B63\u6587\u6587\u5B57\u4FDD\u7559${missed ? `\uFF1B${missed} \u5904\u5BF9\u4E0D\u4E0A\u5DF2\u8DF3\u8FC7` : ""}` : "\u8FD9\u4E9B\u6807\u8BB0\u5728\u539F\u6587\u91CC\u5BF9\u4E0D\u4E0A\uFF0C\u6CA1\u6709\u6539\u52A8"
    );
    this.renderMarksList();
  }
  /** 标记在原文里的两段切口；文件被改过、位置对不上时按内容再找一次 */
  cutsFor(raw, span) {
    const pair = FORMAT_MARK[span.kind];
    const [os, oe] = span.open;
    const [cs, ce] = span.close;
    if (raw.slice(os, oe) === pair.open && raw.slice(cs, ce) === pair.close) {
      return [
        [os, oe],
        [cs, ce]
      ];
    }
    const res = removeFormatAt(raw, span.kind, span.text, os / Math.max(1, raw.length));
    return res ? res.cuts.map((c) => [c.start, c.end]) : null;
  }
  // ------------------------------------------------------------ 正在阅读
  /** 正在阅读：横向书架，封面 + 书名；点开切换，长按另开标签页 */
  renderReadingNow(parent) {
    var _a, _b, _c, _d;
    const all = (_a = this.plugin.settings.readingNow) != null ? _a : [];
    const exists = (path) => {
      var _a2;
      if (this.library.byPath.has(path)) return true;
      const vault = this.app.vault;
      return !!((_a2 = vault.getAbstractFileByPath) == null ? void 0 : _a2.call(vault, path));
    };
    const keep = all.filter(exists);
    if (keep.length !== all.length) {
      this.plugin.settings.readingNow = keep;
      void this.plugin.saveSettings();
    }
    const entries = [];
    for (const path of keep) {
      const book = this.library.byPath.get(path);
      if (book) {
        entries.push({ path, title: book.title, book });
        continue;
      }
      const node = (_c = (_b = this.app.vault).getAbstractFileByPath) == null ? void 0 : _c.call(_b, path);
      if (!node) continue;
      if (!Array.isArray(node.children)) continue;
      entries.push({ path, title: node.path.split("/").pop() || path, folder: node });
    }
    if (!entries.length) return;
    const size = (_d = this.plugin.settings.coverSize) != null ? _d : "m";
    const wrap = parent.createDiv({ cls: `lsb-now lsb-now-${size}` });
    const head = wrap.createDiv({ cls: "lsb-now-head" });
    const caret = head.createSpan({ cls: "lsb-caret" + (this.nowOpen ? " is-open" : "") });
    setPluginIcon(caret, "chevron-right", "\u25B8");
    head.createSpan({ cls: "lsb-now-title", text: "\u6B63\u5728\u9605\u8BFB" });
    head.createSpan({ cls: "lsb-now-count", text: String(entries.length) });
    const rail = wrap.createDiv({ cls: "lsb-now-rail" });
    rail.addEventListener(
      "wheel",
      (e) => {
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        if (rail.scrollWidth <= rail.clientWidth) return;
        e.preventDefault();
        rail.scrollLeft += e.deltaY;
      },
      { passive: false }
    );
    const apply = (open) => {
      wrap.toggleClass("is-collapsed", !open);
      caret.toggleClass("is-open", open);
    };
    head.addEventListener("click", () => {
      this.nowOpen = !this.nowOpen;
      apply(this.nowOpen);
    });
    apply(this.nowOpen);
    for (const entry of entries) this.renderNowCard(rail, entry);
  }
  renderNowCard(rail, entry) {
    var _a, _b, _c;
    const isFolder = !entry.book;
    const card = rail.createDiv({
      cls: "lsb-now-card" + (isFolder ? " is-folder" : ""),
      attr: {
        "data-path": entry.path,
        title: isFolder ? `${entry.title}
\u5355\u51FB\u5728\u4E66\u5E93\u4E2D\u663E\u793A\u8FD9\u4E2A\u6587\u4EF6\u5939\uFF08\u6574\u5939\u7B97\u4E00\u672C\uFF09` : `${entry.title}
\u5355\u51FB\u9605\u8BFB \xB7 \u957F\u6309\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00`
      }
    });
    const cover = card.createDiv({
      cls: "lsb-now-cover" + (isFolder ? " is-folder" : "")
    });
    card.createDiv({ cls: "lsb-now-name", text: entry.title, attr: { title: entry.title } });
    if (((_c = (_b = (_a = this.plugin).activeReaderPath) == null ? void 0 : _b.call(_a)) != null ? _c : "") === entry.path) card.addClass("is-current");
    const x = card.createEl("button", {
      cls: "lsb-now-x clickable-icon",
      attr: { "aria-label": `\u79FB\u51FA\u300C\u6B63\u5728\u9605\u8BFB\u300D\uFF1A${entry.title}`, title: "\u79FB\u51FA\u6B63\u5728\u9605\u8BFB" }
    });
    setPluginIcon(x, "x", "\xD7");
    for (const evt of ["pointerdown", "pointerup", "click"]) {
      x.addEventListener(evt, (e) => e.stopPropagation());
    }
    x.addEventListener("click", (e) => {
      e.preventDefault();
      void this.plugin.toggleReadingNow(entry.path);
    });
    if (isFolder) {
      const icon = cover.createSpan({ cls: "lsb-now-folder-icon" });
      setPluginIcon(icon, "folder-open", "\u{1F4C1}");
      const reveal = () => {
        var _a2, _b2;
        return void ((_b2 = (_a2 = this.plugin).revealInLibrary) == null ? void 0 : _b2.call(_a2, entry.path, true));
      };
      bindLongPress(card, reveal, reveal);
    } else {
      bindLongPress(
        card,
        () => void this.plugin.openInNewTab(entry.book),
        () => void this.plugin.activateReader(entry.book)
      );
      void this.fillCover(cover, entry.book);
    }
  }
  /** 封面：书里有图就用图，没有就拿开头几行当预览 */
  async fillCover(cover, book) {
    const key = `${book.path}|${book.mtime}`;
    let info = this.covers.get(key);
    if (!info) {
      info = {};
      try {
        const raw = await this.plugin.library.read(book);
        const link = coverLink(raw);
        if (link) {
          const file = this.app.metadataCache.getFirstLinkpathDest(link, book.path);
          if (file) {
            try {
              if (typeof this.app.vault.getResourcePath === "function") {
                info.img = this.app.vault.getResourcePath(file);
              }
            } catch (e) {
            }
            if (!info.img) {
              try {
                info.img = this.app.vault.adapter.getResourcePath(file.path);
              } catch (e) {
              }
            }
          }
        }
        if (!info.img) info.preview = plainPreview(raw);
      } catch (e) {
        info.preview = "";
      }
      this.covers.set(key, info);
    }
    if (!cover.isConnected) return;
    if (info.img) {
      cover.addClass("has-img");
      cover.createEl("img", { attr: { src: info.img, alt: "" } });
      return;
    }
    cover.addClass("is-text");
    cover.createDiv({ cls: "lsb-now-cover-text", text: info.preview || book.title });
  }
  /**
   * 老版本没有「书库名」这一层：升级后 expanded 里只有分类 rel，没有分组键。
   * 第一次渲染时把分组展开，用户此前展开的分类照旧可见，不会只剩两行书库名。
   */
  ensureRootGroupsExpanded() {
    const groups = this.rootGroups();
    if (!groups.length || this.plugin.settings.rootGroupsInitialized) return;
    if (!groups.some((g) => this.expanded.has(g.key))) {
      for (const g of groups) this.expanded.add(g.key);
    }
    this.plugin.settings.rootGroupsInitialized = true;
    void this.persistExpanded();
  }
  /** 首次使用展开一级分类；用户「全部折叠」之后不再自动展开（靠 treeInitialized 记住） */
  ensureDefaultExpanded() {
    if (this.plugin.settings.treeInitialized) return;
    if (this.library.buildTree().count === 0) return;
    this.expandAll();
    this.plugin.settings.treeInitialized = true;
    void this.persistExpanded();
  }
  /** 只渲染视口附近的展平行：DOM 行数与书目总量无关 */
  renderTreeWindow() {
    const tree = this.treeEl;
    const win = this.treeWindowEl;
    if (!tree || !win) return;
    const total = this.flatRows.length;
    if (!total) {
      win.replaceChildren();
      this.updatePin(-1);
      return;
    }
    const start = Math.max(0, Math.floor(tree.scrollTop / ROW_H) - OVERSCAN);
    const end = Math.min(total, start + Math.ceil((tree.clientHeight || 520) / ROW_H) + OVERSCAN * 2);
    const frag = createFragment();
    for (let i = start; i < end; i++) frag.appendChild(this.createFlatRow(this.flatRows[i], i));
    win.replaceChildren(frag);
    const pending = this.revealRow;
    if (pending && Date.now() < pending.until) this.markRevealRow(pending.index);
    this.updatePin(Math.max(0, Math.min(total - 1, Math.floor(tree.scrollTop / ROW_H))));
  }
  /**
   * 目录树吸顶条：视口最上面一行属于某个书库 / 文件夹（书、子文件夹、空文件夹都算）时，
   * 把它钉在树顶部——各个书库和文件夹都能吸顶。
   * 它自己那行已经滚到视口上面才显示；点一下折叠它并回到它的位置。
   */
  updatePin(first) {
    const slot = this.pinSlotEl;
    const pin = this.pinEl;
    if (!slot || !pin) return;
    const tree = this.treeEl;
    const hide = () => {
      this.pinTarget = null;
      this.pinSig = "";
      slot.toggleClass("is-shown", false);
    };
    if (tree && this.pinMutedTop >= 0 && tree.scrollTop === this.pinMutedTop) {
      hide();
      return;
    }
    this.pinMutedTop = -1;
    const row = first >= 0 ? this.flatRows[first] : void 0;
    const ownerIdx = row ? row.folder : -1;
    const owner = ownerIdx >= 0 && ownerIdx < first ? this.flatRows[ownerIdx] : void 0;
    if (!owner || owner.kind !== "dir" && owner.kind !== "lib") {
      hide();
      return;
    }
    const key = owner.kind === "lib" ? owner.group.key : owner.node.rel;
    const name = owner.kind === "lib" ? owner.group.name : owner.node.name;
    const count = owner.kind === "lib" ? owner.group.tree.count : owner.node.count;
    this.pinTarget = { index: ownerIdx, key };
    slot.toggleClass("is-shown", true);
    const sig = `${ownerIdx}|${key}`;
    if (this.pinSig !== sig) {
      this.pinSig = sig;
      pin.empty();
      const caret = pin.createSpan({ cls: "lsb-caret is-open" });
      setPluginIcon(caret, "chevron-right", "\u25B8");
      pin.createSpan({ cls: "lsb-pin-name", text: name });
      pin.createSpan({ cls: "lsb-pin-count", text: String(count) });
    }
    const full = owner.kind === "lib" ? owner.group.path || owner.group.name : key.split("/").filter(Boolean).join(" / ") || name;
    pin.setAttr("aria-label", `\u6298\u53E0\u300C${full}\u300D`);
    pin.setAttr("title", `\u70B9\u51FB\u6298\u53E0\u300C${full}\u300D`);
  }
  /** 点吸顶条：折叠它并把这行滚到视口顶部，让折叠结果直接看得见 */
  collapsePinned() {
    const target = this.pinTarget;
    if (!target || !this.expanded.has(target.key)) return;
    this.expanded.delete(target.key);
    void this.persistExpanded();
    this.flatRows = this.flattenTreeRows();
    this.syncTreeHeight();
    const tree = this.treeEl;
    if (tree) {
      const last = Math.max(0, this.flatRows.length - 1);
      tree.scrollTop = Math.max(0, Math.min(target.index, last) * ROW_H);
      this.scrollMemo.tree = tree.scrollTop;
      this.pinMutedTop = tree.scrollTop;
    }
    this.renderTreeWindow();
  }
  createFlatRow(row, index) {
    const el = createDiv({ cls: "lsb-vrow" });
    el.style.top = index * ROW_H + "px";
    el.setAttr("data-row-index", String(index));
    this.rowData.set(el, row);
    if (row.kind === "book") {
      el.addClass("lsb-book");
      el.setAttr("data-depth", String(row.depth + 1));
      el.style.paddingLeft = 18 + row.depth * 12 + "px";
      this.decorateBookRow(el, row.book);
      return el;
    }
    if (row.kind === "lib") {
      el.addClass("lsb-dir", "lsb-lib");
      el.setAttr("data-row", "lib");
      el.setAttr("data-depth", "0");
      el.setAttr("data-group-key", row.group.key);
      el.setAttr("data-root-index", String(row.group.index));
      if (this.expanded.has(row.group.key)) el.addClass("is-open");
      const caret = el.createSpan({ cls: "lsb-caret" });
      setPluginIcon(caret, "chevron-right", "\u25B8");
      if (this.expanded.has(row.group.key)) caret.addClass("is-open");
      el.createSpan({
        cls: "lsb-dir-name",
        text: row.group.name,
        attr: { title: row.group.path || row.group.name }
      });
      el.createSpan({ cls: "lsb-count", text: String(row.group.tree.count) });
      return el;
    }
    el.addClass("lsb-dir");
    el.setAttr("data-row", row.kind);
    el.setAttr("data-depth", String(row.depth));
    el.setAttr("data-rel", row.node.rel);
    el.setAttr("data-root-index", String(row.rootIndex));
    if (row.kind === "empty") {
      el.addClass("lsb-dir-empty");
      el.style.paddingLeft = 6 + row.depth * 12 + 20 + "px";
      el.setAttribute("title", "\u7A7A\u6587\u4EF6\u5939\uFF08\u6CA1\u6709 Markdown \u6587\u6863\uFF09");
    } else {
      el.style.paddingLeft = 6 + row.depth * 12 + "px";
      if (this.expanded.has(row.node.rel)) el.addClass("is-open");
    }
    if (row.kind === "dir") {
      const caret = el.createSpan({ cls: "lsb-caret" });
      setPluginIcon(caret, "chevron-right", "\u25B8");
      if (this.expanded.has(row.node.rel)) caret.addClass("is-open");
    }
    el.createSpan({ cls: "lsb-dir-name", text: row.node.name });
    el.createSpan({ cls: "lsb-count", text: String(row.node.count) });
    const more = el.createEl("button", {
      cls: "lsb-dir-more clickable-icon",
      attr: {
        "aria-label": `\u66F4\u591A\u64CD\u4F5C\uFF1A${row.node.name}`,
        title: row.kind === "empty" ? "\u66F4\u591A\u64CD\u4F5C" : "\u66F4\u591A\u64CD\u4F5C\uFF1A\u6574\u5305\u5206\u4EAB / \u5FFD\u7565"
      }
    });
    setPluginIcon(more, "more-horizontal", "\u22EF");
    return el;
  }
  flashRow(row) {
    row.addClass("is-open");
    window.setTimeout(() => row.removeClass("is-open"), 600);
  }
  /**
   * 展开 / 折叠一行：把被点的那一行钉在原来的位置。
   * 子行增减会改变整棵树的长度，浏览器会按新高度重算滚动范围，
   * 只重画窗口不锁锚点的话，列表会自己跳（常见是跳回最上面）。
   */
  toggleFlatKey(key, rowEl) {
    const tree = this.treeEl;
    const index = Number(rowEl == null ? void 0 : rowEl.getAttribute("data-row-index"));
    const offset = tree && Number.isFinite(index) ? index * ROW_H - tree.scrollTop : 0;
    if (this.expanded.has(key)) this.expanded.delete(key);
    else this.expanded.add(key);
    void this.persistExpanded();
    this.flatRows = this.flattenTreeRows();
    this.syncTreeHeight();
    if (tree) {
      const next = Number.isFinite(index) ? this.indexOfKey(key) : -1;
      if (next >= 0) tree.scrollTop = Math.max(0, next * ROW_H - offset);
      this.scrollMemo.tree = tree.scrollTop;
    }
    this.renderTreeWindow();
  }
  /** 行在展平后列表里的位置；被折叠的父行自己还在，所以总能找到 */
  indexOfKey(key) {
    return this.flatRows.findIndex(
      (r) => r.kind === "lib" ? r.group.key === key : r.kind === "book" ? false : r.node.rel === key
    );
  }
  /** 占位层的高度 = 总行数 × 行高；展开/折叠后必须同步，否则滚动条长度是假的 */
  syncTreeHeight() {
    const spacer = this.spacerEl;
    if (!spacer) return;
    spacer.style.height = this.flatRows.length * ROW_H + "px";
    spacer.setAttr("data-total-rows", String(this.flatRows.length));
  }
  /** 滚动 + 点击全部委托在容器上；虚拟行随滚随建，不保留旧监听器 */
  bindTreeEvents(tree) {
    const clearTimer = () => {
      if (this.press.timer) window.clearTimeout(this.press.timer);
      this.press.timer = 0;
    };
    tree.addEventListener(
      "scroll",
      () => {
        if (this.press.row) {
          this.press.moved = true;
          clearTimer();
        }
        if (this.treeScrollRaf) return;
        this.treeScrollRaf = window.requestAnimationFrame(() => {
          this.treeScrollRaf = 0;
          this.renderTreeWindow();
        });
      },
      { passive: true }
    );
    const bookFrom = (e) => {
      var _a;
      const t = e.target;
      if (!t || t.closest("button")) return null;
      const row = t.closest(".lsb-book");
      if (!row) return null;
      const book = this.library.byPath.get((_a = row.getAttribute("data-path")) != null ? _a : "");
      return book ? { row, book } : null;
    };
    tree.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      this.suppressClick = false;
      const hit = bookFrom(e);
      if (!hit) {
        clearTimer();
        this.press.row = null;
        return;
      }
      clearTimer();
      this.press = { row: hit.row, timer: 0, fired: false, moved: false, x: e.clientX, y: e.clientY };
      this.press.timer = window.setTimeout(() => {
        this.press.timer = 0;
        if (this.press.moved) return;
        this.press.fired = true;
        void this.plugin.openInNewTab(hit.book);
      }, 450);
    });
    tree.addEventListener("pointermove", (e) => {
      if (!this.press.row) return;
      if (Math.abs(e.clientX - this.press.x) + Math.abs(e.clientY - this.press.y) > 8) {
        this.press.moved = true;
        clearTimer();
      }
    });
    tree.addEventListener("pointerup", () => {
      if (this.press.row && this.press.moved) this.suppressClick = true;
      clearTimer();
      this.press.row = null;
    });
    tree.addEventListener("pointercancel", () => {
      if (this.press.row) this.suppressClick = true;
      clearTimer();
      this.press.row = null;
    });
    tree.addEventListener("pointerleave", () => {
      if (this.press.row) this.press.moved = true;
      clearTimer();
    });
    tree.addEventListener("contextmenu", (e) => {
      var _a, _b, _c;
      const t = e.target;
      if (!t || t.closest("button")) return;
      const row = t.closest(".lsb-book, .lsb-dir");
      if (!row || !tree.contains(row)) return;
      let anchor = null;
      let open = null;
      if (row.classList.contains("lsb-book")) {
        const book = this.library.byPath.get((_a = row.getAttribute("data-path")) != null ? _a : "");
        if (book) {
          anchor = (_b = row.querySelector(".lsb-book-more")) != null ? _b : row;
          open = () => this.openBookMenu(anchor, book);
        }
      } else {
        const data = this.rowData.get(row);
        if (data && (data.kind === "dir" || data.kind === "empty")) {
          anchor = (_c = row.querySelector(".lsb-dir-more")) != null ? _c : row;
          open = () => this.openDirMenu(anchor, data.node, data.rootPath);
        }
      }
      if (!open) return;
      e.preventDefault();
      clearTimer();
      this.press = { row: null, timer: 0, fired: false, moved: false, x: 0, y: 0 };
      open();
    });
    tree.addEventListener("click", (e) => {
      var _a;
      const t = e.target;
      if (!t) return;
      if (this.suppressClick) {
        this.suppressClick = false;
        return;
      }
      const btn = t.closest("button");
      if (btn) {
        e.preventDefault();
        const row = btn.closest(".lsb-book, .lsb-dir");
        if (!row) return;
        if (btn.classList.contains("lsb-book-more")) {
          const book = this.library.byPath.get((_a = row.getAttribute("data-path")) != null ? _a : "");
          if (book) this.openBookMenu(btn, book);
          return;
        }
        if (btn.classList.contains("lsb-dir-more")) {
          const data = this.rowData.get(row);
          if (!data || data.kind !== "dir" && data.kind !== "empty") return;
          this.openDirMenu(btn, data.node, data.rootPath);
        }
        return;
      }
      const bookRow = t.closest(".lsb-book");
      if (bookRow && bookRow.getAttribute("data-path")) {
        const book = this.library.byPath.get(bookRow.getAttribute("data-path"));
        if (!book) return;
        if (this.press.fired) {
          this.press.fired = false;
          return;
        }
        if (e.button === 1 || e.metaKey || e.ctrlKey) void this.plugin.openInNewTab(book);
        else void this.plugin.activateReader(book);
        this.flashRow(bookRow);
        return;
      }
      const libRow = t.closest('.lsb-lib[data-row="lib"]');
      if (libRow) {
        const data = this.rowData.get(libRow);
        if (data && data.kind === "lib") this.toggleFlatKey(data.group.key, libRow);
        return;
      }
      const dirRow = t.closest('.lsb-dir[data-row="dir"]');
      if (dirRow) {
        const data = this.rowData.get(dirRow);
        if (data && data.kind === "dir") this.toggleFlatKey(data.node.rel, dirRow);
      }
    });
  }
  renderTree() {
    var _a, _b;
    const box = this.treeEl;
    if (!box) return;
    box.empty();
    (_a = this.ignoredEl) == null ? void 0 : _a.empty();
    this.flatRows = [];
    this.treeWindowEl = null;
    this.spacerEl = null;
    this.pinSlotEl = null;
    this.pinEl = null;
    this.pinSig = "";
    this.pinTarget = null;
    this.pinMutedTop = -1;
    if (!((_b = this.plugin.settings.dataRoots) != null ? _b : []).length) {
      const box2 = box.createDiv({ cls: "lsb-empty lsb-empty-nolib" });
      box2.createDiv({ cls: "lsb-empty-title", text: "\u8FD8\u6CA1\u6709\u6DFB\u52A0\u4E66\u5E93" });
      box2.createDiv({
        cls: "lsb-empty-text",
        text: "\u5148\u6307\u5B9A\u4E00\u4E2A\u653E md \u6587\u6863\u7684\u6587\u4EF6\u5939\uFF0C\u4E66\u624D\u4F1A\u51FA\u73B0\u5728\u8FD9\u91CC\u3002"
      });
      const btn = box2.createEl("button", { cls: "lsb-empty-btn mod-cta", text: "\u6DFB\u52A0\u4E66\u5E93" });
      btn.addEventListener("click", () => this.openLibPanel(true));
      return;
    }
    if (this.libFilter) {
      this.renderFlat(box);
      return;
    }
    const tree = this.library.buildTree();
    if (tree.count === 0 && tree.children.length === 0) {
      const vaultFiles = this.app.vault.getFiles().length;
      const scanning = vaultFiles === 0 || this.plugin.indexBusy === true;
      const box2 = box.createDiv({ cls: "lsb-empty" });
      box2.setText(
        scanning ? "\u6B63\u5728\u626B\u63CF\u5E93\u6587\u4EF6\u2026\uFF08Obsidian \u542F\u52A8\u540E\u9700\u8981\u4E00\u70B9\u65F6\u95F4\u8BFB\u53D6\u76EE\u5F55\uFF0C\u7A0D\u7B49\u4F1A\u81EA\u52A8\u51FA\u73B0\uFF09" : `\u300C${this.plugin.settings.dataRoots.join("\u3001")}\u300D\u4E0B\u6CA1\u6709 Markdown \u6587\u6863\uFF0C\u8BF7\u68C0\u67E5\u8BBE\u7F6E\u91CC\u7684\u4E66\u5E93\u6839\u76EE\u5F55\u3002`
      );
      if (!scanning) {
        const btn = box2.createEl("button", { cls: "lsb-empty-btn", text: "\u91CD\u65B0\u626B\u63CF" });
        btn.addEventListener("click", () => {
          void this.plugin.rebuildIndex().then(() => this.refresh());
        });
      }
      return;
    }
    this.flatRows = this.flattenTreeRows();
    const pinSlot = box.createDiv({ cls: "lsb-pin-slot" });
    const pinBtn = pinSlot.createEl("button", { cls: "lsb-pin", attr: { type: "button" } });
    pinBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.collapsePinned();
    });
    this.pinSlotEl = pinSlot;
    this.pinEl = pinBtn;
    this.pinSig = "";
    this.pinTarget = null;
    const spacer = box.createDiv({ cls: "lsb-virtual-spacer" });
    this.spacerEl = spacer;
    this.treeWindowEl = spacer.createDiv({ cls: "lsb-window" });
    box.setAttr("data-row-height", String(ROW_H));
    this.syncTreeHeight();
    this.renderTreeWindow();
    if (this.ignoredEl) this.renderIgnored(this.ignoredEl);
  }
  /** 忽略一个目录：索引里直接拿掉，书库与检索都不再出现它 */
  async ignoreDir(rel) {
    await this.plugin.addIgnoreFolder(rel);
    this.library = this.plugin.library;
    this.render();
  }
  async restoreDir(rel) {
    await this.plugin.removeIgnoreFolder(rel);
    this.library = this.plugin.library;
    this.render();
  }
  /** 忽略一本书：和目录一样从索引里拿掉 */
  async ignoreBook(book) {
    await this.plugin.addIgnoreBook(book.path);
    this.library = this.plugin.library;
    this.render();
  }
  async restoreBook(path) {
    await this.plugin.removeIgnoreBook(path);
    this.library = this.plugin.library;
    this.render();
  }
  /** 底部「已忽略」：列出被拿掉的文件夹和书，点「恢复」放回来 */
  renderIgnored(box) {
    var _a, _b;
    const dirs = (_a = this.plugin.settings.ignoreFolders) != null ? _a : [];
    const books = (_b = this.plugin.settings.ignoreBooks) != null ? _b : [];
    if (!dirs.length && !books.length) return;
    const wrap = box.createDiv({ cls: "lsb-ignored" });
    const head = wrap.createDiv({ cls: "lsb-ignored-head" });
    const caret = head.createSpan({ cls: "lsb-caret" + (this.ignoreOpen ? " is-open" : "") });
    setPluginIcon(caret, "chevron-right", "\u25B8");
    const parts = [];
    if (dirs.length) parts.push(`${dirs.length} \u4E2A\u6587\u4EF6\u5939`);
    if (books.length) parts.push(`${books.length} \u672C\u4E66`);
    head.createSpan({ cls: "lsb-ignored-name", text: `\u5DF2\u5FFD\u7565 ${parts.join(" \xB7 ")}` });
    head.createSpan({ cls: "lsb-ignored-tip", text: "\u4E0D\u663E\u793A\u3001\u4E0D\u68C0\u7D22" });
    const kids = wrap.createDiv({ cls: "lsb-ignored-kids" + (this.ignoreOpen ? "" : " lsb-hidden") });
    const fill = () => {
      if (kids.childElementCount) return;
      const addRow = (cls, label, title, restore) => {
        const row = kids.createDiv({ cls: "lsb-ignored-row " + cls });
        row.createSpan({ cls: "lsb-ignored-path", text: label, attr: { title } });
        const btn = row.createEl("button", { cls: "lsb-ignored-restore", text: "\u6062\u590D" });
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          restore();
        });
      };
      for (const rel of dirs) {
        addRow("lsb-ignored-dir", rel, rel, () => void this.restoreDir(rel));
      }
      for (const path of books) {
        const name = path.split("/").pop() || path;
        addRow("lsb-ignored-book", name, path, () => void this.restoreBook(path));
      }
    };
    if (this.ignoreOpen) fill();
    head.addEventListener("click", () => {
      var _a2;
      this.ignoreOpen = !this.ignoreOpen;
      (_a2 = head.querySelector(".lsb-caret")) == null ? void 0 : _a2.toggleClass("is-open", this.ignoreOpen);
      kids.toggleClass("lsb-hidden", !this.ignoreOpen);
      if (this.ignoreOpen) fill();
    });
  }
  /**
   * 筛选结果：书库 → 分类 → 书。
   * 每组默认展开先画一小组，组末按类加载更多；收起某组只清掉它自己的书行，
   * 其他组的书始终直接可见，也不用先点开分类才看到书。
   */
  renderFlat(box) {
    var _a, _b, _c, _d;
    const q = this.libFilter.toLowerCase();
    const hits = this.library.books.filter(
      (b) => (b.title + " " + b.rel).toLowerCase().includes(q)
    );
    if (!hits.length) {
      box.createDiv({ cls: "lsb-empty", text: `\u6CA1\u6709\u5339\u914D\u300C${this.libFilter}\u300D\u7684\u4E66\u540D\u3002` });
      return;
    }
    if (q !== this.flatQuery) {
      this.flatQuery = q;
      this.filterCollapsed.clear();
      this.filterPages.clear();
    }
    const current = (_c = (_b = (_a = this.plugin).activeReaderPath) == null ? void 0 : _b.call(_a)) != null ? _c : "";
    const groups = this.flatGroups().map((g) => ({
      ...g,
      books: hits.filter((b) => {
        const i = this.library.rootIndexOf(b);
        return g.index < 0 ? i < 0 : i === g.index;
      })
    })).filter((g) => g.books.length);
    let catCount = 0;
    for (const g of groups) {
      catCount += new Set(g.books.map((b) => b.cat || "\uFF08\u672A\u5206\u7C7B\uFF09")).size;
    }
    box.createDiv({ cls: "lsb-flat-head", text: `\u627E\u5230 ${hits.length} \u7BC7 \xB7 ${catCount} \u7C7B` });
    for (const g of groups) {
      const rootRow = box.createDiv({ cls: "lsb-dir lsb-lib lsb-filter-root" });
      setPluginIcon(rootRow.createSpan({ cls: "lsb-caret" }), "chevron-right", "\u25B8");
      const rootName = rootRow.createSpan({
        cls: "lsb-dir-name",
        attr: { title: g.path || g.name }
      });
      appendHit(rootName, g.name, this.libFilter);
      rootRow.createSpan({ cls: "lsb-count", text: String(g.books.length) });
      const rootKids = box.createDiv({ cls: "lsb-kids" });
      this.bindFilterFold(rootRow, rootKids, g.key);
      const byCat = /* @__PURE__ */ new Map();
      for (const b of g.books) {
        const cat = b.cat || "\uFF08\u672A\u5206\u7C7B\uFF09";
        const arr = byCat.get(cat);
        if (arr) arr.push(b);
        else byCat.set(cat, [b]);
      }
      for (const cat of Array.from(byCat.keys()).sort(naturalCompare)) {
        const books = (_d = byCat.get(cat)) != null ? _d : [];
        const key = g.key + "|" + cat;
        const catRow = rootKids.createDiv({ cls: "lsb-dir lsb-filter-cat" });
        setPluginIcon(catRow.createSpan({ cls: "lsb-caret" }), "chevron-right", "\u25B8");
        appendHit(catRow.createSpan({ cls: "lsb-dir-name" }), cat, this.libFilter);
        catRow.createSpan({ cls: "lsb-count", text: String(books.length) });
        const kids = rootKids.createDiv({ cls: "lsb-kids" });
        const fill = () => {
          var _a2;
          kids.empty();
          const page = (_a2 = this.filterPages.get(key)) != null ? _a2 : FLAT_CAT_PAGE;
          for (const b of books.slice(0, page)) {
            const row = kids.createDiv({ cls: "lsb-book lsb-flat lsb-filter-book" });
            this.decorateBookRow(row, b, current, this.libFilter);
          }
          if (books.length > page) {
            const more = kids.createDiv({
              cls: "lsb-more",
              text: `\u7EE7\u7EED\u663E\u793A\u672C\u7C7B\u5269\u4F59 ${books.length - page} \u672C`
            });
            more.addEventListener("click", (e) => {
              e.stopPropagation();
              this.filterPages.set(key, page + FLAT_CAT_PAGE);
              fill();
            });
          }
        };
        this.bindFilterFold(catRow, kids, key, fill);
      }
    }
  }
  /**
   * 筛选结果里一行标题的开合。带 fill 的分类按需画书：
   * 收起时把书行从 DOM 摘掉，点开再画，大分类才不会一直占着渲染量。
   */
  bindFilterFold(row, kids, key, fill) {
    const apply = () => {
      var _a;
      const open = !this.filterCollapsed.has(key);
      row.toggleClass("is-open", open);
      (_a = row.querySelector(".lsb-caret")) == null ? void 0 : _a.toggleClass("is-open", open);
      kids.toggleClass("lsb-hidden", !open);
      if (!open && fill) kids.empty();
      else if (open && fill && !kids.children.length) {
        if (!this.filterPages.has(key)) this.filterPages.set(key, FLAT_CAT_PAGE);
        fill();
      }
    };
    row.addEventListener("click", () => {
      if (this.filterCollapsed.has(key)) this.filterCollapsed.delete(key);
      else this.filterCollapsed.add(key);
      apply();
    });
    apply();
  }
  decorateBookRow(row, book, current = ((_c) => (_c = ((_a) => ((_b) => (_b = (_a = this.plugin).activeReaderPath) == null ? void 0 : _b.call(_a))())()) != null ? _c : "")(), query = "") {
    row.setAttr("data-path", book.path);
    row.setAttr("data-row", "book");
    this.rowData.set(row, { kind: "flat-book", book });
    row.createSpan({ cls: "lsb-book-icon" }).setText("\u2022");
    const main = row.createDiv({ cls: "lsb-book-main" });
    appendHit(main.createDiv({ cls: "lsb-book-title" }), book.title, query);
    const meta = main.createDiv({ cls: "lsb-book-meta" });
    if (book.group) appendHit(meta, book.group, query);
    row.setAttribute("title", "\u5355\u51FB\u5207\u6362\u4E66\u7C4D \xB7 \u957F\u6309\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00 \xB7 \u53F3\u952E\u66F4\u591A\u64CD\u4F5C");
    const moreBtn = row.createEl("button", {
      cls: "lsb-book-more clickable-icon",
      attr: { "aria-label": `\u66F4\u591A\u64CD\u4F5C\uFF1A${book.title}`, title: "\u66F4\u591A\u64CD\u4F5C" }
    });
    setPluginIcon(moreBtn, "more-horizontal", "\u22EF");
    row.toggleClass("is-current", !!current && current === book.path);
  }
  /** 书行的「更多」菜单 */
  openBookMenu(anchor, book) {
    var _a;
    const inShelf = ((_a = this.plugin.settings.readingNow) != null ? _a : []).includes(book.path);
    const items = [
      {
        icon: inShelf ? "book-minus" : "book-plus",
        label: inShelf ? "\u79FB\u51FA\u300C\u6B63\u5728\u9605\u8BFB\u300D" : "\u52A0\u5165\u300C\u6B63\u5728\u9605\u8BFB\u300D",
        onClick: () => void this.plugin.toggleReadingNow(book.path)
      },
      {
        icon: "share",
        label: "\u5206\u4EAB md \u6587\u6863",
        onClick: () => void this.plugin.shareBooks([book], book.title)
      },
      {
        icon: "external-link",
        label: "\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00",
        onClick: () => void this.plugin.openInNewTab(book)
      },
      {
        icon: "folder",
        label: "\u5728\u6587\u4EF6\u5217\u8868\u4E2D\u5B9A\u4F4D",
        onClick: () => this.revealInFiles(book.path, book.title)
      },
      {
        icon: "pencil",
        label: "\u91CD\u547D\u540D",
        hint: "\u6587\u4EF6\u540D",
        onClick: () => this.renameBook(book)
      },
      {
        icon: "eye-off",
        label: "\u5FFD\u7565\u8FD9\u672C\u4E66",
        onClick: () => void this.ignoreBook(book)
      },
      {
        icon: "trash",
        label: "\u5220\u9664\u8FD9\u672C\u4E66",
        danger: true,
        sep: true,
        onClick: () => void this.deleteBooks([book], `\u300A${book.title}\u300B`)
      }
    ];
    showPopup(anchor, items, book.title, book.group || book.path);
  }
  /** vault 里的真实文件对象（测试桩用普通对象，按 path 认） */
  fileOfPath(path) {
    var _a;
    const vault = this.app.vault;
    const f = (_a = vault.getAbstractFileByPath) == null ? void 0 : _a.call(vault, path);
    return f && f.path === path ? f : null;
  }
  fileOf(book) {
    return this.fileOfPath(book.path);
  }
  // ---------------------------------------------------------------- 重命名
  /**
   * 输入框校验：返回错误文案或 null。
   * 去掉首尾空白后按「同目录 + 新名 + 原扩展名」拼出新路径，撞名就当场拦下。
   */
  checkNewName(value, dir, ext, oldPath) {
    if (!value) return "\u540D\u5B57\u4E0D\u80FD\u4E3A\u7A7A";
    if (BAD_NAME_RE.test(value)) return '\u540D\u5B57\u91CC\u4E0D\u80FD\u7528 \\ / : * ? " < > | # ^ [ ] \u8FD9\u4E9B\u5B57\u7B26';
    if (value === "." || value === "..") return "\u8FD9\u4E2A\u540D\u5B57\u4E0D\u80FD\u7528";
    if (/^[.\s]|[.\s]$/.test(value)) return "\u540D\u5B57\u9996\u5C3E\u4E0D\u80FD\u662F\u7A7A\u683C\u6216\u70B9";
    const next = `${dir}${value}${ext}`;
    if (next === oldPath) return null;
    if (this.fileOfPath(next)) return "\u8FD9\u4E2A\u4F4D\u7F6E\u5DF2\u7ECF\u6709\u540C\u540D\u7684\u6587\u4EF6\u6216\u6587\u4EF6\u5939\u4E86";
    return null;
  }
  /** 书行的「重命名」：改的是磁盘上的 md 文件名，扩展名保持 .md */
  renameBook(book) {
    const file = this.fileOf(book);
    if (!file) {
      new import_obsidian5.Notice("\u627E\u4E0D\u5230\u5BF9\u5E94\u7684\u6587\u4EF6\uFF0C\u53EF\u80FD\u5DF2\u88AB\u79FB\u52A8\u6216\u5220\u9664");
      return;
    }
    const oldPath = book.path;
    const slash = oldPath.lastIndexOf("/");
    const dir = slash >= 0 ? oldPath.slice(0, slash + 1) : "";
    const name = oldPath.slice(slash + 1).replace(/\.md$/i, "");
    new PromptModal(this.app, {
      title: "\u91CD\u547D\u540D\u6587\u6863",
      label: dir ? `\u4F4D\u7F6E\uFF1A${dir}` : "\u4F4D\u7F6E\uFF1A\u4E66\u5E93\u6839\u76EE\u5F55",
      initial: name,
      confirmText: "\u91CD\u547D\u540D",
      validate: (v) => this.checkNewName(v, dir, ".md", oldPath),
      onSubmit: async (v) => {
        if (v === name) return;
        await this.applyRename(file, `${dir}${v}.md`);
      }
    }).open();
  }
  /** 目录行的「重命名」：整只文件夹改名（子目录、书、其他文件跟着走） */
  renameFolder(node, rootPath = "") {
    const path = rootPath ? `${rootPath}/${node.rel}` : node.rel;
    const folder = this.fileOfPath(path);
    if (!folder) {
      new import_obsidian5.Notice(`\u627E\u4E0D\u5230\u6587\u4EF6\u5939\uFF1A${path}`);
      return;
    }
    const slash = path.lastIndexOf("/");
    const dir = slash >= 0 ? path.slice(0, slash + 1) : "";
    new PromptModal(this.app, {
      title: "\u91CD\u547D\u540D\u6587\u4EF6\u5939",
      label: dir ? `\u4F4D\u7F6E\uFF1A${dir}` : "\u4F4D\u7F6E\uFF1A\u4E66\u5E93\u6839\u76EE\u5F55",
      initial: node.name,
      confirmText: "\u91CD\u547D\u540D",
      validate: (v) => this.checkNewName(v, dir, "", path),
      onSubmit: async (v) => {
        if (v === node.name) return;
        await this.applyRename(folder, `${dir}${v}`);
      }
    }).open();
  }
  /**
   * 真正改名：优先走 fileManager.renameFile（Obsidian 会顺带修好库内链接），
   * 再退到 vault.rename。改名后索引与书库都要重建，所以统一 scheduleRebuild。
   */
  async applyRename(file, nextPath) {
    var _a, _b;
    const vault = this.app.vault;
    const manager = this.app.fileManager;
    try {
      if (typeof (manager == null ? void 0 : manager.renameFile) === "function") await manager.renameFile(file, nextPath);
      else if (typeof vault.rename === "function") await vault.rename(file, nextPath);
      else throw new Error("\u5F53\u524D Obsidian \u7248\u672C\u4E0D\u652F\u6301\u91CD\u547D\u540D");
      new import_obsidian5.Notice(`\u5DF2\u91CD\u547D\u540D\u4E3A\u300C${nextPath.split("/").pop()}\u300D`);
      this.scheduleRebuild();
      (_b = (_a = this.plugin).refreshViews) == null ? void 0 : _b.call(_a);
    } catch (e) {
      console.warn("[Living Stone] \u91CD\u547D\u540D\u5931\u8D25", file.path, nextPath, e);
      new import_obsidian5.Notice("\u91CD\u547D\u540D\u5931\u8D25\uFF1A\u53EF\u80FD\u5B58\u5728\u540C\u540D\u6587\u4EF6\u6216\u6CA1\u6709\u5199\u5165\u6743\u9650");
    }
  }
  /** 给文件列表里的目标行（及其父目录）加临时标记 */
  markRevealed(el, target) {
    const cls = target ? "ls-reveal-flash" : "ls-reveal-parent";
    el.removeClass(target ? "ls-reveal-parent" : "ls-reveal-flash");
    const prev = this.revealTimers.get(el);
    if (prev) window.clearTimeout(prev);
    el.addClass(cls);
    this.revealMarked.add(el);
    const timer = window.setTimeout(() => {
      el.removeClass(cls);
      this.revealTimers.delete(el);
      this.revealMarked.delete(el);
    }, 4e3);
    this.revealTimers.set(el, timer);
  }
  /** 找到文件列表真正可滚的容器；目标还没渲染出来时也能从 view 里找到 */
  explorerScroller(explorer, el) {
    let fallback = null;
    if (el == null ? void 0 : el.isConnected) {
      let cur = el.parentElement;
      while (cur) {
        const overflow = window.getComputedStyle(cur).overflowY;
        if (overflow === "auto" || overflow === "scroll") {
          if (cur.clientHeight > 0) return cur;
          fallback != null ? fallback : fallback = cur;
        }
        cur = cur.parentElement;
      }
    }
    if (fallback) return fallback;
    const root = explorer.containerEl;
    if (!root) return null;
    const nav = root.querySelector(".nav-files-container");
    if (nav) return nav;
    for (const candidate of Array.from(root.querySelectorAll("*"))) {
      const overflow = window.getComputedStyle(candidate).overflowY;
      if ((overflow === "auto" || overflow === "scroll") && candidate.clientHeight > 0) {
        return candidate;
      }
    }
    return root;
  }
  /**
   * 把条目滚到可视区域中央。条目已被虚拟列表收起来时，按当前可见的 fileItems
   * 顺序估算落点，等它渲染出来再按 rect 精调 —— 只靠 scrollIntoView 在长列表里常常没反应。
   */
  scrollRevealItem(el, container, items, item) {
    if (!container) {
      el.scrollIntoView({ block: "center", inline: "nearest" });
      return;
    }
    if (el.isConnected && activeDocument.body.contains(el)) {
      const er = el.getBoundingClientRect();
      if (er.height > 0) {
        const cr = container.getBoundingClientRect();
        const wanted = er.top - cr.top + container.scrollTop - container.clientHeight / 2 + er.height / 2;
        const next = Math.max(0, wanted);
        if (Math.abs(next - container.scrollTop) > 1) container.scrollTop = next;
        return;
      }
    }
    if (!items) return;
    const all = Object.values(items);
    const visible = all.filter((it) => {
      let p = it.parent;
      while (p) {
        if (p.collapsed) return false;
        p = p.parent;
      }
      return true;
    });
    const idx = visible.indexOf(item);
    if (idx < 0) return;
    const inner = container.firstElementChild;
    const total = inner ? parseFloat(inner.style.minHeight) || inner.scrollHeight || container.scrollHeight : container.scrollHeight;
    const ratio = idx / Math.max(1, visible.length - 1);
    container.scrollTop = Math.max(0, ratio * total - container.clientHeight / 2);
  }
  /**
   * 跳到左侧文件列表里的对应文件 / 文件夹，标出目标并滚到可见处；不打开文件正文。
   * 优先用文件列表内部的 fileItems（展开父目录 + 自己算滚动位置），
   * 拿不到再退回核心插件的 revealInFolder —— 两条路都不会打开书。
   */
  revealInFiles(path, label, folder = false) {
    var _a, _b, _c, _d;
    const token = ++this.revealToken;
    for (const el of Array.from(this.revealMarked)) {
      window.clearTimeout((_a = this.revealTimers.get(el)) != null ? _a : 0);
      el.removeClass("ls-reveal-flash");
      el.removeClass("ls-reveal-parent");
      this.revealTimers.delete(el);
    }
    this.revealMarked.clear();
    const file = this.fileOfPath(path);
    if (!file) {
      new import_obsidian5.Notice(`\u627E\u4E0D\u5230${folder ? "\u6587\u4EF6\u5939" : "\u6587\u4EF6"}\uFF1A${path}`);
      return;
    }
    const ws = this.app.workspace;
    const leaves = (_c = (_b = ws.getLeavesOfType) == null ? void 0 : _b.call(ws, "file-explorer")) != null ? _c : [];
    const visible = (leaf) => {
      var _a2;
      return !!((_a2 = leaf.containerEl) == null ? void 0 : _a2.isConnected) && window.getComputedStyle(leaf.containerEl).display !== "none";
    };
    const ordered = leaves.slice().sort((a, b) => Number(visible(b)) - Number(visible(a)));
    for (const leaf of ordered) {
      if (!leaf) continue;
      (_d = ws.revealLeaf) == null ? void 0 : _d.call(ws, leaf);
      this.revealInExplorer(leaf, path, file, token);
      new import_obsidian5.Notice(`\u5DF2\u5728\u6587\u4EF6\u5217\u8868\u5B9A\u4F4D\uFF1A${label}`);
      return;
    }
    new import_obsidian5.Notice("\u6CA1\u6709\u627E\u5230\u6587\u4EF6\u5217\u8868\uFF0C\u8BF7\u5148\u6253\u5F00\u5DE6\u4FA7\u6587\u4EF6\u5217\u8868\u518D\u5B9A\u4F4D");
  }
  /**
   * 在（可能还没渲染完的）文件列表里定位。
   * 首次打开 Obsidian 时，文件列表视图是在 revealLeaf 之后才真正建起来的：
   * 这时候 fileItems 是空的、行元素还不存在，只在当下做一次定位会什么都没发生，
   * 用户得再点一次。这里按时间表反复尝试，直到目标行真的被渲染出来并标亮。
   */
  revealInExplorer(leaf, path, file, token) {
    let markedEl = null;
    let reveals = 0;
    const attempt = () => {
      var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j;
      if (token !== this.revealToken) return;
      const explorer = leaf == null ? void 0 : leaf.view;
      if (!explorer) return;
      const known = (_b = (_a = explorer.fileItems) == null ? void 0 : _a[path]) != null ? _b : null;
      const knownEl = (_c = known == null ? void 0 : known.selfEl) != null ? _c : null;
      if (known && knownEl && knownEl === markedEl && knownEl.isConnected) return;
      if (reveals < 3) {
        reveals++;
        try {
          (_d = explorer.revealInFolder) == null ? void 0 : _d.call(explorer, file);
        } catch (e) {
        }
      }
      const item = (_f = (_e = explorer.fileItems) == null ? void 0 : _e[path]) != null ? _f : null;
      if (!item) return;
      try {
        (_h = (_g = explorer.tree) == null ? void 0 : _g.setFocusedItem) == null ? void 0 : _h.call(_g, item, true);
      } catch (e) {
        console.warn("[Living Stone] \u6587\u4EF6\u5217\u8868\u805A\u7126\u5931\u8D25", path, e);
      }
      let p = item.parent;
      while (p) {
        (_i = p.setCollapsed) == null ? void 0 : _i.call(p, false);
        const parentEl = p.selfEl;
        if (parentEl && parentEl !== item.selfEl) this.markRevealed(parentEl, false);
        p = p.parent;
      }
      const el = (_j = item.selfEl) != null ? _j : null;
      const container = this.explorerScroller(explorer, el != null ? el : void 0);
      if (el) this.scrollRevealItem(el, container, explorer.fileItems, item);
      if (!el || !el.isConnected || !activeDocument.body.contains(el)) return;
      if (el === markedEl) return;
      markedEl = el;
      this.markRevealed(el, true);
    };
    attempt();
    for (const delay of [40, 90, 160, 260, 400, 650, 1e3, 1500]) {
      window.setTimeout(attempt, delay);
    }
  }
  confirmDelete(title, message, confirmText) {
    return new Promise((resolve) => {
      new ConfirmModal(this.app, {
        title,
        message,
        confirmText,
        danger: true,
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false)
      }).open();
    });
  }
  /** 删除书籍：先二次确认，再把文件移进回收站（不做永久删除） */
  async deleteBooks(books, label) {
    var _a, _b, _c;
    const files = books.map((b) => this.fileOf(b)).filter((f) => !!f);
    if (!files.length) {
      new import_obsidian5.Notice("\u627E\u4E0D\u5230\u5BF9\u5E94\u7684 md \u6587\u4EF6\uFF0C\u53EF\u80FD\u5DF2\u88AB\u79FB\u52A8\u6216\u5220\u9664");
      return;
    }
    const ok = await this.confirmDelete(
      `\u5220\u9664${label}`,
      `\u786E\u5B9A\u8981\u5220\u9664${label}\u5417\uFF1F\u5171 ${books.length} \u7BC7\u6587\u6863\u3002
\u6587\u4EF6\u4F1A\u79FB\u5230\u7CFB\u7EDF\u56DE\u6536\u7AD9\uFF08\u4E0D\u53EF\u7528\u65F6\u79FB\u5165\u4E66\u5E93\u5185\u7684 .trash\uFF09\uFF0C\u53EF\u4EE5\u4ECE\u56DE\u6536\u7AD9\u6062\u590D\uFF1B\u6587\u4EF6\u5939\u4F1A\u4FDD\u7559\u3002`,
      `\u5220\u9664 ${books.length} \u7BC7`
    );
    if (!ok) return;
    let done = 0;
    const vault = this.app.vault;
    const manager = this.app.fileManager;
    for (const file of files) {
      try {
        if (typeof vault.trash === "function") await vault.trash(file, true);
        else if (typeof (manager == null ? void 0 : manager.trashFile) === "function") await manager.trashFile(file);
        else await ((_a = vault.delete) == null ? void 0 : _a.call(vault, file, true));
        done++;
      } catch (e) {
        console.warn("[Living Stone] \u5220\u9664\u5931\u8D25", file.path, e);
      }
    }
    new import_obsidian5.Notice(done ? `\u5DF2\u5220\u9664 ${done} \u7BC7\uFF0C\u53EF\u5728\u56DE\u6536\u7AD9\u6062\u590D` : "\u5220\u9664\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u6587\u4EF6\u6743\u9650");
    this.scheduleRebuild();
    (_c = (_b = this.plugin).refreshViews) == null ? void 0 : _c.call(_b);
  }
  /**
   * 删除文件夹：把对应的真实文件夹连同里面所有文件一起移入回收站。
   * 与「删除这本书」不同，这里不做逐篇枚举 —— 文件夹里可能还有非 md、子目录，
   * 交给 vault.trash 递归处理，才能做到「删掉整个文件夹」。
   * bookCount 为 0 时（空文件夹、只剩空子文件夹）文案不吹「N 篇文档」。
   */
  async deleteFolder(node, rootPath, bookCount) {
    var _a, _b, _c, _d;
    const path = rootPath ? `${rootPath}/${node.rel}` : node.rel;
    const vault = this.app.vault;
    const folder = (_a = vault.getAbstractFileByPath) == null ? void 0 : _a.call(vault, path);
    if (!folder) {
      new import_obsidian5.Notice(`\u627E\u4E0D\u5230\u6587\u4EF6\u5939\uFF1A${path}`);
      return;
    }
    const ok = await this.confirmDelete(
      bookCount ? `\u5220\u9664\u6574\u4E2A\u5206\u7C7B\u300C${node.name}\u300D` : `\u5220\u9664\u6587\u4EF6\u5939\u300C${node.name}\u300D`,
      bookCount ? `\u786E\u5B9A\u8981\u5220\u9664\u5206\u7C7B\u300C${node.name}\u300D\u5417\uFF1F
\u6574\u4E2A\u6587\u4EF6\u5939\u300C${path}\u300D\u4EE5\u53CA\u91CC\u9762\u7684 ${bookCount} \u7BC7\u6587\u6863\u548C\u5176\u4ED6\u6240\u6709\u6587\u4EF6\u90FD\u4F1A\u4E00\u8D77\u79FB\u5230\u7CFB\u7EDF\u56DE\u6536\u7AD9\uFF08\u4E0D\u53EF\u7528\u65F6\u79FB\u5165\u4E66\u5E93\u5185\u7684 .trash\uFF09\uFF0C\u53EF\u4EE5\u4ECE\u56DE\u6536\u7AD9\u6062\u590D\u3002` : `\u786E\u5B9A\u8981\u5220\u9664\u6587\u4EF6\u5939\u300C${node.name}\u300D\u5417\uFF1F
\u6574\u4E2A\u6587\u4EF6\u5939\u300C${path}\u300D\u4EE5\u53CA\u91CC\u9762\u7684\u6240\u6709\u6587\u4EF6\u90FD\u4F1A\u4E00\u8D77\u79FB\u5230\u7CFB\u7EDF\u56DE\u6536\u7AD9\uFF08\u4E0D\u53EF\u7528\u65F6\u79FB\u5165\u4E66\u5E93\u5185\u7684 .trash\uFF09\uFF0C\u53EF\u4EE5\u4ECE\u56DE\u6536\u7AD9\u6062\u590D\u3002`,
      bookCount ? `\u5220\u9664\u6587\u4EF6\u5939\uFF08${bookCount} \u7BC7\uFF09` : "\u5220\u9664\u6587\u4EF6\u5939"
    );
    if (!ok) return;
    const manager = this.app.fileManager;
    try {
      if (typeof vault.trash === "function") await vault.trash(folder, true);
      else if (typeof (manager == null ? void 0 : manager.trashFolder) === "function") await manager.trashFolder(folder);
      else await ((_b = vault.delete) == null ? void 0 : _b.call(vault, folder, true));
      new import_obsidian5.Notice("\u5DF2\u5220\u9664\u6574\u4E2A\u6587\u4EF6\u5939\uFF0C\u53EF\u5728\u56DE\u6536\u7AD9\u6062\u590D");
      this.scheduleRebuild();
      (_d = (_c = this.plugin).refreshViews) == null ? void 0 : _d.call(_c);
    } catch (e) {
      console.warn("[Living Stone] \u5220\u9664\u5206\u7C7B\u6587\u4EF6\u5939\u5931\u8D25", path, e);
      new import_obsidian5.Notice("\u5220\u9664\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u6587\u4EF6\u6743\u9650");
    }
  }
  /** 分类下的全部书（含子分类），打包分享用 */
  booksOf(node) {
    const out = [...node.books];
    for (const child of node.children) out.push(...this.booksOf(child));
    return out;
  }
  /**
   * 分类行的「更多」菜单：整包分享 + 定位 + 忽略 + 删除。
   * 没有 md 的文件夹（纯空目录、只有空子文件夹、只有非 md 文件）同样要能定位和删除，
   * 否则这里会退化成一个只有「忽略」的菜单，用户就没法把它从磁盘上清掉了。
   */
  openDirMenu(anchor, node, rootPath = "") {
    const books = this.booksOf(node);
    const folderPath = rootPath ? `${rootPath}/${node.rel}` : node.rel;
    const items = [];
    if (books.length) {
      items.push({
        icon: "book-plus",
        label: "\u52A0\u5165\u300C\u6B63\u5728\u9605\u8BFB\u300D",
        // 大部头常被拆成多篇 md：整个文件夹只算一本，点书架卡片回书库看位置
        hint: "\u6574\u4E2A\u6587\u4EF6\u5939\uFF081 \u672C\uFF09",
        onClick: () => void this.plugin.addReadingNow([folderPath])
      });
      items.push({
        icon: "share",
        label: "\u5206\u4EAB\u6574\u4E2A\u5206\u7C7B",
        hint: `${books.length} \u7BC7\u6253\u5305`,
        onClick: () => void this.plugin.shareBooks(books, node.name)
      });
    }
    const kids = this.childCountOf(folderPath);
    const hint = node.children.length ? "\u542B\u5B50\u6587\u4EF6\u5939" : kids > 0 ? "\u542B\u5176\u4ED6\u6587\u4EF6" : "\u7A7A\u6587\u4EF6\u5939";
    items.push({
      icon: "folder",
      label: "\u5728\u6587\u4EF6\u5217\u8868\u4E2D\u5B9A\u4F4D",
      hint: books.length ? `${books.length} \u7BC7` : "\u6587\u4EF6\u5939",
      onClick: () => this.revealInFiles(folderPath, node.name, true)
    });
    items.push({
      icon: "pencil",
      label: "\u91CD\u547D\u540D\u6587\u4EF6\u5939",
      hint: "\u6587\u4EF6\u5939\u540D",
      onClick: () => this.renameFolder(node, rootPath)
    });
    items.push({
      icon: "eye-off",
      label: "\u5FFD\u7565\u6B64\u6587\u4EF6\u5939",
      danger: true,
      onClick: () => void this.ignoreDir(node.rel)
    });
    items.push({
      icon: "trash",
      label: books.length ? "\u5220\u9664\u6574\u4E2A\u5206\u7C7B" : "\u5220\u9664\u6587\u4EF6\u5939",
      hint: books.length ? `${books.length} \u7BC7 + \u6587\u4EF6\u5939` : hint,
      danger: true,
      sep: true,
      onClick: () => void this.deleteFolder(node, rootPath, books.length)
    });
    showPopup(anchor, items, node.name, node.rel === node.name ? "" : node.rel);
  }
  /** 真实文件夹里还有几项（空目录返回 0）；用于菜单提示 */
  childCountOf(path) {
    var _a, _b;
    const folder = (_b = (_a = this.app.vault).getAbstractFileByPath) == null ? void 0 : _b.call(_a, path);
    const kids = folder == null ? void 0 : folder.children;
    return Array.isArray(kids) ? kids.length : 0;
  }
};

// src/views/reader.ts
var import_obsidian6 = require("obsidian");

// src/render-cache.ts
var DB_NAME2 = "living-stone-render";
var STORE = "html";
var DB_VERSION = 1;
var RENDER_CACHE_VERSION = 2;
function fingerprintOf(mtime, size, raw) {
  const head = raw.slice(0, 200);
  const tail = raw.slice(Math.max(0, raw.length - 200));
  let h = 5381;
  const s = `${mtime}|${size}|${raw.length}|${head}|${tail}`;
  for (let i = 0; i < s.length; i++) h = (h << 5) + h + s.charCodeAt(i) >>> 0;
  return `${mtime}.${size}.${raw.length}.${h.toString(36)}`;
}
function req(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      var _a;
      return reject((_a = request.error) != null ? _a : new Error("IndexedDB \u8BF7\u6C42\u5931\u8D25"));
    };
  });
}
var IdbRenderCache = class {
  /** 库名带 vault 标识：多个库共用 WebView 同源时不能互相串缓存 */
  constructor(dbName = DB_NAME2) {
    this.dbName = dbName;
    this.db = null;
  }
  async open() {
    if (this.db) return this.db;
    if (typeof indexedDB === "undefined") throw new Error("IndexedDB \u4E0D\u53EF\u7528");
    this.db = await new Promise((resolve, reject) => {
      const r = indexedDB.open(this.dbName, DB_VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "path" });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => {
        var _a;
        return reject((_a = r.error) != null ? _a : new Error("IndexedDB \u6253\u5F00\u5931\u8D25"));
      };
    });
    return this.db;
  }
  async get(path, fingerprint) {
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, "readonly");
      const entry = await req(
        tx.objectStore(STORE).get(path)
      );
      if (!entry || entry.version !== RENDER_CACHE_VERSION) return null;
      if (entry.fingerprint !== fingerprint) return null;
      return entry.html;
    } catch (e) {
      return null;
    }
  }
  async put(path, fingerprint, html, chars) {
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, "readwrite");
      const entry = {
        path,
        fingerprint,
        version: RENDER_CACHE_VERSION,
        html,
        chars,
        savedAt: Date.now()
      };
      tx.objectStore(STORE).put(entry);
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => {
          var _a;
          return reject((_a = tx.error) != null ? _a : new Error("IndexedDB \u5199\u5165\u5931\u8D25"));
        };
      });
    } catch (e) {
    }
  }
  async drop(path) {
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(path);
    } catch (e) {
    }
  }
  async clear() {
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
    } catch (e) {
    }
  }
  async count() {
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, "readonly");
      return await req(tx.objectStore(STORE).count());
    } catch (e) {
      return 0;
    }
  }
  async trim(max) {
    if (max <= 0) return;
    try {
      const db = await this.open();
      const tx = db.transaction(STORE, "readonly");
      const all = await req(
        tx.objectStore(STORE).getAll()
      );
      if (all.length <= max) return;
      all.sort((a, b) => a.savedAt - b.savedAt);
      const w = db.transaction(STORE, "readwrite");
      const store = w.objectStore(STORE);
      for (const e of all.slice(0, all.length - max)) store.delete(e.path);
    } catch (e) {
    }
  }
  close() {
    var _a;
    (_a = this.db) == null ? void 0 : _a.close();
    this.db = null;
  }
};

// src/plain-render.ts
var INLINE_TOKENS = [
  { open: "<u>", close: "</u>", tag: "u" },
  { open: "==", close: "==", tag: "mark" },
  { open: "**", close: "**", tag: "strong" },
  { open: "~~", close: "~~", tag: "del" }
];
var UNSUPPORTED_RE = /\[\[|\]\(|\[\^|`|__/;
var EMBED_LINE_RE = /^\s*(!\[\[[^\]]+\]\]|!\[[^\]]*\]\([^)]*\))\s*$/;
var EMBED_MEDIA_RE = /\.(?:jpe?g|png|webp|gif|svg|bmp|avif|mp3|m4a|wav|ogg|oga|flac|aac|opus|weba|mp4|m4v|webm|ogv|mov|mkv)$/i;
function parseEmbedLine(line) {
  const m = EMBED_LINE_RE.exec(line);
  if (!m) return null;
  const token = m[1];
  if (token.startsWith("![[")) {
    const inner = token.slice(3, -2);
    const bar = inner.indexOf("|");
    const target2 = (bar >= 0 ? inner.slice(0, bar) : inner).split("#")[0].trim();
    const alias = bar >= 0 ? inner.slice(bar + 1).trim() : "";
    if (!target2 || !EMBED_MEDIA_RE.test(target2)) return null;
    return { target: target2, alias };
  }
  const md = /^!\[([^\]]*)\]\(([^)]*)\)$/.exec(token);
  if (!md) return null;
  const target = md[2].trim().replace(/^<|>$/g, "").replace(/\s+["'][^"']*["']\s*$/, "").split("#")[0].trim();
  if (!target || !EMBED_MEDIA_RE.test(target)) return null;
  return { target, alias: md[1].trim() };
}
var ESCAPED_TICK_RE = /\\`/g;
function stripLoneTicks(text) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "`") {
      out += text[i];
      i++;
      continue;
    }
    const next = text.indexOf("`", i + 1);
    if (next < 0 || text.slice(i + 1, next).includes("\n")) {
      i++;
      continue;
    }
    out += "``";
    i = next + 1;
  }
  return out;
}
var FILL_BLANK_RE = /_{3,}/g;
var BROKEN_ITALIC_RE = /_[A-Za-z](?:__[A-Za-z])+_/g;
function canRenderPlain(text) {
  const withoutEmbeds = text.split("\n").filter((line) => !EMBED_LINE_RE.test(line)).join("\n");
  const cleaned = stripLoneTicks(
    withoutEmbeds.replace(ESCAPED_TICK_RE, "").replace(FILL_BLANK_RE, "").replace(BROKEN_ITALIC_RE, "")
  );
  return !UNSUPPORTED_RE.test(cleaned);
}
var TEXT_ESCAPE_RE = /[\\`*_{}[\]()#+\-.!>~|]/;
function appendPlain(parent, raw) {
  var _a;
  if (!raw) return;
  const doc = (_a = parent.ownerDocument) != null ? _a : activeDocument;
  if (!raw.includes("\\")) {
    parent.appendChild(doc.createTextNode(raw));
    return;
  }
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "\\" && i + 1 < raw.length && TEXT_ESCAPE_RE.test(raw[i + 1])) {
      out += raw[i + 1];
      i++;
    } else {
      out += ch;
    }
  }
  parent.appendChild(doc.createTextNode(out));
}
function findClose(text, needle, from) {
  let at = text.indexOf(needle, from);
  while (at >= 0) {
    let slashes = 0;
    for (let j = at - 1; j >= 0 && text[j] === "\\"; j--) slashes++;
    if (slashes % 2 === 0) return at;
    at = text.indexOf(needle, at + 1);
  }
  return -1;
}
function appendInline(text, parent) {
  let i = 0;
  let plainStart = 0;
  while (i < text.length) {
    if (text[i] === "\\" && i + 1 < text.length && TEXT_ESCAPE_RE.test(text[i + 1])) {
      i += 2;
      continue;
    }
    let best = null;
    for (const token of INLINE_TOKENS) {
      if (!text.startsWith(token.open, i)) continue;
      const closeAt2 = findClose(text, token.close, i + token.open.length);
      if (closeAt2 < 0) continue;
      if (!best || i < best.at) best = { token, at: i, closeAt: closeAt2 };
    }
    if (!best) {
      i++;
      continue;
    }
    if (best.at > plainStart) {
      appendPlain(parent, text.slice(plainStart, best.at));
    }
    const el = createEl(best.token.tag);
    appendInline(text.slice(best.at + best.token.open.length, best.closeAt), el);
    parent.appendChild(el);
    i = best.closeAt + best.token.close.length;
    plainStart = i;
  }
  if (plainStart < text.length) {
    appendPlain(parent, text.slice(plainStart));
  }
}
function renderPlain(text, host) {
  var _a;
  const lines = text.split("\n");
  const frag = createFragment();
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const embed = parseEmbedLine(line);
    if (embed) {
      const box = createDiv({ cls: "lsr-embed", attr: { "data-lsr-embed": embed.target } });
      if (embed.alias) box.setAttr("data-lsr-embed-alias", embed.alias);
      box.dataset.lsrLine = String(i);
      frag.appendChild(box);
      count++;
      continue;
    }
    if (EMBED_LINE_RE.test(line)) continue;
    const trimmed = line.trim();
    const h = HEADING_RE.exec(trimmed);
    const level = Math.min(6, Math.max(1, (_a = h == null ? void 0 : h[1].length) != null ? _a : 1));
    const el = h ? createEl(`h${level}`) : createEl("p");
    appendInline((h ? h[2].trim() : line).replace(ESCAPED_TICK_RE, "`"), el);
    el.dataset.lsrLine = String(i);
    frag.appendChild(el);
    count++;
  }
  host.empty();
  host.appendChild(frag);
  return count;
}

// src/bible-refs.ts
var PLUGIN_ID = "bible-search-reader";
var REF_CLASS = "bible-inline-ref";
var BLOCK_SELECTOR = "p, h1, h2, h3, h4, h5, h6, li, blockquote, pre";
var BUFFER = 6;
var LEAD = 24;
function bridge(app) {
  var _a, _b;
  if (!app) return null;
  const holder = app;
  const candidate = (_b = (_a = holder.plugins) == null ? void 0 : _a.plugins) == null ? void 0 : _b[PLUGIN_ID];
  if (!candidate || typeof candidate !== "object") return null;
  const p = candidate;
  return typeof p.highlightBibleReferences === "function" ? p : null;
}
function stripBibleRefs(root) {
  var _a;
  const spans = Array.from(root.querySelectorAll(`.${REF_CLASS}`));
  for (const span of spans) {
    const parent = span.parentNode;
    if (!parent) continue;
    parent.replaceChild(root.ownerDocument.createTextNode((_a = span.textContent) != null ? _a : ""), span);
  }
}
function cacheableHtml(root) {
  const clone = root.cloneNode(true);
  stripBibleRefs(clone);
  return clone.innerHTML;
}
function collectBlocks(root) {
  var _a;
  const all = Array.from(root.querySelectorAll(BLOCK_SELECTOR));
  const kept = [];
  const keptSet = /* @__PURE__ */ new Set();
  for (const el of all) {
    if (!((_a = el.textContent) != null ? _a : "").trim()) continue;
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
function scrollerOf(root) {
  const near = root.closest(".lsr-reader");
  if (near) return near;
  for (let el = root.parentElement; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight + 1) return el;
  }
  return null;
}
function firstPast(blocks, target, edge) {
  let lo = 0;
  let hi = blocks.length;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    const rect = blocks[mid].getBoundingClientRect();
    const y = edge === "bottom" ? rect.bottom : rect.top;
    if (y < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
function enclosingBlock(anchor, root) {
  var _a;
  for (let el = anchor; el && el !== root; el = el.parentElement) {
    if ((_a = el.matches) == null ? void 0 : _a.call(el, BLOCK_SELECTOR)) return el;
  }
  return null;
}
var activeJob = null;
var loading = null;
function isLive(job) {
  return activeJob === job && job.root.isConnected;
}
function unmark(job, i) {
  if (!job.marked[i]) return;
  stripBibleRefs(job.blocks[i]);
  job.marked[i] = 0;
}
function mark(job, i, keep) {
  var _a, _b, _c;
  const block = job.blocks[i];
  if (!block.isConnected) return;
  const line = Number((_a = block.dataset.lsrLine) != null ? _a : i);
  try {
    (_c = (_b = job.plugin).highlightBibleReferences) == null ? void 0 : _c.call(_b, block, job.path, Number.isFinite(line) ? line : i);
  } catch (e) {
    console.warn("[Living Stone] \u7ECF\u6587\u51FA\u5904\u6807\u8BB0\u5931\u8D25", e);
    return;
  }
  if (keep) job.marked[i] = 1;
  else stripBibleRefs(block);
}
function applyBibleRefs(app, root, path) {
  var _a, _b;
  const p = bridge(app);
  if (!p || !((_a = p.allBookNames) == null ? void 0 : _a.length)) return;
  const blocks = collectBlocks(root);
  if (!blocks.length) return;
  const job = {
    plugin: p,
    root,
    path,
    blocks,
    marked: new Uint8Array(blocks.length),
    lastFrom: -1,
    lastTo: -1
  };
  activeJob = job;
  const start = () => {
    var _a2;
    if (!isLive(job)) return;
    try {
      (_a2 = p.buildVerseIndex) == null ? void 0 : _a2.call(p);
    } catch (e) {
      console.warn("[Living Stone] \u7ECF\u6587\u7D22\u5F15\u6784\u5EFA\u5931\u8D25", e);
    }
    focusBibleRefs(root);
  };
  if (!((_b = p.allItems) == null ? void 0 : _b.length) && typeof p.loadBibleData === "function") {
    if (!loading) loading = p.loadBibleData();
    void loading.then(start).catch((e) => {
      loading = null;
      console.warn("[Living Stone] \u7ECF\u6587\u6570\u636E\u52A0\u8F7D\u5931\u8D25", e);
    });
  } else {
    start();
  }
}
function focusBibleRefs(root, anchor) {
  var _a, _b;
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
  for (let i = 0; i < total; i++) {
    if (i < from || i > to) unmark(job, i);
  }
  try {
    (_b = (_a = job.plugin).refCtxReset) == null ? void 0 : _b.call(_a, job.path, -1);
  } catch (e) {
    console.warn("[Living Stone] \u7ECF\u6587\u4E0A\u4E0B\u6587\u91CD\u7F6E\u5931\u8D25", e);
  }
  const leadFrom = Math.max(0, from - LEAD);
  for (let i = leadFrom; i <= to; i++) {
    if (i < from) mark(job, i, false);
    else if (!job.marked[i]) mark(job, i, true);
  }
}

// src/debug.ts
var DEBUG_FLAG = "living-stone-debug";
var enabled = readFlag();
function readFlag() {
  try {
    return window.localStorage.getItem(DEBUG_FLAG) === "1";
  } catch (e) {
    return false;
  }
}
function initDebug(plugin) {
  plugin.registerDomEvent(window, "unhandledrejection", (ev) => {
    var _a;
    const reason = ev.reason;
    const text = reason instanceof Error ? (_a = reason.stack) != null ? _a : reason.message : String(reason);
    dlog(`UNHANDLED REJECTION: ${text}`);
  });
  plugin.registerDomEvent(window, "error", (ev) => {
    dlog(`WINDOW ERROR: ${ev.message} @ ${ev.filename}:${ev.lineno}`);
  });
  dlog("========= \u4F1A\u8BDD\u5F00\u59CB =========");
}
function dlog(msg) {
  if (!enabled) return;
  console.debug("[Living Stone]", msg);
}
function describeEl(el) {
  if (!el) return "null";
  try {
    return `tag=${el.tagName} cls=${el.className} children=${el.childElementCount} connected=${el.isConnected}`;
  } catch (e) {
    return "unreadable";
  }
}

// src/views/reader.ts
var VIEW_TYPE_READER = "living-stone-reader";
var MAX_MARKS = 500;
var MAX_MARKS_LARGE = 5e3;
var LARGE_DOC_CHARS = 1e5;
function normSelected(text) {
  return text.replace(/\s+/g, " ").trim();
}
function textOccurrences(haystack, needle) {
  const out = [];
  if (!needle) return out;
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
    out.push(at);
  }
  return out;
}
var SEL_BAR_GAP = 10;
var SEL_BAR_SETTLE_MS = 220;
var RAIL_FOCUS_RADIUS = 60;
var RAIL_FOCUS_SIGMA = 22.5;
var RAIL_LINE_BASE = 12;
var RAIL_LINE_MAX = 46;
var RAIL_LINE_H_BASE = 2;
var RAIL_LINE_H_MAX = 3;
var RAIL_EXCERPT_CHARS = 140;
var OUTLINE_LONG_PRESS_MS = 450;
var OUTLINE_MOVE_TOL = 8;
var TOC_JUMP_SETTLE_MS = 240;
var IMAGE_EMBED_EXTS = /* @__PURE__ */ new Set(["jpg", "jpeg", "png", "webp", "gif", "svg", "bmp", "avif"]);
var AUDIO_EMBED_EXTS = /* @__PURE__ */ new Set([
  "mp3",
  "m4a",
  "wav",
  "ogg",
  "oga",
  "flac",
  "aac",
  "opus",
  "weba"
]);
var VIDEO_EMBED_EXTS = /* @__PURE__ */ new Set([
  "mp4",
  "m4v",
  "webm",
  "ogv",
  "mov",
  "mkv"
]);
var MEDIA_SCHEME_RE = /^(?:https?:|data:|blob:|app:|file:)/i;
var EXTERNAL_LINK_RE = /^(?:https?:|mailto:|obsidian:)/i;
function readViewState(raw) {
  if (!raw || typeof raw !== "object") return {};
  const s = raw;
  return {
    path: typeof s.path === "string" ? s.path : void 0,
    query: typeof s.query === "string" ? s.query : void 0,
    context: typeof s.context === "string" ? s.context : void 0,
    mark: typeof s.mark === "string" ? s.mark : void 0,
    line: typeof s.line === "number" && Number.isFinite(s.line) ? s.line : void 0,
    fromHistory: s.fromHistory === true
  };
}
var DEBUG_BADGE = false;
var _ReaderView = class _ReaderView extends import_obsidian6.ItemView {
  constructor(leaf, plugin) {
    var _a, _b;
    super(leaf);
    /** 供外部识别自己（不能用 instanceof / 方法存在性判断，见 main.ts 的说明） */
    this.isLivingStoneReader = true;
    /** Obsidian 页面预览（hover-link）挂浮层用的宿主字段，不初始化核心插件就无处挂载 */
    this.hoverPopover = null;
    this.currentBook = null;
    this.prepared = null;
    this.loading = false;
    this.loadToken = 0;
    /** 正文足够大且无行内语法：走轻量渲染，跳过 Obsidian 的整篇 Markdown 解析 */
    this.largeDoc = false;
    /** 当前书的文件指纹，用于查渲染缓存；文件改了自然变 */
    this.renderFingerprint = "";
    /** 当前正文对应的原文：外部改动后按它判断要不要重画，自己写回时不重复刷 */
    this.renderedRaw = "";
    this.activeTocId = "";
    /** 目录面板当前显示哪一页：标题纲目 / 本篇标记管理 */
    this.tocTab = "toc";
    /** 本篇正文里现有的标记（每次重画目录时重新收集） */
    this.noteItems = [];
    /** 标记页里勾选中的下标 */
    this.notePicked = /* @__PURE__ */ new Set();
    this.noteBoxes = [];
    this.noteFootEl = null;
    this.scrollMemo = /* @__PURE__ */ new Map();
    /** 有检索/跳标题目标时不还原上次位置，否则两处跳转会互相打架 */
    this.skipRestore = false;
    this.lastProgressAt = 0;
    this.railDims = "";
    /** 移动端悬浮导航栏遮住视图底部的高度，写成 CSS 变量给状态栏让位 */
    this.onViewportResize = () => this.syncMobileBottomInset();
    /** 标题栏书名与同文件夹上一本 / 下一本按钮 */
    this.crumbTextEl = null;
    this.crumbPrevBtn = null;
    this.crumbNextBtn = null;
    this.readerEl = null;
    this.bodyEl = null;
    this.tocEl = null;
    this.railEl = null;
    /** 指针沿滑轨扫过时「路过」的那个圆点：显示它的纲目，离开就收 */
    this.railNear = null;
    /** 当前卡片借用了哪个圆点的标签位置（拖动滑块时卡片跟着滑块走，内容按当前章节显示） */
    this.railCardDot = null;
    this.railCardId = "";
    /** 圆点在滑轨内的百分比位置，布局时算一次，扫动时按当前滑轨高度换算 */
    this.railDotPositions = [];
    /** 当前焦点是不是按正文滚动位置（按住/拖动滑块）算出来的：卡片显示当前所处章节 */
    this.railFocusByScroll = false;
    /** 指针最近一次落在滑轨上的纵坐标；切书 / 重排后据此重画邻近长度 */
    this.railFocusY = null;
    /** 当前焦点横线的命中长度：跟着线长伸缩，线够不到正文右缘时至少伸到正文右缘 */
    this.railFocusWidth = RAIL_LINE_BASE;
    /** 上次写进 --rail-avail-w 的值：值没变就不写，避免每次 mousemove 让整排圆点重算样式 */
    this.railAvailW = "";
    /** 此刻被拉长（is-prox）的圆点：指针离开后只复位这几个，不再整排重写 123 个点 */
    this.railProx = /* @__PURE__ */ new Set();
    /** 指针/手指此刻是否停在滑轨带里：滚动时用它决定跟滑块还是跟指针 */
    this.railPointerActive = false;
    /** 指针/手指最后一次的视口坐标：滚动时判断它是否正压在横线上，优先保留它那张卡片 */
    this.railPointerX = -1;
    this.railPointerY = -1;
    /** 一次触屏手势是否已被滑轨接管：接管后整段都吃掉，不冒泡给 Obsidian 手势（命令面板） */
    this.railTouchActive = false;
    /** 触屏抬手后短暂屏蔽 click：跳转已在 touchend 里按抬手位置做完，别再补发一次 */
    this.railTouchClickGuardUntil = 0;
    /** 滑块滚动后延迟收起预览，免得滚一下就消失 */
    this.railScrollFocusTimer = 0;
    /** 滑块自己路过时只拉长横线、不弹卡片；按住拖动时才弹 */
    this.railNoCard = false;
    /** 鼠标 / 手指正按着右侧滑动条滑块：卡片按滑块当前位置显示 */
    this.railThumbActive = false;
    /** 本次触屏手势按在滑动条滑块上（不是横条）：不当横条手势接管，抬手也不跳标题 */
    this.railTouchThumb = false;
    /** window 松开 / 失焦监听只挂一次，保证滑出窗口也能收起滑块卡片 */
    this.railThumbReleaseBound = false;
    // ------------------------------------------------------------ 全局大纲面板
    /** 长按横条区弹出的全局大纲浮层（挂 body，不被阅读区 overflow 裁） */
    this.outlinePanel = null;
    /** 面板的关闭监听：点外面 / Esc，延后一拍挂，避免打开时那一下就关掉 */
    this.outlineGuards = null;
    /** 面板内的搜索词（只按标题筛，纲目文字不换行时也好看） */
    this.outlineQuery = "";
    /** 面板当前高亮的条目：指针/手指沿横条滑动时跟着那条横条，没有焦点时跟当前章节 */
    this.outlineCursorId = "";
    /**
     * 从全局大纲点了某条标题后锁住高亮：平滑滚动途中以及停稳后，都别让滚动判定
     * （标题顶边进入视口 80px 就算当前章节）把高亮抢到紧邻的下级标题上。
     * 直到用户下一次手动滚动，或者把指针/手指滑到横条上才解除。
     */
    this.tocJumpPinId = "";
    /** 点大纲标题后的平滑滚动还在进行（滚动事件还在来） */
    this.tocJumpScrolling = false;
    /** 滚动停稳的计时器：到点后下一次滚动就算手动滚动 */
    this.tocJumpTimer = 0;
    /** 展开状态：折叠的标题 id（有下级才显示折叠箭头） */
    this.outlineCollapsed = /* @__PURE__ */ new Set();
    /** 长按计时与起点：按下横条区开始，移动超出容差或抬手就取消 */
    this.outlineHoldTimer = 0;
    this.outlineHoldStart = null;
    /** 刚刚长按打开过面板：这段时间内的 click / touchend 不能再跳标题 */
    this.outlineHoldGuardUntil = 0;
    /** 底部状态栏：总字数 + 全文进度 + 当前章节进度 */
    this.statusEl = null;
    this.statusCharsEl = null;
    this.statusPctEl = null;
    this.statusChapterEl = null;
    // 本文检索
    this.inQuery = "";
    this.marks = [];
    this.markIndex = -1;
    this.jumpQuery = "";
    this.jumpContext = "";
    /** 从侧栏「标记」页点过来时要落到的那一处标记 */
    this.jumpMark = null;
    /** 检索命中在清洗后正文中的行号：-1 表示没有，退回关键词匹配 */
    this.jumpLine = -1;
    // 划词工具条（复制 / 高亮 / 删除线 / 下划线 / 加粗）
    this.selBarEl = null;
    this.selTimer = 0;
    this.selBound = false;
    /** 选区停稳时的快照：工具条按钮用它取文字，位置只在首次浮出时算一次 */
    this.selSnapshot = null;
    /** 点到已有格式时弹出的格式小条（与划词工具条分开，两者不会同时出现） */
    this.fmtBarEl = null;
    this.fmtHit = null;
    /** 改完正文要恢复的滚动位置：重渲染会换掉整个正文，位置得自己放回去 */
    this.pendingScrollTop = null;
    // 注意：不能靠 onOpen 的 Promise 来等视图就绪。Obsidian 可能把新标签页的视图
    // 延迟加载（deferred view），onOpen 迟迟不触发，await 在这里就会变成永远挂起，
    // 表现就是「点开一篇，标签页一片空白」。contentEl 在构造时就已存在，直接渲染即可。
    this.pendingState = null;
    this.badgeEl = null;
    this.badgeTimer = 0;
    this.finderCounter = null;
    this.lastScrollAt = 0;
    /** 滚稳后再补经文标记，滚动途中不动 DOM，避免 span 越多越卡 */
    this.bibleFocusTimer = 0;
    this.onScroll = () => {
      const el = this.readerEl;
      if (!el) return;
      this.trackTocJumpScroll();
      this.cancelOutlineHold();
      if (!this.isBottomBar()) this.hideSelBar();
      this.hideFmtBar();
      this.focusRailFromThumb();
      if (this.currentBook) this.scrollMemo.set(this.currentBook.path, el.scrollTop);
      const now = Date.now();
      if (now - this.lastProgressAt > 800) {
        this.lastProgressAt = now;
        this.flushProgress();
      }
      if (now - this.lastScrollAt < 120) return;
      this.lastScrollAt = now;
      window.clearTimeout(this.bibleFocusTimer);
      this.bibleFocusTimer = window.setTimeout(() => {
        this.bibleFocusTimer = 0;
        if (this.bodyEl) focusBibleRefs(this.bodyEl);
      }, 220);
      this.syncActiveFromScroll();
      this.updateStatus();
      const dims = `${el.scrollHeight}|${el.clientHeight}`;
      if (dims !== this.railDims) this.layoutRail();
    };
    /** 松开滑块（或窗口失焦）后收起由滑块带出的卡片，等下一次悬停/拖动再出现 */
    this.releaseRailThumb = () => {
      if (!this.railThumbActive && !this.railTouchThumb) return;
      this.railThumbActive = false;
      if (this.railTouchThumb) return;
      window.clearTimeout(this.railScrollFocusTimer);
      this.railScrollFocusTimer = 0;
      if (!this.railTouchActive) this.updateRailFocus(null);
    };
    this.plugin = plugin;
    this.tocVisible = (_b = (_a = plugin.settings) == null ? void 0 : _a.tocVisible) != null ? _b : true;
    try {
      this.contentEl.addClass("lsr");
      this.render();
      window.addEventListener("resize", this.onViewportResize);
      dlog(`ReaderView \u6784\u9020\u5E76\u6E32\u67D3 ${describeEl(this.contentEl)}`);
    } catch (e) {
      dlog(`ReaderView \u6784\u9020\u671F\u6E32\u67D3\u5931\u8D25 ${e instanceof Error ? e.stack : String(e)}`);
    }
  }
  getViewType() {
    return VIEW_TYPE_READER;
  }
  getDisplayText() {
    return this.currentBook ? this.currentBook.title : "\u9605\u8BFB";
  }
  getIcon() {
    return "book-open";
  }
  /** 注意是小写 onload：Obsidian 的 Component.load() 调的是 this.onload()，签名要求同步返回 */
  onload() {
    dlog(`onload ${describeEl(this.contentEl)}`);
    this.contentEl.addClass("lsr");
    if (!this.contentEl.querySelector(".lsr-main")) this.render();
    window.requestAnimationFrame(() => this.syncMobileBottomInset());
  }
  async onOpen() {
    var _a, _b, _c, _d;
    dlog(`onOpen ${describeEl(this.contentEl)} \u5DF2\u6E32\u67D3=${!!this.contentEl.querySelector(".lsr-main")}`);
    this.contentEl.addClass("lsr");
    if (!this.selBound) {
      this.selBound = true;
      this.registerDomEvent(activeDocument, "selectionchange", () => this.scheduleSelectionBar());
      this.registerDomEvent(
        activeDocument,
        "pointerdown",
        (evt) => {
          const node = evt.target;
          if (this.fmtBarEl && node && !this.fmtBarEl.contains(node)) this.hideFmtBar();
        },
        true
      );
    }
    if (!this.contentEl.querySelector(".lsr-main")) this.render();
    window.requestAnimationFrame(() => this.syncMobileBottomInset());
    const s = this.pendingState;
    this.pendingState = null;
    if (s == null ? void 0 : s.path) {
      void this.applyState(s);
      return;
    }
    const st = readViewState((_c = (_b = (_a = this.leaf) == null ? void 0 : _a.getViewState) == null ? void 0 : _b.call(_a)) == null ? void 0 : _c.state);
    if (st.path && st.path !== ((_d = this.currentBook) == null ? void 0 : _d.path)) void this.applyState(st);
  }
  async onClose() {
    var _a;
    this.flushProgress();
    (_a = this.readerEl) == null ? void 0 : _a.removeEventListener("scroll", this.onScroll);
    window.removeEventListener("resize", this.onViewportResize);
    window.clearTimeout(this.selTimer);
    this.selTimer = 0;
    window.clearTimeout(this.bibleFocusTimer);
    this.bibleFocusTimer = 0;
    window.clearTimeout(this.railScrollFocusTimer);
    this.railScrollFocusTimer = 0;
    window.removeEventListener("mouseup", this.releaseRailThumb);
    window.removeEventListener("blur", this.releaseRailThumb);
    this.railThumbReleaseBound = false;
    this.closeGlobalOutline();
    this.hideSelBar(true);
    this.hideFmtBar(true);
    this.contentEl.empty();
  }
  /**
   * Obsidian 手机端的悬浮导航栏浮在视图底边上，状态栏会被它盖住。
   * 量出实际重叠高度写进 --lsr-bottom-inset，由 CSS 给视图底部留白；
   * 导航栏隐藏或桌面端不存在时归零，不浪费正文空间。
   */
  syncMobileBottomInset() {
    const root = this.contentEl;
    if (!(root == null ? void 0 : root.isConnected)) return;
    const navbar = activeDocument.querySelector(".mobile-navbar");
    if (!navbar) {
      root.style.removeProperty("--lsr-bottom-inset");
      return;
    }
    const navStyle = window.getComputedStyle(navbar);
    if (navStyle.display === "none" || navStyle.visibility === "hidden") {
      root.style.removeProperty("--lsr-bottom-inset");
      return;
    }
    const viewRect = root.getBoundingClientRect();
    const navRect = navbar.getBoundingClientRect();
    if (!viewRect.height || !navRect.height) return;
    const overlap = Math.max(0, viewRect.bottom - navRect.top);
    const inset = overlap > 0 ? Math.min(overlap + 2, 140) : 0;
    root.style.setProperty("--lsr-bottom-inset", `${Math.round(inset)}px`);
  }
  // ---------------------------------------------------------------- 状态
  getState() {
    var _a, _b;
    return { path: (_b = (_a = this.currentBook) == null ? void 0 : _a.path) != null ? _b : "" };
  }
  /**
   * 文档或它的上级文件夹被改名后，把正在读的这本换到新路径。
   * 正文已经渲染好了，不重新加载；只改路径、标题与滚动位置的 key，
   * 否则下一次刷新 / 存进度还会去找那个已经不存在的旧文件。
   */
  retargetPath(oldPath, newPath) {
    var _a, _b, _c;
    const book = this.currentBook;
    if (!book) return;
    const p = book.path;
    const next = p === oldPath ? newPath : p.startsWith(oldPath + "/") ? newPath + p.slice(oldPath.length) : "";
    if (!next) return;
    const memo = this.scrollMemo.get(p);
    if (memo !== void 0) {
      this.scrollMemo.set(next, memo);
      this.scrollMemo.delete(p);
    }
    const fresh = this.plugin.library.byPath.get(next);
    this.currentBook = fresh != null ? fresh : { ...book, path: next, title: (_b = (_a = next.split("/").pop()) == null ? void 0 : _a.replace(/\.md$/i, "")) != null ? _b : book.title };
    const title = this.currentBook.title;
    (_c = this.contentEl.querySelector(".lsr-title")) == null ? void 0 : _c.setText(title);
    const crumb = this.contentEl.querySelector(".lsr-crumb");
    if (crumb) crumb.setAttr("title", next);
    if (this.crumbTextEl) this.crumbTextEl.setText(title);
    this.refreshSiblingNav();
  }
  async setState(state, result) {
    const s = readViewState(state);
    if (s.path) {
      const book = this.resolveBook(s.path);
      if (book)
        await this.openBook(book, {
          query: s.query,
          context: s.context,
          mark: s.mark,
          line: s.line,
          fromHistory: s.fromHistory
        });
      else {
        this.pendingState = s;
        window.setTimeout(() => {
          if (this.currentBook || this.pendingState !== s) return;
          void this.applyState(s);
        }, 300);
      }
    }
    await super.setState(state, result);
  }
  /** 按路径取书；索引为空时顺手重建一次（重启后索引尚未就绪的兜底） */
  resolveBook(path) {
    var _a;
    const hit = this.plugin.library.byPath.get(path);
    if (hit) return hit;
    if (this.plugin.library.books.length === 0) {
      this.plugin.library.build(this.plugin.settings.dataRoots);
      return (_a = this.plugin.library.byPath.get(path)) != null ? _a : null;
    }
    return null;
  }
  async applyState(s) {
    if (!s.path) return;
    const book = this.resolveBook(s.path);
    if (!book) return;
    await this.openBook(book, {
      query: s.query,
      context: s.context,
      mark: s.mark,
      line: s.line,
      fromHistory: s.fromHistory
    });
  }
  // ---------------------------------------------------------------- 打开
  /**
   * 千万不能叫 open()。
   * Obsidian 的 View.open(parentEl) 正是「把视图挂进标签页 + load() + onOpen()」的那一步：
   *   leaf.open(view) { ...; await view.open(this.containerEl); }
   * 一旦被同名方法覆盖，Obsidian 拿到的是 HTMLElement，挂载那一行永远不会跑，
   * 结果就是 onLoad/onOpen 一次都不触发、视图建出来了却始终 connected=false，
   * 标签页标题有了、内容一片空白。
   */
  async openBook(book, opts = {}) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m;
    if (!book || !book.path) {
      dlog(`openBook \u6536\u5230\u65E0\u6548\u4E66\u7C4D ${String(book == null ? void 0 : book.path)}`);
      return;
    }
    if (((_a = this.currentBook) == null ? void 0 : _a.path) === book.path && this.prepared && !this.loading) {
      this.plugin.rememberRecent(book.path, { keepOrder: !!opts.fromHistory });
      if (opts.mark) {
        this.jumpMark = decodeMarkTarget(opts.mark);
        if (this.jumpToMarkTarget()) return;
      }
      if (opts.query) {
        this.jumpQuery = opts.query;
        this.jumpContext = (_b = opts.context) != null ? _b : "";
        this.jumpLine = (_c = opts.line) != null ? _c : -1;
        this.skipRestore = true;
        this.locateQuery(opts.query, (_d = opts.context) != null ? _d : "", this.jumpLine);
        return;
      }
      if (!opts.heading) {
        dlog(`openBook \u8DF3\u8FC7\u91CD\u590D\u6253\u5F00 ${book.path}`);
        return;
      }
    }
    dlog(
      `openBook \u5F00\u59CB path=${book.path} contentEl=${describeEl(this.contentEl)} connected=${(_e = this.contentEl) == null ? void 0 : _e.isConnected}`
    );
    if (this.currentBook && this.readerEl) {
      this.scrollMemo.set(this.currentBook.path, this.readerEl.scrollTop);
      this.flushProgress();
    }
    const token = ++this.loadToken;
    this.currentBook = book;
    this.prepared = null;
    this.loading = true;
    this.inQuery = "";
    this.marks = [];
    this.markIndex = -1;
    this.jumpQuery = (_f = opts.query) != null ? _f : "";
    this.jumpContext = (_g = opts.context) != null ? _g : "";
    this.jumpLine = (_h = opts.line) != null ? _h : -1;
    this.jumpMark = opts.mark ? decodeMarkTarget(opts.mark) : null;
    this.skipRestore = !!(opts.query || opts.heading || this.jumpMark);
    this.activeTocId = "";
    this.clearTocJumpPin();
    this.tocTab = "toc";
    this.notePicked.clear();
    this.render();
    dlog(`openBook \u9996\u5E27\u6E32\u67D3\u540E ${describeEl(this.contentEl)}`);
    for (const delay of [0, 120, 500]) {
      window.setTimeout(() => {
        if (token !== this.loadToken) return;
        const n = this.contentEl.childElementCount;
        const main = !!this.contentEl.querySelector(".lsr-main");
        dlog(`\u63A2\u9488 ${delay}ms childElementCount=${n} \u6709main=${main} \u6302\u8F7D=${this.contentEl.isConnected}`);
        if (!main) {
          dlog(`\u81EA\u6108\u89E6\u53D1(${delay}ms) \u91CD\u65B0\u6E32\u67D3`);
          this.render();
        }
        this.updateBadge(`${n}\u5B50\u8282\u70B9`);
      }, delay);
    }
    let raw = "";
    try {
      raw = await this.plugin.library.read(book);
    } catch (e) {
      dlog(`\u8BFB\u53D6\u5931\u8D25 ${(_i = e == null ? void 0 : e.message) != null ? _i : e}`);
      console.error("[Living Stone] \u8BFB\u53D6\u5931\u8D25", e);
      if (token !== this.loadToken) return;
      this.loading = false;
      this.render();
      return;
    }
    if (token !== this.loadToken) return;
    this.loading = false;
    this.renderedRaw = raw;
    this.renderFingerprint = fingerprintOf(book.mtime, book.size, raw);
    dlog(`\u8BFB\u53D6\u5230 ${raw.length} \u5B57\u7B26`);
    try {
      const cached = getPrepared(book.path, book.mtime, book.size, raw);
      this.prepared = cached != null ? cached : prepare(raw, {
        exists: (target) => !!this.app.metadataCache.getFirstLinkpathDest(target, book.path)
      });
      if (!cached) putPrepared(book.path, book.mtime, book.size, raw, this.prepared);
    } catch (e) {
      dlog(`prepare \u5931\u8D25 ${e instanceof Error ? e.stack : String(e)}`);
      throw e;
    }
    this.largeDoc = this.prepared.text.length >= LARGE_DOC_CHARS && canRenderPlain(this.prepared.text);
    dlog(
      `prepare \u5B8C\u6210 \u6B63\u6587 ${this.prepared.text.length} \u5B57 / \u76EE\u5F55 ${this.prepared.toc.length} \u8282 / \u8F7B\u91CF\u6E32\u67D3=${this.largeDoc}`
    );
    this.plugin.rememberRecent(book.path, { keepOrder: !!opts.fromHistory });
    (_k = (_j = this.plugin).markCurrentBook) == null ? void 0 : _k.call(_j);
    (_m = (_l = this.plugin).warmNearby) == null ? void 0 : _m.call(_l, book.path);
    this.render();
    dlog(`openBook \u5B8C\u6210\u6E32\u67D3 ${describeEl(this.contentEl)}`);
  }
  // ---------------------------------------------------------------- 渲染
  render() {
    this.hideSelBar();
    this.hideFmtBar();
    try {
      this.renderInner();
    } catch (e) {
      dlog(`render \u5F02\u5E38 ${e instanceof Error ? e.stack : String(e)}`);
      const root = this.contentEl;
      root.empty();
      const box = root.createDiv({ cls: "lsr-crash" });
      box.createDiv({ cls: "lsr-crash-title", text: "\u6E32\u67D3\u51FA\u9519\u4E86" });
      box.createDiv({
        cls: "lsr-crash-msg",
        text: e instanceof Error ? e.message : String(e)
      });
      box.createDiv({
        cls: "lsr-crash-hint",
        text: "\u53EF\u5728\u5F00\u53D1\u8005\u63A7\u5236\u53F0\u67E5\u770B\u8BE6\u7EC6\u4FE1\u606F\uFF0C\u6216\u5230\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u6253\u5F00\u8C03\u8BD5\u65E5\u5FD7\u540E\u91CD\u73B0\u4E00\u6B21\u3002"
      });
    }
    this.syncMobileBottomInset();
    this.updateBadge();
  }
  /** 排查角标：只要视图挂在标签页上就一定看得见，用来区分「没渲染」和「根本没挂上」。
   *  确认挂载正常后 12 秒自动消失，不长期挡正文。 */
  updateBadge(extra = "") {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    if (!DEBUG_BADGE) return;
    try {
      const host = (_a = this.containerEl) != null ? _a : this.contentEl;
      if (!this.badgeEl || !this.badgeEl.isConnected) {
        this.badgeEl = host.createDiv({ cls: "lsr-badge" });
      }
      const mounted = ((_b = this.contentEl) == null ? void 0 : _b.isConnected) ? "\u5DF2\u6302\u8F7D" : "\u672A\u6302\u8F7D";
      this.badgeEl.setText(
        `v${(_d = (_c = this.plugin.manifest) == null ? void 0 : _c.version) != null ? _d : "?"} ${mounted} \xB7 \u5B50\u8282\u70B9${(_f = (_e = this.contentEl) == null ? void 0 : _e.childElementCount) != null ? _f : -1} \xB7 ${((_h = (_g = this.currentBook) == null ? void 0 : _g.title) != null ? _h : "\u65E0\u4E66").slice(0, 10)}` + (extra ? ` \xB7 ${extra}` : "")
      );
      window.clearTimeout(this.badgeTimer);
      this.badgeTimer = window.setTimeout(() => {
        var _a2;
        (_a2 = this.badgeEl) == null ? void 0 : _a2.remove();
        this.badgeEl = null;
      }, 12e3);
    } catch (e) {
    }
  }
  renderInner() {
    const root = this.contentEl;
    root.empty();
    this.hideSelBar();
    root.addClass("lsr");
    root.toggleClass("lsr-no-rail", !this.plugin.settings.railDots);
    this.renderTopBar(root);
    const main = root.createDiv({ cls: "lsr-main" });
    const status = root.createDiv({ cls: "lsr-status" });
    this.statusEl = status;
    this.statusCharsEl = status.createSpan({ cls: "lsr-status-item lsr-status-chars", text: "" });
    this.statusPctEl = status.createSpan({ cls: "lsr-status-item lsr-status-pct", text: "" });
    this.statusChapterEl = status.createSpan({ cls: "lsr-status-item lsr-status-chapter", text: "" });
    this.renderStatus();
    if (!this.currentBook) {
      const empty = main.createDiv({ cls: "lsr-empty" });
      empty.createDiv({ cls: "lsr-empty-title", text: "\u4ECE\u5DE6\u4FA7\u4E66\u5E93\u9009\u4E00\u672C\u4E66" });
      empty.createDiv({ cls: "lsr-empty-hint", text: "\u4E5F\u53EF\u4EE5\u5207\u5230\u5DE6\u4FA7\u680F\u7684\u300C\u641C\u7D22\u300D\u9875\uFF0C\u5168\u6587\u68C0\u7D22\u540E\u76F4\u63A5\u8DF3\u5230\u67D0\u7BC7\u7684\u547D\u4E2D\u5904\u3002" });
      return;
    }
    const toc = main.createDiv({ cls: "lsr-toc" + (this.tocVisible ? "" : " lsr-hidden") });
    this.tocEl = toc;
    const wrap = main.createDiv({ cls: "lsr-reader" });
    this.readerEl = wrap;
    this.railEl = main.createDiv({ cls: "lsr-rail" });
    this.bindRailTrack();
    if (this.loading || !this.prepared) {
      this.renderTocPlaceholder(toc);
      wrap.createDiv({ cls: "lsr-loading", text: "\u8F7D\u5165\u4E2D\u2026" });
      return;
    }
    const article = wrap.createDiv({ cls: "lsr-article" });
    this.applyTypographyTo(article);
    const head = article.createDiv({ cls: "lsr-head" });
    head.createDiv({ cls: "lsr-title", text: this.currentBook.title });
    const meta = head.createDiv({ cls: "lsr-meta" });
    meta.createSpan({ text: this.currentBook.cat });
    if (this.currentBook.group) {
      meta.createSpan({ cls: "lsr-dot", text: "\xB7" });
      meta.createSpan({ text: this.currentBook.group });
    }
    meta.createSpan({ cls: "lsr-dot", text: "\xB7" });
    meta.createSpan({ text: `${this.prepared.chars.toLocaleString()} \u5B57` });
    if (this.prepared.toc.length) {
      meta.createSpan({ cls: "lsr-dot", text: "\xB7" });
      meta.createSpan({ text: `${this.prepared.toc.length} \u8282` });
    }
    const body = article.createDiv({ cls: "lsr-body markdown-rendered" });
    this.bodyEl = body;
    body.addEventListener("click", (evt) => this.onBodyClick(evt));
    body.addEventListener("mouseover", (evt) => this.onBodyLinkHover(evt));
    body.addEventListener("contextmenu", (evt) => {
      if (this.isTouchLayout()) evt.preventDefault();
    });
    const prepared = this.prepared;
    const token = this.loadToken;
    const finish = () => {
      if (token !== this.loadToken) return;
      this.decorateBody(body);
      this.renderToc(toc);
      this.restoreProgress();
      this.applyPendingScroll();
      this.updateStatus();
      if (this.jumpQuery) {
        const q = this.jumpQuery;
        const ctx = this.jumpContext;
        const line = this.jumpLine;
        this.jumpQuery = "";
        this.jumpContext = "";
        this.jumpLine = -1;
        this.locateQuery(q, ctx, line);
      }
      if (this.jumpMark) window.requestAnimationFrame(() => this.jumpToMarkTarget());
    };
    const failed = (e) => {
      if (token !== this.loadToken) return;
      console.error("[Living Stone] \u6E32\u67D3\u5931\u8D25", e);
      body.createEl("pre", { cls: "lsr-fallback", text: prepared.text });
      this.renderToc(toc);
      this.updateStatus();
    };
    if (this.largeDoc) {
      window.setTimeout(() => {
        var _a, _b;
        if (token !== this.loadToken) return;
        try {
          renderPlain(prepared.text, body);
          applyBibleRefs(this.app, body, (_b = (_a = this.currentBook) == null ? void 0 : _a.path) != null ? _b : "");
          finish();
        } catch (e) {
          failed(e);
        }
      }, 0);
      return;
    }
    const path = this.currentBook.path;
    const cache2 = this.plugin.renderCache;
    const fingerprint = this.renderFingerprint;
    const renderFresh = () => import_obsidian6.MarkdownRenderer.render(this.app, prepared.text, body, path, this).then(() => {
      if (token !== this.loadToken) return;
      if (cache2) void cache2.put(path, fingerprint, cacheableHtml(body), prepared.text.length);
      finish();
    });
    if (cache2 && fingerprint) {
      void cache2.get(path, fingerprint).then((html) => {
        if (token !== this.loadToken) return;
        if (html) {
          try {
            const doc = activeDocument.createDocumentFragment();
            const parsed = new DOMParser().parseFromString(html, "text/html");
            for (const node of Array.from(parsed.body.childNodes)) {
              doc.appendChild(activeDocument.importNode(node, true));
            }
            body.appendChild(doc);
            applyBibleRefs(this.app, body, path);
            dlog(`\u6E32\u67D3\u7F13\u5B58\u547D\u4E2D ${path}`);
            finish();
          } catch (e) {
            dlog(`\u6E32\u67D3\u7F13\u5B58\u56DE\u653E\u5931\u8D25 ${String(e)}`);
            body.empty();
            void renderFresh().catch(failed);
          }
        } else {
          void renderFresh().catch(failed);
        }
      });
    } else {
      void renderFresh().catch(failed);
    }
  }
  renderTopBar(root) {
    var _a, _b;
    const bar = root.createDiv({ cls: "lsr-top" });
    const tocBtn = this.makeBtn(
      bar,
      "panel-left",
      this.tocVisible ? "\u6536\u8D77\u76EE\u5F55" : "\u5C55\u5F00\u76EE\u5F55",
      () => {
        this.reflowKeepingAnchor(() => {
          var _a2;
          this.tocVisible = !this.tocVisible;
          this.plugin.settings.tocVisible = this.tocVisible;
          void this.plugin.saveSettings();
          this.contentEl.toggleClass("lsr-no-toc", !this.tocVisible);
          (_a2 = this.tocEl) == null ? void 0 : _a2.toggleClass("lsr-hidden", !this.tocVisible);
          this.layoutRail();
        });
        tocBtn.setAttr("aria-label", this.tocVisible ? "\u6536\u8D77\u76EE\u5F55" : "\u5C55\u5F00\u76EE\u5F55");
        tocBtn.setAttr("title", this.tocVisible ? "\u6536\u8D77\u76EE\u5F55" : "\u5C55\u5F00\u76EE\u5F55");
      },
      "\u76EE\u5F55"
    );
    tocBtn.toggleClass("is-on", this.tocVisible);
    const titleWrap = bar.createDiv({ cls: "lsr-crumb" });
    this.crumbTextEl = titleWrap.createSpan({
      cls: "lsr-crumb-text",
      text: (_b = (_a = this.currentBook) == null ? void 0 : _a.title) != null ? _b : "\u9605\u8BFB"
    });
    if (this.currentBook) titleWrap.setAttr("title", this.currentBook.path);
    this.crumbPrevBtn = this.makeBtn(
      titleWrap,
      "chevron-left",
      "\u4E0A\u4E00\u672C\uFF08\u540C\u4E00\u6587\u4EF6\u5939\uFF09",
      () => this.goSiblingBook(-1),
      "\u2039"
    );
    this.crumbPrevBtn.addClass("lsr-crumb-nav");
    this.crumbNextBtn = this.makeBtn(
      titleWrap,
      "chevron-right",
      "\u4E0B\u4E00\u672C\uFF08\u540C\u4E00\u6587\u4EF6\u5939\uFF09",
      () => this.goSiblingBook(1),
      "\u203A"
    );
    this.crumbNextBtn.addClass("lsr-crumb-nav");
    this.refreshSiblingNav();
    const actions = bar.createDiv({ cls: "lsr-actions" });
    const findWrap = actions.createDiv({ cls: "lsr-find" });
    const findIcon = findWrap.createSpan({ cls: "lsr-find-icon" });
    setPluginIcon(findIcon, "search", "\u2315");
    const findInput = findWrap.createEl("input", {
      cls: "lsr-find-input",
      attr: { type: "text", placeholder: "\u672C\u6587\u68C0\u7D22\uFF08\u7A7A\u683C\u5206\u8BCD\uFF09", spellcheck: "false" }
    });
    findInput.value = this.inQuery;
    attachClearButton(findWrap, findInput);
    const counter = findWrap.createSpan({ cls: "lsr-find-n", text: "" });
    findInput.addEventListener("input", () => {
      this.doSearch(findInput.value, "");
    });
    findInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (e.shiftKey) this.stepMark(-1);
        else this.stepMark(1);
      }
    });
    const prev = this.makeBtn(findWrap, "chevron-up", "\u4E0A\u4E00\u5904", () => this.stepMark(-1), "\u4E0A");
    const next = this.makeBtn(findWrap, "chevron-down", "\u4E0B\u4E00\u5904", () => this.stepMark(1), "\u4E0B");
    prev.addClass("lsr-mini");
    next.addClass("lsr-mini");
    this.finderCounter = counter;
    const tools = actions.createDiv({ cls: "lsr-tools" });
    this.makeBtn(
      tools,
      "settings-2",
      "\u9605\u8BFB\u8BBE\u7F6E",
      (ev) => this.openLayoutPanel(ev.currentTarget),
      "\u8BBE\u7F6E"
    );
    this.makeBtn(tools, "history", "\u9605\u8BFB\u5386\u53F2", () => this.showHistory(), "\u5386\u53F2");
    this.makeBtn(
      tools,
      "folder-open",
      "\u5728\u4E66\u5E93\u4E2D\u663E\u793A\u5F53\u524D\u6587\u4EF6",
      () => {
        var _a2, _b2;
        return (_b2 = (_a2 = this.plugin).revealCurrentInLibrary) == null ? void 0 : _b2.call(_a2);
      },
      "\u6587\u4EF6"
    );
    this.makeBtn(
      tools,
      "file-text",
      "\u5728 Obsidian \u4E2D\u6253\u5F00\u539F\u6587",
      () => {
        if (this.currentBook) {
          void this.app.workspace.openLinkText(this.currentBook.path, "", false);
        }
      },
      "\u539F\u6587"
    );
  }
  /**
   * 执行一次会改变正文宽度的操作，并把「视口顶部那一段」拉回原来的位置。
   * 目录开合、行宽切换都会让整篇重新排版，不补偿的话阅读位置会漂一屏。
   */
  reflowKeepingAnchor(mutate) {
    const scroller = this.contentEl.querySelector(".lsr-reader");
    const body = this.contentEl.querySelector(".lsr-body");
    if (!scroller || !body) {
      mutate();
      return;
    }
    const topOf = () => scroller.getBoundingClientRect().top;
    const anchor = this.topVisibleBlock(body, topOf());
    const scrollBefore = scroller.scrollTop;
    const before = anchor ? anchor.getBoundingClientRect().top - topOf() : 0;
    mutate();
    if (!anchor) {
      this.updateStatus();
      return;
    }
    const dy = anchor.getBoundingClientRect().top - topOf() - before;
    if (Math.abs(dy) < 1) return;
    scroller.addClass("lsr-instant");
    scroller.scrollTop = Math.max(0, scrollBefore + dy);
    scroller.removeClass("lsr-instant");
    this.layoutRail();
    this.updateStatus();
  }
  /** 视口里第一个还露着的块（标题、段落…），用它当滚动锚点 */
  topVisibleBlock(body, top) {
    for (const el of Array.from(body.children)) {
      if (el.getBoundingClientRect().bottom > top + 1) return el;
    }
    return null;
  }
  /** 同一文件夹（按路径的父目录算，不受多书库根目录影响） */
  static dirOf(path) {
    const i = path.lastIndexOf("/");
    return i >= 0 ? path.slice(0, i) : "";
  }
  /** 按书名自然序排列的同目录书籍；当前书不在索引里时也把它补上 */
  siblingBooks() {
    var _a, _b;
    const book = this.currentBook;
    if (!book) return [];
    const dir = _ReaderView.dirOf(book.path);
    const all = Array.from((_b = (_a = this.plugin.library) == null ? void 0 : _a.books) != null ? _b : []);
    if (!all.some((b) => b.path === book.path)) all.push(book);
    return all.filter((b) => _ReaderView.dirOf(b.path) === dir).sort((a, b) => naturalCompare(a.title, b.title) || naturalCompare(a.path, b.path));
  }
  siblingBook(delta) {
    var _a;
    const book = this.currentBook;
    if (!book) return null;
    const list = this.siblingBooks();
    const idx = list.findIndex((b) => b.path === book.path);
    if (idx < 0) return null;
    return (_a = list[idx + delta]) != null ? _a : null;
  }
  /** 标题栏 ‹ › 的可用状态与提示跟着当前书走 */
  refreshSiblingNav() {
    const prev = this.siblingBook(-1);
    const next = this.siblingBook(1);
    const apply = (btn, target, label, empty) => {
      if (!btn) return;
      const title = target ? `${label}\uFF1A${target.title}` : empty;
      btn.setAttr("title", title);
      btn.setAttr("aria-label", title);
      btn.disabled = !target;
    };
    apply(this.crumbPrevBtn, prev, "\u4E0A\u4E00\u672C", "\u540C\u4E00\u6587\u4EF6\u5939\u4E0B\u6CA1\u6709\u4E0A\u4E00\u672C");
    apply(this.crumbNextBtn, next, "\u4E0B\u4E00\u672C", "\u540C\u4E00\u6587\u4EF6\u5939\u4E0B\u6CA1\u6709\u4E0B\u4E00\u672C");
  }
  goSiblingBook(delta) {
    const target = this.siblingBook(delta);
    if (!target) return;
    void this.plugin.activateReader(target);
  }
  makeBtn(parent, icon, label, onClick, short = label) {
    const btn = parent.createEl("button", {
      cls: "lsr-btn clickable-icon",
      attr: { "aria-label": label, title: label }
    });
    setPluginIcon(btn, icon, short);
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      onClick(ev);
    });
    return btn;
  }
  // ---------------------------------------------------------------- 排版
  applyTypography() {
    const article = this.contentEl.querySelector(".lsr-article");
    if (article) this.applyTypographyTo(article);
    this.paintLineNumbers();
    this.layoutRail();
    this.updateStatus();
  }
  applyTypographyTo(el) {
    const s = this.plugin.settings;
    el.style.setProperty("--lsr-font", s.fontSize + "px");
    el.style.setProperty("--lsr-lh", String(s.lineHeight));
    el.style.setProperty("--lsr-gap", s.paragraphGap + "em");
    el.style.setProperty("--lsr-width", s.contentWidth + "px");
    el.toggleClass("lsr-indent", s.indent);
    el.toggleClass("lsr-wide", !!s.fullWidth);
    el.toggleClass("lsr-linenums", !!s.lineNumbers);
  }
  /**
   * 给正文里的自然段编号（段落、标题、列表项、代码块），写成 data-ln 交给 CSS 显示。
   * 这样做的好处：号码不在文本节点里，选中复制不会带上它，也不会影响本文检索与高亮。
   */
  paintLineNumbers() {
    var _a;
    const body = this.bodyEl;
    if (!body) return;
    if (!this.plugin.settings.lineNumbers) {
      for (const el of Array.from(body.querySelectorAll("[data-ln]"))) el.removeAttribute("data-ln");
      return;
    }
    const sel = "p, ul, ol, blockquote, h1, h2, h3, h4, h5, h6, pre";
    const handled = /* @__PURE__ */ new Set();
    let n = 0;
    for (const el of Array.from(body.querySelectorAll(sel))) {
      let nested = false;
      for (let p = el.parentElement; p && p !== body; p = p.parentElement) {
        if (handled.has(p)) {
          nested = true;
          break;
        }
      }
      if (nested) continue;
      handled.add(el);
      if (!((_a = el.textContent) != null ? _a : "").trim()) continue;
      el.setAttribute("data-ln", String(++n));
    }
  }
  /** 切换行号 / 行宽后立刻生效，不必重开文章 */
  toggleLineNumbers() {
    this.plugin.settings.lineNumbers = !this.plugin.settings.lineNumbers;
    void this.plugin.saveSettings();
    const article = this.contentEl.querySelector(".lsr-article");
    if (article) article.toggleClass("lsr-linenums", this.plugin.settings.lineNumbers);
    this.paintLineNumbers();
  }
  toggleFullWidth() {
    this.plugin.settings.fullWidth = !this.plugin.settings.fullWidth;
    void this.plugin.saveSettings();
    const article = this.contentEl.querySelector(".lsr-article");
    if (article) article.toggleClass("lsr-wide", this.plugin.settings.fullWidth);
  }
  openLayoutPanel(anchor) {
    const exist = this.contentEl.querySelector(".lsr-pop");
    if (exist) {
      exist.remove();
      return;
    }
    const pop = this.contentEl.createDiv({ cls: "lsr-pop" });
    const rect = anchor.getBoundingClientRect();
    const base = this.contentEl.getBoundingClientRect();
    pop.style.top = rect.bottom - base.top + 6 + "px";
    pop.style.right = Math.min(Math.max(8, base.right - rect.right), Math.max(8, base.width - 248)) + "px";
    const row = (label, value, field, onMinus, onPlus) => {
      const def = field === "historyLimit" ? DEFAULT_SETTINGS.historyLimit : TYPO_DEFAULTS[field];
      const r = pop.createDiv({ cls: "lsr-pop-row" });
      r.createSpan({ cls: "lsr-pop-label", text: label });
      const minus = r.createEl("button", {
        cls: "lsr-pop-btn",
        text: "\u2212",
        attr: { "aria-label": `\u51CF\u5C0F${label}` }
      });
      const v = r.createSpan({ cls: "lsr-pop-val", text: value() });
      const plus = r.createEl("button", {
        cls: "lsr-pop-btn",
        text: "+",
        attr: { "aria-label": `\u589E\u5927${label}` }
      });
      const reset = r.createEl("button", {
        cls: "lsr-pop-btn lsr-pop-reset",
        text: "\u21BA",
        attr: { "aria-label": `\u6062\u590D\u9ED8\u8BA4${label}`, title: `\u6062\u590D\u9ED8\u8BA4${label}\uFF08${def}\uFF09` }
      });
      const sync = () => v.setText(value());
      minus.addEventListener("click", () => {
        onMinus();
        sync();
      });
      plus.addEventListener("click", () => {
        onPlus();
        sync();
      });
      reset.addEventListener("click", () => {
        var _a, _b;
        if (field === "historyLimit") (_b = (_a = this.plugin).resetHistoryLimit) == null ? void 0 : _b.call(_a);
        else this.plugin.resetTypographyValue(field);
        sync();
      });
    };
    row(
      "\u5B57\u53F7",
      () => this.plugin.settings.fontSize + " px",
      "fontSize",
      () => this.plugin.bumpFont(-1),
      () => this.plugin.bumpFont(1)
    );
    row(
      "\u884C\u8DDD",
      () => this.plugin.settings.lineHeight.toFixed(1),
      "lineHeight",
      () => this.plugin.bumpLineHeight(-0.1),
      () => this.plugin.bumpLineHeight(0.1)
    );
    row(
      "\u6BB5\u8DDD",
      () => this.plugin.settings.paragraphGap.toFixed(2) + " em",
      "paragraphGap",
      () => this.plugin.bumpParagraphGap(-0.05),
      () => this.plugin.bumpParagraphGap(0.05)
    );
    row(
      "\u5386\u53F2",
      () => {
        var _a;
        return `${(_a = this.plugin.settings.historyLimit) != null ? _a : DEFAULT_SETTINGS.historyLimit} \u672C`;
      },
      "historyLimit",
      () => {
        var _a, _b;
        return (_b = (_a = this.plugin).bumpHistoryLimit) == null ? void 0 : _b.call(_a, -1);
      },
      () => {
        var _a, _b;
        return (_b = (_a = this.plugin).bumpHistoryLimit) == null ? void 0 : _b.call(_a, 1);
      }
    );
    pop.createDiv({ cls: "lsr-pop-sep" });
    const toggleRow = (label, value, onToggle) => {
      const r = pop.createDiv({ cls: "lsr-pop-row" });
      r.createSpan({ cls: "lsr-pop-label", text: label });
      const b = r.createEl("button", {
        cls: "lsr-pop-toggle" + (value() ? " is-on" : ""),
        text: value() ? "\u5F00" : "\u5173"
      });
      const sync = () => {
        b.setText(value() ? "\u5F00" : "\u5173");
        b.toggleClass("is-on", value());
      };
      b.addEventListener("click", () => {
        onToggle();
        sync();
      });
    };
    toggleRow("\u9996\u884C\u7F29\u8FDB", () => this.plugin.settings.indent, () => this.plugin.toggleIndent());
    toggleRow("\u9650\u5236\u884C\u5BBD", () => !this.plugin.settings.fullWidth, () => this.toggleFullWidth());
    toggleRow("\u663E\u793A\u884C\u53F7", () => this.plugin.settings.lineNumbers, () => this.toggleLineNumbers());
    toggleRow("\u6ED1\u8F68\u5706\u70B9", () => !!this.plugin.settings.railDots, () => {
      var _a, _b;
      return (_b = (_a = this.plugin).toggleRailDots) == null ? void 0 : _b.call(_a);
    });
    pop.createDiv({ cls: "lsr-pop-sep" });
    toggleRow("\u72B6\u6001\u680F\xB7\u5B57\u6570", () => this.plugin.settings.statusChars !== false, () => {
      var _a, _b;
      return (_b = (_a = this.plugin).toggleStatusField) == null ? void 0 : _b.call(_a, "statusChars");
    });
    toggleRow("\u72B6\u6001\u680F\xB7\u5168\u6587\u8FDB\u5EA6", () => this.plugin.settings.statusOverall !== false, () => {
      var _a, _b;
      return (_b = (_a = this.plugin).toggleStatusField) == null ? void 0 : _b.call(_a, "statusOverall");
    });
    toggleRow("\u72B6\u6001\u680F\xB7\u7AE0\u8282\u8FDB\u5EA6", () => this.plugin.settings.statusChapter !== false, () => {
      var _a, _b;
      return (_b = (_a = this.plugin).toggleStatusField) == null ? void 0 : _b.call(_a, "statusChapter");
    });
    const close = (ev) => {
      if (!pop.contains(ev.target) && !anchor.contains(ev.target)) {
        pop.remove();
        activeDocument.removeEventListener("mousedown", close);
      }
    };
    window.setTimeout(() => activeDocument.addEventListener("mousedown", close), 0);
  }
  // ---------------------------------------------------------------- 目录
  get tocEntries() {
    var _a, _b;
    return (_b = (_a = this.prepared) == null ? void 0 : _a.toc) != null ? _b : [];
  }
  decorateBody(body) {
    var _a, _b, _c, _d, _e;
    this.enhanceBodyEmbeds(body);
    const toc = this.tocEntries;
    const domHeadings = Array.from(body.querySelectorAll("h1,h2,h3,h4,h5,h6"));
    const tocHeadings = toc.filter((t) => t.kind === "heading");
    if (domHeadings.length === tocHeadings.length) {
      domHeadings.forEach((el, i) => {
        el.id = tocHeadings[i].id;
        el.addClass("lsr-h");
        el.dataset.lsrToc = tocHeadings[i].id;
      });
    } else {
      const used2 = /* @__PURE__ */ new Set();
      for (const t of tocHeadings) {
        const el = domHeadings.find((h) => {
          var _a2;
          return !used2.has(h) && ((_a2 = h.textContent) != null ? _a2 : "").trim() === t.text;
        });
        if (el) {
          used2.add(el);
          el.id = t.id;
          el.dataset.lsrToc = t.id;
        }
      }
      domHeadings.forEach((h) => h.addClass("lsr-h"));
    }
    const paras = Array.from(body.querySelectorAll("p"));
    for (const p of paras) {
      if (VERSE_RE.test(((_a = p.textContent) != null ? _a : "").trim())) p.addClass("lsr-verse");
    }
    const byText = /* @__PURE__ */ new Map();
    for (const p of paras) {
      const key = ((_b = p.textContent) != null ? _b : "").trim();
      if (!key) continue;
      const list = byText.get(key);
      if (list) list.push(p);
      else byText.set(key, [p]);
    }
    const used = /* @__PURE__ */ new Set();
    for (const v of toc.filter((t) => t.kind === "volume" || t.kind === "chapter")) {
      const list = byText.get(v.text);
      if (!list) continue;
      let el = list[(_c = v.occ) != null ? _c : 0];
      if (!el || used.has(el)) el = list.find((p) => !used.has(p));
      if (!el) continue;
      used.add(el);
      el.id = v.id;
      el.addClass(v.kind === "chapter" ? "lsr-chapter" : "lsr-volume");
      el.dataset.lsrToc = v.id;
    }
    (_d = this.readerEl) == null ? void 0 : _d.removeEventListener("scroll", this.onScroll);
    (_e = this.readerEl) == null ? void 0 : _e.addEventListener("scroll", this.onScroll, { passive: true });
    this.paintLineNumbers();
  }
  renderTocPlaceholder(parent) {
    parent.empty();
    const head = parent.createDiv({ cls: "lsr-toc-head" });
    const tab = head.createEl("button", { cls: "lsr-toc-tab is-on", attr: { type: "button" } });
    tab.createSpan({ cls: "lsr-toc-tab-text", text: "\u76EE\u5F55" });
    parent.createDiv({ cls: "lsr-toc-empty", text: this.loading ? "\u8F7D\u5165\u4E2D\u2026" : "\u2014" });
  }
  renderToc(parent) {
    this.renderRail();
    parent.empty();
    this.noteItems = this.collectNotes();
    this.notePicked.clear();
    this.renderTocHead(parent);
    const pane = parent.createDiv({ cls: "lsr-toc-pane" });
    if (this.tocTab === "notes") this.renderNotePane(pane);
    else this.renderTocPane(pane);
  }
  /** 标题栏上的两个页签：目录 / 标记 */
  renderTocHead(parent) {
    const head = parent.createDiv({ cls: "lsr-toc-head" });
    const tab = (key, label, n) => {
      const on = this.tocTab === key;
      const btn = head.createEl("button", {
        cls: "lsr-toc-tab" + (on ? " is-on" : ""),
        attr: { type: "button", "aria-label": `${label}\uFF08${n}\uFF09` }
      });
      btn.createSpan({ cls: "lsr-toc-tab-text", text: label });
      btn.createSpan({ cls: "lsr-toc-n", text: String(n) });
      if (on) btn.setAttr("aria-current", "true");
      btn.addEventListener("click", () => {
        if (this.tocTab === key) return;
        this.tocTab = key;
        if (this.tocEl) this.renderToc(this.tocEl);
      });
    };
    tab("toc", "\u76EE\u5F55", this.tocEntries.length);
    tab("notes", "\u6807\u8BB0", this.noteItems.length);
  }
  renderTocPane(pane) {
    const toc = this.tocEntries;
    if (!toc.length) {
      pane.createDiv({ cls: "lsr-toc-empty", text: "\u8FD9\u7BC7\u6CA1\u6709\u6807\u9898\u5C42\u7EA7\u3002" });
      return;
    }
    const list = pane.createDiv({ cls: "lsr-toc-list" });
    for (const t of toc) {
      const level = t.kind === "volume" ? 0 : t.level;
      const item = list.createDiv({
        cls: "lsr-toc-item" + (t.kind === "volume" ? " lsr-toc-vol" : "") + (t.kind === "chapter" ? " lsr-toc-chapter" : "")
      });
      item.style.paddingLeft = 10 + (t.kind === "volume" ? 0 : Math.min(4, level - 1) * 12) + "px";
      item.dataset.id = t.id;
      item.setText(t.text);
      item.setAttr("title", t.text);
      item.addEventListener("click", () => this.jumpTo(t.id));
    }
  }
  // ------------------------------------------------------ 目录 · 标记管理
  /**
   * 收集正文里现有的标记：高亮 / 加粗 / 删除线 / 下划线各算一条。
   * 直接读渲染后的 DOM —— 用户看到什么就列什么，跳转也不必再从原文反查位置。
   * 本文检索的黄色高亮（`.lsr-mark`）不是文档里的标记，排除掉。
   */
  collectNotes() {
    var _a;
    const body = this.bodyEl;
    if (!body) return [];
    const out = [];
    const kinds = this.markKinds();
    const els = Array.from(
      body.querySelectorAll("mark,strong,b,del,s,strike,u,ins")
    );
    for (const el of els) {
      if (el.classList.contains("lsr-mark")) continue;
      if (el.closest(".lsr-mark, pre, code, .lsr-footnote")) continue;
      const kind = _ReaderView.FORMAT_TAGS[el.tagName];
      if (!kind || !kinds.has(kind)) continue;
      const text = ((_a = el.textContent) != null ? _a : "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      out.push({ kind, text, el, ratio: this.elementRatio(el) });
    }
    return out;
  }
  /** 当前设置下标记列表要认的格式 */
  markKinds() {
    const s = this.plugin.settings;
    return noteKinds(s.noteBold === true, s.noteStrike === true);
  }
  /** 设置里改了「标记也认加粗 / 删除线」：重画目录面板，不必重读正文 */
  applyMarkKinds() {
    if (this.tocEl) this.renderToc(this.tocEl);
  }
  renderNotePane(pane) {
    const items = this.noteItems;
    if (!items.length) {
      const empty = pane.createDiv({ cls: "lsr-toc-empty" });
      empty.createDiv({ text: "\u8FD9\u7BC7\u8FD8\u6CA1\u6709\u9AD8\u4EAE\u3001\u4E0B\u5212\u7EBF\u8FD9\u7C7B\u6807\u8BB0\u3002" });
      empty.createDiv({
        cls: "lsr-note-hint",
        text: "\u5728\u6B63\u6587\u91CC\u9009\u4E2D\u6587\u5B57\uFF0C\u7528\u5212\u8BCD\u5DE5\u5177\u6761\u5C31\u80FD\u52A0\u4E0A\u3002"
      });
      this.renderNoteKindHint(empty);
      return;
    }
    const list = pane.createDiv({ cls: "lsr-note-list" });
    this.noteBoxes = [];
    items.forEach((it, i) => {
      const row = list.createDiv({ cls: "lsr-note-item" });
      row.dataset.kind = it.kind;
      const box = row.createEl("input", { cls: "lsr-note-pick", attr: { type: "checkbox" } });
      box.checked = this.notePicked.has(i);
      for (const evt of ["click", "pointerdown"]) {
        box.addEventListener(evt, (e) => e.stopPropagation());
      }
      box.addEventListener("change", () => {
        if (box.checked) this.notePicked.add(i);
        else this.notePicked.delete(i);
        this.syncNoteFoot();
      });
      this.noteBoxes.push(box);
      const main = row.createDiv({ cls: "lsr-note-main" });
      main.createSpan({ cls: "lsr-note-kind", text: FORMAT_LABEL[it.kind] });
      main.createSpan({ cls: "lsr-note-text", text: it.text });
      row.setAttr("title", `${FORMAT_LABEL[it.kind]}\uFF1A${it.text}
\u5355\u51FB\u8DF3\u5230\u8FD9\u4E00\u5904`);
      row.addEventListener("click", () => this.jumpToNote(i));
    });
    this.renderNoteKindHint(pane);
    this.noteFootEl = pane.createDiv({ cls: "lsr-note-foot" });
    this.syncNoteFoot();
  }
  /** 底部一句小声明：加粗 / 删除线默认不列，想看得去设置里打开 */
  renderNoteKindHint(parent) {
    const off = [];
    const s = this.plugin.settings;
    if (s.noteBold !== true) off.push(FORMAT_LABEL.bold);
    if (s.noteStrike !== true) off.push(FORMAT_LABEL.strike);
    if (!off.length) return;
    parent.createDiv({
      cls: "lsr-note-hint lsr-note-kind-hint",
      text: `\u9ED8\u8BA4\u53EA\u8BA4\u9AD8\u4EAE\u4E0E\u4E0B\u5212\u7EBF\uFF1B${off.join("\u3001")}\u53EF\u5728\u8BBE\u7F6E\u91CC\u6253\u5F00\u3002`
    });
  }
  /** 底部两个按钮的文案与可用状态跟着勾选走 */
  syncNoteFoot() {
    const foot = this.noteFootEl;
    if (!foot) return;
    const total = this.noteItems.length;
    const n = this.notePicked.size;
    foot.empty();
    const all = foot.createEl("button", {
      cls: "lsr-note-btn",
      text: n >= total && total > 0 ? "\u53D6\u6D88\u5168\u9009" : "\u5168\u9009",
      attr: { type: "button" }
    });
    all.addEventListener("click", () => {
      const clear = this.notePicked.size >= total;
      this.notePicked.clear();
      if (!clear) for (let i = 0; i < total; i++) this.notePicked.add(i);
      this.noteBoxes.forEach((box, i) => box.checked = this.notePicked.has(i));
      this.syncNoteFoot();
    });
    const del = foot.createEl("button", {
      cls: "lsr-note-btn lsr-note-del",
      text: n ? `\u53D6\u6D88\u6807\u8BB0 ${n}` : "\u53D6\u6D88\u6807\u8BB0",
      attr: {
        type: "button",
        title: "\u53EA\u53BB\u6389 ==\u3001~~\u3001<u> \u8FD9\u4E9B\u6807\u8BB0\u7B26\u53F7\uFF0C\u6B63\u6587\u6587\u5B57\u4E00\u4E2A\u5B57\u90FD\u4E0D\u52A8"
      }
    });
    del.disabled = n === 0;
    del.addEventListener("click", () => void this.removePickedNotes());
  }
  /** 点一条标记：滚到它在正文里的位置，闪两下方便一眼看到 */
  /** 跳到侧栏「标记」页点名的那一处：同格式同文字的按出现顺序取第 nth 个 */
  jumpToMarkTarget() {
    var _a;
    const want = this.jumpMark;
    if (!want) return false;
    this.jumpMark = null;
    const hits = [];
    this.noteItems.forEach((it, i) => {
      if (it.kind === want.kind && it.text === want.text) hits.push(i);
    });
    if (!hits.length) return false;
    this.jumpToNote(hits[Math.min(hits.length - 1, Math.max(0, (_a = want.nth) != null ? _a : 0))]);
    return true;
  }
  jumpToNote(index) {
    var _a;
    const it = this.noteItems[index];
    const reader = this.readerEl;
    if (!it || !reader || !it.el.isConnected) return;
    const y = it.el.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop - reader.clientHeight / 3;
    reader.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    if (this.bodyEl) focusBibleRefs(this.bodyEl, it.el);
    it.el.addClass("lsr-note-flash");
    window.setTimeout(() => it.el.removeClass("lsr-note-flash"), 2400);
    this.updateStatus();
    if (window.innerWidth < 760) {
      this.tocVisible = false;
      (_a = this.tocEl) == null ? void 0 : _a.addClass("lsr-hidden");
    }
  }
  /** 把勾选的标记从原 md 里删掉（一次写盘），再按新内容重画 */
  async removePickedNotes() {
    const book = this.currentBook;
    if (!book) return;
    const picked = this.noteItems.filter((_, i) => this.notePicked.has(i));
    if (!picked.length) return;
    const file = this.app.vault.getAbstractFileByPath(book.path);
    if (!(file instanceof import_obsidian6.TFile)) {
      new import_obsidian6.Notice("\u627E\u4E0D\u5230\u8FD9\u672C\u4E66\u7684\u6587\u4EF6\uFF0C\u6807\u8BB0\u6CA1\u6709\u53D6\u6D88");
      return;
    }
    let raw = "";
    try {
      raw = await this.app.vault.read(file);
    } catch (e) {
      console.warn("[Living Stone] \u8BFB\u53D6\u539F\u6587\u5931\u8D25", book.path, e);
      new import_obsidian6.Notice("\u8BFB\u53D6\u539F\u6587\u5931\u8D25\uFF0C\u6807\u8BB0\u6CA1\u6709\u53D6\u6D88");
      return;
    }
    const drop = new Uint8Array(raw.length);
    let removed = 0;
    let missed = 0;
    for (const it of picked) {
      const res = removeFormatAt(raw, it.kind, it.text, it.ratio);
      if (!res) {
        missed++;
        continue;
      }
      for (const cut of res.cuts) {
        for (let i = Math.max(0, cut.start); i < Math.min(raw.length, cut.end); i++) drop[i] = 1;
      }
      removed++;
    }
    if (!removed) {
      new import_obsidian6.Notice("\u8FD9\u4E9B\u6807\u8BB0\u5728\u539F\u6587\u91CC\u5BF9\u4E0D\u4E0A\uFF08\u53EF\u80FD\u88AB\u6539\u8FC7\uFF09\uFF0C\u6CA1\u6709\u6539\u52A8");
      return;
    }
    let text = "";
    for (let i = 0; i < raw.length; i++) if (!drop[i]) text += raw[i];
    try {
      await this.app.vault.modify(file, text);
    } catch (e) {
      console.warn("[Living Stone] \u5199\u5165\u5931\u8D25", book.path, e);
      new import_obsidian6.Notice("\u5199\u5165\u5931\u8D25\uFF1A\u6587\u4EF6\u53EF\u80FD\u6CA1\u6709\u5199\u6743\u9650");
      return;
    }
    this.notePicked.clear();
    new import_obsidian6.Notice(`\u5DF2\u53D6\u6D88 ${removed} \u5904\u6807\u8BB0\uFF0C\u6B63\u6587\u6587\u5B57\u4FDD\u7559${missed ? `\uFF1B${missed} \u5904\u5BF9\u4E0D\u4E0A\u5DF2\u8DF3\u8FC7` : ""}`);
    await this.repaintBody(text);
  }
  jumpTo(id, pin = false) {
    var _a, _b;
    const el = id ? (_a = this.readerEl) == null ? void 0 : _a.querySelector("#" + id) : null;
    if (!el || !this.readerEl) return;
    const reader = this.readerEl;
    const y = el.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop - 12;
    if (pin) this.beginTocJumpPin(id);
    else this.clearTocJumpPin();
    reader.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    if (this.bodyEl) focusBibleRefs(this.bodyEl, el);
    this.activeTocId = id;
    this.renderTocActive();
    this.updateStatus();
    if (window.innerWidth < 760) {
      this.tocVisible = false;
      (_b = this.tocEl) == null ? void 0 : _b.addClass("lsr-hidden");
    }
  }
  renderTocActive() {
    var _a, _b, _c;
    if (this.tocEl) {
      for (const item of Array.from(this.tocEl.querySelectorAll(".lsr-toc-item"))) {
        item.toggleClass("is-active", item.dataset.id === this.activeTocId);
      }
      (_a = this.tocEl.querySelector(".lsr-toc-item.is-active")) == null ? void 0 : _a.scrollIntoView({ block: "nearest" });
    }
    for (const dot of Array.from((_c = (_b = this.railEl) == null ? void 0 : _b.querySelectorAll(".lsr-rail-dot")) != null ? _c : [])) {
      dot.toggleClass("is-active", dot.dataset.id === this.activeTocId);
    }
  }
  /**
   * 点全局大纲标题后锁定高亮：平滑滚动期间不断刷新「还没停」计时，滚停后才把
   * 之后来的第一次滚动认作手动滚动并解除锁定。
   */
  beginTocJumpPin(id) {
    this.tocJumpPinId = id;
    this.tocJumpScrolling = true;
    window.clearTimeout(this.tocJumpTimer);
    this.tocJumpTimer = window.setTimeout(() => {
      this.tocJumpTimer = 0;
      this.tocJumpScrolling = false;
    }, TOC_JUMP_SETTLE_MS);
  }
  clearTocJumpPin() {
    this.tocJumpPinId = "";
    this.tocJumpScrolling = false;
    window.clearTimeout(this.tocJumpTimer);
    this.tocJumpTimer = 0;
  }
  /** 滚动事件：平滑滚动中还锁着高亮；滚停后的第一次滚动就是手动滚动，解除锁定 */
  trackTocJumpScroll() {
    if (!this.tocJumpPinId) return;
    if (this.tocJumpScrolling) {
      window.clearTimeout(this.tocJumpTimer);
      this.tocJumpTimer = window.setTimeout(() => {
        this.tocJumpTimer = 0;
        this.tocJumpScrolling = false;
      }, TOC_JUMP_SETTLE_MS);
      return;
    }
    this.clearTocJumpPin();
    this.lastScrollAt = 0;
  }
  /** 视口顶部落在哪个标题上：目录高亮和进度锚点共用同一套判定 */
  syncActiveFromScroll() {
    var _a;
    if (this.tocJumpPinId) return;
    const el = this.readerEl;
    if (!el) return;
    const body = el.querySelector(".lsr-body");
    if (!body) return;
    const marks = Array.from(body.querySelectorAll("[data-lsr-toc]"));
    const top = el.getBoundingClientRect().top;
    let current = "";
    for (const m of marks) {
      if (m.getBoundingClientRect().top - top <= 80) current = (_a = m.dataset.lsrToc) != null ? _a : "";
      else break;
    }
    if (current && current !== this.activeTocId) {
      this.activeTocId = current;
      this.renderTocActive();
    }
  }
  /** 把当前滚动位置记到插件里（进度与历史是同一条记录） */
  flushProgress() {
    const book = this.currentBook;
    const reader = this.readerEl;
    if (!book || !reader || typeof this.plugin.rememberReading !== "function") return;
    const scroll = reader.scrollTop;
    const maxScroll = Math.max(0, reader.scrollHeight - reader.clientHeight);
    const heading = this.activeTocId;
    let headingDy = 0;
    if (heading) {
      const el = reader.querySelector("#" + heading);
      if (el) {
        const y = el.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop;
        headingDy = Math.max(0, scroll - y);
      }
    }
    this.plugin.rememberReading(
      book.path,
      {
        at: Date.now(),
        scroll,
        maxScroll,
        heading,
        headingDy
      },
      { keepOrder: true }
    );
  }
  /** 底部状态栏：字数在准备完正文时固定下来，进度随滚动更新 */
  renderStatus() {
    const bar = this.statusEl;
    if (!bar) return;
    const ready = !!this.currentBook && !!this.prepared;
    bar.toggleClass("lsr-hidden", !ready);
    if (ready && this.prepared && this.statusCharsEl) {
      this.statusCharsEl.setText(`${this.prepared.chars.toLocaleString()} \u5B57`);
    }
    this.applyStatusSetting();
  }
  /** 阅读设置里的三个开关：只显隐对应项，不重建状态栏（由 main.ts 通知所有阅读器） */
  applyStatusSetting() {
    var _a, _b, _c, _d, _e;
    const ready = !!this.currentBook && !!this.prepared;
    if (!ready) {
      (_a = this.statusEl) == null ? void 0 : _a.addClass("lsr-hidden");
      return;
    }
    const s = this.plugin.settings;
    (_b = this.statusCharsEl) == null ? void 0 : _b.toggleClass("lsr-hidden", s.statusChars === false);
    (_c = this.statusPctEl) == null ? void 0 : _c.toggleClass("lsr-hidden", s.statusOverall === false);
    (_d = this.statusChapterEl) == null ? void 0 : _d.toggleClass("lsr-hidden", s.statusChapter === false);
    (_e = this.statusEl) == null ? void 0 : _e.toggleClass(
      "lsr-hidden",
      s.statusChars === false && s.statusOverall === false && s.statusChapter === false
    );
    this.updateStatus();
  }
  updateStatus() {
    var _a, _b;
    if (!this.prepared) return;
    const reader = this.readerEl;
    let pct = 100;
    if (reader) {
      const max = Math.max(0, reader.scrollHeight - reader.clientHeight);
      if (max > 0) pct = Math.max(0, Math.min(max, reader.scrollTop)) / max * 100;
    }
    (_a = this.statusPctEl) == null ? void 0 : _a.setText(`\u8FDB\u5EA6 ${Math.round(pct)}%`);
    (_b = this.statusChapterEl) == null ? void 0 : _b.setText(`\u7AE0\u8282 ${Math.round(this.chapterProgress())}%`);
  }
  /** 章节进度：视口顶部从当前标题走到下一标题的比例 */
  chapterProgress() {
    const reader = this.readerEl;
    if (!reader || !this.activeTocId) return 0;
    const maxScroll = Math.max(0, reader.scrollHeight - reader.clientHeight);
    if (maxScroll === 0) return 100;
    const headings = Array.from(reader.querySelectorAll(".lsr-body [data-lsr-toc]"));
    if (!headings.length) return 0;
    const idx = headings.findIndex((h) => h.dataset.lsrToc === this.activeTocId);
    if (idx < 0) return 0;
    const yOf = (el) => el.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop;
    const start = yOf(headings[idx]);
    const end = idx + 1 < headings.length ? yOf(headings[idx + 1]) : Math.max(start + 1, maxScroll);
    const span = end - start;
    if (span <= 0) return 100;
    return Math.max(0, Math.min(span, reader.scrollTop - start)) / span * 100;
  }
  /**
   * 重开时回到上次读到的地方：
   * 优先用「当时所在标题 + 离标题多远」，字号/行宽变了也能大体对上；
   * 标题找不到就退回到滚动比例；都没有才用同一次会话里的像素值。
   */
  restoreProgress() {
    var _a, _b;
    if (!this.currentBook || !this.readerEl) return;
    const reader = this.readerEl;
    const maxScroll = Math.max(0, reader.scrollHeight - reader.clientHeight);
    const rec = typeof this.plugin.getReading === "function" ? this.plugin.getReading(this.currentBook.path) : null;
    let y = -1;
    if (!this.skipRestore && rec && rec.at > 0) {
      let found = false;
      if (rec.heading) {
        const el = reader.querySelector("#" + rec.heading);
        if (el) {
          const top = el.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop;
          y = top + Math.max(0, (_a = rec.headingDy) != null ? _a : 0);
          found = true;
        }
      }
      if (!found && rec.maxScroll > 0 && maxScroll > 0) y = rec.scroll / rec.maxScroll * maxScroll;
      else if (!found && rec.maxScroll <= 0) y = rec.scroll;
    }
    if (y < 0) y = (_b = this.scrollMemo.get(this.currentBook.path)) != null ? _b : 0;
    const target = Math.max(0, Math.min(y, maxScroll));
    if (target > 0) {
      reader.addClass("lsr-instant");
      reader.scrollTop = target;
      reader.removeClass("lsr-instant");
    }
    if (this.bodyEl) focusBibleRefs(this.bodyEl);
    this.layoutRail();
    this.syncActiveFromScroll();
    this.updateStatus();
  }
  // ---------------------------------------------------------------- 滑轨圆点
  /** 每个目录标题在右侧滑轨上对应一个圆点，位置按它在正文里的实际位置换算 */
  renderRail() {
    const rail = this.railEl;
    if (!rail) return;
    rail.empty();
    this.railNear = null;
    this.railCardDot = null;
    this.railCardId = "";
    this.railDotPositions = [];
    this.railProx.clear();
    this.railFocusY = null;
    this.railFocusByScroll = false;
    this.clearTocJumpPin();
    const toc = this.tocEntries;
    if (!toc.length || !this.plugin.settings.railDots) {
      rail.addClass("lsr-hidden");
      return;
    }
    rail.removeClass("lsr-hidden");
    const baseHit = this.railHitWidth(RAIL_LINE_BASE);
    for (const t of toc) {
      const titleId = "lsr-rail-label-" + t.id;
      const dot = rail.createDiv({
        cls: "lsr-rail-dot" + (t.kind === "volume" ? " is-vol" : ""),
        attr: { role: "button", "aria-labelledby": titleId }
      });
      dot.dataset.id = t.id;
      dot.style.setProperty("--rail-w", RAIL_LINE_BASE + "px");
      dot.style.setProperty("--rail-hit-w", baseHit + "px");
      dot.style.setProperty("--rail-h", RAIL_LINE_H_BASE + "px");
      dot.style.setProperty(
        "--rail-label-w",
        Math.min(340, Math.max(220, 120 + t.text.length * 18)) + "px"
      );
      dot.createSpan({ cls: "lsr-rail-line" });
      const label = dot.createSpan({ cls: "lsr-rail-label" });
      label.createSpan({
        cls: "lsr-rail-label-title",
        text: t.text,
        attr: { id: titleId }
      });
      label.createSpan({ cls: "lsr-rail-label-excerpt" });
      dot.createSpan({ cls: "lsr-rail-point" });
      dot.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (Date.now() < this.railTouchClickGuardUntil) return;
        if (Date.now() < this.outlineHoldGuardUntil) return;
        const nearest = ev.clientX > 0 && ev.clientY > 0 ? this.railNearestAt(ev.clientY) : null;
        const id = (nearest == null ? void 0 : nearest.dataset.id) || t.id;
        this.jumpTo(id, true);
        if (this.outlinePanel) this.focusOutlineRow(id, true);
      });
    }
    this.layoutRail();
  }
  /**
   * 指针 / 手指靠近滑轨时，靠得越近的横线越长，最近的那条显示纲目与正文预览。
   * 滑轨本身 pointer-events:none（不挡右侧滚动条、也不干扰正文选中），
   * 收不到自己的鼠标事件，所以监听挂在它的父容器上。
   */
  bindRailTrack() {
    var _a, _b;
    const host = (_a = this.railEl) == null ? void 0 : _a.parentElement;
    if (!host) return;
    if (!this.railThumbReleaseBound) {
      this.railThumbReleaseBound = true;
      window.addEventListener("mouseup", this.releaseRailThumb);
      window.addEventListener("blur", this.releaseRailThumb);
    }
    const touch = (ev) => {
      var _a2;
      const point = (_a2 = ev.touches) == null ? void 0 : _a2[0];
      if (!point) return;
      if (this.railTouchThumb) {
        this.railPointerX = point.clientX;
        this.railPointerY = point.clientY;
        ev.stopPropagation();
        return;
      }
      if (ev.type === "touchstart" && this.railThumbZone(point.clientX, point.clientY)) {
        this.railTouchThumb = true;
        this.railThumbActive = true;
        this.railPointerX = point.clientX;
        this.railPointerY = point.clientY;
        ev.stopPropagation();
        this.focusRailFromThumb();
        return;
      }
      const inBand = this.railTouchActive || this.railBandHit(point.clientX);
      if (inBand) this.railTouchActive = true;
      this.railPointerActive = inBand;
      this.railPointerX = point.clientX;
      this.railPointerY = point.clientY;
      if (inBand) {
        if (ev.type === "touchmove" && ev.cancelable) ev.preventDefault();
        ev.stopPropagation();
      }
      this.trackOutlineHold(ev.type, point.clientX, point.clientY);
      this.updateRailFocus(inBand ? point.clientY : null);
    };
    const touchEnd = (ev) => {
      var _a2, _b2, _c;
      if (this.railTouchThumb) {
        ev.stopPropagation();
        this.railTouchThumb = false;
        this.railThumbActive = false;
        this.railTouchActive = false;
        this.railPointerActive = false;
        this.railPointerX = -1;
        this.railPointerY = -1;
        this.cancelOutlineHold();
        window.clearTimeout(this.railScrollFocusTimer);
        this.railScrollFocusTimer = 0;
        this.updateRailFocus(null);
        return;
      }
      if (this.railTouchActive) {
        ev.stopPropagation();
        this.railTouchClickGuardUntil = Date.now() + 500;
        if (ev.type === "touchend" && Date.now() >= this.outlineHoldGuardUntil) {
          const point = (_c = (_a2 = ev.changedTouches) == null ? void 0 : _a2[0]) != null ? _c : (_b2 = ev.touches) == null ? void 0 : _b2[0];
          const shown = point ? this.railReleaseHit(point.clientX, point.clientY) : null;
          if (shown == null ? void 0 : shown.dataset.id) this.jumpTo(shown.dataset.id, true);
        }
      }
      this.cancelOutlineHold();
      this.railTouchActive = false;
      this.railPointerActive = false;
      this.railPointerX = -1;
      this.railPointerY = -1;
      this.updateRailFocus(null);
    };
    host.addEventListener("mousedown", (ev) => {
      if (ev.button !== 0) return;
      this.railPointerX = ev.clientX;
      this.railPointerY = ev.clientY;
      if (this.railThumbZone(ev.clientX, ev.clientY)) {
        this.railThumbActive = true;
        this.focusRailFromThumb();
      }
      this.trackOutlineHold("mousedown", ev.clientX, ev.clientY);
    });
    host.addEventListener("mousemove", (ev) => {
      this.trackOutlineHold("mousemove", ev.clientX, ev.clientY);
      this.railPointerX = ev.clientX;
      this.railPointerY = ev.clientY;
      this.railPointerActive = this.railBandHit(ev.clientX);
      this.updateRailFocus(this.railPointerActive ? ev.clientY : null);
    });
    host.addEventListener("mouseup", () => {
      this.cancelOutlineHold();
      this.releaseRailThumb();
    });
    host.addEventListener("mouseleave", () => {
      this.cancelOutlineHold();
      this.railPointerActive = false;
      this.railPointerX = -1;
      this.railPointerY = -1;
      if (!this.railThumbActive) this.updateRailFocus(null);
    });
    host.addEventListener("touchstart", touch, { passive: false });
    host.addEventListener("touchmove", touch, { passive: false });
    host.addEventListener("touchend", touchEnd, { passive: true });
    host.addEventListener("touchcancel", touchEnd, { passive: true });
    (_b = this.railEl) == null ? void 0 : _b.addEventListener(
      "wheel",
      (ev) => {
        const reader = this.readerEl;
        if (!reader) return;
        const delta = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaMode === 2 ? ev.deltaY * reader.clientHeight : ev.deltaY;
        if (!delta) return;
        this.cancelOutlineHold();
        this.clearTocJumpPin();
        reader.addClass("lsr-instant");
        reader.scrollTop += delta;
        reader.removeClass("lsr-instant");
        ev.preventDefault();
      },
      { passive: false }
    );
  }
  /**
   * 正文文字显示区的右缘（视口 x）。取 .lsr-body 的内容右边界（border 右缘减去右 padding），
   * 正文居中或全宽时都能正确算出。取不到（正文还没渲染）时返回 -Infinity。
   * 注意：横线与命中区都可以画到文字上方，不受这个边界约束。
   */
  railTextRight() {
    var _a, _b;
    const body = ((_a = this.bodyEl) == null ? void 0 : _a.isConnected) ? this.bodyEl : (_b = this.readerEl) == null ? void 0 : _b.querySelector(".lsr-body");
    if (!body || !body.isConnected) return -Infinity;
    const r = body.getBoundingClientRect();
    if (!r.width) return -Infinity;
    const pad = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;
    return r.right - pad;
  }
  /**
   * 从横线右锚点（rail.right - 2）到正文右缘的距离。线短于这段距离时，
   * 命中区要至少伸到正文右缘；线更长时则完全跟着线长走，不再钳在文字右缘。
   */
  railTextGap() {
    const rail = this.railEl;
    if (!rail || !rail.isConnected) return 0;
    const right = rail.getBoundingClientRect().right - 2;
    const textRight = this.railTextRight();
    if (!Number.isFinite(textRight)) return 0;
    return Math.max(0, right - textRight);
  }
  /** 命中区长度 = 线长；线还够不到正文右缘时，至少伸到正文右缘。 */
  railHitWidth(lineWidth) {
    return Math.max(lineWidth, this.railTextGap());
  }
  /**
   * 指针/手指是否落在贴滑轨的那一小条里（正文区中间移动不触发）。
   * 左边界跟着当前焦点的命中长度伸缩：线长就宽、线短就窄；线短于正文间隙时
   * 仍至少伸到正文右缘。右边界放宽到把滚动条滑块带上（滑轨为让位整体左移了 12px）：
   * 按住滑块拖动时指针落在滚动条上仍算「靠近滑轨」。
   */
  railBandHit(x) {
    const rail = this.railEl;
    if (!rail || !rail.isConnected) return false;
    const r = rail.getBoundingClientRect();
    if (!(r.width > 0)) return false;
    const left = r.right - 2 - this.railFocusWidth;
    return x >= left && x <= r.right + 16;
  }
  /**
   * 抬手位置落在哪条横线上。触屏手势的 target 会锁在 touchstart 的元素上，
   * 不能靠 ev.target 判断手指最后停在哪，所以按抬手坐标和滑轨几何反查。
   * 横向范围按该条横线当前的命中长度，纵向按命中区高度（12px + ::before 上下各 2px）。
   */
  railDotAt(x, y) {
    const rail = this.railEl;
    if (!rail || !rail.isConnected) return null;
    const r = rail.getBoundingClientRect();
    if (!(r.width > 0) || !(r.height > 0)) return null;
    const right = r.right - 2;
    let found = null;
    let bestDist = Infinity;
    for (const { dot, pct } of this.railDotPositions) {
      const dotY = r.top + pct / 100 * r.height;
      const dist = Math.abs(y - dotY);
      if (dist > 8) continue;
      const hitW = Number.parseFloat(dot.style.getPropertyValue("--rail-hit-w")) || RAIL_LINE_BASE;
      if (x < right - hitW || x > right) continue;
      if (dist < bestDist) {
        bestDist = dist;
        found = dot;
      }
    }
    return found;
  }
  /**
   * 指针 / 触点是否落在阅读区最右侧的滑动条滑块带。滑轨整体左移 12px 让出滚动条，
   * 所以滑块带从滑轨右缘开始到阅读区右缘：按住这里拖动时按滑块位置显示卡片。
   */
  railThumbZone(x, y) {
    const rail = this.railEl;
    const reader = this.readerEl;
    if (!rail || !rail.isConnected || !reader || x < 0) return false;
    const r = rail.getBoundingClientRect();
    const rr = reader.getBoundingClientRect();
    if (!(r.width > 0) || !(rr.width > 0)) return false;
    const left = Math.max(r.right, rr.right - 12);
    if (x < left - 0.5 || x > rr.right + 4) return false;
    if (y !== void 0 && (y < rr.top - 2 || y > rr.bottom + 2)) return false;
    return true;
  }
  /**
   * 触屏抬手位置是否落在「横条区 + 拉长横条包成的钟形曲线」内：
   * 左边界 = 横线右锚点 - 该高度按同一套高斯衰减算出的命中宽度（不短于到正文右缘），
   * 右边界到滑轨右缘；落在里面就跳转到此刻显示卡片（railNear）的那条标题。
   */
  railReleaseHit(x, y) {
    var _a;
    const rail = this.railEl;
    const near = this.railNear;
    if (!rail || !near || !rail.isConnected) return null;
    const r = rail.getBoundingClientRect();
    if (!(r.width > 0) || !(r.height > 0)) return null;
    if (y < r.top - 8 || y > r.bottom + 8) return null;
    if (x > r.right + 1) return null;
    const focusY = (_a = this.railFocusY) != null ? _a : y;
    const dist = Math.abs(y - focusY);
    let lineW = RAIL_LINE_BASE;
    if (dist <= RAIL_FOCUS_RADIUS) {
      const factor = Math.exp(-(dist * dist) / (2 * RAIL_FOCUS_SIGMA * RAIL_FOCUS_SIGMA));
      lineW = RAIL_LINE_BASE + (RAIL_LINE_MAX - RAIL_LINE_BASE) * factor;
    }
    const anchor = r.right - 2;
    const left = anchor - this.railHitWidth(lineW);
    return x >= left ? near : null;
  }
  /**
   * 鼠标 / 手指此刻是否正压在一条横线上（或触屏手势已接管滑轨）。
   * 是的话滚动时优先保留它触发的卡片，不让滑块焦点把 is-near 挪走——
   * 否则 :hover 的卡片和滑块 setIsNear 出的卡片会同时出现两张。
   */
  railPointerOnLine() {
    if (this.railTouchActive) return true;
    if (!this.railPointerActive || this.railPointerX < 0) return false;
    return !!this.railDotAt(this.railPointerX, this.railPointerY);
  }
  /**
   * 拖动右侧滚动条滑块时，浏览器常常不向页面派发 mousemove。
   * 所以滚动时按 scrollTop 反推滑块中心，把邻近效果贴到滑块附近。
   * 按住滑块时始终以滑块为准（哪怕指针坐标恰好压在横线上）：显示滑块附近的纲目卡片。
   * 指针/手指只是压在横线上滚动时则保留它那张卡片，不让滑块叠出第二张。
   */
  focusRailFromThumb() {
    const reader = this.readerEl;
    if (!reader) return;
    const thumbHeld = this.railThumbActive || this.railThumbZone(this.railPointerX, this.railPointerY);
    if (!thumbHeld && this.railPointerOnLine()) return;
    const rect = reader.getBoundingClientRect();
    const maxScroll = Math.max(0, reader.scrollHeight - reader.clientHeight);
    const thumbH = Math.max(24, rect.height * rect.height / Math.max(1, reader.scrollHeight));
    const travel = Math.max(0, rect.height - thumbH);
    const y = rect.top + thumbH / 2 + (maxScroll > 0 ? reader.scrollTop / maxScroll : 0) * travel;
    this.updateRailFocus(y, thumbHeld || this.railPointerActive, true);
    window.clearTimeout(this.railScrollFocusTimer);
    this.railScrollFocusTimer = window.setTimeout(() => {
      if (!this.railPointerActive && !this.railThumbActive) this.updateRailFocus(null);
    }, 600);
  }
  /**
   * 当前视口顶部所处章节的圆点：与 syncActiveFromScroll 共用同一判定（标题顶边到
   * 视口顶部 80px 以内才算切过去），所以按住滑块拖动时卡片显示的是正在读的那一节，
   * 不会因为下一节标题还在屏幕下方、只是离滑块更近就提前报成下一节。
   */
  railCurrentDot() {
    const positions = this.railDotPositions;
    if (!positions.length || !this.readerEl) return null;
    const top = this.readerEl.scrollTop + 80;
    let current = positions[0].dot;
    let best = -Infinity;
    for (const p of positions) {
      if (p.offset <= top && p.offset >= best) {
        best = p.offset;
        current = p.dot;
      }
    }
    return current;
  }
  /**
   * 按纵坐标找离它最近的那条横线：和 updateRailFocus 里算卡片用同一套判定
   * （按各圆点的百分比位置在滑轨高度上换算）。click 的目标元素只代表 DOM 叠在最
   * 上面的那个点，标题密集时可能是相邻点，不能用它决定跳转。
   */
  railNearestAt(y) {
    const rail = this.railEl;
    if (!rail || !this.railDotPositions.length) return null;
    const rect = rail.getBoundingClientRect();
    if (!(rect.height > 0)) return null;
    const localY = y - rect.top;
    const height = rect.height;
    let nearest = null;
    let nearestDist = Infinity;
    for (const { dot, pct } of this.railDotPositions) {
      const dist = Math.abs(localY - pct / 100 * height);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = dot;
      }
    }
    return nearest;
  }
  /**
   * 只把跟上次不同的长度写进内联样式：鼠标每动一帧都会重算一遍，整排重复 setProperty
   * 会让浏览器把全部圆点的样式重新算一次，标题多的书在滑轨上扫两下就卡。
   */
  applyRailDotSize(dot, w, h, hit) {
    const wS = w + "px";
    const hS = h + "px";
    const hitS = hit + "px";
    if (dot.style.getPropertyValue("--rail-w") !== wS) dot.style.setProperty("--rail-w", wS);
    if (dot.style.getPropertyValue("--rail-hit-w") !== hitS)
      dot.style.setProperty("--rail-hit-w", hitS);
    if (dot.style.getPropertyValue("--rail-h") !== hS) dot.style.setProperty("--rail-h", hS);
  }
  /** 按离指针的远近重画横线长度：近处拉长变亮，最近的一条弹出纲目预览 */
  updateRailFocus(y, showCard = true, byScroll = false) {
    var _a, _b, _c, _d, _e;
    const rail = this.railEl;
    if (!rail) return;
    this.railNoCard = !showCard || !!this.outlinePanel;
    rail.toggleClass("lsr-rail-no-card", this.railNoCard);
    const hostWidth = (_b = (_a = rail.parentElement) == null ? void 0 : _a.clientWidth) != null ? _b : window.innerWidth;
    const availW = Math.max(160, hostWidth - RAIL_LINE_MAX - 24) + "px";
    if (availW !== this.railAvailW) {
      this.railAvailW = availW;
      rail.style.setProperty("--rail-avail-w", availW);
    }
    const gap = this.railTextGap();
    const baseHit = Math.max(RAIL_LINE_BASE, gap);
    if (y === null || !this.railDotPositions.length) {
      this.railFocusY = null;
      this.railFocusByScroll = false;
      this.railFocusWidth = baseHit;
      for (const dot of this.railProx) {
        this.applyRailDotSize(dot, RAIL_LINE_BASE, RAIL_LINE_H_BASE, baseHit);
        dot.removeClass("is-prox");
      }
      this.railProx.clear();
      this.setRailNear(null);
      if (this.outlinePanel) this.positionGlobalOutline(this.outlinePanel);
      return;
    }
    this.railFocusY = y;
    this.railFocusByScroll = byScroll;
    const railRect = rail.getBoundingClientRect();
    const localY = y - railRect.top;
    const height = railRect.height || rail.clientHeight || 1;
    let nearest = null;
    let nearestDist = Infinity;
    let nearestHit = baseHit;
    for (const { dot, pct } of this.railDotPositions) {
      const dist = Math.abs(localY - pct / 100 * height);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = dot;
        nearestHit = baseHit;
      }
      if (dist <= RAIL_FOCUS_RADIUS) {
        const factor = Math.exp(-(dist * dist) / (2 * RAIL_FOCUS_SIGMA * RAIL_FOCUS_SIGMA));
        const width = RAIL_LINE_BASE + (RAIL_LINE_MAX - RAIL_LINE_BASE) * factor;
        const lineH = RAIL_LINE_H_BASE + (RAIL_LINE_H_MAX - RAIL_LINE_H_BASE) * factor;
        const w = Math.round(width);
        const hit = Math.round(Math.max(width, gap));
        this.applyRailDotSize(dot, w, Math.round(lineH), hit);
        if (!this.railProx.has(dot)) {
          this.railProx.add(dot);
          dot.addClass("is-prox");
        }
        if (dist === nearestDist) nearestHit = hit;
      } else if (this.railProx.delete(dot)) {
        this.applyRailDotSize(dot, RAIL_LINE_BASE, RAIL_LINE_H_BASE, baseHit);
        dot.removeClass("is-prox");
      }
    }
    this.railFocusWidth = nearest ? nearestHit : baseHit;
    const sourceId = byScroll && !this.railNoCard ? (_d = (_c = this.railCurrentDot()) == null ? void 0 : _c.dataset.id) != null ? _d : "" : "";
    this.setRailNear(nearest, sourceId);
    if (this.outlinePanel) {
      if (!byScroll) this.clearTocJumpPin();
      if (!this.tocJumpPinId) {
        const rowId = byScroll ? ((_e = this.railCurrentDot()) == null ? void 0 : _e.dataset.id) || (nearest == null ? void 0 : nearest.dataset.id) || "" : (nearest == null ? void 0 : nearest.dataset.id) || "";
        if (rowId) this.focusOutlineRow(rowId);
      }
      this.positionGlobalOutline(this.outlinePanel);
    }
  }
  /** 最近圆点下方的正文预览：优先读渲染后的 DOM，读不到再退回清洗后的原文 */
  railExcerpt(id) {
    var _a, _b, _c, _d, _e;
    const parts = [];
    const el = (_a = this.bodyEl) == null ? void 0 : _a.querySelector(`[data-lsr-toc="${id}"]`);
    if (el) {
      let node = el.nextElementSibling;
      while (node && parts.length < 8) {
        if (node.hasAttribute("data-lsr-toc")) break;
        const block = node;
        if (!((_b = block.classList) == null ? void 0 : _b.contains("lsr-footnote"))) {
          const txt = ((_c = block.textContent) != null ? _c : "").replace(/\s+/g, " ").trim();
          if (txt) parts.push(txt);
        }
        node = node.nextElementSibling;
      }
    }
    if (!parts.length) {
      const t = this.tocEntries.find((x) => x.id === id);
      const lines = (_e = (_d = this.prepared) == null ? void 0 : _d.text.split(/\r?\n/)) != null ? _e : [];
      if (t) {
        const next = new Set(this.tocEntries.map((x) => x.line));
        for (let i = t.line + 1; i < lines.length && parts.length < 8; i++) {
          if (next.has(i)) break;
          const raw = lines[i].trim();
          if (!raw) continue;
          const clean = raw.replace(/^[#>\s]+/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~]/g, "").trim();
          if (clean) parts.push(clean);
        }
      }
    }
    const joined = parts.join("  ");
    if (!joined) return "\uFF08\u672C\u8282\u6682\u65E0\u6B63\u6587\uFF09";
    return joined.length > RAIL_EXCERPT_CHARS ? joined.slice(0, RAIL_EXCERPT_CHARS) + "\u2026" : joined;
  }
  /** 把某个圆点的标签恢复成它自己的标题（拖滑块借用的卡片离开后要还原） */
  restoreRailLabel(dot) {
    const t = this.tocEntries.find((x) => x.id === dot.dataset.id);
    const titleEl = dot.querySelector(".lsr-rail-label-title");
    if (titleEl && t && titleEl.textContent !== t.text) titleEl.setText(t.text);
  }
  /**
   * 高亮并弹出某个圆点的卡片。sourceId 非空时卡片借用这个圆点的位置、但显示
   * sourceId 那一节的标题与正文（拖滑块时卡片贴着滑块走，内容对应当前章节）。
   */
  setRailNear(dot, sourceId = "") {
    if (dot !== this.railNear) {
      if (this.railNear) {
        this.railNear.removeClass("is-near");
        this.restoreRailLabel(this.railNear);
      }
      for (const item of this.railDotPositions) {
        if (item.dot !== dot) item.dot.removeClass("is-near");
      }
      this.railNear = dot;
      if (dot) dot.addClass("is-near");
    }
    if (!dot) {
      this.railCardDot = null;
      this.railCardId = "";
      return;
    }
    const id = sourceId || dot.dataset.id || "";
    const t = this.tocEntries.find((x) => x.id === id);
    const titleEl = dot.querySelector(".lsr-rail-label-title");
    if (titleEl && t && titleEl.textContent !== t.text) titleEl.setText(t.text);
    if (this.railCardDot === dot && this.railCardId === id) return;
    this.railCardDot = dot;
    this.railCardId = id;
    const excerpt = dot.querySelector(".lsr-rail-label-excerpt");
    if (excerpt) excerpt.setText(this.railExcerpt(id));
  }
  /** 圆点百分比 = 标题在正文中的位置 ÷ 可滚动距离；点一下就跳到对应标题 */
  layoutRail() {
    var _a;
    const rail = this.railEl;
    const reader = this.readerEl;
    if (!rail || !reader) return;
    const dots = Array.from(rail.querySelectorAll(".lsr-rail-dot"));
    if (!dots.length) return;
    const maxScroll = Math.max(0, reader.scrollHeight - reader.clientHeight);
    const total = reader.scrollHeight || 1;
    this.railDims = `${reader.scrollHeight}|${reader.clientHeight}`;
    const readerTop = reader.getBoundingClientRect().top;
    const next = [];
    for (const dot of dots) {
      const id = (_a = dot.dataset.id) != null ? _a : "";
      const el = reader.querySelector("#" + id);
      if (!el) continue;
      const y = el.getBoundingClientRect().top - readerTop + reader.scrollTop;
      const ratio = maxScroll > 1 ? y / maxScroll : y / total;
      const pct = Math.min(99.4, Math.max(0.6, ratio * 100));
      next.push({ dot, pct, offset: y });
    }
    const baseHit = this.railHitWidth(RAIL_LINE_BASE);
    for (const item of next) {
      item.dot.style.top = item.pct.toFixed(2) + "%";
      item.dot.classList.toggle("label-below", item.pct < 18);
      item.dot.classList.toggle("label-above", item.pct > 82);
      this.applyRailDotSize(item.dot, RAIL_LINE_BASE, RAIL_LINE_H_BASE, baseHit);
      item.dot.removeClass("is-prox");
    }
    this.railProx.clear();
    this.railDotPositions = next;
    if (this.railFocusY !== null) {
      this.updateRailFocus(this.railFocusY, !this.railNoCard, this.railFocusByScroll);
    }
  }
  /** 设置页 / 阅读设置浮层切换「滑轨圆点」后立刻生效 */
  applyRailSetting() {
    this.contentEl.toggleClass("lsr-no-rail", !this.plugin.settings.railDots);
    this.renderRail();
  }
  // ---------------------------------------------------------------- 全局大纲
  /**
   * 按住一条横线（鼠标 / 触屏）超过门槛弹全局大纲；中途移动超过容差算滑动，取消。
   * 只认横线本身（railDotAt 按命中区几何反查），滑轨空白处 / 滚动条滑块都不算：
   * 点击、拖动、长按滑轨与滑块都不能弹出面板。
   * 计时器到点前抬手（mouseup / touchend）也取消，所以轻点横线仍是跳转。
   */
  trackOutlineHold(type, x, y) {
    if (type === "mousedown" || type === "touchstart") {
      if (this.outlinePanel || !this.railDotAt(x, y)) return;
      window.clearTimeout(this.outlineHoldTimer);
      this.outlineHoldStart = { x, y };
      this.outlineHoldTimer = window.setTimeout(() => {
        this.outlineHoldTimer = 0;
        this.outlineHoldStart = null;
        this.outlineHoldGuardUntil = Date.now() + 600;
        this.openGlobalOutline();
      }, OUTLINE_LONG_PRESS_MS);
      return;
    }
    const start = this.outlineHoldStart;
    if (!start) return;
    if (Math.abs(x - start.x) > OUTLINE_MOVE_TOL || Math.abs(y - start.y) > OUTLINE_MOVE_TOL) {
      this.cancelOutlineHold();
    }
  }
  cancelOutlineHold() {
    window.clearTimeout(this.outlineHoldTimer);
    this.outlineHoldTimer = 0;
    this.outlineHoldStart = null;
  }
  /** 把大纲 / 卡片字号写进 CSS 变量，两处一起变 */
  applyOutlineFont() {
    var _a, _b;
    const size = Math.min(20, Math.max(10, (_a = this.plugin.settings.outlineFontSize) != null ? _a : 12));
    this.contentEl.style.setProperty("--ls-outline-font", size + "px");
    (_b = this.outlinePanel) == null ? void 0 : _b.style.setProperty("--ls-outline-font", size + "px");
  }
  /** 过长标题是否单行省略：关掉时给面板加类，CSS 把标题夹成一行 */
  applyOutlineFullTitle() {
    var _a;
    const full = this.plugin.settings.outlineFullTitle !== false;
    (_a = this.outlinePanel) == null ? void 0 : _a.toggleClass("lsr-outline-clamp-title", !full);
  }
  /** 标题间分割线：关掉时给面板加类，CSS 去掉行间横线 */
  applyOutlineDivider() {
    var _a;
    const show = this.plugin.settings.outlineDivider !== false;
    (_a = this.outlinePanel) == null ? void 0 : _a.toggleClass("lsr-outline-no-divider", !show);
  }
  /**
   * 面板放在横条的左侧，右边缘跟着当前拉得最长的那条横条走：横条变长时面板左移让位，
   * 缩回时长面板再右移回去；上下对齐阅读区，不压住 Obsidian 右侧边栏。
   * 挂 body 用 fixed，所以这里把几何换算成 CSS 变量；阅读区还没布局好（测试桩 / 首帧）
   * 时退回 8px 贴视口。
   */
  positionGlobalOutline(panel) {
    var _a, _b, _c, _d;
    const rect = (_b = (_a = this.readerEl) == null ? void 0 : _a.getBoundingClientRect) == null ? void 0 : _b.call(_a);
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) {
      panel.style.setProperty("--ls-outline-right", "8px");
      panel.style.setProperty("--ls-outline-top", "8px");
      panel.style.setProperty("--ls-outline-bottom", "8px");
      return;
    }
    const vw = activeDocument.documentElement.clientWidth || window.innerWidth;
    const vh = activeDocument.documentElement.clientHeight || window.innerHeight;
    const railRect = (_d = (_c = this.railEl) == null ? void 0 : _c.getBoundingClientRect) == null ? void 0 : _d.call(_c);
    const anchor = railRect && railRect.width > 0 ? railRect.right - 2 : rect.right - 14;
    let span = RAIL_LINE_BASE;
    for (const { dot } of this.railDotPositions) {
      const w = Number.parseFloat(dot.style.getPropertyValue("--rail-w")) || RAIL_LINE_BASE;
      if (w > span) span = w;
    }
    const panelW = panel.offsetWidth || Math.min(240, Math.max(0, vw - 32));
    const rightX = Math.max(panelW + 8, Math.min(vw - 8, anchor - span - 12));
    panel.style.setProperty(
      "--ls-outline-right",
      Math.max(8, Math.round(vw - rightX)) + "px"
    );
    panel.style.setProperty("--ls-outline-top", Math.max(8, Math.round(rect.top + 12)) + "px");
    panel.style.setProperty(
      "--ls-outline-bottom",
      Math.max(8, Math.round(vh - rect.bottom + 12)) + "px"
    );
  }
  /** 目录树：给每条算出父 id 与缩进层级，供折叠箭头使用 */
  outlineTree() {
    const rows = [];
    const stack = [];
    for (const t of this.tocEntries) {
      const level = t.kind === "volume" ? 0 : t.level;
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      rows.push({ t, parent: stack.length ? stack[stack.length - 1].id : "", depth: stack.length });
      stack.push({ id: t.id, level });
    }
    return rows;
  }
  /** 面板当前高亮的条目：指针/手指停在横条上时跟那条横条，否则跟当前章节 */
  outlineActiveId() {
    return this.outlineCursorId || this.tocJumpPinId || this.activeTocId;
  }
  /** 高亮并滚动到指定纲目：面板开着时随着指针/手指在横条上的滑动调用 */
  focusOutlineRow(id, force = false) {
    const panel = this.outlinePanel;
    if (!panel || !id) return;
    if (!force && this.outlineCursorId === id) return;
    this.outlineCursorId = id;
    const list = panel.querySelector(".lsr-outline-list");
    if (!list) return;
    let target = null;
    for (const row of Array.from(list.querySelectorAll(".lsr-outline-row"))) {
      const on = row.dataset.id === id;
      if (on) target = row;
      row.toggleClass("is-active", on);
    }
    if (target) this.scrollOutlineRowIntoView(list, target);
  }
  /**
   * 把高亮纲目滚进列表可视区：只在它跑出可视范围时做最小滚动，已经看得见就不动。
   * 以前每次把高亮条目滚到列表正中间，指针在相邻横条间移动时整列纲目会跟着上下挪，
   * 看起来一直在闪；改成最小滚动后，相邻条目都能看见时列表保持静止。
   */
  scrollOutlineRowIntoView(list, row) {
    var _a, _b, _c;
    const ch = list.clientHeight;
    const listRect = ch > 0 ? (_a = list.getBoundingClientRect) == null ? void 0 : _a.call(list) : null;
    const rowRect = listRect ? (_b = row.getBoundingClientRect) == null ? void 0 : _b.call(row) : null;
    if (!listRect || !rowRect || !(listRect.height > 0)) {
      (_c = row.scrollIntoView) == null ? void 0 : _c.call(row, { block: "nearest", inline: "nearest" });
      return;
    }
    const max = Math.max(0, list.scrollHeight - ch);
    const pad = 8;
    let next = list.scrollTop;
    if (rowRect.top < listRect.top + pad) {
      next = list.scrollTop - (listRect.top + pad - rowRect.top);
    } else if (rowRect.bottom > listRect.bottom - pad) {
      next = list.scrollTop + (rowRect.bottom - (listRect.bottom - pad));
    }
    next = Math.max(0, Math.min(max, Math.round(next)));
    if (Math.abs(list.scrollTop - next) > 0.5) list.scrollTop = next;
  }
  /** 这次按下是不是在操作滑轨本身（横条 / 滚动条滑块）：是的话不关大纲面板 */
  railInteractionAt(ev) {
    var _a;
    const target = ev.target;
    if (target && ((_a = this.railEl) == null ? void 0 : _a.contains(target))) return true;
    const pe = ev;
    const x = Number(pe.clientX);
    const y = Number(pe.clientY);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    return !!this.railDotAt(x, y) || this.railThumbZone(x, y);
  }
  /** 大纲浮层：搜索 + 层级纲目 + 每条下的正文预览 + 设置按钮 */
  openGlobalOutline() {
    var _a;
    if (this.outlinePanel) return;
    const doc = activeDocument;
    const panel = doc.body.createDiv({ cls: "lsr-outline lsr-outline-enter" });
    panel.setAttr("role", "dialog");
    panel.setAttr("aria-label", "\u5168\u5C40\u5927\u7EB2");
    this.outlinePanel = panel;
    this.outlineCursorId = "";
    this.clearTocJumpPin();
    this.applyOutlineFont();
    this.applyOutlineFullTitle();
    this.applyOutlineDivider();
    const head = panel.createDiv({ cls: "lsr-outline-head" });
    const input = head.createEl("input", {
      cls: "lsr-outline-search",
      attr: { type: "text", placeholder: "\u641C\u7D22\u6807\u9898", "aria-label": "\u641C\u7D22\u6807\u9898" }
    });
    attachClearButton(head, input);
    const gear = head.createEl("button", {
      cls: "lsr-outline-gear",
      attr: { type: "button", "aria-label": "\u5927\u7EB2\u8BBE\u7F6E", title: "\u5927\u7EB2\u8BBE\u7F6E" }
    });
    setPluginIcon(gear, "settings", "\u2699");
    gear.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.toggleOutlineSettings();
    });
    panel.createDiv({ cls: "lsr-outline-list" });
    input.addEventListener("input", () => {
      this.outlineQuery = input.value;
      this.renderOutlineList();
    });
    const focusY = (_a = this.railFocusY) != null ? _a : this.railPointerY >= 0 ? this.railPointerY : null;
    if (focusY !== null) this.updateRailFocus(focusY, false, this.railFocusByScroll);
    else this.updateRailFocus(null);
    if (!this.outlineCursorId) this.outlineCursorId = this.activeTocId;
    this.renderOutlineList();
    this.positionGlobalOutline(panel);
    void panel.offsetWidth;
    window.requestAnimationFrame(() => {
      if (this.outlinePanel === panel) panel.removeClass("lsr-outline-enter");
    });
    window.setTimeout(() => {
      if (this.outlinePanel !== panel) return;
      const out = (ev) => {
        const target = ev.target;
        const settings = panel.querySelector(".lsr-outline-settings");
        const gear2 = panel.querySelector(".lsr-outline-gear");
        if (settings && !settings.contains(target) && !(gear2 && gear2.contains(target))) {
          settings.remove();
        }
        if (this.railInteractionAt(ev)) return;
        if (panel.contains(target)) return;
        this.closeGlobalOutline();
      };
      const key = (ev) => {
        if (ev.key !== "Escape") return;
        ev.preventDefault();
        ev.stopPropagation();
        this.closeGlobalOutline();
      };
      this.outlineGuards = { out, key };
      doc.addEventListener("pointerdown", out, true);
      doc.addEventListener("keydown", key, true);
    }, 0);
  }
  closeGlobalOutline() {
    var _a;
    this.cancelOutlineHold();
    if (this.outlineGuards) {
      activeDocument.removeEventListener("pointerdown", this.outlineGuards.out, true);
      activeDocument.removeEventListener("keydown", this.outlineGuards.key, true);
      this.outlineGuards = null;
    }
    (_a = this.outlinePanel) == null ? void 0 : _a.remove();
    this.outlinePanel = null;
    this.outlineQuery = "";
    this.outlineCursorId = "";
    this.outlineCollapsed.clear();
  }
  /** 重画大纲列表：折叠 / 搜索都走这里，列表节点本身复用 */
  renderOutlineList() {
    var _a, _b;
    const panel = this.outlinePanel;
    const list = panel == null ? void 0 : panel.querySelector(".lsr-outline-list");
    if (!list) return;
    list.empty();
    const rows = this.outlineTree();
    const byId = new Map(rows.map((r) => [r.t.id, r]));
    const childCount = /* @__PURE__ */ new Map();
    for (const r of rows) {
      if (r.parent) childCount.set(r.parent, ((_a = childCount.get(r.parent)) != null ? _a : 0) + 1);
    }
    const isHidden = (row) => {
      var _a2, _b2;
      let parent = row.parent;
      while (parent) {
        if (this.outlineCollapsed.has(parent)) return true;
        parent = (_b2 = (_a2 = byId.get(parent)) == null ? void 0 : _a2.parent) != null ? _b2 : "";
      }
      return false;
    };
    const q = this.outlineQuery.trim().toLowerCase();
    if (!rows.length) {
      list.createDiv({ cls: "lsr-outline-empty", text: "\u8FD9\u7BC7\u6CA1\u6709\u6807\u9898\u5C42\u7EA7\u3002" });
      return;
    }
    const activeId = this.outlineActiveId();
    let shown = 0;
    let activeRow = null;
    for (const row of rows) {
      if (q ? !row.t.text.toLowerCase().includes(q) : isHidden(row)) continue;
      shown++;
      const item = list.createDiv({
        cls: "lsr-outline-row" + (row.t.id === activeId ? " is-active" : ""),
        attr: { "data-id": row.t.id }
      });
      if (row.t.id === activeId) activeRow = item;
      item.style.paddingLeft = 8 + row.depth * 14 + "px";
      const hasKids = !q && ((_b = childCount.get(row.t.id)) != null ? _b : 0) > 0;
      if (hasKids) {
        const twisty = item.createSpan({
          cls: "lsr-outline-twisty",
          text: this.outlineCollapsed.has(row.t.id) ? "\u25B8" : "\u25BE"
        });
        twisty.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (this.outlineCollapsed.has(row.t.id)) this.outlineCollapsed.delete(row.t.id);
          else this.outlineCollapsed.add(row.t.id);
          this.renderOutlineList();
        });
      } else {
        item.createSpan({ cls: "lsr-outline-twisty is-empty" });
      }
      const main = item.createDiv({ cls: "lsr-outline-main" });
      main.createDiv({ cls: "lsr-outline-title", text: row.t.text });
      main.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.outlineCursorId = row.t.id;
        this.jumpTo(row.t.id, true);
        if (!this.plugin.settings.outlineKeepOpen) this.closeGlobalOutline();
        else {
          this.renderOutlineList();
          this.focusOutlineRow(row.t.id, true);
        }
      });
    }
    if (!shown) {
      list.createDiv({ cls: "lsr-outline-empty", text: "\u6CA1\u6709\u5339\u914D\u7684\u6807\u9898\u3002" });
    }
    if (activeRow) this.scrollOutlineRowIntoView(list, activeRow);
  }
  /** 齿轮按钮：展开 / 收起设置浮层（字号增减 + 点标题后是否保持打开） */
  toggleOutlineSettings() {
    var _a;
    const panel = this.outlinePanel;
    if (!panel) return;
    const exist = panel.querySelector(".lsr-outline-settings");
    if (exist) {
      exist.remove();
      return;
    }
    const box = createDiv({ cls: "lsr-pop lsr-outline-settings" });
    panel.appendChild(box);
    const fontRow = box.createDiv({ cls: "lsr-pop-row" });
    fontRow.createSpan({ cls: "lsr-pop-label", text: "\u5B57\u53F7" });
    const minus = fontRow.createEl("button", {
      cls: "lsr-pop-btn",
      text: "\u2212",
      attr: { "aria-label": "\u51CF\u5C0F\u5B57\u53F7" }
    });
    const value = fontRow.createSpan({
      cls: "lsr-pop-val",
      text: `${(_a = this.plugin.settings.outlineFontSize) != null ? _a : 12} px`
    });
    const plus = fontRow.createEl("button", {
      cls: "lsr-pop-btn",
      text: "+",
      attr: { "aria-label": "\u589E\u5927\u5B57\u53F7" }
    });
    const reset = fontRow.createEl("button", {
      cls: "lsr-pop-btn lsr-pop-reset",
      text: "\u21BA",
      attr: { "aria-label": "\u6062\u590D\u9ED8\u8BA4\u5B57\u53F7", title: "\u6062\u590D\u9ED8\u8BA4\u5B57\u53F7\uFF0812 px\uFF09" }
    });
    const syncFont = () => {
      var _a2;
      value.setText(`${(_a2 = this.plugin.settings.outlineFontSize) != null ? _a2 : 12} px`);
      this.applyOutlineFont();
    };
    minus.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.plugin.bumpOutlineFontSize(-1);
      syncFont();
    });
    plus.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.plugin.bumpOutlineFontSize(1);
      syncFont();
    });
    reset.addEventListener("click", (ev) => {
      var _a2;
      ev.preventDefault();
      ev.stopPropagation();
      this.plugin.bumpOutlineFontSize(
        DEFAULT_SETTINGS.outlineFontSize - ((_a2 = this.plugin.settings.outlineFontSize) != null ? _a2 : 12)
      );
      syncFont();
    });
    box.createDiv({ cls: "lsr-pop-sep" });
    const toggleRow = (label, get, key, toggle) => {
      const row = box.createDiv({ cls: "lsr-pop-row" });
      row.createSpan({ cls: "lsr-pop-label", text: label });
      const b = row.createEl("button", {
        cls: "lsr-pop-toggle" + (get() ? " is-on" : ""),
        text: get() ? "\u5F00" : "\u5173"
      });
      b.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        toggle();
        if (key === "outlineFullTitle") this.applyOutlineFullTitle();
        if (key === "outlineDivider") this.applyOutlineDivider();
        const now = get();
        b.setText(now ? "\u5F00" : "\u5173");
        b.toggleClass("is-on", now);
      });
      return b;
    };
    toggleRow(
      "\u663E\u793A\u5B8C\u6574\u6807\u9898",
      () => this.plugin.settings.outlineFullTitle !== false,
      "outlineFullTitle",
      () => this.plugin.toggleOutlineFullTitle()
    );
    toggleRow(
      "\u4FDD\u6301\u7EB2\u76EE\u6253\u5F00",
      () => !!this.plugin.settings.outlineKeepOpen,
      "outlineKeepOpen",
      () => this.plugin.toggleOutlineKeepOpen()
    );
    toggleRow(
      "\u663E\u793A\u5206\u5272\u7EBF",
      () => this.plugin.settings.outlineDivider !== false,
      "outlineDivider",
      () => this.plugin.toggleOutlineDivider()
    );
  }
  // ---------------------------------------------------------------- 阅读历史
  /** 命令面板入口：没有锚点按钮时贴在右上角 */
  showHistory() {
    this.openHistoryPanel();
  }
  openHistoryPanel(anchor) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const exist = this.contentEl.querySelector(".lsr-hist");
    if (exist) {
      exist.remove();
      return;
    }
    const pop = this.contentEl.createDiv({ cls: "lsr-pop lsr-hist" });
    const base = this.contentEl.getBoundingClientRect();
    if (anchor == null ? void 0 : anchor.isConnected) {
      const rect = anchor.getBoundingClientRect();
      pop.style.top = Math.max(6, rect.bottom - base.top + 6) + "px";
      pop.style.right = Math.min(Math.max(8, base.right - rect.right), Math.max(8, base.width - 308)) + "px";
    } else {
      pop.addClass("lsr-pop-pin");
    }
    const head = pop.createDiv({ cls: "lsr-hist-head" });
    head.createSpan({ text: "\u9605\u8BFB\u5386\u53F2" });
    head.createSpan({
      cls: "lsr-hist-n",
      text: String(Array.isArray(this.plugin.history) ? this.plugin.history.length : 0)
    });
    const list = pop.createDiv({ cls: "lsr-hist-list" });
    const history = Array.isArray(this.plugin.history) ? this.plugin.history : [];
    if (!history.length) {
      list.createDiv({ cls: "lsr-hist-empty", text: "\u8FD8\u6CA1\u6709\u9605\u8BFB\u8BB0\u5F55" });
    }
    const currentPath = (_b = (_a = this.currentBook) == null ? void 0 : _a.path) != null ? _b : "";
    for (const rec of history.slice(0, 30)) {
      const book = (_d = (_c = this.plugin.library) == null ? void 0 : _c.byPath) == null ? void 0 : _d.get(rec.path);
      const title = (_g = (_f = book == null ? void 0 : book.title) != null ? _f : (_e = rec.path.split("/").pop()) == null ? void 0 : _e.replace(/\.md$/, "")) != null ? _g : rec.path;
      const pct = rec.maxScroll > 0 ? Math.round(Math.min(100, Math.max(0, rec.scroll / rec.maxScroll * 100))) : 0;
      const date = rec.at ? new Date(rec.at).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
      }) : "\u8F83\u65E9";
      const isCurrent = !!currentPath && rec.path === currentPath;
      const item = list.createDiv({
        cls: "lsr-hist-item" + (book ? "" : " is-missing") + (isCurrent ? " is-current" : ""),
        attr: { title: rec.path }
      });
      if (isCurrent) item.setAttr("aria-current", "true");
      const text = item.createDiv({ cls: "lsr-hist-main" });
      text.createDiv({ cls: "lsr-hist-title", text: title });
      text.createDiv({
        cls: "lsr-hist-meta",
        text: `${(_h = book == null ? void 0 : book.cat) != null ? _h : ""} \xB7 \u8BFB\u5230 ${pct}% \xB7 ${date}`
      });
      const moreBtn = item.createEl("button", {
        cls: "lsr-hist-more clickable-icon",
        attr: { "aria-label": `\u66F4\u591A\u64CD\u4F5C\uFF1A${title}`, title: "\u66F4\u591A\u64CD\u4F5C" }
      });
      setPluginIcon(moreBtn, "more-horizontal", "\u22EF");
      for (const evt of ["pointerdown", "pointerup", "click", "contextmenu"]) {
        moreBtn.addEventListener(evt, (e) => e.stopPropagation());
      }
      const refreshAfterForget = () => {
        const n = pop.querySelector(".lsr-hist-n");
        if (n) n.setText(String(this.plugin.history.length));
        if (!this.plugin.history.length) {
          list.empty();
          list.createDiv({ cls: "lsr-hist-empty", text: "\u8FD8\u6CA1\u6709\u9605\u8BFB\u8BB0\u5F55" });
        } else {
          item.remove();
        }
      };
      const openMore = () => this.openHistoryMenu(moreBtn, rec.path, book, title, refreshAfterForget);
      moreBtn.addEventListener("click", (e) => {
        e.preventDefault();
        openMore();
      });
      if (!book) continue;
      item.setAttribute("title", "\u5355\u51FB\u5207\u6362\u5230\u5F53\u524D\u6807\u7B7E\u9875 \xB7 \u957F\u6309\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00 \xB7 \u53F3\u952E\u66F4\u591A\u64CD\u4F5C");
      let timer = 0;
      let fired = false;
      let startX = 0;
      let startY = 0;
      const clearTimer = () => {
        if (timer) window.clearTimeout(timer);
        timer = 0;
      };
      const openAnother = () => {
        var _a2, _b2;
        fired = true;
        pop.remove();
        void ((_b2 = (_a2 = this.plugin).openInNewTab) == null ? void 0 : _b2.call(_a2, book, { fromHistory: true }));
      };
      item.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        fired = false;
        startX = e.clientX;
        startY = e.clientY;
        clearTimer();
        timer = window.setTimeout(() => {
          timer = 0;
          openAnother();
        }, 450);
      });
      item.addEventListener("pointermove", (e) => {
        if (timer && Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 10) clearTimer();
      });
      item.addEventListener("pointerup", clearTimer);
      item.addEventListener("pointercancel", clearTimer);
      item.addEventListener("pointerleave", clearTimer);
      item.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        clearTimer();
        fired = true;
        openMore();
      });
      item.addEventListener("click", () => {
        var _a2, _b2;
        if (fired) {
          fired = false;
          return;
        }
        pop.remove();
        void ((_b2 = (_a2 = this.plugin).activateReader) == null ? void 0 : _b2.call(_a2, book, { fromHistory: true }));
      });
    }
    const foot = pop.createDiv({ cls: "lsr-hist-foot" });
    const clear = foot.createEl("button", { cls: "lsr-hist-clear", text: "\u6E05\u7A7A\u5386\u53F2" });
    clear.addEventListener("click", () => {
      var _a2, _b2;
      (_b2 = (_a2 = this.plugin).clearHistory) == null ? void 0 : _b2.call(_a2);
      pop.remove();
    });
    const close = (ev) => {
      var _a2, _b2;
      if ((_b2 = (_a2 = ev.target) == null ? void 0 : _a2.closest) == null ? void 0 : _b2.call(_a2, ".ls-pop")) return;
      if (!pop.contains(ev.target)) {
        pop.remove();
        activeDocument.removeEventListener("mousedown", close);
      }
    };
    window.setTimeout(() => activeDocument.addEventListener("mousedown", close), 0);
  }
  /** 历史条目的「更多」：与书库书行同一套操作，多一项「从历史中移除」 */
  openHistoryMenu(anchor, path, book, title, forget) {
    var _a;
    const inShelf = ((_a = this.plugin.settings.readingNow) != null ? _a : []).includes(path);
    const items = [];
    if (book) {
      items.push({
        icon: inShelf ? "book-minus" : "book-plus",
        label: inShelf ? "\u79FB\u51FA\u300C\u6B63\u5728\u9605\u8BFB\u300D" : "\u52A0\u5165\u300C\u6B63\u5728\u9605\u8BFB\u300D",
        onClick: () => void this.plugin.toggleReadingNow(path)
      });
      items.push({
        icon: "share",
        label: "\u5206\u4EAB md \u6587\u6863",
        onClick: () => void this.plugin.shareBooks([book], title)
      });
      items.push({
        icon: "external-link",
        label: "\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00",
        onClick: () => void this.plugin.openInNewTab(book, { fromHistory: true })
      });
    }
    items.push({
      icon: "history",
      label: "\u4ECE\u5386\u53F2\u4E2D\u79FB\u9664",
      onClick: () => {
        var _a2, _b;
        (_b = (_a2 = this.plugin).forgetHistory) == null ? void 0 : _b.call(_a2, path);
        forget();
      }
    });
    if (book) {
      items.push({
        icon: "eye-off",
        label: "\u5FFD\u7565\u8FD9\u672C\u4E66",
        danger: true,
        sep: true,
        onClick: () => void this.plugin.addIgnoreBook(path)
      });
    }
    showPopup(anchor, items, title, (book == null ? void 0 : book.cat) || path);
  }
  // ---------------------------------------------------------------- 本文检索
  clearMarks() {
    var _a;
    if (!this.bodyEl) return;
    for (const m of this.marks) {
      const parent = m.parentNode;
      if (!parent) continue;
      parent.replaceChild(activeDocument.createTextNode((_a = m.textContent) != null ? _a : ""), m);
      parent.normalize();
    }
    this.marks = [];
    this.markIndex = -1;
    this.updateCounter();
  }
  /**
   * 从检索结果跳进来：有行号就先滚到那一段，再把全文所有命中标出来。
   * 高亮是结果而不是到达手段——不能再像以前那样「先全文标完、再挑一处滚过去」。
   */
  locateQuery(query, context, line) {
    if (!query || !this.bodyEl) return;
    this.inQuery = query;
    this.doSearch(query, context, line);
  }
  /** 清洗后正文的第 n 行落在哪个渲染块上（轻量渲染的块带 data-lsr-line） */
  elementAtLine(line) {
    var _a;
    if (line < 0 || !this.bodyEl) return null;
    let best = null;
    let bestLine = -1;
    for (const el of Array.from(this.bodyEl.querySelectorAll("[data-lsr-line]"))) {
      const ln = Number((_a = el.dataset.lsrLine) != null ? _a : -1);
      if (ln <= line && ln > bestLine) {
        best = el;
        bestLine = ln;
      }
    }
    return best;
  }
  /** 直接把某一段顶到视口上方四分之一处，不等高亮结果 */
  scrollToLine(el) {
    const reader = this.readerEl;
    if (!reader) return;
    const y = el.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop - reader.clientHeight / 4;
    reader.addClass("lsr-instant");
    reader.scrollTo({ top: Math.max(0, y), behavior: "auto" });
    reader.removeClass("lsr-instant");
    this.updateStatus();
  }
  /** 在正文里查找并高亮；空格分隔的多个关键词全部标出。targetLine 是检索命中的行号 */
  doSearch(rawQuery, context, targetLine = -1) {
    var _a, _b, _c;
    const terms = parseTerms(rawQuery);
    this.inQuery = rawQuery;
    this.clearMarks();
    if (!terms.length || !this.bodyEl) {
      this.updateCounter();
      return;
    }
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(terms.map(esc).join("|"), "gi");
    const limit = this.largeDoc ? MAX_MARKS_LARGE : MAX_MARKS;
    const walker = activeDocument.createTreeWalker(this.bodyEl, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest("mark.lsr-mark")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    let n = walker.nextNode();
    while (n) {
      nodes.push(n);
      n = walker.nextNode();
    }
    for (const node of nodes) {
      if (this.marks.length >= limit) break;
      const text = (_a = node.nodeValue) != null ? _a : "";
      if (!text) continue;
      re.lastIndex = 0;
      const frag = createFragment();
      let last = 0;
      let m;
      while ((m = re.exec(text)) && this.marks.length < limit) {
        const len = m[0].length;
        if (!len) {
          re.lastIndex++;
          continue;
        }
        const idx = m.index;
        if (idx > last) frag.appendChild(activeDocument.createTextNode(text.slice(last, idx)));
        const mark2 = createEl("mark", { cls: "lsr-mark", text: m[0] });
        frag.appendChild(mark2);
        this.marks.push(mark2);
        last = idx + len;
      }
      if (!frag.childNodes.length) continue;
      if (last < text.length) frag.appendChild(activeDocument.createTextNode(text.slice(last)));
      (_b = node.parentNode) == null ? void 0 : _b.replaceChild(frag, node);
    }
    if (!this.marks.length) {
      this.updateCounter();
      return;
    }
    let start = 0;
    const target = targetLine >= 0 ? this.elementAtLine(targetLine) : null;
    if (target) {
      this.scrollToLine(target);
      const idx = this.marks.findIndex((m) => target.contains(m));
      if (idx >= 0) start = idx;
    } else {
      const ctx = context.trim();
      if (ctx) {
        const probe = ctx.slice(-12);
        const hit = this.marks.findIndex((m) => {
          var _a2;
          const p = m.closest("p, li, blockquote, td");
          return !!p && ((_a2 = p.textContent) != null ? _a2 : "").includes(probe);
        });
        if (hit >= 0) start = hit;
      }
    }
    this.markIndex = start;
    this.updateCounter();
    if (target) {
      for (const el of this.marks) el.removeClass("is-current");
      (_c = this.marks[start]) == null ? void 0 : _c.addClass("is-current");
    } else {
      this.scrollToMark(start, true);
    }
  }
  stepMark(delta) {
    if (!this.marks.length) return;
    const next = (this.markIndex + delta + this.marks.length) % this.marks.length;
    this.markIndex = next;
    this.updateCounter();
    this.scrollToMark(next, false);
  }
  scrollToMark(index, first) {
    const m = this.marks[index];
    if (!m || !this.readerEl) return;
    const reader = this.readerEl;
    const y = m.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop - reader.clientHeight / 3;
    reader.scrollTo({ top: Math.max(0, y), behavior: first ? "auto" : "smooth" });
    this.updateStatus();
    for (const el of this.marks) el.removeClass("is-current");
    m.addClass("is-current");
  }
  updateCounter() {
    if (!this.finderCounter) return;
    if (!this.marks.length) this.finderCounter.setText(this.inQuery.trim() ? "0" : "");
    else this.finderCounter.setText(`${this.markIndex + 1}/${this.marks.length}`);
  }
  // ------------------------------------------------------------ 划词工具条
  /**
   * 全平台统一：只读浏览器原生选区，绝不改写它。
   * 之前在 selectionchange 里 removeAllRanges() 去抢系统菜单，结果安卓只能选一个字、
   * iOS 拖选时工具条上下闪；系统选区交给系统，选区本身才稳。
   */
  scheduleSelectionBar() {
    window.clearTimeout(this.selTimer);
    this.selTimer = window.setTimeout(() => {
      this.selTimer = 0;
      this.syncSelectionBar();
    }, SEL_BAR_SETTLE_MS);
  }
  /** 从浏览器现读选区：只认落在正文里、非空、且不是工具条自己的选区 */
  liveSelection() {
    var _a, _b, _c;
    const body = this.bodyEl;
    if (!body) return null;
    const sel = (_a = activeDocument.getSelection) == null ? void 0 : _a.call(activeDocument);
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const node = range.commonAncestorContainer;
    if (!body.contains(node)) return null;
    if ((_b = this.selBarEl) == null ? void 0 : _b.contains(node)) return null;
    if ((_c = this.fmtBarEl) == null ? void 0 : _c.contains(node)) return null;
    const text = sel.toString().trim();
    return text ? { range, text } : null;
  }
  /** 工具条动作取文字：优先现读，原生选区刚被系统清掉时用停稳时的快照兜底 */
  currentSelection() {
    const live = this.liveSelection();
    if (live) return live;
    const snap = this.selSnapshot;
    const body = this.bodyEl;
    if (!snap || !body) return null;
    try {
      return body.contains(snap.range.commonAncestorContainer) ? snap : null;
    } catch (e) {
      return null;
    }
  }
  syncSelectionBar() {
    const live = this.liveSelection();
    if (!live) {
      this.hideSelBar();
      return;
    }
    if (!this.selBarEl || this.selBarEl.classList.contains("lsr-hidden")) {
      this.showSelBar(live.range);
    }
    this.selSnapshot = { range: live.range, text: live.text };
  }
  /** 工具条只建一次，挂在 body 上：正文容器是滚动区，放里面会被裁掉 */
  ensureSelBar() {
    const old = this.selBarEl;
    if (old == null ? void 0 : old.isConnected) return old;
    const bar = activeDocument.createElement("div");
    bar.className = "lsr-sel-bar lsr-hidden";
    const add = (kind, icon, label, fallback) => {
      const btn = activeDocument.createElement("button");
      btn.className = "lsr-sel-btn";
      btn.setAttribute("type", "button");
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label);
      const ico = btn.createSpan({ cls: "lsr-sel-icon" });
      setPluginIcon(ico, icon, fallback);
      btn.createSpan({ cls: "lsr-sel-label", text: label });
      for (const evt of ["pointerdown", "mousedown"]) {
        btn.addEventListener(evt, (e) => e.preventDefault());
      }
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        void this.runSelectionAction(kind);
      });
      bar.appendChild(btn);
    };
    add("copy", "copy", "\u590D\u5236", "\u29C9");
    add("highlight", "highlighter", "\u9AD8\u4EAE", "\u25AE");
    add("strike", "strikethrough", "\u5220\u9664\u7EBF", "S");
    add("underline", "underline", "\u4E0B\u5212\u7EBF", "U");
    add("bold", "bold", "\u52A0\u7C97", "B");
    activeDocument.body.appendChild(bar);
    this.selBarEl = bar;
    return bar;
  }
  /**
   * 只有 iOS 的系统选区菜单禁不掉，工具条钉在屏幕底部和它错开；
   * 安卓没有这个菜单（用户实测），和桌面一样贴着选区更好点。
   * 这里只决定工具条位置，选区本身全平台交给系统处理。
   */
  isBottomBar() {
    return this.isTouchLayout() && !import_obsidian6.Platform.isAndroidApp;
  }
  /** 触屏设备：只决定工具条放在哪里，不参与选区处理（选区全平台交给系统） */
  isTouchLayout() {
    var _a, _b, _c;
    try {
      if ((_b = (_a = window.matchMedia) == null ? void 0 : _a.call(window, "(hover: none) and (pointer: coarse)")) == null ? void 0 : _b.matches) return true;
    } catch (e) {
    }
    const nav = typeof navigator !== "undefined" ? navigator : null;
    const touchWindow = window;
    return !!nav && ((_c = nav.maxTouchPoints) != null ? _c : 0) > 0 && typeof touchWindow.ontouchstart === "function";
  }
  showSelBar(range) {
    var _a, _b, _c;
    const bar = this.ensureSelBar();
    bar.removeClass("lsr-hidden");
    const vw = window.innerWidth || 800;
    const w = bar.offsetWidth || 220;
    if (this.isBottomBar()) {
      bar.style.removeProperty("top");
      bar.style.removeProperty("bottom");
      bar.addClass("lsr-sel-bar-fixed");
      bar.style.left = `${Math.round(Math.max(8, (vw - w) / 2))}px`;
      return;
    }
    bar.removeClass("lsr-sel-bar-fixed");
    let rects = [];
    try {
      rects = Array.from((_b = (_a = range.getClientRects) == null ? void 0 : _a.call(range)) != null ? _b : []);
    } catch (e) {
      rects = [];
    }
    const hits = rects.filter((r) => r && (r.width > 0 || r.height > 0));
    if (!hits.length) {
      try {
        const fallback = (_c = range.getBoundingClientRect) == null ? void 0 : _c.call(range);
        if (fallback) hits.push(fallback);
      } catch (e) {
      }
    }
    if (!hits.length) return;
    const rect = hits[hits.length - 1];
    const h = bar.offsetHeight || 34;
    const vh = window.innerHeight || 600;
    const left = rect.left + rect.width / 2 - w / 2;
    let top = rect.top - h - SEL_BAR_GAP;
    if (top < 8) top = rect.bottom + SEL_BAR_GAP;
    bar.style.left = `${Math.round(Math.max(8, Math.min(left, Math.max(8, vw - w - 8))))}px`;
    bar.style.top = `${Math.round(Math.max(8, Math.min(top, Math.max(8, vh - h - 8))))}px`;
  }
  hideSelBar(detach = false) {
    this.selSnapshot = null;
    const bar = this.selBarEl;
    if (!bar) return;
    bar.addClass("lsr-hidden");
    if (detach) {
      bar.remove();
      this.selBarEl = null;
    }
  }
  /** 点在加粗 / 高亮 / 删除线 / 下划线的文字上：弹一条「取消…」，不用先选中 */
  onBodyClick(evt) {
    var _a;
    const body = this.bodyEl;
    const target = evt.target;
    if (!body || !target || !body.contains(target)) return;
    const anchor = target.closest("a");
    if (anchor && body.contains(anchor)) {
      this.handleBodyLinkClick(anchor, evt);
      return;
    }
    const sel = (_a = activeDocument.getSelection) == null ? void 0 : _a.call(activeDocument);
    if (sel && !sel.isCollapsed) return;
    if (target.closest("a, button, .ls-hit, .lsr-mark, .lsr-footnote, .internal-link")) return;
    const hit = this.findFormatted(target);
    if (!hit) {
      this.hideFmtBar();
      return;
    }
    this.hideSelBar();
    this.showFmtBar(hit, evt);
  }
  /**
   * 阅读区正文是自定义视图，MarkdownRenderer 只负责把链接标签画出来：
   * 内部双链要自己调 workspace.openLinkText，外链交给系统浏览器，
   * 页内锚点（脚注等）则让阅读区滚过去，不能把整个 Obsidian 窗口带走。
   */
  handleBodyLinkClick(anchor, evt) {
    var _a, _b;
    const href = (anchor.getAttribute("data-href") || anchor.getAttribute("href") || "").trim();
    if (!href) return;
    const sourcePath = (_b = (_a = this.currentBook) == null ? void 0 : _a.path) != null ? _b : "";
    if (href.startsWith("#")) {
      evt.preventDefault();
      evt.stopPropagation();
      this.scrollToBodyAnchor(href.slice(1));
      return;
    }
    if (anchor.classList.contains("internal-link") || anchor.hasAttribute("data-href")) {
      evt.preventDefault();
      evt.stopPropagation();
      const newLeaf = evt.ctrlKey || evt.metaKey;
      void this.app.workspace.openLinkText(href, sourcePath, newLeaf);
      return;
    }
    if (anchor.classList.contains("external-link") || EXTERNAL_LINK_RE.test(href)) {
      evt.preventDefault();
      evt.stopPropagation();
      window.open(href, "_blank", "noopener");
    }
  }
  /** 把正文里的页内锚点（如脚注 #fn1）滚到阅读区顶部附近 */
  scrollToBodyAnchor(raw) {
    const reader = this.readerEl;
    if (!reader) return;
    let id = raw;
    try {
      id = decodeURIComponent(raw);
    } catch (e) {
    }
    const target = activeDocument.getElementById(id);
    if (!target || !reader.contains(target)) return;
    const y = target.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop - 12;
    reader.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
  }
  /** 鼠标停在双链上时触发 Obsidian 核心的页面预览（悬停浮窗） */
  onBodyLinkHover(evt) {
    var _a, _b, _c;
    const target = evt.target;
    if (!target) return;
    const body = this.bodyEl;
    if (!body || !body.contains(target)) return;
    const anchor = target.closest("a.internal-link");
    if (!anchor || !body.contains(anchor)) return;
    const href = (anchor.getAttribute("data-href") || anchor.getAttribute("href") || "").trim();
    if (!href || href.startsWith("#")) return;
    const related = evt.relatedTarget;
    if (related && anchor.contains(related)) return;
    const workspace = (_a = this.app) == null ? void 0 : _a.workspace;
    if (typeof (workspace == null ? void 0 : workspace.trigger) !== "function") return;
    workspace.trigger("hover-link", {
      event: evt,
      source: "preview",
      hoverParent: this,
      targetEl: anchor,
      linktext: href,
      sourcePath: (_c = (_b = this.currentBook) == null ? void 0 : _b.path) != null ? _c : ""
    });
  }
  /**
   * 把阅读区里的嵌入图片 / 音频 / 视频补成真正可见、可播放的元素。
   *
   * 两条来源：
   *  1. 轻量渲染（大文档）输出的 `.lsr-embed` 占位块，只有目标路径；
   *  2. MarkdownRenderer 画出的 `.internal-embed` 空壳（自定义视图没有阅读视图的
   *     内嵌加载器，图片、音频、视频都可能只是一个空 div / 未解析的相对地址）。
   * 顺手把正文里相对路径的 <img> 也解析成 vault 资源地址。
   */
  enhanceBodyEmbeds(body) {
    var _a, _b, _c;
    const sourcePath = (_b = (_a = this.currentBook) == null ? void 0 : _a.path) != null ? _b : "";
    const resourceOf = (file) => {
      var _a2, _b2;
      if (!file) return "";
      if (typeof ((_a2 = this.app.vault) == null ? void 0 : _a2.getResourcePath) === "function") {
        try {
          const src = this.app.vault.getResourcePath(file);
          if (src) return src;
        } catch (e) {
        }
      }
      const adapter = (_b2 = this.app.vault) == null ? void 0 : _b2.adapter;
      if (file.path && typeof (adapter == null ? void 0 : adapter.getResourcePath) === "function") {
        try {
          return adapter.getResourcePath(file.path) || "";
        } catch (e) {
        }
      }
      return "";
    };
    const resolveMediaSrc = (raw) => {
      var _a2, _b2, _c2, _d, _e;
      const target = raw.split("|")[0].split("#")[0].trim();
      if (!target) return "";
      if (MEDIA_SCHEME_RE.test(target)) return target;
      let decoded = target;
      try {
        decoded = decodeURIComponent(target);
      } catch (e) {
      }
      const tries = decoded !== target ? [target, decoded] : [target];
      for (const t of tries) {
        const file = (_b2 = (_a2 = this.app.metadataCache) == null ? void 0 : _a2.getFirstLinkpathDest) == null ? void 0 : _b2.call(_a2, t, sourcePath);
        const src = resourceOf(file);
        if (src) return src;
      }
      const dir = sourcePath.includes("/") ? sourcePath.slice(0, sourcePath.lastIndexOf("/")) : "";
      const baseParts = dir ? dir.split("/") : [];
      const adapter = (_c2 = this.app.vault) == null ? void 0 : _c2.adapter;
      for (const t of tries) {
        const parts = t.startsWith("/") ? [] : baseParts.slice();
        for (const seg of t.split("/")) {
          if (!seg || seg === ".") continue;
          if (seg === "..") parts.pop();
          else parts.push(seg);
        }
        const rel = parts.join("/");
        if (!rel) continue;
        const abs = (_e = (_d = this.app.vault) == null ? void 0 : _d.getAbstractFileByPath) == null ? void 0 : _e.call(_d, rel);
        const src = resourceOf(abs);
        if (src) return src;
        if (typeof (adapter == null ? void 0 : adapter.getResourcePath) === "function") {
          try {
            const got = adapter.getResourcePath(rel);
            if (got) return got;
          } catch (e) {
          }
        }
      }
      return "";
    };
    const mediaKind = (raw) => {
      const target = raw.split("|")[0].split("#")[0].split("?")[0].trim();
      const dot = target.lastIndexOf(".");
      if (dot < 0) return "";
      const ext = target.slice(dot + 1).toLowerCase();
      if (IMAGE_EMBED_EXTS.has(ext)) return "image";
      if (AUDIO_EMBED_EXTS.has(ext)) return "audio";
      if (VIDEO_EMBED_EXTS.has(ext)) return "video";
      return "";
    };
    const ensureControls = (media) => {
      if (!media.hasAttribute("controls")) media.setAttribute("controls", "");
      if (!media.hasAttribute("preload")) media.setAttribute("preload", "metadata");
      if (media.tagName === "VIDEO" && !media.hasAttribute("playsinline")) {
        media.setAttribute("playsinline", "");
      }
      media.classList.add("lsr-media");
    };
    const embeds = Array.from(
      body.querySelectorAll(".lsr-embed, .internal-embed, .media-embed, .file-embed")
    );
    for (const el of embeds) {
      const raw = (el.getAttribute("data-lsr-embed") || el.getAttribute("src") || el.getAttribute("data-src") || "").trim();
      const alias = (el.getAttribute("data-lsr-embed-alias") || "").trim();
      const kind = mediaKind(raw);
      if (!kind) continue;
      if (kind === "image") {
        let img = el.querySelector("img");
        if (!img) {
          const src2 = resolveMediaSrc(raw);
          if (!src2) continue;
          img = el.ownerDocument.createElement("img");
          img.setAttribute("src", src2);
          const base = (_c = raw.split("|")[0].split("#")[0].split("/").pop()) != null ? _c : "";
          const alt = alias && !/^(?:\d+|\d+x\d+)$/.test(alias) ? alias : base;
          img.setAttribute("alt", alt);
          if (/^\d+$/.test(alias)) img.style.setProperty("width", `${alias}px`);
          el.appendChild(img);
        } else {
          const current = img.getAttribute("src") || "";
          if (!current || !MEDIA_SCHEME_RE.test(current)) {
            const src2 = resolveMediaSrc(current || raw);
            if (src2) img.setAttribute("src", src2);
          }
          if (alias && !img.getAttribute("alt")) {
            img.setAttribute("alt", /^(?:\d+|\d+x\d+)$/.test(alias) ? baseName(raw) : alias);
          }
        }
        el.classList.add("lsr-image-embed");
        continue;
      }
      const existing = el.querySelector("audio, video");
      if (existing) {
        ensureControls(existing);
        const current = existing.getAttribute("src") || "";
        if (!current || !MEDIA_SCHEME_RE.test(current)) {
          const src2 = resolveMediaSrc(current || raw);
          if (src2) existing.setAttribute("src", src2);
        }
        el.classList.add("lsr-media-embed");
        continue;
      }
      const src = resolveMediaSrc(raw);
      if (!src) continue;
      const media = el.ownerDocument.createElement(kind);
      ensureControls(media);
      media.setAttribute("src", src);
      while (el.firstChild) el.removeChild(el.firstChild);
      el.appendChild(media);
      el.classList.add("lsr-media-embed");
    }
    const medias = Array.from(body.querySelectorAll("audio, video"));
    for (const media of medias) {
      if (media.classList.contains("lsr-media")) continue;
      ensureControls(media);
      const raw = media.getAttribute("src") || "";
      if (raw && !MEDIA_SCHEME_RE.test(raw)) {
        const src = resolveMediaSrc(raw);
        if (src) media.setAttribute("src", src);
      }
    }
    const images = Array.from(body.querySelectorAll("img"));
    for (const img of images) {
      const raw = (img.getAttribute("src") || "").trim();
      if (raw && !MEDIA_SCHEME_RE.test(raw)) {
        const src = resolveMediaSrc(raw);
        if (src) img.setAttribute("src", src);
      }
    }
    function baseName(raw) {
      var _a2;
      return (_a2 = raw.split("|")[0].split("#")[0].split("/").pop()) != null ? _a2 : "";
    }
  }
  /**
   * 从点击处往上找这一截文字已有的全部格式。
   * 只认可见文字完全相同的祖先：`<strong>前文 <mark>甲</mark></strong>` 里点「甲」，
   * 不能把它当成整段 strong 都带高亮。
   */
  findFormatted(target) {
    var _a;
    const body = this.bodyEl;
    let el = target;
    let inner = null;
    const kinds = /* @__PURE__ */ new Set();
    while (el && el !== body) {
      const kind = _ReaderView.FORMAT_TAGS[el.tagName];
      if (kind) {
        const text = ((_a = el.textContent) != null ? _a : "").replace(/\s+/g, " ").trim();
        if (text) {
          if (!inner) inner = { text, el };
          if (text === inner.text) kinds.add(kind);
        }
      }
      el = el.parentElement;
    }
    return inner ? { ...inner, kinds } : null;
  }
  showFmtBar(hit, evt) {
    this.fmtHit = { text: hit.text, anchor: this.elementAnchor(hit.el, hit.text), kinds: hit.kinds };
    let bar = this.fmtBarEl;
    if (!bar || !bar.isConnected) {
      bar = activeDocument.createElement("div");
      bar.className = "lsr-sel-bar lsr-fmt-bar lsr-hidden";
      activeDocument.body.appendChild(bar);
      this.fmtBarEl = bar;
    }
    bar.empty();
    const addButton = (label, icon, fallback, onClick) => {
      const btn = activeDocument.createElement("button");
      btn.className = "lsr-sel-btn";
      btn.setAttribute("type", "button");
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label);
      const ico = btn.createSpan({ cls: "lsr-sel-icon" });
      setPluginIcon(ico, icon, fallback);
      btn.createSpan({ cls: "lsr-sel-label", text: label });
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      });
      bar.appendChild(btn);
    };
    const text = hit.text;
    addButton("\u590D\u5236", "copy", "\u29C9", () => {
      this.hideFmtBar();
      void copyPlainText(text).then((ok) => {
        new import_obsidian6.Notice(ok ? "\u5DF2\u590D\u5236\u8FD9\u6BB5\u6587\u5B57" : "\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u7528\u7CFB\u7EDF\u83DC\u5355\u590D\u5236");
      });
    });
    for (const item of _ReaderView.FORMAT_BUTTONS) {
      const on = hit.kinds.has(item.kind);
      const label = on ? `\u53D6\u6D88${FORMAT_LABEL[item.kind]}` : FORMAT_LABEL[item.kind];
      addButton(label, item.icon, item.fallback, () => void this.runFmtAction(item.kind));
    }
    bar.removeClass("lsr-hidden");
    const w = bar.offsetWidth || 120;
    const h = bar.offsetHeight || 34;
    const vw = window.innerWidth || 800;
    const vh = window.innerHeight || 600;
    let left = evt.clientX - w / 2;
    left = Math.max(8, Math.min(left, Math.max(8, vw - w - 8)));
    let top = evt.clientY - h - 10;
    if (top < 8) top = evt.clientY + 14;
    top = Math.max(8, Math.min(top, Math.max(8, vh - h - 8)));
    bar.style.left = `${Math.round(left)}px`;
    bar.style.top = `${Math.round(top)}px`;
  }
  /** 元素在正文里的相对高度：同一段文字出现多次时用来取最近的一处 */
  elementRatio(el) {
    const body = this.bodyEl;
    if (!body) return 0;
    const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top;
    const total = body.scrollHeight || 1;
    return Math.min(1, Math.max(0, top / total));
  }
  hideFmtBar(detach = false) {
    this.fmtHit = null;
    const bar = this.fmtBarEl;
    if (!bar) return;
    bar.addClass("lsr-hidden");
    if (detach) {
      bar.remove();
      this.fmtBarEl = null;
    }
  }
  /** 格式小条上的四种动作：已带这种格式就是取消，没带就是加上 */
  async runFmtAction(kind) {
    const hit = this.fmtHit;
    this.hideFmtBar();
    if (!hit) return;
    await this.applyFormat(kind, hit.text, hit.anchor);
  }
  /** 工具条动作：复制走剪贴板，其余几种改写原文 */
  async runSelectionAction(kind) {
    const hit = this.currentSelection();
    if (!hit) {
      new import_obsidian6.Notice("\u5148\u9009\u4E2D\u8981\u5904\u7406\u7684\u6587\u5B57");
      return;
    }
    this.hideSelBar();
    if (kind === "copy") {
      const ok = await copyPlainText(hit.text);
      new import_obsidian6.Notice(ok ? "\u5DF2\u590D\u5236\u9009\u4E2D\u7684\u6587\u5B57" : "\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u7528\u7CFB\u7EDF\u83DC\u5355\u590D\u5236");
      return;
    }
    await this.applyFormat(kind, hit.text, this.selectionAnchor(hit.range, hit.text));
  }
  /** 选中位置在正文里的相对高度，同一段文字出现多次时用来取最近的一处 */
  selectionRatio(range) {
    const body = this.bodyEl;
    if (!body) return 0;
    const node = range.startContainer;
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!el || !body.contains(el)) return 0;
    const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top;
    const total = body.scrollHeight || 1;
    return Math.min(1, Math.max(0, top / total));
  }
  /**
   * 用渲染后的 DOM 顺序标出「这是正文里第几处相同的文字」。
   * 原先只按相对高度猜，长文里同一句出现十几次时经常标到别处去。
   */
  selectionAnchor(range, selected) {
    var _a;
    const ratio = this.selectionRatio(range);
    const body = this.bodyEl;
    const target = normSelected(selected);
    if (!body || !target) return { ratio };
    try {
      const doc = (_a = body.ownerDocument) != null ? _a : activeDocument;
      const before = doc.createRange();
      before.setStart(body, 0);
      before.setEnd(range.startContainer, range.startOffset);
      const joined = normSelected(before.toString() + range.toString());
      const upto = textOccurrences(joined, target);
      if (!upto.length) return { ratio };
      const whole = doc.createRange();
      whole.selectNodeContents(body);
      const renderedMatches = textOccurrences(normSelected(whole.toString()), target).length;
      return { ratio, ordinal: upto.length - 1, renderedMatches };
    } catch (e) {
      return { ratio };
    }
  }
  /** 点已有格式文字时，用整个元素的 Range 反推它是正文里第几处 */
  elementAnchor(el, text) {
    var _a;
    const ratio = this.elementRatio(el);
    try {
      const doc = (_a = el.ownerDocument) != null ? _a : activeDocument;
      const range = doc.createRange();
      range.selectNodeContents(el);
      const anchor = this.selectionAnchor(range, text);
      return { ...anchor, ratio };
    } catch (e) {
      return { ratio };
    }
  }
  /** 把格式写回原文件，然后按新内容重画（仍然停在原来读到的位置） */
  async applyFormat(kind, selected, anchor) {
    var _a;
    const book = this.currentBook;
    if (!book) return;
    const vault = this.app.vault;
    const file = vault.getAbstractFileByPath(book.path);
    if (!(file instanceof import_obsidian6.TFile)) {
      new import_obsidian6.Notice("\u627E\u4E0D\u5230\u8FD9\u672C\u4E66\u7684\u6587\u4EF6\uFF0C\u683C\u5F0F\u6CA1\u6709\u5199\u5165");
      return;
    }
    let raw = "";
    try {
      raw = await vault.read(file);
    } catch (e) {
      console.warn("[Living Stone] \u8BFB\u53D6\u539F\u6587\u5931\u8D25", book.path, e);
      new import_obsidian6.Notice("\u8BFB\u53D6\u539F\u6587\u5931\u8D25\uFF0C\u683C\u5F0F\u6CA1\u6709\u5199\u5165");
      return;
    }
    const res = wrapSelection(raw, selected, kind, anchor);
    if (!res.ok || res.text === void 0) {
      new import_obsidian6.Notice((_a = res.reason) != null ? _a : "\u8FD9\u6BB5\u6587\u5B57\u6CA1\u6CD5\u76F4\u63A5\u6539");
      return;
    }
    try {
      await vault.modify(file, res.text);
    } catch (e) {
      console.warn("[Living Stone] \u5199\u5165\u5931\u8D25", book.path, e);
      new import_obsidian6.Notice("\u5199\u5165\u5931\u8D25\uFF1A\u6587\u4EF6\u53EF\u80FD\u6CA1\u6709\u5199\u6743\u9650");
      return;
    }
    const label = FORMAT_LABEL[kind];
    const hint = res.matches && res.matches > 1 ? `\uFF08\u539F\u6587\u6709 ${res.matches} \u5904\u76F8\u540C\u6587\u5B57\uFF0C\u5DF2\u6539\u6700\u8FD1\u7684\u4E00\u5904\uFF09` : "";
    new import_obsidian6.Notice(`${res.removed ? `\u5DF2\u53D6\u6D88${label}` : `\u5DF2${label === "\u52A0\u7C97" ? "\u52A0\u7C97" : "\u52A0" + label}`}${hint}`);
    this.hideSelBar();
    this.hideFmtBar();
    await this.repaintBody(res.text);
  }
  /**
   * 原文变了：只把正文那一块换掉，不重画整屏。
   *
   * 整屏 render() 会先 empty 再等 MarkdownRenderer 画完，中间那一下空白就是「闪」，
   * 而且滚动位置要事后找补（rAF + 80ms，容易看出跳动）。
   * 这里先把新正文画到屏幕外的临时容器里，画好了再一次性替换：
   * 老正文一直留在原位，滚动容器没被清空，滚动条也就不动。
   */
  async repaintBody(raw) {
    var _a, _b, _c, _d;
    const book = this.currentBook;
    const body = this.bodyEl;
    const reader = this.readerEl;
    if (!book || !body || !reader || !body.parentElement) {
      this.applyEditedText(raw);
      return;
    }
    let prepared;
    try {
      prepared = prepare(raw, {
        exists: (target2) => !!this.app.metadataCache.getFirstLinkpathDest(target2, book.path)
      });
    } catch (e) {
      console.warn("[Living Stone] \u4FEE\u6539\u540E\u91CD\u65B0\u89E3\u6790\u5931\u8D25", e);
      return;
    }
    this.largeDoc = prepared.text.length >= LARGE_DOC_CHARS && canRenderPlain(prepared.text);
    const bodyClass = body.className;
    const top = reader.scrollTop;
    const token = this.loadToken;
    const sel = (_a = activeDocument.getSelection) == null ? void 0 : _a.call(activeDocument);
    if (sel && !sel.isCollapsed) {
      try {
        sel.removeAllRanges();
      } catch (e) {
      }
    }
    const sink = activeDocument.createElement("div");
    sink.className = bodyClass + " lsr-render-sink";
    sink.style.width = `${body.clientWidth || 720}px`;
    activeDocument.body.appendChild(sink);
    try {
      if (this.largeDoc) {
        renderPlain(prepared.text, sink);
        applyBibleRefs(this.app, sink, book.path);
      } else await import_obsidian6.MarkdownRenderer.render(this.app, prepared.text, sink, book.path, this);
    } catch (e) {
      console.error("[Living Stone] \u91CD\u753B\u6B63\u6587\u5931\u8D25", e);
      sink.remove();
      return;
    }
    const target = this.bodyEl;
    if (token !== this.loadToken || !target || !target.isConnected) {
      sink.remove();
      return;
    }
    sink.className = target.className;
    sink.removeAttribute("style");
    target.replaceWith(sink);
    this.bodyEl = sink;
    this.renderedRaw = raw;
    sink.addEventListener("click", (evt) => this.onBodyClick(evt));
    sink.addEventListener("mouseover", (evt) => this.onBodyLinkHover(evt));
    sink.addEventListener("contextmenu", (evt) => {
      if (this.isTouchLayout()) evt.preventDefault();
    });
    this.prepared = prepared;
    this.decorateBody(sink);
    if (this.tocEl) this.renderToc(this.tocEl);
    const putScroll = () => {
      var _a2;
      const r = (_a2 = this.readerEl) != null ? _a2 : reader;
      const max = r.scrollHeight > r.clientHeight ? r.scrollHeight - r.clientHeight : Infinity;
      r.addClass("lsr-instant");
      r.scrollTop = Math.min(top, max);
      r.removeClass("lsr-instant");
    };
    putScroll();
    window.requestAnimationFrame(putScroll);
    window.setTimeout(putScroll, 80);
    this.updateStatus();
    void ((_b = this.plugin.renderCache) == null ? void 0 : _b.drop(book.path));
    (_d = (_c = this.plugin).noteBookEdited) == null ? void 0 : _d.call(_c, book.path);
  }
  /** 侧栏删掉了这篇的标记（或文件被外部改过）：按磁盘上的正文重画那一段 */
  async reloadFromDisk() {
    const book = this.currentBook;
    if (!book) return;
    const file = this.app.vault.getAbstractFileByPath(book.path);
    if (!(file instanceof import_obsidian6.TFile)) return;
    try {
      const raw = await this.app.vault.read(file);
      if (raw === this.renderedRaw) return;
      await this.repaintBody(raw);
    } catch (e) {
      console.warn("[Living Stone] \u91CD\u65B0\u8F7D\u5165\u5931\u8D25", book.path, e);
    }
  }
  /** 原文变了：直接用新文本重算预览，不重新读盘，也不动阅读历史顺序 */
  applyEditedText(raw) {
    var _a, _b, _c, _d;
    const book = this.currentBook;
    if (!book) return;
    const top = (_b = (_a = this.readerEl) == null ? void 0 : _a.scrollTop) != null ? _b : 0;
    try {
      this.prepared = prepare(raw, {
        exists: (target) => !!this.app.metadataCache.getFirstLinkpathDest(target, book.path)
      });
    } catch (e) {
      console.warn("[Living Stone] \u4FEE\u6539\u540E\u91CD\u65B0\u89E3\u6790\u5931\u8D25", e);
      return;
    }
    this.renderedRaw = raw;
    this.skipRestore = true;
    this.pendingScrollTop = top;
    this.render();
    (_d = (_c = this.plugin).noteBookEdited) == null ? void 0 : _d.call(_c, book.path);
  }
  /** 重画完把滚动位置放回去；行高要等排版稳定，多补两帧 */
  applyPendingScroll() {
    const target = this.pendingScrollTop;
    if (target === null) return;
    this.pendingScrollTop = null;
    this.skipRestore = false;
    const reader = this.readerEl;
    if (!reader) return;
    const put = () => {
      const max = Math.max(0, reader.scrollHeight - reader.clientHeight);
      reader.addClass("lsr-instant");
      reader.scrollTop = Math.min(target, max);
      reader.removeClass("lsr-instant");
      if (this.bodyEl) focusBibleRefs(this.bodyEl);
    };
    put();
    window.requestAnimationFrame(put);
    window.setTimeout(put, 80);
  }
};
// ------------------------------------------- 点到已有格式：弹「取消…」小条
/** 格式小条 / 划词工具条共用的按钮顺序与图标（和截图保持一致） */
_ReaderView.FORMAT_BUTTONS = [
  { kind: "highlight", icon: "highlighter", fallback: "\u25AE" },
  { kind: "strike", icon: "strikethrough", fallback: "S" },
  { kind: "underline", icon: "underline", fallback: "U" },
  { kind: "bold", icon: "bold", fallback: "B" }
];
/** 渲染出来的标签 → 对应的行内标记类型（检索高亮用的 <mark class="lsr-mark"> 不算） */
_ReaderView.FORMAT_TAGS = {
  MARK: "highlight",
  STRONG: "bold",
  B: "bold",
  DEL: "strike",
  S: "strike",
  STRIKE: "strike",
  U: "underline",
  INS: "underline"
};
var ReaderView = _ReaderView;
async function copyPlainText(text) {
  var _a;
  try {
    if ((_a = navigator.clipboard) == null ? void 0 : _a.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {
  }
  try {
    const area = activeDocument.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.className = "lsr-copy-sink";
    activeDocument.body.appendChild(area);
    area.select();
    const legacy = activeDocument;
    const ok = typeof legacy.execCommand === "function" && legacy.execCommand.call(activeDocument, "copy");
    area.remove();
    return ok;
  } catch (e) {
    return false;
  }
}

// src/views/search-legacy.ts
var import_obsidian7 = require("obsidian");
var VIEW_TYPE_SEARCH = "living-stone-search";
var LegacySearchView = class extends import_obsidian7.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }
  getViewType() {
    return VIEW_TYPE_SEARCH;
  }
  getDisplayText() {
    return "\u68C0\u7D22";
  }
  getIcon() {
    return "search";
  }
  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("ls-legacy");
    root.createDiv({ cls: "ls-legacy-title", text: "\u68C0\u7D22\u5DF2\u5408\u5E76\u5230\u5DE6\u4FA7\u4E66\u5E93\u680F" });
    root.createDiv({
      cls: "ls-legacy-tip",
      text: "\u5DE6\u4FA7\u680F\u7684\u300C\u641C\u7D22\u300D\u5206\u9875\u5C31\u662F\u5168\u6587\u68C0\u7D22\uFF0C\u70B9\u5F00\u4E66\u5E93\u680F\u4E0A\u65B9\u7684\u300C\u641C\u7D22\u300D\u5373\u53EF\u3002"
    });
    const btn = root.createEl("button", { cls: "ls-legacy-btn", text: "\u6253\u5F00\u4E66\u5E93\u4FA7\u680F" });
    btn.addEventListener("click", () => {
      void this.plugin.activateLibrary();
      this.leaf.detach();
    });
  }
};

// src/settings.ts
var import_obsidian9 = require("obsidian");

// src/update.ts
var import_obsidian8 = require("obsidian");
var UPDATE_REPO = "ViaCai/living-stone";
var UPDATE_BRANCH = "main";
var UPDATE_BASE = `https://raw.githubusercontent.com/${UPDATE_REPO}/${UPDATE_BRANCH}/`;
function releaseUrl(version) {
  return version ? `https://github.com/${UPDATE_REPO}/releases/tag/${version}` : `https://github.com/${UPDATE_REPO}/releases`;
}
var QQ_GROUP = "1128049033";
var MD_DOC_TIP = "\u672C\u63D2\u4EF6\u9700\u8981 md \u683C\u5F0F\u7684\u4E66\u62A5\u6587\u6863\u3002\u7531\u4E8E\u6587\u4EF6\u8F83\u5927\uFF0C\u8BF7\u52A0 QQ \u7FA4 " + QQ_GROUP + " \u4E0B\u8F7D 800+ \u4EFD md \u6587\u6863\uFF0C\u89E3\u538B\u540E\u653E\u8FDB Obsidian \u4ED3\u5E93\u7684\u4EFB\u610F\u76EE\u5F55\uFF0C\u518D\u5230\u4E0B\u65B9\u300C\u4E66\u5E93\u300D\u91CC\u586B\u5199\u8BE5\u76EE\u5F55\u5373\u53EF\u3002";
var CHANGELOG_1_1_0 = `## [1.1.0] - 2026-11-27

\u8FD9\u6B21\u4E3B\u8981\u662F\u628A\u7528\u8D77\u6765\u522B\u626D\u7684\u5730\u65B9\u4FEE\u987A\uFF0C\u4E66\u5E93\u91CC\u7684 md \u6587\u4EF6\u4E00\u4E2A\u90FD\u4E0D\u7528\u52A8\uFF0C\u8986\u76D6\u5B89\u88C5\u5373\u53EF\u3002

### \u65B0\u589E
- **\u65B0\u624B\u5F15\u5BFC**\uFF1A\u7B2C\u4E00\u6B21\u88C5\u597D\u63D2\u4EF6\u3001\u6253\u5F00 Obsidian \u65F6\u4F1A\u81EA\u52A8\u5F39\u51FA\u56DB\u6B65\u5C0F\u6559\u7A0B\u2014\u2014\u8BA4\u8BC6\u754C\u9762\u3001\u628A\u4E66\u653E\u8FDB\u6765\u3001\u6D4F\u89C8\u4E0E\u641C\u7D22\u3001\u5F00\u59CB\u9605\u8BFB\u3002\u6BCF\u4E00\u6B65\u90FD\u80FD\u76F4\u63A5\u70B9\u7740\u8BD5\u4E00\u8BD5\uFF0C\u4E4B\u540E\u53EF\u5728\u8BBE\u7F6E\u91CC\u91CD\u770B\u3002
- **\u300C\u6B63\u5728\u9605\u8BFB\u300D\u4E66\u67B6**\uFF1A\u4FA7\u680F\u9876\u90E8\u653E\u5E38\u8BFB\u7684\u4E66\uFF0C\u4E00\u773C\u70B9\u5F00\uFF1B\u6CA1\u6709\u5C01\u9762\u56FE\u65F6\u7528\u6B63\u6587\u5F00\u5934\u51E0\u884C\u5F53\u5C01\u9762\u3002\u52A0\u4E66\u7528\u4E66\u884C\u672B\u5C3E\u7684 \u22EF\u3002
- **\u5206\u4EAB\u4E66**\uFF1A\u4E66\u884C \u22EF \u91CC\u53EF\u4EE5\u5206\u4EAB\u8FD9\u4E00\u7BC7 md\uFF1B\u6587\u4EF6\u5939 \u22EF \u91CC\u53EF\u4EE5\u628A\u6574\u4E2A\u5206\u7C7B\u6253\u5305\u6210 zip\uFF0C\u5FAE\u4FE1\u548C\u7535\u8111\u90FD\u80FD\u76F4\u63A5\u6253\u5F00\u3002\u624B\u673A\u4E0A\u6CA1\u6709\u5206\u4EAB\u9762\u677F\u65F6\u4F1A\u81EA\u52A8\u5B58\u8FDB\u5E93\u91CC\u7684\u300CLiving Stone \u5206\u4EAB\u300D\u6587\u4EF6\u5939\u3002

### \u6539\u8FDB
- **\u68C0\u7D22\u8303\u56F4\u6539\u6210\u6D6E\u5C42**\uFF1A\u4EE5\u524D\u8303\u56F4\u9009\u62E9\u4F1A\u5360\u6389\u4FA7\u680F\u4E0A\u534A\u5C4F\uFF0C\u624B\u673A\u6A2A\u5C4F\u51E0\u4E4E\u770B\u4E0D\u5230\u3002\u73B0\u5728\u6536\u5728\u641C\u7D22\u6846\u53F3\u8FB9\u7684\u5C0F\u6811\u6309\u94AE\u91CC\uFF0C\u52FE\u5B8C\u70B9\u300C\u5B8C\u6210\u300D\u5C31\u6536\u8D77\uFF1B\u70B9\u5916\u9762\u6216\u6309 Esc \u4E5F\u4F1A\u5173\u3002
- **\u4E66\u5E93\u7BA1\u7406\u6539\u6210\u6D6E\u5C42**\uFF1A\u6539\u540D\u3001\u6392\u5E8F\u3001\u6DFB\u52A0\u4E66\u5E93\u90FD\u5728\u4FA7\u680F\u9F7F\u8F6E\u7684\u5C0F\u6D6E\u5C42\u91CC\u5B8C\u6210\uFF0C\u77EE\u7A97\u53E3\u4E5F\u80FD\u5B8C\u6574\u663E\u793A\u3002
- **\u5DF2\u9009\u8303\u56F4\u53EA\u5728\u6D6E\u5C42\u91CC\u663E\u793A**\uFF0C\u4FA7\u680F\u4E0D\u518D\u6302\u4E00\u6392\u6807\u7B7E\u3002
- **\u641C\u7D22\u7ED3\u679C\u9876\u90E8\u90A3\u4E00\u680F**\uFF1A\u6392\u5E8F\u548C\u7FFB\u9875\u4E0D\u518D\u900F\u51FA\u80CC\u540E\u7684 \xD7 \u5B57\u6837\uFF0C\u7A84\u4FA7\u680F\u4E0B\u4E5F\u4E0D\u4F1A\u6324\u6210\u4E00\u56E2\u3002

### \u4FEE\u590D
- \u8DEF\u5F84\u8F93\u5165\u6846\u7684\u81EA\u52A8\u8865\u5168\u5217\u8868\u5728\u6D6E\u5C42\u5173\u6389\u540E\u4ECD\u7559\u5728\u9875\u9762\u4E0A\uFF0C\u5DF2\u6E05\u7406\u3002
- \u624B\u673A\u6A2A\u5C4F\u3001\u7A97\u53E3\u5F88\u77EE\u65F6\u6D6E\u5C42\u4E0D\u518D\u8D85\u51FA\u5C4F\u5E55\u3002
`;
var CHANGELOG_1_1_10 = `## [1.1.10] - 2026-12-05

\u4FEE\u4E00\u5904\u6807\u8BB0\u53E0\u7528\u7684\u5C0F\u6BDB\u75C5\u3002

### \u4FEE\u590D
- **\u76F8\u90BB\u4E24\u53E5\u5206\u522B\u52A0\u6807\u8BB0\u4E0D\u518D\u4E32\u4F4D**\uFF1A\u4E0A\u4E00\u53E5\u5DF2\u7ECF\u52A0\u4E86\u9AD8\u4EAE\uFF0C\u63A5\u7740\u7ED9\u4E0B\u4E00\u53E5\u52A0\u4E0B\u5212\u7EBF\u65F6\uFF0C\u4E0B\u5212\u7EBF\u7684\u5F00\u5934\u4F1A\u8DD1\u5230\u4E0A\u4E00\u53E5\u9AD8\u4EAE\u7684\u6536\u5C3E\u7B26\u524D\u9762\uFF0C\u6B63\u6587\u91CC\u8FD8\u591A\u51FA\u4E00\u4E2A\u300C==\u300D\u7B26\u53F7\u3002\u73B0\u5728\u4F1A\u8001\u8001\u5B9E\u5B9E\u63A5\u5728\u540E\u9762\u3002
- **\u6807\u8BB0\u6E05\u5355\u4E0D\u518D\u6F0F\u4E0B\u5212\u7EBF**\uFF1A\u63A5\u7740\u4E0A\u4E00\u5904\uFF0C\u8FD9\u79CD\u770B\u8D77\u6765\u53EA\u6709\u9AD8\u4EAE\u7684\u53E5\u5B50\uFF0C\u5176\u5B9E\u8FD8\u5E26\u7740\u4E00\u6761\u4E0B\u5212\u7EBF\u3002\u4FA7\u680F\u6807\u8BB0\u9875\u73B0\u5728\u4E5F\u80FD\u5217\u51FA\u6765\uFF0C\u8DDF\u9605\u8BFB\u5668\u76EE\u5F55\u91CC\u7684\u6570\u91CF\u5BF9\u5F97\u4E0A\u3002
`;
var CHANGELOG_1_1_9 = `## [1.1.9] - 2026-12-05

\u8FD9\u4E00\u7248\u628A\u300C\u6807\u8BB0\u300D\u505A\u6210\u4E86\u80FD\u7BA1\u8D77\u6765\u7684\u4E1C\u897F\uFF1A\u54EA\u53E5\u52A0\u4E86\u9AD8\u4EAE\uFF0C\u90FD\u80FD\u7FFB\u51FA\u6765\u3001\u8DF3\u8FC7\u53BB\u3001\u6279\u91CF\u64A4\u6389\u3002

### \u65B0\u589E
- **\u9605\u8BFB\u5668\u91CC\u7684\u6807\u8BB0\u6E05\u5355**\uFF1A\u76EE\u5F55\u9762\u677F\u591A\u4E86\u300C\u6807\u8BB0\u300D\u9875\u7B7E\uFF0C\u8FD9\u4E00\u7BC7\u91CC\u7684\u9AD8\u4EAE\u3001\u4E0B\u5212\u7EBF\u6309\u987A\u5E8F\u5217\u51FA\uFF0C\u70B9\u4E00\u4E0B\u5C31\u8DF3\u5230\u539F\u6587\u90A3\u4E00\u5904\u3002
- **\u4FA7\u680F\u7BA1\u5168\u5E93\u6807\u8BB0**\uFF1A\u5DE6\u4FA7\u680F\u591A\u4E86\u300C\u6807\u8BB0\u300D\u5B50\u9875\uFF0C\u5168\u5E93\u6240\u6709\u4E66\u62A5\u7684\u6807\u8BB0\u6309\u4E66\u5206\u7EC4\uFF0C\u4E00\u5904\u4E0D\u6F0F\u3002\u51E0\u5343\u5904\u4E5F\u4E0D\u5361\uFF0C\u4E00\u8FB9\u6EDA\u4E00\u8FB9\u7EED\u3002
- **\u6279\u91CF\u53D6\u6D88\u6807\u8BB0**\uFF1A\u6E05\u5355\u91CC\u53EF\u4EE5\u52FE\u591A\u6761\u4E00\u8D77\u5904\u7406\uFF0C\u4E5F\u53EF\u4EE5\u5355\u6761\u64A4\u6389\u3002
- **\u53EA\u8BA4\u9AD8\u4EAE\u548C\u4E0B\u5212\u7EBF**\uFF1A\u6807\u8BB0\u6E05\u5355\u9ED8\u8BA4\u53EA\u5217\u9AD8\u4EAE\u4E0E\u4E0B\u5212\u7EBF\u3002\u52A0\u7C97\u3001\u5220\u9664\u7EBF\u5728\u957F\u6587\u91CC\u592A\u5E38\u89C1\uFF0C\u60F3\u4E00\u8D77\u770B\u5C31\u5728\u8BBE\u7F6E\u91CC\u5355\u72EC\u6253\u5F00\u3002

### \u6539\u8FDB
- **\u53D6\u6D88\u6807\u8BB0\u53EA\u53BB\u7B26\u53F7\uFF0C\u4E0D\u5220\u6B63\u6587**\uFF1A\u6309\u94AE\u53EB\u300C\u53D6\u6D88\u6807\u8BB0\u300D\uFF0C\u505A\u7684\u662F\u628A\u9AD8\u4EAE\u3001\u5220\u9664\u7EBF\u3001\u52A0\u7C97\u7684\u90A3\u51E0\u4E2A\u7B26\u53F7\u672C\u8EAB\u62FF\u6389\uFF0C\u6587\u5B57\u4E00\u4E2A\u5B57\u4E0D\u52A8\u3002\u540C\u4E00\u53E5\u91CC\u5957\u4E86\u597D\u51E0\u5C42\u65F6\uFF0C\u53D6\u6D88\u5916\u5C42\u4E0D\u4F1A\u8FDE\u5E26\u780D\u6389\u91CC\u5C42\u3002
- **\u505A\u6807\u8BB0\u65F6\u4E0D\u518D\u95EA**\uFF1A\u52A0\u6216\u64A4\u4E00\u5904\u6807\u8BB0\uFF0C\u6B63\u6587\u4E0D\u4F1A\u518D\u6574\u5C4F\u767D\u4E00\u4E0B\uFF0C\u6EDA\u52A8\u4F4D\u7F6E\u4E5F\u4E0D\u8DF3\u3002
- **\u626B\u63CF\u5FEB\u4E86\u5F88\u591A\uFF0C\u800C\u4E14\u4F1A\u8BB0\u4F4F**\uFF1A\u5168\u5E93\u6807\u8BB0\u626B\u8FC7\u4E00\u6B21\u5C31\u5B58\u5230\u63D2\u4EF6\u76EE\u5F55\uFF0C\u4E0B\u6B21\u542F\u52A8\u53EA\u91CD\u8BFB\u6539\u8FC7\u7684\u7BC7\uFF1B\u626B\u7684\u8FC7\u7A0B\u4E2D\u5217\u8868\u4E0D\u8DF3\u56DE\u9876\u90E8\uFF0C\u6539\u5B8C\u4E00\u7BC7\u53EA\u91CD\u626B\u90A3\u4E00\u7BC7\u3002
- **\u6807\u8BB0\u7F13\u5B58\u7626\u8EAB**\uFF1A\u9ED8\u8BA4\u4E0D\u5217\u52A0\u7C97\uFF0C\u7F13\u5B58\u91CC\u4E5F\u5C31\u4E0D\u5B58\u52A0\u7C97\u3002\u4E4B\u524D\u4E00\u4EFD\u4E09\u5146\u591A\u7684\u7F13\u5B58\uFF0C\u73B0\u5728\u53EA\u6709\u51E0\u767E KB\u3002

### \u4FEE\u590D
- **\u9605\u8BFB\u533A\u6F0F\u6B63\u6587**\uFF1A\u6B63\u6587\u91CC\u5B64\u96F6\u96F6\u4E00\u884C\u300C\u56DE\u76EE\u5F55\u300D\u88AB\u5F53\u6210\u5BFC\u822A\u5220\u6389\u4E86\uFF1B\u6807\u9898\u884C\u672B\u5C3E\u7684\u300C\u4E66\u540D\uFF1A\u2026\u300D\u6709\u65F6\u5019\u628A\u6574\u4E2A\u6807\u9898\u541E\u6210\u7A7A\u3002\u73B0\u5728\u53EA\u6E05\u7406\u771F\u6B63\u7684\u5BFC\u822A\u884C\u548C\u7AE0\u8282\u6807\u9898\u4E0A\u7684\u5C3E\u6CE8\u3002
`;
var CHANGELOG_1_1_8 = `## [1.1.8] - 2026-12-04

\u5C0F\u4FEE\u8865\uFF0C\u4E13\u6CBB\u4E66\u5E93\u91CC\u4E24\u4E2A\u300C\u4F4D\u7F6E\u300D\u95EE\u9898\u3002

### \u4FEE\u590D
- **\u5C55\u5F00\u6587\u4EF6\u5939\u4E0D\u518D\u8DF3\u56DE\u9876\u90E8**\uFF1A\u5728\u4E66\u5E93\u91CC\u5C55\u5F00\u6216\u6536\u8D77\u6587\u4EF6\u5939\uFF0C\u5217\u8868\u4F1A\u505C\u5728\u539F\u5904\uFF0C\u88AB\u70B9\u7684\u90A3\u4E2A\u6587\u4EF6\u5939\u4E5F\u4E0D\u4F1A\u632A\u4F4D\u3002\u4E4B\u524D\u4ECE\u4E2D\u95F4\u5F80\u4E0B\u6EDA\u7740\u70B9\uFF0C\u5076\u5C14\u4F1A\u88AB\u7529\u56DE\u6700\u4E0A\u9762\u3002
- **\u9996\u6B21\u542F\u52A8\u65F6\u5B9A\u4F4D\u4E00\u6B21\u5C31\u6210\u529F**\uFF1A\u521A\u6253\u5F00 Obsidian\u3001\u4FA7\u680F\u8FD8\u505C\u5728\u4E66\u5E93\u65F6\uFF0C\u70B9\u300C\u5728\u6587\u4EF6\u5217\u8868\u4E2D\u5B9A\u4F4D\u300D\u73B0\u5728\u4F1A\u76F4\u63A5\u6EDA\u5230\u76EE\u6807\u6587\u4EF6\u5E76\u6807\u51FA\u65B9\u6846\uFF0C\u4E0D\u7528\u518D\u70B9\u7B2C\u4E8C\u6B21\u3002
`;
var CHANGELOG_1_1_7 = `## [1.1.7] - 2026-12-04

\u8FD9\u4E00\u7248\u8BA9\u6B63\u6587\u53EF\u4EE5\u52A8\u624B\uFF1A\u9009\u4E2D\u6587\u5B57\u5C31\u80FD\u590D\u5236\u3001\u9AD8\u4EAE\u3001\u52A0\u5220\u9664\u7EBF\u3001\u52A0\u7C97\uFF1B\u8FD8\u628A\u300C\u4E00\u4E2A\u6587\u4EF6\u5939\u5C31\u662F\u4E00\u672C\u4E66\u300D\u8FD9\u4EF6\u4E8B\u8865\u9F50\uFF0C\u987A\u624B\u4FEE\u4E86\u79FB\u52A8\u7AEF\u72B6\u6001\u680F\u548C\u4E66\u5E93\u5B9A\u4F4D\u7684\u51E0\u5904\u522B\u626D\u3002

### \u65B0\u589E
- **\u9009\u4E2D\u6587\u5B57\u5C31\u80FD\u52A8\u624B**\uFF1A\u9605\u8BFB\u533A\u91CC\u9009\u4E2D\u4E00\u6BB5\u6B63\u6587\uFF0C\u4E0A\u65B9\u4F1A\u6D6E\u51FA\u5C0F\u5DE5\u5177\u6761\u2014\u2014\u590D\u5236\u3001\u9AD8\u4EAE\u3001\u5220\u9664\u7EBF\u3001\u52A0\u7C97\u3002\u590D\u5236\u5F97\u5230\u7684\u662F\u53BB\u6389\u6807\u8BB0\u7684\u5E72\u51C0\u6B63\u6587\uFF1B\u53E6\u5916\u4E09\u79CD\u76F4\u63A5\u5199\u56DE\u539F md \u6587\u4EF6\uFF0C\u5728 Obsidian \u91CC\u6253\u5F00\u539F\u6587\u4E5F\u770B\u5F97\u89C1\uFF0C\u91CD\u542F\u8FD8\u5728\u3002
- **\u518D\u70B9\u4E00\u6B21\u5C31\u662F\u53D6\u6D88**\uFF1A\u5BF9\u540C\u4E00\u6BB5\u6587\u5B57\u518D\u70B9\u4E00\u6B21\u540C\u6837\u7684\u683C\u5F0F\uFF0C\u52A0\u7684\u6807\u8BB0\u4F1A\u64A4\u6389\u3002\u540C\u4E00\u53E5\u8BDD\u5728\u539F\u6587\u91CC\u51FA\u73B0\u591A\u6B21\u65F6\uFF0C\u53D6\u79BB\u5F53\u524D\u9605\u8BFB\u4F4D\u7F6E\u6700\u8FD1\u7684\u90A3\u4E00\u5904\uFF0C\u5E76\u63D0\u793A\u5171\u6709\u51E0\u5904\u3002
- **\u8DE8\u6BB5\u3001\u5217\u8868\u4E5F\u80FD\u52A0**\uFF1A\u9009\u4E2D\u8DE8\u6BB5\u843D\u65F6\u6309\u6BB5\u5206\u522B\u52A0\u6807\u8BB0\uFF1B\u9009\u4E2D\u5217\u8868\u65F6\u9010\u884C\u52A0\uFF0C\u7B26\u53F7\u7559\u5728\u6807\u8BB0\u5916\u9762\u3002
- **\u6587\u4EF6\u5939\u5F53\u4E00\u672C\u4E66**\uFF1A\u4E00\u4E2A\u6587\u4EF6\u5939\u91CC\u88C5\u4E86\u5F88\u591A\u7BC7 md \u65F6\uFF0C\u53EF\u4EE5\u6574\u4E2A\u6587\u4EF6\u5939\u4E00\u8D77\u52A0\u5165\u300C\u6B63\u5728\u9605\u8BFB\u300D\uFF0C\u4E66\u67B6\u4E0A\u53EA\u6709\u4E00\u6761\u3002\u70B9\u8FD9\u6761\u5361\u7247\u4F1A\u5728\u4E66\u5E93\u91CC\u5C55\u5F00\u5E76\u9AD8\u4EAE\u90A3\u4E2A\u6587\u4EF6\u5939\u3002
- **\u663E\u793A\u5F53\u524D\u6587\u4EF6**\uFF1A\u9605\u8BFB\u5668\u5DE5\u5177\u680F\u591A\u4E86\u4E2A\u6587\u4EF6\u5939\u6309\u94AE\uFF0C\u70B9\u4E00\u4E0B\u5C31\u5728\u5DE6\u4FA7\u4E66\u5E93\u91CC\u5B9A\u4F4D\u5230\u5F53\u524D\u6B63\u5728\u8BFB\u7684\u8FD9\u672C\u4E66\u3002

### \u6539\u8FDB
- **\u72B6\u6001\u680F\u4E0D\u518D\u88AB\u6321\u4F4F**\uFF1A\u624B\u673A\u7AEF\u5E95\u90E8\u90A3\u6392\u60AC\u6D6E\u6309\u94AE\u4F1A\u76D6\u4F4F\u9605\u8BFB\u533A\u7684\u5B57\u6570\u3001\u5168\u6587\u8FDB\u5EA6\u548C\u7AE0\u8282\u8FDB\u5EA6\u3002\u73B0\u5728\u4F1A\u6309\u5B9E\u9645\u906E\u6321\u7684\u9AD8\u5EA6\u628A\u72B6\u6001\u680F\u62AC\u5230\u6309\u94AE\u4E0A\u65B9\uFF0C\u6309\u94AE\u6536\u8D77\u65F6\u4E0D\u7559\u767D\u3002
- **\u5199\u5B8C\u6B63\u6587\u505C\u56DE\u539F\u5904**\uFF1A\u52A0\u5B8C\u6807\u8BB0\u91CD\u753B\u540E\u4ECD\u505C\u5728\u4F60\u521A\u624D\u8BFB\u7684\u4F4D\u7F6E\uFF0C\u9605\u8BFB\u5386\u53F2\u987A\u5E8F\u4E5F\u4E0D\u53D7\u5F71\u54CD\u3002

### \u4FEE\u590D
- **\u70B9\u9605\u8BFB\u5386\u53F2\u4E0D\u518D\u91CD\u6392**\uFF1A\u4EE5\u524D\u70B9\u5F00\u4E00\u6761\u65E7\u8BB0\u5F55\u3001\u8BFB\u8FC7\u4E4B\u540E\u5B83\u4F1A\u88AB\u9876\u5230\u6700\u524D\u9762\u3002\u73B0\u5728\u53EA\u66F4\u65B0\u300C\u8BFB\u5230\u54EA\u513F\u300D\uFF0C\u987A\u5E8F\u548C\u4E0A\u6B21\u9605\u8BFB\u65F6\u95F4\u90FD\u4E0D\u53D8\u3002
- **\u300C\u5728\u6587\u4EF6\u5939\u4E2D\u5B9A\u4F4D\u300D\u7B2C\u4E00\u6B21\u5C31\u6210\u529F**\uFF1A\u4EE5\u524D\u5E38\u5E38\u8981\u518D\u70B9\u4E00\u6B21\u624D\u5B9A\u4F4D\u5230\u3002\u73B0\u5728\u4F1A\u7B49\u76EE\u6807\u771F\u6B63\u51FA\u73B0\u540E\u518D\u6EDA\u52A8\u548C\u9AD8\u4EAE\u3002
- **\u5B9A\u4F4D\u7684\u65B9\u6846\u4E0D\u518D\u6F0F\u4EAE**\uFF1A\u4E66\u5E93\u9700\u8981\u6EDA\u52A8\u8F83\u8FDC\u8DDD\u79BB\u65F6\uFF0C\u4EE5\u524D\u53EA\u4F1A\u6EDA\u8FC7\u53BB\u5374\u4E0D\u663E\u793A\u5916\u6846\uFF1B\u73B0\u5728\u6EDA\u5B8C\u4ECD\u4F1A\u4EAE\u51FA\u8FB9\u6846\u3002
`;
var CHANGELOG_1_1_6 = `## [1.1.6] - 2026-12-03

\u8FD9\u4E00\u7248\u4E3B\u8981\u628A\u300C\u66F4\u591A\u300D\u83DC\u5355\u8865\u9F50\uFF1A\u4E66\u548C\u6587\u4EF6\u5939\u90FD\u80FD\u6539\u540D\uFF0C\u7A7A\u6587\u4EF6\u5939\u4E5F\u80FD\u5B9A\u4F4D\u548C\u5220\u9664\uFF0C\u53F3\u952E\u76F4\u63A5\u53EB\u51FA\u83DC\u5355\uFF1B\u987A\u624B\u4FEE\u597D\u4E86\u4E2D\u6587\u5E8F\u53F7\u7684\u6392\u5E8F\u3002

### \u65B0\u589E
- **\u91CD\u547D\u540D**\uFF1A\u4E66\u884C\u548C\u6587\u4EF6\u5939\u884C\u7684 \u22EF \u91CC\u90FD\u591A\u4E86\u300C\u91CD\u547D\u540D\u300D\u3002\u4E66\u53EA\u6539\u6587\u4EF6\u540D\u3001\u6269\u5C55\u540D\u81EA\u52A8\u4FDD\u7559\uFF1B\u6587\u4EF6\u5939\u6539\u540D\u540E\uFF0C\u91CC\u9762\u7684\u5B50\u76EE\u5F55\u548C\u4E66\u4E00\u8D77\u8DDF\u7740\u8D70\u3002\u540D\u5B57\u91CC\u6709\u975E\u6CD5\u5B57\u7B26\u6216\u76EE\u6807\u4F4D\u7F6E\u5DF2\u6709\u540C\u540D\u6587\u4EF6\u65F6\u4F1A\u5F53\u573A\u63D0\u793A\uFF0C\u6539\u5B8C\u76F4\u63A5\u56DE\u8F66\u5373\u53EF\u3002
- **\u6539\u540D\u4E0D\u7559\u6B7B\u8DEF\u5F84**\uFF1A\u8FD9\u672C\u4E66\u7684\u9605\u8BFB\u8FDB\u5EA6\u3001\u300C\u6B63\u5728\u9605\u8BFB\u300D\u6E05\u5355\u3001\u6B63\u5F00\u7740\u7684\u9605\u8BFB\u5668\u90FD\u4F1A\u81EA\u52A8\u6362\u5230\u65B0\u540D\u5B57\uFF0C\u4E0D\u4F1A\u51FA\u73B0\u70B9\u4E0D\u5F00\u7684\u65E7\u8BB0\u5F55\u3002

### \u6539\u8FDB
- **\u53F3\u952E\u5C31\u662F\u300C\u66F4\u591A\u300D**\uFF1A\u4E66\u884C\u3001\u6587\u4EF6\u5939\u884C\u3001\u9605\u8BFB\u5386\u53F2\u6761\u76EE\u7684\u53F3\u952E\uFF0C\u5F39\u51FA\u7684\u5C31\u662F\u884C\u672B \u22EF \u90A3\u4E2A\u83DC\u5355\uFF0C\u4E0D\u7528\u518D\u7784\u51C6\u5C0F\u6309\u94AE\uFF1B\u957F\u6309\u4ECD\u662F\u65B0\u6807\u7B7E\u9875\u6253\u5F00\u3002
- **\u7A7A\u6587\u4EF6\u5939\u4E5F\u6709\u5B8C\u6574\u83DC\u5355**\uFF1A\u4EE5\u524D\u6CA1\u6709\u4E66\u7684\u6587\u4EF6\u5939\u53EA\u5269\u300C\u5FFD\u7565\u300D\uFF0C\u73B0\u5728\u540C\u6837\u63D0\u4F9B\u300C\u5728\u6587\u4EF6\u5217\u8868\u4E2D\u5B9A\u4F4D\u300D\u300C\u91CD\u547D\u540D\u6587\u4EF6\u5939\u300D\u300C\u5220\u9664\u6587\u4EF6\u5939\u300D\uFF1B\u53EA\u5269\u7A7A\u5B50\u6587\u4EF6\u5939\u7684\u7236\u76EE\u5F55\u4E5F\u4E00\u6837\u3002
- **\u300C\u5220\u9664\u6574\u4E2A\u5206\u7C7B\u300D\u5220\u7684\u662F\u771F\u6587\u4EF6\u5939**\uFF1A\u6574\u4E2A\u6587\u4EF6\u5939\u8FDE\u540C\u91CC\u9762\u7684\u5B50\u76EE\u5F55\u3001md \u548C\u5176\u4ED6\u6587\u4EF6\u4E00\u8D77\u79FB\u5230\u56DE\u6536\u7AD9\uFF0C\u4E0D\u518D\u9010\u7BC7\u5220\u9664\uFF1B\u786E\u8BA4\u6846\u5199\u6E05\u4E86\u5220\u7684\u662F\u54EA\u4E2A\u6587\u4EF6\u5939\u3001\u80FD\u4E0D\u80FD\u6062\u590D\u3002
- **\u4E2D\u6587\u5E8F\u53F7\u6392\u5E8F**\uFF1A\u300C\u7B2C\u4E00\u7BC7 / \u7B2C\u4E8C\u7BC7 / \u7B2C\u5341\u7BC7\u300D\u300C\u5468\u4E00\uFF5E\u5468\u65E5\uFF08\u661F\u671F\u4E00\uFF5E\u661F\u671F\u65E5\uFF09\u300D\u6309\u5B9E\u9645\u987A\u5E8F\u6392\u5217\uFF0C\u4E0D\u518D\u6309\u6C49\u5B57\u7F16\u7801\u4E71\u6392\uFF1B\u548C\u963F\u62C9\u4F2F\u6570\u5B57\u6DF7\u6392\u4E5F\u6309\u540C\u4E00\u6570\u503C\u6392\u3002
`;
var CHANGELOG_1_1_5 = `## [1.1.5] - 2026-12-01

\u6253\u5F00\u5206\u7C7B\u4E0D\u518D\u5361\u987F\uFF0C\u51E0\u5343\u672C\u4E66\u4E5F\u80FD\u4E00\u53E3\u6C14\u770B\u5B8C\u3002

### \u6539\u8FDB
- **\u4E66\u5E93\u6539\u6210\u865A\u62DF\u6EDA\u52A8**\uFF1A\u70B9\u5F00\u5206\u7C7B\u540E\u6240\u6709\u4E66\u76EE\u7ACB\u523B\u90FD\u5728\u5217\u8868\u91CC\uFF0C\u4E00\u8DEF\u80FD\u6EDA\u5230\u5E95\uFF0C\u4E0D\u7528\u518D\u70B9\u300C\u8FD8\u6709 N \u7BC7\u300D\u3002\u4FA7\u680F\u59CB\u7EC8\u53EA\u4FDD\u7559\u5C4F\u5E55\u9644\u8FD1\u7684\u51E0\u5341\u884C\uFF0C\u5373\u4F7F\u6709 2000 \u591A\u672C\u4E66\u7684\u5206\u7C7B\u4E5F\u4E0D\u4F1A\u628A Obsidian \u62D6\u6162\u3002
- **\u4E66\u884C\u4ECD\u662F\u539F\u6765\u7684\u4E24\u884C**\uFF1A\u7B2C\u4E00\u884C\u4E66\u540D\u3001\u7B2C\u4E8C\u884C\u6765\u6E90\uFF1B\u4E66\u540D\u8FC7\u957F\u663E\u793A\u7701\u7565\u53F7\uFF0C\u9F20\u6807\u60AC\u505C\u4ECD\u53EF\u770B\u5168\u540D\u3002
- \u5C55\u5F00\u72B6\u6001\u3001\u5F53\u524D\u6B63\u5728\u8BFB\u7684\u4E66\u3001\u66F4\u591A\u83DC\u5355\u548C\u957F\u6309\u6253\u5F00\u65B0\u6807\u7B7E\u9875\u90FD\u7167\u65E7\uFF1B\u6EDA\u52A8\u4F4D\u7F6E\u5728\u91CD\u7ED8\u540E\u4E5F\u4F1A\u4FDD\u6301\u5728\u539F\u6765\u90A3\u4E00\u884C\u3002
`;
var CHANGELOG_1_1_4 = `## [1.1.4] - 2026-11-29

\u641C\u7D22\u7ED3\u679C\u5217\u8868\u4E0D\u518D\u81EA\u5DF1\u5F80\u4E0B\u8DD1\uFF0C\u4F4D\u7F6E\u7531\u4F60\u8BF4\u4E86\u7B97\u3002

### \u6539\u8FDB
- **\u5217\u8868\u4E0D\u4F1A\u81EA\u5DF1\u5F80\u4E0B\u8DF3\u4E86**\uFF1A\u68C0\u7D22\u8FC7\u7A0B\u4E2D\u957F\u51FA\u65B0\u7ED3\u679C\u65F6\uFF0C\u4F60\u505C\u5728\u54EA\u4E00\u6761\u5C31\u8FD8\u5728\u54EA\u4E00\u6761\uFF0C\u8BFB\u5230\u7684\u5185\u5BB9\u4E0D\u4F1A\u88AB\u9876\u8D70\u3002\u89C6\u53E3\u4E0B\u65B9\u8FD8\u6709\u6CA1\u770B\u5230\u7684\uFF0C\u53F3\u4E0B\u89D2\u4F1A\u51FA\u73B0\u300C\u2193 \u8FD8\u6709 N \u6761\u300D\uFF0C\u70B9\u4E00\u4E0B\u624D\u8DF3\u5230\u5E95\u90E8\u770B\u6700\u65B0\u7684\uFF0C\u5230\u5E95\u540E\u63D0\u793A\u81EA\u52A8\u6536\u8D77\u3002

### \u4FEE\u590D
- \u6362\u4E2A\u8BCD\u91CD\u65B0\u641C\u7D22\u65F6\uFF0C\u5217\u8868\u8FD8\u505C\u5728\u4E0A\u4E00\u6B21\u7684\u4F4D\u7F6E\uFF1B\u73B0\u5728\u6362\u5173\u952E\u8BCD\u3001\u6539\u68C0\u7D22\u8303\u56F4\u3001\u6362\u6392\u5E8F\u90FD\u4F1A\u56DE\u5230\u9876\u90E8\u3002
- \u65B0\u641C\u7D22\u65F6\u6ED1\u5757\u8DD1\u5230\u6700\u4E0B\u9762\u3001\u8FD8\u4E00\u76F4\u81EA\u52A8\u5F80\u4E0B\u62C9\uFF0C\u5DF2\u4FEE\u597D\u3002
- \u68C0\u7D22\u7ED3\u675F\u6574\u9875\u91CD\u753B\u540E\u4ECD\u505C\u5728\u4F60\u6B63\u5728\u770B\u7684\u90A3\u4E00\u6761\uFF1B\u7ED3\u679C\u53D8\u591A\u5207\u6210\u6309\u9875\u663E\u793A\u65F6\uFF0C\u4E5F\u843D\u5728\u4F60\u6240\u5728\u7684\u90A3\u4E00\u9875\u3002
`;
var CHANGELOG_1_1_3 = `## [1.1.3] - 2026-11-29

\u641C\u7D22\u8FD9\u5757\u51E0\u4E4E\u91CD\u505A\u4E86\u4E00\u904D\uFF1A\u7ED3\u679C\u4E0D\u518D\u7B49\u5168\u90E8\u626B\u5B8C\u624D\u51FA\u6765\uFF0C\u5F80\u4E0B\u7FFB\u4E5F\u4E0D\u4F1A\u88AB\u6253\u65AD\u3002

### \u6539\u8FDB
- **\u8FB9\u641C\u8FB9\u51FA**\uFF1A\u627E\u5230\u4E00\u7BC7\u5C31\u5148\u663E\u793A\u4E00\u7BC7\uFF0C\u5217\u8868\u8FB9\u641C\u8FB9\u957F\uFF0C\u7EDF\u8BA1\u884C\u5199\u7740\u300C\u68C0\u7D22\u4E2D 217/4113\u300D\uFF0C\u4E0D\u7528\u518D\u5BF9\u7740\u8FDB\u5EA6\u6761\u5E72\u7B49\u6574\u5E93\u626B\u5B8C\u3002
- **\u6EDA\u5230\u5E95\u4E5F\u80FD\u7EE7\u7EED\u770B**\uFF1A\u68C0\u7D22\u8FC7\u7A0B\u4E2D\u4E0D\u518D\u53EA\u663E\u793A 50 \u6761\uFF0C\u5DF2\u7ECF\u627E\u5230\u7684\u90FD\u94FA\u51FA\u6765\uFF1B\u8D34\u7740\u5E95\u90E8\u65F6\u65B0\u7ED3\u679C\u81EA\u52A8\u63A5\u5728\u4E0B\u9762\u3002\u6781\u7AEF\u60C5\u51B5\u6700\u591A\u94FA 400 \u6761\uFF0C\u8D85\u51FA\u4F1A\u63D0\u793A\u8FD8\u6709\u591A\u5C11\u6761\u3002
- **\u68C0\u7D22\u7ED3\u679C\u7684\u70B9\u51FB\u548C\u4E66\u5E93\u4E00\u81F4**\uFF1A\u5355\u51FB\u5728\u5F53\u524D\u9605\u8BFB\u5668\u91CC\u5207\u6362\u8FD9\u672C\u4E66\uFF0C\u957F\u6309\uFF08\u7535\u8111\u4E0A\u53F3\u952E\u3001Ctrl/\u2318+\u5355\u51FB\u3001\u4E2D\u952E\uFF09\u5728\u65B0\u6807\u7B7E\u9875\u53E6\u5F00\u3002\u539F\u6765\u7684\u300C\u53CC\u51FB\u624D\u65B0\u5F00\u300D\u53D6\u6D88\uFF0C\u5355\u51FB\u7ACB\u523B\u751F\u6548\u3002
- **\u7ED3\u679C\u91CC\u6807\u51FA\u6B63\u5728\u8BFB\u7684\u90A3\u672C**\uFF1A\u6807\u9898\u7528\u5F3A\u8C03\u8272\u3001\u5DE6\u4FA7\u52A0\u4E00\u9053\u7AD6\u6761\uFF0C\u6362\u4E66\u65F6\u6807\u8BB0\u8DDF\u7740\u8D70\u3002

### \u4FEE\u590D
- \u68C0\u7D22\u7ED3\u675F\u65F6\u5217\u8868\u4E0D\u518D\u8DF3\u56DE\u5F00\u5934\uFF0C\u4ECD\u505C\u5728\u4F60\u6B63\u5728\u770B\u7684\u90A3\u4E00\u6761\uFF1B\u5207\u6210\u6309\u9875\u663E\u793A\u65F6\u4E5F\u843D\u5728\u5BF9\u5E94\u90A3\u4E00\u9875\u3002
- \u68C0\u7D22\u8FC7\u7A0B\u4E2D\u4E0D\u4F1A\u518D\u51FA\u73B0\u300C\u6EDA\u5230\u5E95\u5374\u4E00\u76F4\u7B49\u4E0D\u5230\u65B0\u7ED3\u679C\u300D\u7684\u60C5\u51B5\u3002
`;
var CHANGELOG_1_1_2 = `## [1.1.2] - 2026-11-28

\u7B2C\u4E00\u6B21\u5B89\u88C5\u7684\u4EBA\u62FF\u5230\u7684\u662F\u4E00\u4E2A\u5E72\u51C0\u7684\u63D2\u4EF6\uFF0C\u4E0D\u518D\u66FF\u4F60\u628A\u4E66\u5E93\u8DEF\u5F84\u586B\u597D\u3002

### \u4FEE\u590D
- **\u65B0\u88C5\u4E0D\u518D\u9884\u7F6E\u4E66\u5E93**\uFF1A\u4EE5\u524D\u88C5\u597D\u5C31\u81EA\u5E26\u4E00\u4E2A\u300C02 \u8D44\u6E90/03 \u4E66\u5E93\u300D\uFF0C\u53EF\u591A\u6570\u4EBA\u7684\u4E66\u5E76\u4E0D\u653E\u5728\u90A3\u513F\uFF0C\u4E8E\u662F\u4FA7\u680F\u4E00\u7247\u7A7A\u767D\u8FD8\u62A5\u300C\u8FD9\u4E2A\u76EE\u5F55\u4E0B\u6CA1\u6709 Markdown \u6587\u6863\u300D\u3002\u73B0\u5728\u7B2C\u4E00\u6B21\u6253\u5F00\u65F6\u4E66\u5E93\u662F\u7A7A\u7684\uFF0C\u5DE6\u4FA7\u680F\u5199\u660E\u300C\u8FD8\u6CA1\u6709\u6DFB\u52A0\u4E66\u5E93\u300D\uFF0C\u70B9\u6309\u94AE\u5C31\u80FD\u6307\u5B9A\u4F60\u771F\u6B63\u653E\u4E66\u7684\u6587\u4EF6\u5939\uFF0C\u5149\u6807\u76F4\u63A5\u843D\u5230\u8DEF\u5F84\u8F93\u5165\u6846\u3002
- \u641C\u7D22\u9875\u5728\u6CA1\u6709\u4E66\u5E93\u65F6\u4E5F\u4F1A\u6307\u8DEF\uFF0C\u4E0D\u518D\u53EA\u63D0\u793A\u300C\u8F93\u5165\u5173\u952E\u8BCD\u68C0\u7D22\u300D\u3002
- \u5DF2\u7ECF\u914D\u8FC7\u4E66\u5E93\u7684\u8001\u7528\u6237\u4E0D\u53D7\u5F71\u54CD\uFF1A\u539F\u6765\u7684\u8DEF\u5F84\u3001\u4E66\u5E93\u540D\u3001\u987A\u5E8F\u90FD\u7167\u65E7\u3002
`;
var CHANGELOG_1_1_1 = `## [1.1.1] - 2026-11-28

\u8FD9\u4E00\u7248\u628A\u627E\u4E66\u3001\u8BA4\u4E66\u3001\u8BFB\u4E66\u4E09\u4E2A\u73AF\u8282\u91CC\u6700\u5BB9\u6613\u5361\u624B\u7684\u5730\u65B9\u4E00\u4E00\u4FEE\u4E86\uFF0C\u4E66\u5E93\u91CC\u7684 md \u6587\u4EF6\u4E0D\u7528\u52A8\uFF0C\u8986\u76D6\u5B89\u88C5\u5373\u53EF\u3002

### \u6539\u8FDB
- **\u5728\u6587\u4EF6\u5217\u8868\u4E2D\u5B9A\u4F4D**\u91CD\u505A\uFF1A\u70B9\u4E66\u6216\u6587\u4EF6\u5939\u7684 \u22EF \u2192 \u5728\u6587\u4EF6\u5217\u8868\u4E2D\u5B9A\u4F4D\uFF0C\u4F1A\u81EA\u52A8\u5C55\u5F00\u6587\u4EF6\u5217\u8868\u3001\u6EDA\u5230\u76EE\u6807\u5E76\u505C\u5728\u53EF\u89C6\u533A\u4E2D\u592E\uFF0C\u76EE\u6807\u6587\u4EF6\u95EA\u4E00\u4E0B\u3001\u6240\u5728\u6587\u4EF6\u5939\u4E5F\u4F1A\u6807\u51FA\u6765\u3002\u5217\u8868\u5F88\u957F\u3001\u8FDE\u7740\u70B9\u597D\u51E0\u672C\u3001\u7A7A\u6587\u4EF6\u5939\u90FD\u80FD\u6B63\u786E\u5B9A\u4F4D\u3002
- **\u4E66\u540D\u548C\u6587\u4EF6\u540D\u4E0A\u7684\u5173\u952E\u8BCD\u66F4\u9192\u76EE**\uFF1A\u9AD8\u4EAE\u6539\u7528\u4E3B\u9898\u5F3A\u8C03\u8272\u5E95\u3001\u53CD\u767D\u52A0\u7C97\uFF0C\u4E66\u540D\u548C\u6587\u4EF6\u540D\u90FD\u4F1A\u6807\u51FA\u6765\u3002
- **\u7D22\u5F15\u53EF\u4EE5\u6309\u9700\u8981\u91CD\u7B97**\uFF1A\u8BBE\u7F6E\u9875\u300C\u641C\u7D22\u300D\u5206\u7EC4\u80FD\u770B\u5230\u7D22\u5F15\u7BC7\u6570\u3001\u5927\u5C0F\u3001\u66F4\u65B0\u65F6\u95F4\uFF0C\u5E76\u63D0\u4F9B\u300C\u589E\u91CF\u66F4\u65B0\u300D\uFF08\u53EA\u8865\u6539\u52A8\u8FC7\u7684\u4E66\uFF09\u548C\u300C\u5168\u90E8\u91CD\u5EFA\u300D\uFF1B\u4E66\u5E93\u4FA7\u680F\u9F7F\u8F6E\u6D6E\u5C42\u91CC\u4E5F\u6709\u8FD9\u4E24\u4E2A\u6309\u94AE\u3002
- **\u641C\u7D22\u9875\u66F4\u6E05\u723D**\uFF1A\u7D22\u5F15\u8BE6\u60C5\u6536\u6210\u4E00\u884C\u300C\u2713 \u7D22\u5F15\u5DF2\u5C31\u7EEA\uFF08N \u7BC7\uFF09\u300D\u3002

### \u4FEE\u590D
- \u53F3\u4FA7\u6ED1\u8F68\u7684\u7AE0\u8282\u540D\u88AB\u6B63\u6587\u76D6\u4F4F\uFF1A\u7EB2\u76EE\u6539\u4E3A\u8D34\u7740\u6A2A\u7EBF\u4E0A\u6CBF\u7684\u5B9E\u5E95\u8D34\u6761\uFF0C\u5BBD\u5EA6\u4E0E\u6A2A\u7EBF\u4E00\u81F4\u3002
- \u9F20\u6807\u79FB\u5230\u4E24\u5706\u70B9\u4E4B\u95F4\u7684\u7A7A\u767D\u5904\uFF0C\u4E0D\u518D\u5F39\u51FA\u65C1\u8FB9\u7AE0\u8282\u7684\u7EB2\u76EE\u3002
- \u9F20\u6807\u538B\u5728\u5706\u70B9\u4E0A\u6EDA\u6EDA\u8F6E\u65F6\u6B63\u6587\u6EDA\u4E0D\u52A8\uFF0C\u5DF2\u4FEE\u597D\u3002
- \u62D6\u52A8\u53F3\u4FA7\u6EDA\u52A8\u6761\u65F6\u4E0D\u518D\u8BEF\u89E6\u53D1\u7EB2\u76EE\u3002
`;
var CHANGELOG_CONTENT = {
  "1.1.10": CHANGELOG_1_1_10,
  "1.1.9": CHANGELOG_1_1_9,
  "1.1.8": CHANGELOG_1_1_8,
  "1.1.7": CHANGELOG_1_1_7,
  "1.1.6": CHANGELOG_1_1_6,
  "1.1.5": CHANGELOG_1_1_5,
  "1.1.4": CHANGELOG_1_1_4,
  "1.1.3": CHANGELOG_1_1_3,
  "1.1.2": CHANGELOG_1_1_2,
  "1.1.1": CHANGELOG_1_1_1,
  "1.1.0": CHANGELOG_1_1_0,
  "1.0.0": `## [1.0.0] - 2026-11-27

\u7B2C\u4E00\u4E2A\u516C\u5F00\u53D1\u5E03\u7684\u7248\u672C\u3002\u88C5\u597D\u4E4B\u540E\uFF0C\u4F60\u53EF\u4EE5\uFF1A

- **\u5728\u4FA7\u680F\u6309\u6587\u4EF6\u5939\u627E\u4E66**\uFF1A\u5DE6\u8FB9\u4E00\u680F\u5C31\u662F\u4E66\u5E93\uFF0C\u6587\u4EF6\u5939\u5C31\u662F\u5206\u7C7B\uFF0C\u6587\u4EF6\u540D\u5C31\u662F\u4E66\u540D\u3002\u9876\u4E0A\u8F93\u5165\u51E0\u4E2A\u5B57\uFF0C\u9A6C\u4E0A\u7B5B\u51FA\u60F3\u8981\u7684\u4E66\u3002\u4E66\u5E93\u53EF\u4EE5\u52A0\u597D\u51E0\u4E2A\uFF0C\u5404\u81EA\u8D77\u540D\u5B57\u3001\u6392\u987A\u5E8F\u3002
- **\u641C\u7D22\u6B63\u6587\u91CC\u7684\u5B57**\uFF1A\u4FA7\u680F\u5207\u5230\u300C\u641C\u7D22\u300D\uFF0C\u8F93\u5165\u5173\u952E\u8BCD\u5C31\u80FD\u5728\u5168\u4E66\u5E93\u91CC\u627E\uFF0C\u547D\u4E2D\u7684\u90A3\u6BB5\u8BDD\u4F1A\u9AD8\u4EAE\u3002\u591A\u4E2A\u8BCD\u7528\u7A7A\u683C\u5206\u5F00\u3002
- **\u5728\u72EC\u7ACB\u6807\u7B7E\u9875\u91CC\u8BFB\u4E66**\uFF1A\u4E00\u672C\u4E66\u4E00\u4E2A\u6807\u7B7E\u9875\uFF0C\u53EF\u4EE5\u540C\u65F6\u5F00\u597D\u51E0\u672C\u3002\u5E26\u76EE\u5F55\u9762\u677F\uFF0C\u5F00\u5408\u76EE\u5F55\u65F6\u6B63\u6587\u4E0D\u4F1A\u8DF3\u8D70\u3002
- **\u6309\u81EA\u5DF1\u7684\u4E60\u60EF\u6392\u7248**\uFF1A\u5B57\u53F7\u3001\u884C\u8DDD\u3001\u6BB5\u8DDD\u3001\u6BCF\u884C\u6700\u5BBD\u591A\u5C11\u3001\u9996\u884C\u7F29\u8FDB\u3001\u5DE6\u8FB9\u663E\u793A\u884C\u53F7\uFF0C\u90FD\u80FD\u8C03\uFF1B\u6BCF\u4E00\u9879\u540E\u9762\u6709 \u21BA\uFF0C\u968F\u65F6\u6062\u590D\u9ED8\u8BA4\u3002
- **\u77E5\u9053\u8FD8\u5269\u591A\u5C11**\uFF1A\u9605\u8BFB\u533A\u5E95\u90E8\u663E\u793A\u603B\u5B57\u6570\u3001\u6574\u672C\u8BFB\u4E86\u591A\u5C11\u3001\u8FD9\u4E00\u7AE0\u8BFB\u4E86\u591A\u5C11\uFF0C\u4E09\u9879\u53EF\u4EE5\u5206\u522B\u5173\u6389\u3002
- **\u4E0B\u6B21\u63A5\u7740\u8BFB**\uFF1A\u6BCF\u672C\u4E66\u8BFB\u5230\u54EA\u513F\u90FD\u8BB0\u7740\uFF0C\u91CD\u65B0\u6253\u5F00\u76F4\u63A5\u56DE\u5230\u90A3\u4E00\u9875\uFF1B\u300C\u9605\u8BFB\u5386\u53F2\u300D\u91CC\u662F\u6700\u8FD1\u8BFB\u8FC7\u7684\u4E66\u3002
- **\u53F3\u4FA7\u6ED1\u8F68\u4E0A\u7684\u5706\u70B9**\uFF1A\u6BCF\u4E2A\u7AE0\u8282\u5BF9\u5E94\u4E00\u4E2A\u5C0F\u5706\u70B9\uFF0C\u9F20\u6807\u505C\u4E0A\u53BB\u80FD\u770B\u5230\u7AE0\u8282\u540D\uFF0C\u4E0D\u60F3\u8981\u53EF\u4EE5\u5173\u6389\u3002
- **\u4E00\u672C\u4E66\u53EF\u4EE5\u53E6\u5F00\u4E00\u9875**\uFF1A\u5355\u51FB\u662F\u5207\u6362\u5F53\u524D\u8FD9\u672C\uFF0C\u957F\u6309\uFF08\u7535\u8111\u4E0A\u53F3\u952E\uFF09\u662F\u5728\u65B0\u6807\u7B7E\u9875\u53E6\u5F00\u4E00\u672C\u3002
- **\u4E0D\u60F3\u770B\u7684\u53EF\u4EE5\u85CF\u8D77\u6765**\uFF1A\u6574\u4E2A\u6587\u4EF6\u5939\u6216\u67D0\u4E00\u672C\u4E66\u90FD\u80FD\u5FFD\u7565\uFF0C\u4E0D\u663E\u793A\u4E5F\u4E0D\u53C2\u4E0E\u641C\u7D22\uFF0C\u968F\u65F6\u80FD\u6062\u590D\u3002
- **\u81EA\u52A8\u68C0\u67E5\u65B0\u7248\u672C**\uFF1A\u6BCF\u6B21\u542F\u52A8\u770B\u4E00\u773C GitHub\uFF0C\u6709\u65B0\u7248\u672C\u5C31\u5728\u53F3\u4E0A\u89D2\u63D0\u793A\uFF0C\u53EF\u4EE5\u4E00\u952E\u66F4\u65B0\u3001\u67E5\u770B\u6539\u4E86\u4EC0\u4E48\uFF0C\u6216\u8005\u8FD9\u4E2A\u7248\u672C\u5148\u4E0D\u63D0\u9192\u3002

### \u8BF4\u660E
- \u63D2\u4EF6\u672C\u8EAB\u4E0D\u542B\u4E66\u62A5\u6587\u6863\uFF0C\u9700\u8981 md \u683C\u5F0F\u7684\u6587\u6863\u3002800+ \u4EFD\u6574\u7406\u597D\u7684\u4E66\u53EF\u4EE5\u52A0 QQ \u7FA4 1128049033 \u4E0B\u8F7D\u3002
- \u68C0\u67E5\u66F4\u65B0\u53EA\u8BFB\u53D6\u672C\u4ED3\u5E93\u653E\u5728 GitHub \u4E0A\u7684\u516C\u5F00\u6587\u4EF6\uFF0C\u4E0D\u4E0A\u4F20\u4EFB\u4F55\u6570\u636E\u3001\u4E0D\u6536\u96C6\u7EDF\u8BA1\u4FE1\u606F\u3001\u4E0D\u52A0\u8F7D\u8FDC\u7A0B\u811A\u672C\u3002
`
};
function compareVersion(a, b) {
  var _a, _b;
  const pa = String(a || "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = (_a = pa[i]) != null ? _a : 0;
    const y = (_b = pb[i]) != null ? _b : 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    new import_obsidian8.Notice(`\u5DF2\u590D\u5236\uFF1A${text}`);
  } catch (e) {
    new import_obsidian8.Notice(`\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u8BB0\u4E0B\uFF1A${text}`);
  }
}
function renderChangelog(container, text) {
  const lines = String(text || "").split("\n");
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line === "---") continue;
    if (line.startsWith("### ")) {
      const h = container.createEl("h4", { text: line.slice(4) });
      h.addClass("ls-upd-sub");
      continue;
    }
    if (line.startsWith("## ")) {
      container.createEl("h3", { text: line.slice(3) });
      continue;
    }
    if (line.startsWith("- ")) {
      const row = container.createDiv({ cls: "ls-upd-li" });
      renderInline(row.createDiv({ cls: "ls-upd-text" }), line.slice(2));
      continue;
    }
    renderInline(container.createDiv({ cls: "ls-upd-p" }), line);
  }
}
function renderInline(parent, text) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (!part) continue;
    if (/^\*\*[^*]+\*\*$/.test(part)) {
      parent.createEl("strong", { text: part.slice(2, -2) });
    } else {
      parent.appendChild(activeDocument.createTextNode(part.replace(/`([^`]+)`/g, "$1")));
    }
  }
}
var UpdateModal = class extends import_obsidian8.Modal {
  constructor(app, plugin, version, content, opts = {}) {
    var _a;
    super(app);
    this.plugin = plugin;
    this.version = version || "";
    this.content = content || "";
    this.title = opts.title || "";
    this.historyOnly = !!opts.historyOnly;
    this.downloadVersion = opts.downloadVersion || "";
    this.onUpdate = (_a = opts.onUpdate) != null ? _a : null;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ls-update-modal");
    if (this.historyOnly) {
      contentEl.createEl("h2", { text: this.title || "\u{1F4DC} Living Stone \u5386\u53F2\u66F4\u65B0" });
      void this.renderHistory(contentEl);
      return;
    }
    contentEl.createEl("h2", { text: this.title || `\u{1F389} Living Stone \u5DF2\u66F4\u65B0\u81F3 v${this.version}` });
    const body = contentEl.createDiv({ cls: "ls-upd-body" });
    if (!this.content.trim()) {
      body.createDiv({
        cls: "ls-upd-empty",
        text: "\u6682\u65E0\u8BE5\u7248\u672C\u7684\u66F4\u65B0\u8BF4\u660E\u3002\u53EF\u67E5\u770B\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u7684\u300C\u5386\u53F2\u66F4\u65B0\u300D\uFF0C\u6216\u4ED3\u5E93\u4E2D\u7684 CHANGELOG.md\u3002"
      });
    } else {
      renderChangelog(body, this.content);
    }
    const bar = contentEl.createDiv({ cls: "ls-upd-actions" });
    const historyBtn = bar.createEl("button", { text: "\u67E5\u770B\u5386\u53F2\u66F4\u65B0" });
    historyBtn.addEventListener("click", () => {
      this.close();
      this.plugin.showUpdateHistory();
    });
    const right = bar.createDiv({ cls: "ls-upd-actions-right" });
    if (this.downloadVersion) {
      if (this.onUpdate) {
        const up = right.createEl("button", { cls: "mod-cta", text: "\u7ACB\u5373\u66F4\u65B0" });
        up.addEventListener("click", () => {
          var _a;
          const v = this.downloadVersion;
          this.close();
          (_a = this.onUpdate) == null ? void 0 : _a.call(this, v);
        });
        const link = right.createEl("button", { text: "\u6253\u5F00 Release \u9875\u9762" });
        link.addEventListener("click", () => {
          window.open(releaseUrl(this.downloadVersion), "_blank");
        });
      } else {
        const dl = right.createEl("button", { cls: "mod-cta", text: "\u524D\u5F80\u4E0B\u8F7D" });
        dl.addEventListener("click", () => {
          window.open(releaseUrl(this.downloadVersion), "_blank");
          this.close();
        });
      }
    }
    const ok = right.createEl("button", { text: "\u5173\u95ED" });
    ok.addEventListener("click", () => this.close());
  }
  async renderHistory(container) {
    const loading2 = container.createDiv({ cls: "ls-upd-empty", text: "\u6B63\u5728\u52A0\u8F7D\u5386\u53F2\u66F4\u65B0\u2026" });
    const sections = await this.plugin.fetchRemoteChangelogAll();
    loading2.remove();
    if (!sections.length) {
      container.createDiv({ cls: "ls-upd-empty", text: "\u6682\u65E0\u5386\u53F2\u66F4\u65B0\u8BB0\u5F55\u3002" });
      return;
    }
    for (const sec of sections) {
      const item = container.createDiv({ cls: "ls-upd-hist" });
      const head = item.createDiv({ cls: "ls-upd-hist-head" });
      head.createEl("strong", { text: `v${sec.version}` });
      if (sec.date) head.createSpan({ cls: "ls-upd-hist-date", text: sec.date });
      const caret = head.createSpan({ cls: "ls-upd-hist-caret", text: "\u25B8" });
      const detail = item.createDiv({ cls: "ls-upd-hist-body" });
      let open = false;
      head.addEventListener("click", () => {
        open = !open;
        caret.setText(open ? "\u25BE" : "\u25B8");
        detail.toggleClass("is-open", open);
        if (open && !detail.childElementCount) renderChangelog(detail, sec.body.join("\n"));
      });
    }
  }
  onClose() {
    this.contentEl.empty();
  }
};
var BookDocGuideModal = class extends import_obsidian8.Modal {
  constructor(app) {
    super(app);
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ls-guide-modal");
    contentEl.createEl("h2", { text: "MD \u4E66\u62A5\u6587\u6863\u5236\u4F5C\u8BF4\u660E" });
    contentEl.createEl("p", {
      cls: "ls-guide-lead",
      text: "Living Stone \u53EA\u8BA4 Markdown\uFF08.md\uFF09\u6587\u4EF6\uFF1A\u4E00\u4E2A\u6587\u4EF6\u5C31\u662F\u4E00\u672C\u4E66\uFF0C\u6587\u4EF6\u540D\u5C31\u662F\u4E66\u5E93\u91CC\u663E\u793A\u7684\u4E66\u540D\u3002\u4E0B\u9762\u662F\u6700\u7701\u4E8B\u7684\u505A\u6CD5\u3002"
    });
    const sec = (title) => {
      const h = contentEl.createEl("h3", { text: title });
      h.addClass("ls-guide-h");
      return contentEl.createDiv({ cls: "ls-guide-body" });
    };
    let box = sec("\u4E00\u3001\u653E\u6587\u4EF6");
    const ul1 = box.createEl("ul");
    ul1.createEl("li", { text: "\u6BCF\u672C\u4E66\u5355\u72EC\u4E00\u4E2A .md \u6587\u4EF6\uFF0C\u6587\u4EF6\u540D\u76F4\u63A5\u5199\u4E66\u540D\uFF0C\u4F8B\u5982\u300C\u5C5E\u7075\u4EBA\uFF08\u4E0A\u518C\uFF09.md\u300D\u3002" });
    ul1.createEl("li", {
      text: "\u628A\u6587\u4EF6\u653E\u8FDB\u540C\u4E00\u4E2A\u76EE\u5F55\uFF08\u6216\u5176\u4E0B\u7684\u5B50\u76EE\u5F55\uFF09\uFF0C\u518D\u628A\u8BE5\u76EE\u5F55\u586B\u8FDB\u300C\u4E66\u5E93\u300D\uFF1B\u5B50\u6587\u4EF6\u5939\u4F1A\u53D8\u6210\u4E66\u5E93\u91CC\u7684\u5206\u7C7B\u5C42\u7EA7\u3002"
    });
    ul1.createEl("li", { text: "\u76EE\u5F55\u5C42\u7EA7\u5EFA\u8BAE\u4E0D\u8D85\u8FC7\u4E09\u5C42\uFF0C\u592A\u6DF1\u65F6\u4FA7\u680F\u7FFB\u8D77\u6765\u8D39\u52B2\u3002" });
    ul1.createEl("li", { text: "\u6587\u4EF6\u7684\u7F16\u7801\u7528 UTF-8\uFF1B\u4E0D\u9700\u8981 front matter\uFF0C\u6709\u4E5F\u4E0D\u5F71\u54CD\u9605\u8BFB\u3002" });
    box = sec("\u4E8C\u3001\u6807\u6807\u9898");
    const ul2 = box.createEl("ul");
    ul2.createEl("li", { text: "\u7528 # / ## / ### \u6807\u5C42\u7EA7\uFF1A\u5377\u3001\u90E8\u7528 # \u6216 ##\uFF0C\u7AE0\u7528 ## \u6216 ###\uFF0C\u8282\u518D\u5F80\u4E0B\u4E00\u7EA7\u3002" });
    ul2.createEl("li", {
      text: "\u61D2\u5F97\u6253 # \u4E5F\u53EF\u4EE5\uFF1A\u6B63\u6587\u91CC\u5355\u72EC\u4E00\u884C\u7684\u300C\u7B2C\u4E00\u7AE0\u3000\u5168\u672C\u5723\u7ECF\u7684\u4E00\u5E45\u56FE\u753B\u300D\u300C\u7B2C\u4E00\u7BC7\u3001\u5E8F\u8A00\u300D\u300C\u7B2C\u4E00\u8BFE\u3000\u5723\u7ECF\u300D\u4F1A\u88AB\u81EA\u52A8\u8BA4\u6210\u7AE0\u8282\u6807\u9898\u3002"
    });
    ul2.createEl("li", { text: "\u300C\u5377\u4E00\u3000\u7075\u9B42\u4F53\u7684\u603B\u8BBA\u300D\u300C\u7B2C\u4E00\u5377 \u2026\u300D\u8FD9\u7C7B\u5355\u72EC\u4E00\u884C\u4F1A\u88AB\u8BA4\u6210\u5377\uFF0C\u5728\u76EE\u5F55\u91CC\u5355\u5217\u4E00\u5C42\u3002" });
    ul2.createEl("li", {
      text: "\u6807\u9898\u5C3D\u91CF\u77ED\uFF0840 \u5B57\u4EE5\u5185\uFF09\u4E14\u72EC\u7ACB\u6210\u884C\uFF1B\u5199\u6210\u300C\u7B2C\u4E00\u7AE0\u662F\u2026\u300D\u8FD9\u79CD\u6B63\u6587\u53E5\u5B50\u4E0D\u4F1A\u88AB\u8BEF\u8BA4\u6210\u6807\u9898\u3002"
    });
    box = sec("\u4E09\u3001\u6B63\u6587\u4E0E\u63D2\u56FE");
    const ul3 = box.createEl("ul");
    ul3.createEl("li", { text: "\u6BB5\u843D\u4E4B\u95F4\u7A7A\u4E00\u884C\uFF1B\u8FDE\u7EED\u591A\u4E2A\u7A7A\u884C\u4F1A\u88AB\u5408\u5E76\uFF0C\u4E0D\u5F71\u54CD\u6392\u7248\u3002" });
    ul3.createEl("li", { text: "\u63D2\u56FE\u7528 Obsidian \u7684\u5D4C\u5165\u5199\u6CD5 ![[\u56FE\u7247.png]]\uFF0C\u56FE\u7247\u7F3A\u5931\u65F6\u8BE5\u884C\u4F1A\u81EA\u52A8\u8DF3\u8FC7\uFF0C\u4E0D\u4F1A\u7559\u7834\u56FE\u3002" });
    ul3.createEl("li", { text: "\u300C\u4E0A\u4E00\u7BC7 \u56DE\u76EE\u5F55 \u4E0B\u4E00\u7BC7\u300D\u8FD9\u7C7B\u5BFC\u822A\u884C\u4F1A\u88AB\u81EA\u52A8\u53BB\u6389\uFF1B\u4E66\u540D\u3001\u7248\u6743\u9875\u60F3\u7559\u5C31\u6B63\u5E38\u5199\u3002" });
    ul3.createEl("li", { text: "\u6807\u9898\u91CC\u7684 **\u7C97\u4F53**\u3001==\u9AD8\u4EAE== \u7B49\u6807\u8BB0\uFF0C\u76EE\u5F55\u4E0E\u6B63\u6587\u90FD\u4F1A\u6309\u6E32\u67D3\u540E\u7684\u6837\u5B50\u663E\u793A\u3002" });
    box = sec("\u56DB\u3001\u6700\u5C0F\u793A\u4F8B");
    const pre = box.createEl("pre", { cls: "ls-guide-code" });
    pre.createEl("code", {
      text: [
        "# \u5377\u4E00\u3000\u7075\u9B42\u4F53\u7684\u603B\u8BBA",
        "",
        "## \u7B2C\u4E00\u7AE0\u3000\u5168\u672C\u5723\u7ECF\u7684\u4E00\u5E45\u56FE\u753B",
        "",
        "\u6B63\u6587\u7B2C\u4E00\u6BB5\u2026\u2026",
        "",
        "\u6B63\u6587\u7B2C\u4E8C\u6BB5\u2026\u2026",
        "",
        "## \u7B2C\u4E8C\u7AE0\u3000\u4EBA\u7684\u4E09\u90E8\u5206",
        "",
        "\u6B63\u6587\u2026\u2026",
        "",
        "### \u4E00\u3001\u7075",
        "",
        "\u6B63\u6587\u2026\u2026"
      ].join("\n")
    });
    box = sec("\u4E94\u3001\u505A\u5B8C\u4E4B\u540E");
    const ul5 = box.createEl("ul");
    ul5.createEl("li", { text: "\u56DE\u5230\u63D2\u4EF6\u8BBE\u7F6E\uFF0C\u5728\u300C\u4E66\u5E93\u300D\u91CC\u6DFB\u52A0\u521A\u624D\u7684\u76EE\u5F55\uFF1B\u5DE6\u4FA7\u680F\u7ACB\u523B\u80FD\u770B\u5230\u4E66\u76EE\u4E0E\u76EE\u5F55\u6811\u3002" });
    ul5.createEl("li", { text: "\u4E66\u540D\u4E0D\u5BF9\u3001\u5206\u7C7B\u592A\u4E71\uFF0C\u591A\u534A\u662F\u76EE\u5F55\u586B\u5230\u4E86\u5B50\u5C42\uFF1A\u628A\u4E0A\u4E00\u7EA7\u76EE\u5F55\u4E5F\u52A0\u8FDB\u53BB\u5373\u53EF\u3002" });
    ul5.createEl("li", { text: "\u4E0D\u60F3\u770B\u5230\u67D0\u672C\u4E66\u6216\u67D0\u4E2A\u6587\u4EF6\u5939\uFF0C\u7528\u4E66\u884C / \u76EE\u5F55\u884C\u672B\u5C3E\u7684\u5FFD\u7565\u6309\u94AE\uFF0C\u968F\u65F6\u53EF\u6062\u590D\u3002" });
    const foot = contentEl.createDiv({ cls: "ls-guide-foot" });
    foot.createDiv({
      cls: "ls-guide-tip",
      text: `\u61D2\u5F97\u81EA\u5DF1\u505A\uFF1F\u52A0 QQ \u7FA4 ${QQ_GROUP} \u53EF\u76F4\u63A5\u4E0B\u8F7D 800+ \u4EFD\u5DF2\u6574\u7406\u597D\u7684 md \u4E66\u62A5\u6587\u6863\u3002`
    });
    const copy = foot.createEl("button", { cls: "mod-cta", text: `\u590D\u5236\u7FA4\u53F7 ${QQ_GROUP}` });
    copy.addEventListener("click", () => void copyText(QQ_GROUP));
    const ok = foot.createEl("button", { text: "\u77E5\u9053\u4E86" });
    ok.addEventListener("click", () => this.close());
  }
  onClose() {
    this.contentEl.empty();
  }
};
async function fetchRemote(file) {
  try {
    const res = await (0, import_obsidian8.requestUrl)({ url: UPDATE_BASE + file, method: "GET", throw: false });
    if (!res || res.status !== 200) return null;
    return res;
  } catch (e) {
    return null;
  }
}

// src/settings.ts
var INTRO = "\u5DE6\u4FA7\u680F\u5206\u300C\u4E66\u5E93\u300D\u300C\u641C\u7D22\u300D\u300C\u6807\u8BB0\u300D\u4E09\u4E2A\u5B50\u9875\uFF1A\u4E66\u5E93\u6309\u76EE\u5F55\u6D4F\u89C8\u3001\u8F93\u5165\u5373\u7B5B\u9009\u4E66\u540D\uFF1B\u641C\u7D22\u9875\u9ED8\u8BA4\u5168\u6587\u68C0\u7D22\u6B63\u6587\uFF08\u7A7A\u683C\u5206\u9694\u591A\u4E2A\u5173\u952E\u8BCD\uFF09\uFF1B\u6807\u8BB0\u9875\u6C47\u603B\u5168\u5E93\u7684\u9AD8\u4EAE\u4E0E\u4E0B\u5212\u7EBF\uFF0C\u53EF\u6279\u91CF\u6E05\u7406\u3002\u9605\u8BFB\u5668\u5728\u6807\u7B7E\u9875\u3002\u547D\u4EE4\u9762\u677F\u91CC\u641C\u300CLiving Stone\u300D\u53EF\u4EE5\u968F\u65F6\u5355\u72EC\u6253\u5F00\u3002";
var ROOTS_DESC = "\u5E93\u5185\u76F8\u5BF9\u8DEF\u5F84\uFF1B\u53EF\u4EE5\u6DFB\u52A0\u591A\u4E2A\u6839\u76EE\u5F55\uFF0C\u5404\u76EE\u5F55\u4E0B\u7684 Markdown \u90FD\u4F1A\u5E76\u5165\u540C\u4E00\u4E2A\u4E66\u5E93\u3002\u5B50\u6587\u4EF6\u5939\u81EA\u52A8\u8BC6\u522B\u4E3A\u5206\u7C7B\u3002";
var IGNORE_DESC = "\u88AB\u5FFD\u7565\u7684\u76EE\u5F55\u6216\u5355\u672C\u4E66\u90FD\u4E0D\u8FDB\u7D22\u5F15\uFF1A\u5DE6\u4FA7\u4E66\u5E93\u770B\u4E0D\u5230\uFF0C\u68C0\u7D22\u4E5F\u4E0D\u4F1A\u547D\u4E2D\u3002\u76EE\u5F55\u53EF\u591A\u4E2A\uFF0C\u4E66\u4E5F\u53EF\u4EE5\u4E00\u672C\u4E00\u672C\u5355\u72EC\u5FFD\u7565\u3002";
var TYPO_DESC = "\u9605\u8BFB\u5668\u91CC\u7684\u300C\u9605\u8BFB\u8BBE\u7F6E\u300D\u9762\u677F\u4E0E\u8FD9\u91CC\u6539\u7684\u662F\u540C\u4E00\u5957\u8BBE\u7F6E\uFF0C\u884C\u672B\u7684 \u21BA \u5206\u522B\u6062\u590D\u5404\u9879\u9ED8\u8BA4\u503C\u3002";
var MARK_DESC = "\u6807\u8BB0\u5217\u8868\uFF08\u4FA7\u680F\u300C\u6807\u8BB0\u300D\u9875\u3001\u9605\u8BFB\u5668\u76EE\u5F55\u91CC\u7684\u300C\u6807\u8BB0\u300D\u9875\u7B7E\uFF09\u9ED8\u8BA4\u53EA\u8BA4\u9AD8\u4EAE\u4E0E\u4E0B\u5212\u7EBF\u3002\u52A0\u7C97\u3001\u5220\u9664\u7EBF\u8981\u4E0D\u8981\u4E00\u8D77\u5217\u51FA\u6765\uFF0C\u5728\u8FD9\u91CC\u5355\u72EC\u6253\u5F00\u3002";
var TYPO_ROWS = {
  fontSize: { field: "fontSize", min: 13, max: 28, step: 1 },
  lineHeight: { field: "lineHeight", min: 1.3, max: 2.6, step: 0.1 },
  paragraphGap: { field: "paragraphGap", min: 0, max: 1.8, step: 0.05 }
};
var ROWS = {
  mdDoc: { name: "\u9700\u8981 md \u683C\u5F0F\u7684\u4E66\u62A5\u6587\u6863", desc: MD_DOC_TIP },
  onboarding: {
    name: "\u65B0\u624B\u5F15\u5BFC",
    desc: "\u56FE\u6587\u8FC7\u4E00\u904D\u4E66\u5E93\u3001\u68C0\u7D22\u4E0E\u9605\u8BFB\u5668\uFF0C\u6BCF\u4E00\u6B65\u90FD\u80FD\u70B9\u4E00\u70B9\u8BD5\u8BD5\u3002\u7B2C\u4E00\u6B21\u5B89\u88C5\u4F1A\u81EA\u52A8\u5F39\u51FA\uFF0C\u4E4B\u540E\u53EF\u4EE5\u5728\u8FD9\u91CC\u91CD\u770B\u3002"
  },
  searchIndex: {
    name: "\u5168\u6587\u68C0\u7D22\u7D22\u5F15",
    desc: "\u9996\u6B21\u5B89\u88C5\u540E\u4F1A\u5728\u540E\u53F0\u81EA\u52A8\u5EFA\u7ACB\u3002\u4E0B\u9762\u53EF\u4EE5\u770B\u5230\u5EFA\u7ACB\u8FDB\u5EA6\u3001\u7BC7\u6570\u3001\u5360\u7528\u7A7A\u95F4\u548C\u66F4\u65B0\u65F6\u95F4\uFF0C\u4E5F\u53EF\u4EE5\u624B\u52A8\u91CD\u65B0\u5EFA\u7ACB\u3002"
  },
  coverSize: {
    name: "\u300C\u6B63\u5728\u9605\u8BFB\u300D\u5C01\u9762\u5927\u5C0F",
    desc: "\u4FA7\u680F\u9876\u90E8\u300C\u6B63\u5728\u9605\u8BFB\u300D\u4E66\u67B6\u91CC\u5C01\u9762\u7684\u5C3A\u5BF8\u3002\u4E66\u67B6\u9ED8\u8BA4\u5C55\u5F00\uFF0C\u70B9\u4E66\u884C\u53F3\u4FA7\u7684 \u22EF \u53EF\u4EE5\u628A\u4E66\u52A0\u8FDB\u53BB\u3002"
  },
  fontSize: {
    name: "\u6B63\u6587\u5B57\u53F7",
    desc: `\u6B63\u6587\u6587\u5B57\u5927\u5C0F\uFF0C\u5355\u4F4D px\u3002\u9ED8\u8BA4 ${DEFAULT_SETTINGS.fontSize}px\u3002`
  },
  lineHeight: {
    name: "\u884C\u8DDD",
    desc: `\u6BB5\u843D\u5185\u90E8\u7684\u758F\u5BC6\u3002\u957F\u6587\u5EFA\u8BAE 1.8\u20132.0\uFF0C\u9ED8\u8BA4 ${DEFAULT_SETTINGS.lineHeight}\u3002`
  },
  paragraphGap: {
    name: "\u6BB5\u95F4\u8DDD",
    desc: `\u6BB5\u4E0E\u6BB5\u4E4B\u95F4\u7684\u8DDD\u79BB\uFF0C\u5355\u4F4D em\u3002\u9ED8\u8BA4 ${DEFAULT_SETTINGS.paragraphGap}em\uFF0C\u5F00\u542F\u9996\u884C\u7F29\u8FDB\u65F6\u53EF\u4EE5\u8C03\u5C0F\u4E00\u4E9B\u3002`
  },
  contentWidth: {
    name: "\u7248\u5FC3\u5BBD\u5EA6",
    desc: `\u6B63\u6587\u6700\u5927\u5BBD\u5EA6\uFF0C\u5355\u4F4D px\u3002\u7A84\u4E00\u4E9B\u66F4\u9002\u5408\u957F\u6587\u9605\u8BFB\uFF0C\u9ED8\u8BA4 ${DEFAULT_SETTINGS.contentWidth}px\u3002`
  },
  fullWidth: { name: "\u4E0D\u9650\u5236\u884C\u5BBD", desc: "\u5F00\u542F\u540E\u6B63\u6587\u6A2A\u8DE8\u6574\u4E2A\u6807\u7B7E\u9875\uFF1B\u5173\u95ED\u65F6\u6309\u4E0A\u9762\u7684\u300C\u7248\u5FC3\u5BBD\u5EA6\u300D\u9650\u5236\u3002" },
  indent: { name: "\u9996\u884C\u7F29\u8FDB\u4E24\u5B57", desc: "\u4E2D\u6587\u957F\u6587\u6309\u4F20\u7EDF\u6392\u7248\u7F29\u8FDB\u3002" },
  lineNumbers: {
    name: "\u663E\u793A\u884C\u53F7",
    desc: "\u5728\u6B63\u6587\u5DE6\u4FA7\u663E\u793A\u81EA\u7136\u6BB5\u7F16\u53F7\uFF08\u6BB5\u843D\u3001\u6807\u9898\u3001\u5F15\u7528\u3001\u5217\u8868\u3001\u4EE3\u7801\u5757\uFF09\u3002\u53F7\u7801\u4E0D\u8FDB\u5165\u6587\u5B57\uFF0C\u9009\u4E2D\u590D\u5236\u65F6\u4E0D\u4F1A\u88AB\u5E26\u4E0A\u3002"
  },
  tocVisible: {
    name: "\u8FDB\u5165\u9605\u8BFB\u65F6\u5C55\u5F00\u76EE\u5F55",
    desc: "\u5173\u95ED\u540E\uFF0C\u6253\u5F00\u6587\u7AE0\u9ED8\u8BA4\u9690\u85CF\u76EE\u5F55\u9762\u677F\uFF0C\u53EF\u7528\u9605\u8BFB\u5668\u5DE5\u5177\u680F\u7684\u76EE\u5F55\u6309\u94AE\u4E34\u65F6\u5C55\u5F00\u3002"
  },
  historyLimit: {
    name: "\u9605\u8BFB\u5386\u53F2\u4FDD\u7559\u672C\u6570",
    desc: "\u8BB0\u4F4F\u6700\u8FD1\u8BFB\u8FC7\u54EA\u4E9B\u4E66\u4EE5\u53CA\u8BFB\u5230\u54EA\u91CC\uFF1B\u8D85\u51FA\u672C\u6570\u540E\u6700\u65E7\u7684\u8BB0\u5F55\u4F1A\u88AB\u6E05\u6389\uFF085\u2013200 \u672C\uFF09\u3002"
  },
  railDots: {
    name: "\u663E\u793A\u6ED1\u8F68\u5706\u70B9",
    desc: "\u5728\u6B63\u6587\u53F3\u4FA7\u7684\u6EDA\u52A8\u6ED1\u8F68\u4E0A\uFF0C\u4E3A\u6BCF\u4E2A\u7EB2\u76EE\u6807\u9898\u6807\u4E00\u4E2A\u5706\u70B9\uFF1B\u4E0E\u76EE\u5F55\u9762\u677F\u662F\u5426\u5C55\u5F00\u65E0\u5173\u3002"
  },
  noteBold: {
    name: "\u6807\u8BB0\u91CC\u4E5F\u5217\u51FA\u52A0\u7C97",
    desc: "\u9ED8\u8BA4\u53EA\u5217\u9AD8\u4EAE\u4E0E\u4E0B\u5212\u7EBF\uFF08\u4FA7\u680F\u300C\u6807\u8BB0\u300D\u9875\u3001\u9605\u8BFB\u5668\u76EE\u5F55\u91CC\u7684\u300C\u6807\u8BB0\u300D\u9875\u7B7E\u90FD\u662F\uFF09\u3002\u52A0\u7C97\u5728\u957F\u6587\u91CC\u592A\u5E38\u89C1\uFF0C\u6253\u5F00\u540E\u5217\u8868\u4F1A\u957F\u5F88\u591A\u3002"
  },
  noteStrike: {
    name: "\u6807\u8BB0\u91CC\u4E5F\u5217\u51FA\u5220\u9664\u7EBF",
    desc: "\u540C\u4E0A\u3002\u5220\u9664\u7EBF\u591A\u534A\u662F\u6539\u7A3F\u7559\u4E0B\u7684\u75D5\u8FF9\uFF0C\u9ED8\u8BA4\u4E0D\u5217\uFF1B\u9700\u8981\u6E05\u7406\u65F6\u6253\u5F00\u5C31\u80FD\u770B\u5230\u5E76\u6279\u91CF\u5220\u6389\u3002"
  },
  autoCheck: {
    name: "\u81EA\u52A8\u68C0\u67E5\u66F4\u65B0",
    desc: "\u6BCF\u6B21\u542F\u52A8 Obsidian \u65F6\u90FD\u4F1A\u68C0\u67E5\u4E00\u6B21\u4E91\u7AEF\u7248\u672C\uFF0C\u53D1\u73B0\u65B0\u7248\u672C\u5C31\u5728\u53F3\u4E0A\u89D2\u63D0\u793A\uFF0C\u70B9\u300C\u7ACB\u5373\u66F4\u65B0\u300D\u5373\u53EF\u4E0B\u8F7D\u5E76\u8986\u76D6\u63D2\u4EF6\u6587\u4EF6\uFF08\u6821\u9A8C\u4E0D\u901A\u8FC7\u4F1A\u81EA\u52A8\u56DE\u6EDA\uFF09\u3002\u5173\u95ED\u540E\u4ECD\u53EF\u5728\u4E0B\u65B9\u624B\u52A8\u68C0\u67E5\u3002"
  },
  checkNow: {
    name: "\u68C0\u67E5\u66F4\u65B0",
    desc: (v) => `\u5F53\u524D\u5DF2\u5B89\u88C5\u7248\u672C\uFF1Av${v}\u3002\u70B9\u51FB\u5373\u62C9\u53D6\u4E91\u7AEF\u6700\u65B0\u7248\u672C\u53F7\u505A\u6BD4\u5BF9\u3002`
  },
  currentChangelog: {
    name: "\u5F53\u524D\u7248\u672C\u66F4\u65B0\u8BF4\u660E",
    desc: (v) => `\u67E5\u770B v${v} \u7684\u66F4\u65B0\u5185\u5BB9\u3002`
  },
  history: { name: "\u5386\u53F2\u66F4\u65B0", desc: "\u67E5\u770B\u6240\u6709\u5386\u53F2\u7248\u672C\u7684\u66F4\u65B0\u5185\u5BB9\u3002" }
};
var LibrarySettingTab = class extends import_obsidian9.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.unsubIndexStatus = null;
    this.plugin = plugin;
  }
  hide() {
    var _a;
    (_a = this.unsubIndexStatus) == null ? void 0 : _a.call(this);
    this.unsubIndexStatus = null;
    super.hide();
  }
  typography() {
    var _a;
    for (const leaf of this.app.workspace.getLeavesOfType("living-stone-reader")) {
      const v = leaf.view;
      (_a = v.applyTypography) == null ? void 0 : _a.call(v);
    }
  }
  async save() {
    await this.plugin.saveSettings();
    this.typography();
  }
  rail() {
    var _a;
    for (const leaf of this.app.workspace.getLeavesOfType("living-stone-reader")) {
      const v = leaf.view;
      (_a = v.applyRailSetting) == null ? void 0 : _a.call(v);
    }
  }
  desc(parent, text) {
    return parent.createEl("p", { cls: "setting-item-description ls-desc", text });
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("ls-settings");
    this.desc(containerEl, INTRO);
    this.row(containerEl, "mdDoc");
    this.row(containerEl, "onboarding");
    new import_obsidian9.Setting(containerEl).setName("\u4E66\u5E93").setHeading();
    this.desc(containerEl, ROOTS_DESC);
    this.renderRootsCard(containerEl);
    this.row(containerEl, "coverSize");
    new import_obsidian9.Setting(containerEl).setName("\u5FFD\u7565\u7684\u6587\u4EF6\u5939\u4E0E\u4E66").setHeading();
    this.desc(containerEl, IGNORE_DESC);
    this.renderIgnoreCard(containerEl);
    new import_obsidian9.Setting(containerEl).setName("\u641C\u7D22").setHeading();
    this.row(containerEl, "searchIndex");
    new import_obsidian9.Setting(containerEl).setName("\u6392\u7248").setHeading();
    this.desc(containerEl, TYPO_DESC);
    this.row(containerEl, "fontSize");
    this.row(containerEl, "lineHeight");
    this.row(containerEl, "paragraphGap");
    this.row(containerEl, "contentWidth");
    this.row(containerEl, "fullWidth");
    this.row(containerEl, "indent");
    this.row(containerEl, "lineNumbers");
    new import_obsidian9.Setting(containerEl).setName("\u9605\u8BFB").setHeading();
    this.row(containerEl, "tocVisible");
    this.row(containerEl, "historyLimit");
    this.row(containerEl, "railDots");
    new import_obsidian9.Setting(containerEl).setName("\u6807\u8BB0").setHeading();
    this.desc(containerEl, MARK_DESC);
    this.row(containerEl, "noteBold");
    this.row(containerEl, "noteStrike");
    new import_obsidian9.Setting(containerEl).setName("\u66F4\u65B0").setHeading();
    this.row(containerEl, "autoCheck");
    this.row(containerEl, "checkNow");
    this.row(containerEl, "currentChangelog");
    this.row(containerEl, "history");
  }
  /**
   * 声明式设置（Obsidian 1.13+）：返回定义后，Obsidian 会按定义渲染并把这些行纳入设置搜索，
   * 此时 display() 不再被调用。更老的版本仍然走 display()。
   */
  getSettingDefinitions() {
    this.containerEl.addClass("ls-settings");
    const row = (id) => ({
      name: ROWS[id].name,
      desc: this.rowDesc(id),
      render: (setting) => this.wire(id, setting)
    });
    return [
      { name: "\u4F7F\u7528\u8BF4\u660E", desc: INTRO },
      row("mdDoc"),
      row("onboarding"),
      {
        type: "group",
        heading: "\u4E66\u5E93",
        items: [
          {
            name: "\u4E66\u5E93\u4F4D\u7F6E",
            desc: ROOTS_DESC,
            render: (setting) => {
              setting.settingEl.addClass("ls-def-card");
              this.renderRootsCard(setting.settingEl);
            }
          },
          row("coverSize")
        ]
      },
      {
        type: "group",
        heading: "\u5FFD\u7565\u7684\u6587\u4EF6\u5939\u4E0E\u4E66",
        items: [
          {
            name: "\u5FFD\u7565\u6E05\u5355",
            desc: IGNORE_DESC,
            render: (setting) => {
              setting.settingEl.addClass("ls-def-card");
              this.renderIgnoreCard(setting.settingEl);
            }
          }
        ]
      },
      {
        type: "group",
        heading: "\u641C\u7D22",
        items: [row("searchIndex")]
      },
      {
        type: "group",
        heading: "\u6392\u7248",
        items: [
          row("fontSize"),
          row("lineHeight"),
          row("paragraphGap"),
          row("contentWidth"),
          row("fullWidth"),
          row("indent"),
          row("lineNumbers")
        ]
      },
      {
        type: "group",
        heading: "\u9605\u8BFB",
        items: [row("tocVisible"), row("historyLimit"), row("railDots")]
      },
      {
        type: "group",
        heading: "\u6807\u8BB0",
        items: [{ name: "\u6807\u8BB0\u5217\u8868", desc: MARK_DESC }, row("noteBold"), row("noteStrike")]
      },
      {
        type: "group",
        heading: "\u66F4\u65B0",
        items: [row("autoCheck"), row("checkNow"), row("currentChangelog"), row("history")]
      }
    ];
  }
  /** 设置页刷新：声明式模式下走 update() 重绘，老版本退回 display() */
  refresh() {
    if ((0, import_obsidian9.requireApiVersion)("1.13.0") && Array.isArray(this.settingItems) && this.settingItems.length) {
      this.update();
      return;
    }
    this.display();
  }
  rowDesc(id) {
    var _a, _b;
    const d = ROWS[id].desc;
    return typeof d === "function" ? d((_b = (_a = this.plugin.manifest) == null ? void 0 : _a.version) != null ? _b : "") : d;
  }
  /** display() 用：建一行并接线 */
  row(parent, id) {
    const setting = new import_obsidian9.Setting(parent).setName(ROWS[id].name).setDesc(this.rowDesc(id));
    this.wire(id, setting);
  }
  /** 所有行的控件接线都收在这里，display() 与声明式定义共用 */
  wire(id, setting) {
    const s = this.plugin.settings;
    switch (id) {
      case "mdDoc":
        setting.addButton(
          (b) => b.setButtonText(`\u590D\u5236\u7FA4\u53F7 ${QQ_GROUP}`).setTooltip("\u590D\u5236 QQ \u7FA4\u53F7\uFF0C\u53BB\u7FA4\u91CC\u4E0B\u8F7D md \u6587\u6863").setCta().onClick(() => void copyText(QQ_GROUP))
        ).addButton(
          (b) => b.setButtonText("MD\u6587\u6863\u5236\u4F5C\u8BF4\u660E").setTooltip("\u67E5\u770B\u4E66\u62A5\u6587\u6863\u7684\u683C\u5F0F\u8981\u6C42\u4E0E\u5236\u4F5C\u65B9\u6CD5").onClick(() => new BookDocGuideModal(this.app).open())
        );
        return;
      case "onboarding":
        setting.addButton(
          (b) => b.setButtonText("\u67E5\u770B\u65B0\u624B\u5F15\u5BFC").setTooltip("\u56FE\u6587\u8FC7\u4E00\u904D\u4E66\u5E93\u3001\u68C0\u7D22\u4E0E\u9605\u8BFB\u5668\uFF0C\u53EF\u4EE5\u8FB9\u770B\u8FB9\u70B9").onClick(() => this.plugin.showOnboarding())
        );
        return;
      case "searchIndex":
        setting.settingEl.addClass("ls-def-card");
        this.renderIndexCard(setting.settingEl);
        return;
      case "coverSize":
        setting.addDropdown(
          (d) => {
            var _a;
            return d.addOptions({ s: "\u5C0F", m: "\u4E2D", l: "\u5927" }).setValue((_a = this.plugin.settings.coverSize) != null ? _a : "m").onChange((v) => void this.plugin.setCoverSize(v === "s" || v === "l" ? v : "m"));
          }
        );
        return;
      case "fontSize":
      case "lineHeight":
      case "paragraphGap":
        this.wireTypo(setting, id);
        return;
      case "contentWidth":
        setting.addSlider(
          (sl) => sl.setLimits(560, 1e3, 20).setValue(s.contentWidth).onChange(async (v) => {
            this.plugin.settings.contentWidth = v;
            await this.save();
          })
        ).addExtraButton((b) => {
          b.setTooltip("\u6062\u590D\u9ED8\u8BA4\u7248\u5FC3\u5BBD\u5EA6").onClick(() => {
            this.plugin.settings.contentWidth = DEFAULT_SETTINGS.contentWidth;
            void this.plugin.saveSettings().then(() => {
              this.typography();
              this.refresh();
            });
          });
          setPluginIcon(b.extraSettingsEl, "rotate-ccw", "\u21BA");
        });
        return;
      case "fullWidth":
      case "indent":
      case "lineNumbers":
      case "tocVisible":
      case "railDots":
      case "noteBold":
      case "noteStrike":
      case "autoCheck":
        this.wireBool(setting, id);
        return;
      case "historyLimit":
        setting.addSlider(
          (sl) => {
            var _a;
            return sl.setLimits(5, 200, 1).setValue((_a = s.historyLimit) != null ? _a : DEFAULT_SETTINGS.historyLimit).onChange(async (v) => {
              this.plugin.settings.historyLimit = v;
              this.plugin.trimHistory();
              await this.plugin.saveSettings();
            });
          }
        ).addExtraButton((b) => {
          b.setTooltip(`\u6062\u590D\u9ED8\u8BA4\u9605\u8BFB\u5386\u53F2\u4FDD\u7559\u672C\u6570\uFF08${DEFAULT_SETTINGS.historyLimit}\uFF09`).onClick(() => {
            this.plugin.resetHistoryLimit();
            void this.plugin.saveSettings().then(() => this.refresh());
          });
          setPluginIcon(b.extraSettingsEl, "rotate-ccw", "\u21BA");
        });
        return;
      case "checkNow":
        setting.addButton(
          (b) => b.setButtonText("\u7ACB\u5373\u68C0\u67E5\u66F4\u65B0").setCta().onClick(async () => {
            b.setDisabled(true);
            b.setButtonText("\u68C0\u67E5\u4E2D\u2026");
            await this.plugin.checkForUpdate(true);
            b.setDisabled(false);
            b.setButtonText("\u7ACB\u5373\u68C0\u67E5\u66F4\u65B0");
          })
        );
        return;
      case "currentChangelog":
        setting.addButton(
          (b) => b.setButtonText("\u67E5\u770B").onClick(() => void this.plugin.showCurrentChangelog())
        );
        return;
      case "history":
        setting.addButton(
          (b) => b.setButtonText("\u67E5\u770B\u5386\u53F2\u66F4\u65B0").onClick(() => this.plugin.showUpdateHistory())
        );
        return;
    }
  }
  /** 滑块 + 行末 ↺：三个数值项结构一致，重置只影响自己这一项 */
  wireTypo(setting, id) {
    const { field, min, max, step } = TYPO_ROWS[id];
    setting.addSlider(
      (sl) => sl.setLimits(min, max, step).setValue(this.plugin.settings[field]).onChange(async (v) => {
        this.plugin.settings[field] = v;
        await this.save();
      })
    ).addExtraButton((b) => {
      b.setTooltip(`\u6062\u590D\u9ED8\u8BA4${ROWS[id].name}`).onClick(() => {
        this.plugin.settings[field] = TYPO_DEFAULTS[field];
        void this.plugin.saveSettings().then(() => {
          this.typography();
          this.refresh();
        });
      });
      setPluginIcon(b.extraSettingsEl, "rotate-ccw", "\u21BA");
    });
  }
  /** 开关：默认值不同（railDots / autoCheckUpdate 默认是开），副作用也各自不同 */
  wireBool(setting, id) {
    const s = this.plugin.settings;
    const value = id === "railDots" ? s.railDots !== false : id === "autoCheck" ? s.autoCheckUpdate !== false : !!s[id];
    setting.addToggle(
      (t) => t.setValue(value).onChange(async (v) => {
        if (id === "railDots") s.railDots = v;
        else if (id === "autoCheck") {
          s.autoCheckUpdate = v;
          if (v) s.dismissedVersion = "";
        } else s[id] = v;
        if (id === "tocVisible" || id === "autoCheck") await this.plugin.saveSettings();
        else await this.save();
        if (id === "railDots") this.rail();
        if (id === "noteBold" || id === "noteStrike") this.markKinds();
      })
    );
  }
  /**
   * 改了「标记也认加粗 / 删除线」：重画侧栏与阅读器目录。
   * 勾上新的一种时磁盘缓存里没有这一层（默认不存加粗），得让索引重扫一轮，
   * 否则标记页会显示成「一处都没有」。
   */
  markKinds() {
    var _a, _b;
    const rescanning = ((_a = this.plugin.marksIndex) == null ? void 0 : _a.kindsChanged()) === true;
    this.plugin.refreshViews();
    for (const leaf of this.app.workspace.getLeavesOfType("living-stone-reader")) {
      const v = leaf.view;
      (_b = v.applyMarkKinds) == null ? void 0 : _b.call(v);
    }
    if (rescanning) new import_obsidian9.Notice("\u6807\u8BB0\u8303\u56F4\u53D8\u4E86\uFF0C\u6B63\u5728\u540E\u53F0\u91CD\u65B0\u626B\u63CF\u4E66\u5E93");
  }
  /** vault 里所有出现过的目录（库内相对路径）及文件数，给书库路径输入做补全 */
  vaultDirs() {
    var _a, _b, _c, _d;
    return foldersFromFiles((_d = (_c = (_b = (_a = this.plugin.app) == null ? void 0 : _a.vault) == null ? void 0 : _b.getFiles) == null ? void 0 : _c.call(_b)) != null ? _d : []);
  }
  /**
   * 搜索索引卡片：侧栏只保留「已就绪（N 篇）」一句话，
   * 篇数之外的体积、更新时间与更新入口都收在这里。
   */
  renderIndexCard(parent) {
    var _a, _b, _c;
    const card = parent.createDiv({ cls: "ls-card ls-index-card" });
    const head = card.createDiv({ cls: "ls-index-head" });
    head.createSpan({ cls: "ls-index-title", text: "\u6B63\u6587\u68C0\u7D22\u7D22\u5F15" });
    const actions = head.createDiv({ cls: "ls-index-actions" });
    const incremental = actions.createEl("button", {
      cls: "ls-card-btn ls-index-update",
      text: "\u589E\u91CF\u66F4\u65B0",
      attr: { "aria-label": "\u53EA\u66F4\u65B0\u4FEE\u6539\u8FC7\u7684\u6587\u6863", title: "\u53EA\u91CD\u65B0\u8BFB\u53D6\u4FEE\u6539\u8FC7\u7684\u6587\u6863" }
    });
    const rebuild = actions.createEl("button", {
      cls: "ls-card-btn ls-index-rebuild",
      text: "\u5168\u90E8\u91CD\u5EFA",
      attr: { "aria-label": "\u5168\u90E8\u91CD\u65B0\u751F\u6210\u7D22\u5F15", title: "\u6E05\u7A7A\u540E\u91CD\u65B0\u8BFB\u53D6\u6240\u6709\u6B63\u6587" }
    });
    const stateEl = card.createDiv({ cls: "ls-search-index-state" });
    const unavailable = {
      state: "unavailable",
      done: 0,
      total: 0,
      docs: 0,
      bytes: 0,
      builtAt: 0
    };
    let updating = null;
    const showState = (s) => {
      let text;
      if (s.state === "building") {
        const pct = s.total ? Math.round(s.done / s.total * 100) : 0;
        text = `\u6B63\u5728\u5EFA\u7ACB\uFF1A${s.done} / ${s.total}\uFF08${pct}%\uFF09\u2026`;
      } else if (s.state === "ready") {
        text = `\u5DF2\u5C31\u7EEA\uFF1A${s.docs} \u7BC7${formatIndexInfo(s)} \u2014\u2014 \u68C0\u7D22\u4F1A\u66F4\u5FEB`;
      } else if (s.state === "unavailable") {
        text = "\u4E0D\u53EF\u7528\uFF0C\u68C0\u7D22\u4F1A\u626B\u63CF\u5168\u5E93\uFF08\u7ED3\u679C\u4E0D\u53D7\u5F71\u54CD\uFF09";
      } else {
        text = "\u5C1A\u672A\u5EFA\u7ACB\uFF08\u542F\u52A8\u540E\u4F1A\u5728\u540E\u53F0\u81EA\u52A8\u5EFA\u7ACB\uFF09";
      }
      stateEl.setText(text);
      stateEl.className = "ls-search-index-state is-" + s.state;
      const busy = !!updating || s.state === "building";
      incremental.disabled = busy;
      rebuild.disabled = busy;
      incremental.setText(
        updating === "inc" || !updating && s.state === "building" ? "\u66F4\u65B0\u4E2D\u2026" : "\u589E\u91CF\u66F4\u65B0"
      );
      rebuild.setText(updating === "full" ? "\u91CD\u5EFA\u4E2D\u2026" : "\u5168\u90E8\u91CD\u5EFA");
    };
    const run = (mode) => {
      var _a2, _b2, _c2, _d, _e;
      if (updating || ((_b2 = (_a2 = this.plugin.searchIndex) == null ? void 0 : _a2.getStatus) == null ? void 0 : _b2.call(_a2).state) === "building") return;
      updating = mode;
      showState((_e = (_d = (_c2 = this.plugin.searchIndex) == null ? void 0 : _c2.getStatus) == null ? void 0 : _d.call(_c2)) != null ? _e : unavailable);
      const task = mode === "inc" ? this.plugin.updateIndex() : this.plugin.rebuildIndex();
      void Promise.resolve(task).then(() => {
        var _a3, _b3, _c3, _d2, _e2;
        updating = null;
        (_b3 = (_a3 = this.plugin).refreshViews) == null ? void 0 : _b3.call(_a3);
        showState((_e2 = (_d2 = (_c3 = this.plugin.searchIndex) == null ? void 0 : _c3.getStatus) == null ? void 0 : _d2.call(_c3)) != null ? _e2 : unavailable);
      }).catch((e) => {
        var _a3, _b3, _c3;
        console.warn(`[Living Stone] ${mode === "inc" ? "\u589E\u91CF\u66F4\u65B0" : "\u5168\u90E8\u91CD\u5EFA"}\u7D22\u5F15\u5931\u8D25`, e);
        updating = null;
        showState((_c3 = (_b3 = (_a3 = this.plugin.searchIndex) == null ? void 0 : _a3.getStatus) == null ? void 0 : _b3.call(_a3)) != null ? _c3 : unavailable);
      });
    };
    incremental.addEventListener("click", () => run("inc"));
    rebuild.addEventListener("click", () => run("full"));
    (_a = this.unsubIndexStatus) == null ? void 0 : _a.call(this);
    this.unsubIndexStatus = (_c = (_b = this.plugin.searchIndex) == null ? void 0 : _b.subscribe(showState)) != null ? _c : null;
    if (!this.unsubIndexStatus) showState(unavailable);
  }
  /** 书库根目录：可增删、起名、调顺序；改动即重建索引 */
  renderRootsCard(parent) {
    var _a;
    const roots = this.plugin.settings.dataRoots.slice();
    const dirs = this.vaultDirs();
    const names = ((_a = this.plugin.settings.dataRootNames) != null ? _a : []).slice();
    const card = parent.createDiv({ cls: "ls-card ls-roots" });
    const head = card.createDiv({ cls: "ls-roots-head" });
    const headText = head.createDiv({ cls: "ls-roots-head-text" });
    headText.createDiv({ cls: "ls-roots-title", text: "\u4E66\u5E93\u76EE\u5F55" });
    headText.createSpan({
      cls: "ls-roots-sum",
      text: roots.length ? `\u5DF2\u914D\u7F6E ${roots.length} \u4E2A\u4E66\u5E93 \xB7 \u987A\u5E8F\u5C31\u662F\u4E66\u5E93\u754C\u9762\u7684\u663E\u793A\u987A\u5E8F` : "\u8FD8\u6CA1\u6709\u4E66\u5E93\u6839\u76EE\u5F55\uFF0C\u5728\u4E0B\u65B9\u6DFB\u52A0\u4E00\u4E2A\u3002"
    });
    const list = card.createDiv({ cls: "ls-ignore-list ls-roots-list" });
    const commit = async (nextRoots, nextNames) => {
      await this.plugin.setDataRoots(nextRoots, nextNames);
      this.refresh();
    };
    const countOf2 = (i) => this.plugin.library.books.filter((b) => this.plugin.library.rootIndexOf(b) === i).length;
    roots.forEach((r, i) => {
      var _a2;
      const row = list.createDiv({ cls: "ls-roots-row" });
      row.createSpan({ cls: "ls-roots-index", text: String(i + 1).padStart(2, "0") });
      const fields = row.createDiv({ cls: "ls-roots-fields" });
      const nameWrap2 = fields.createDiv({ cls: "ls-roots-field" });
      nameWrap2.createSpan({ cls: "ls-roots-label", text: "\u4E66\u5E93\u540D" });
      const nameInput = nameWrap2.createEl("input", {
        cls: "ls-ignore-input ls-roots-name",
        attr: {
          type: "text",
          placeholder: rootDisplayName(r),
          spellcheck: "false",
          "aria-label": `\u7B2C ${i + 1} \u4E2A\u4E66\u5E93\u7684\u540D\u5B57`
        }
      });
      nameInput.value = (_a2 = names[i]) != null ? _a2 : "";
      nameInput.addEventListener("change", () => {
        const next = names.slice();
        next[i] = nameInput.value.trim();
        void commit(roots, next);
      });
      const pathWrap2 = fields.createDiv({ cls: "ls-roots-field" });
      pathWrap2.createSpan({ cls: "ls-roots-label", text: "\u5E93\u5185\u8DEF\u5F84" });
      const input2 = pathWrap2.createEl("input", {
        cls: "ls-ignore-input ls-roots-input",
        attr: { type: "text", placeholder: "02 \u8D44\u6E90/03 \u4E66\u5E93", spellcheck: "false" }
      });
      input2.value = r;
      input2.addEventListener("change", () => {
        const v = input2.value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
        const next = roots.slice();
        next[i] = v;
        void commit(next, names.slice());
      });
      attachPathSuggest(input2, pathWrap2, dirs, roots);
      const label = rootDisplayName(r, names[i]);
      fields.createSpan({
        cls: "ls-roots-meta",
        text: `\u4FA7\u680F\u663E\u793A\u300C${label}\u300D \xB7 ${countOf2(i)} \u7BC7`
      });
      const move = (delta) => {
        const j = i + delta;
        if (j < 0 || j >= roots.length) return;
        const nextRoots = roots.slice();
        const nextNames = names.slice();
        [nextRoots[i], nextRoots[j]] = [nextRoots[j], nextRoots[i]];
        [nextNames[i], nextNames[j]] = [nextNames[j], nextNames[i]];
        void commit(nextRoots, nextNames);
      };
      const actions = row.createDiv({ cls: "ls-roots-actions" });
      const order = actions.createDiv({ cls: "ls-roots-order" });
      const up = order.createEl("button", {
        cls: "ls-roots-move ls-roots-up",
        text: "\u2191",
        attr: { "aria-label": `\u4E0A\u79FB\u4E66\u5E93\u300C${label}\u300D`, title: "\u4E0A\u79FB" }
      });
      up.disabled = i === 0;
      up.addEventListener("click", (e) => {
        e.preventDefault();
        move(-1);
      });
      const down = order.createEl("button", {
        cls: "ls-roots-move ls-roots-down",
        text: "\u2193",
        attr: { "aria-label": `\u4E0B\u79FB\u4E66\u5E93\u300C${label}\u300D`, title: "\u4E0B\u79FB" }
      });
      down.disabled = i === roots.length - 1;
      down.addEventListener("click", (e) => {
        e.preventDefault();
        move(1);
      });
      const x = actions.createEl("button", {
        cls: "ls-ignore-x ls-roots-x",
        text: "\xD7",
        attr: { "aria-label": `\u79FB\u9664\u4E66\u5E93\u300C${label}\u300D`, title: "\u79FB\u9664\u6B64\u4E66\u5E93" }
      });
      x.addEventListener("click", (e) => {
        e.preventDefault();
        void commit(
          roots.filter((_, j) => j !== i),
          names.filter((_, j) => j !== i)
        );
      });
    });
    if (!roots.length) {
      card.createDiv({ cls: "ls-roots-empty", text: "\u4E0B\u9762\u6DFB\u52A0\u4E00\u4E2A\u4E66\u5E93\u76EE\u5F55\uFF0C\u4FA7\u680F\u5C31\u4F1A\u6309\u4E66\u5E93\u540D\u5206\u7EC4\u663E\u793A\u3002" });
    }
    const add = card.createDiv({ cls: "ls-roots-add" });
    add.createDiv({ cls: "ls-roots-add-title", text: "\uFF0B \u6DFB\u52A0\u4E66\u5E93" });
    const addRow = add.createDiv({ cls: "ls-ignore-add ls-roots-add-row" });
    const pathWrap = addRow.createDiv({ cls: "ls-roots-add-field" });
    pathWrap.createSpan({ cls: "ls-roots-label", text: "\u5E93\u5185\u8DEF\u5F84" });
    const input = pathWrap.createEl("input", {
      cls: "ls-ignore-input",
      attr: { type: "text", placeholder: "02 \u8D44\u6E90/03 \u4E66\u5E93", spellcheck: "false" }
    });
    const nameWrap = addRow.createDiv({ cls: "ls-roots-add-field" });
    nameWrap.createSpan({ cls: "ls-roots-label", text: "\u4E66\u5E93\u540D\uFF08\u53EF\u9009\uFF09" });
    const nameAdd = nameWrap.createEl("input", {
      cls: "ls-ignore-input ls-roots-name",
      attr: { type: "text", placeholder: "\u7559\u7A7A\u5219\u53D6\u76EE\u5F55\u672B\u6BB5", spellcheck: "false" }
    });
    attachPathSuggest(input, pathWrap, dirs, roots, {
      onPick: (path) => {
        void commit([...roots, path], [...names, nameAdd.value.trim()]);
      }
    });
    const addBtn = addRow.createEl("button", { cls: "ls-card-btn ls-roots-add-btn", text: "\u6DFB\u52A0" });
    const submit = () => {
      const v = input.value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      if (!v) return;
      void commit([...roots, v], [...names, nameAdd.value.trim()]);
    };
    addBtn.addEventListener("click", () => submit());
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") submit();
    });
    nameAdd.addEventListener("keydown", (e) => {
      if (e.key === "Enter") submit();
    });
  }
  /** 忽略清单：目录 + 单本书，统计、条目、添加入口都收在同一张卡片里 */
  renderIgnoreCard(parent) {
    var _a, _b;
    const ignoredDirs = (_a = this.plugin.settings.ignoreFolders) != null ? _a : [];
    const ignoredBooks = (_b = this.plugin.settings.ignoreBooks) != null ? _b : [];
    const dirs = this.plugin.library.dirsOf();
    const allBooks = this.plugin.library.allBooks();
    const countOf2 = (rel) => {
      var _a2, _b2;
      return (_b2 = (_a2 = dirs.find((d) => d.rel === rel)) == null ? void 0 : _a2.count) != null ? _b2 : 0;
    };
    const bookOf = (path) => allBooks.find((b) => b.path === path);
    const nameOf = (path) => path.split("/").pop() || path;
    const card = parent.createDiv({ cls: "ls-card ls-ignore" });
    const head = card.createDiv({ cls: "ls-ignore-head" });
    if (ignoredDirs.length || ignoredBooks.length) {
      const hidden = ignoredDirs.reduce((n, rel) => n + countOf2(rel), 0) + ignoredBooks.length;
      const bits = [];
      if (ignoredDirs.length) bits.push(`\u5DF2\u5FFD\u7565 ${ignoredDirs.length} \u4E2A\u76EE\u5F55`);
      if (ignoredBooks.length) bits.push(`${ignoredBooks.length} \u672C\u4E66`);
      head.createSpan({
        cls: "ls-ignore-sum",
        text: `${bits.join(" \xB7 ")} \xB7 ${hidden} \u7BC7\u4E0D\u663E\u793A\u3001\u4E0D\u68C0\u7D22`
      });
    } else {
      head.createSpan({
        cls: "ls-ignore-sum",
        text: "\u8FD8\u6CA1\u6709\u5FFD\u7565\u4EFB\u4F55\u6587\u4EF6\u5939\u6216\u4E66\uFF0C\u5168\u5E93\u4E66\u76EE\u90FD\u4F1A\u51FA\u73B0\u5728\u4E66\u5E93\u4E0E\u68C0\u7D22\u91CC\u3002"
      });
    }
    const clear = head.createEl("button", {
      cls: "ls-card-btn",
      text: "\u6062\u590D\u5168\u90E8",
      attr: { "aria-label": "\u6062\u590D\u5168\u90E8\u88AB\u5FFD\u7565\u7684\u6587\u4EF6\u5939\u548C\u4E66" }
    });
    clear.disabled = !ignoredDirs.length && !ignoredBooks.length;
    clear.addEventListener("click", () => {
      void this.plugin.clearIgnores().then(() => this.refresh());
    });
    const restoreX = (parentEl, label, title, onClick) => {
      const x = parentEl.createEl("button", {
        cls: "ls-ignore-x",
        text: "\xD7",
        attr: { "aria-label": label, title }
      });
      x.addEventListener("click", (e) => {
        e.preventDefault();
        void onClick().then(() => this.refresh());
      });
    };
    if (ignoredDirs.length) {
      card.createDiv({ cls: "ls-ignore-group", text: "\u6587\u4EF6\u5939" });
      const list = card.createDiv({ cls: "ls-ignore-list" });
      for (const rel of ignoredDirs) {
        const chip = list.createDiv({ cls: "ls-ignore-chip" });
        chip.createSpan({ cls: "ls-ignore-path", text: rel, attr: { title: rel } });
        chip.createSpan({
          cls: "ls-ignore-count",
          text: dirs.some((d) => d.rel === rel) ? `${countOf2(rel)} \u7BC7` : "\u76EE\u5F55\u4E0D\u5B58\u5728"
        });
        restoreX(chip, `\u6062\u590D\u300C${rel}\u300D`, "\u6062\u590D\u6B64\u6587\u4EF6\u5939", () => this.plugin.removeIgnoreFolder(rel));
      }
    }
    if (ignoredBooks.length) {
      card.createDiv({ cls: "ls-ignore-group", text: "\u5355\u672C\u4E66" });
      const list = card.createDiv({ cls: "ls-ignore-list" });
      for (const path of ignoredBooks) {
        const chip = list.createDiv({ cls: "ls-ignore-chip" });
        chip.createSpan({ cls: "ls-ignore-path", text: nameOf(path), attr: { title: path } });
        chip.createSpan({
          cls: "ls-ignore-count",
          text: bookOf(path) ? "1 \u7BC7" : "\u6587\u4EF6\u4E0D\u5B58\u5728"
        });
        restoreX(chip, `\u6062\u590D\u300C${nameOf(path)}\u300D`, "\u6062\u590D\u8FD9\u672C\u4E66", () => this.plugin.removeIgnoreBook(path));
      }
    }
    const candidates = dirs.filter(
      (d) => !ignoredDirs.some((ig) => d.rel === ig || d.rel.startsWith(ig + "/"))
    );
    card.createDiv({ cls: "ls-ignore-group", text: "\u6DFB\u52A0\u5FFD\u7565" });
    if (candidates.length) {
      const row = card.createDiv({ cls: "ls-ignore-add" });
      row.createSpan({ cls: "ls-ignore-add-label", text: "\u4ECE\u73B0\u6709\u76EE\u5F55" });
      const sel = row.createEl("select", { cls: "dropdown ls-ignore-select" });
      const placeholder = sel.createEl("option", { text: "\u9009\u62E9\u76EE\u5F55\u2026" });
      placeholder.value = "";
      for (const d of candidates) {
        const segs = d.rel.split("/");
        const opt = sel.createEl("option", {
          text: "\u3000".repeat(segs.length - 1) + segs[segs.length - 1] + `\uFF08${d.count}\uFF09`
        });
        opt.value = d.rel;
      }
      const add = row.createEl("button", { cls: "ls-card-btn", text: "\u6DFB\u52A0" });
      add.addEventListener("click", () => {
        if (!sel.value) return;
        void this.plugin.addIgnoreFolder(sel.value).then(() => this.refresh());
      });
    } else if (dirs.length) {
      card.createDiv({ cls: "ls-ignore-add-label", text: "\u4E66\u5E93\u91CC\u7684\u76EE\u5F55\u5DF2\u7ECF\u5168\u90E8\u5728\u5FFD\u7565\u6E05\u5355\u91CC\u4E86\u3002" });
    }
    const bookCandidates = allBooks.filter(
      (b) => !ignoredBooks.includes(b.path) && !ignoredDirs.some((ig) => b.rel === ig || b.rel.startsWith(ig + "/"))
    );
    if (bookCandidates.length) {
      const row = card.createDiv({ cls: "ls-ignore-add" });
      row.createSpan({ cls: "ls-ignore-add-label", text: "\u4ECE\u73B0\u6709\u4E66" });
      const sel = row.createEl("select", { cls: "dropdown ls-ignore-select" });
      const placeholder = sel.createEl("option", { text: "\u9009\u62E9\u4E66\u2026" });
      placeholder.value = "";
      for (const b of bookCandidates) {
        const opt = sel.createEl("option", { text: `${b.title}\uFF08${b.cat || "\u672A\u5206\u7C7B"}\uFF09` });
        opt.value = b.path;
      }
      const add = row.createEl("button", { cls: "ls-card-btn", text: "\u6DFB\u52A0" });
      add.addEventListener("click", () => {
        if (!sel.value) return;
        void this.plugin.addIgnoreBook(sel.value).then(() => this.refresh());
      });
    }
    const row2 = card.createDiv({ cls: "ls-ignore-add" });
    row2.createSpan({ cls: "ls-ignore-add-label", text: "\u624B\u52A8\u8F93\u5165\u76EE\u5F55" });
    const input = row2.createEl("input", {
      cls: "ls-ignore-input",
      attr: { type: "text", placeholder: "04 \u502A\u96C6/\u67D0\u7CFB\u5217", spellcheck: "false" }
    });
    const add2 = row2.createEl("button", { cls: "ls-card-btn", text: "\u6DFB\u52A0" });
    const submit = async () => {
      const rel = input.value.trim();
      if (!rel) return;
      await this.plugin.addIgnoreFolder(rel);
      this.refresh();
    };
    add2.addEventListener("click", () => void submit());
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      void submit();
    });
    const row3 = card.createDiv({ cls: "ls-ignore-add" });
    row3.createSpan({ cls: "ls-ignore-add-label", text: "\u624B\u52A8\u8F93\u5165\u4E66" });
    const bookInput = row3.createEl("input", {
      cls: "ls-ignore-input",
      attr: {
        type: "text",
        placeholder: "02 \u8D44\u6E90/03 \u4E66\u5E93/01 \u5723\u7ECF/\u67D0\u4E66.md",
        spellcheck: "false"
      }
    });
    const add3 = row3.createEl("button", { cls: "ls-card-btn", text: "\u6DFB\u52A0" });
    const submitBook = async () => {
      const path = bookInput.value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      if (!path) return;
      await this.plugin.addIgnoreBook(path);
      this.refresh();
    };
    add3.addEventListener("click", () => void submitBook());
    bookInput.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      void submitBook();
    });
  }
};

// src/share.ts
var import_obsidian10 = require("obsidian");

// src/zip.ts
var CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();
function crc32(bytes) {
  let c = 4294967295;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ c >>> 8;
  return (c ^ 4294967295) >>> 0;
}
function dosTime(d) {
  const time = (d.getHours() & 31) << 11 | (d.getMinutes() & 63) << 5 | d.getSeconds() / 2 & 31;
  const date = (Math.max(1980, d.getFullYear()) - 1980 & 127) << 9 | (d.getMonth() + 1 & 15) << 5 | d.getDate() & 31;
  return { time, date };
}
function zipStore(entries, now = /* @__PURE__ */ new Date()) {
  const enc = new TextEncoder();
  const { time, date } = dosTime(now);
  const names = entries.map((e) => enc.encode(e.name));
  const crcs = entries.map((e) => crc32(e.data));
  let size = 22;
  for (let i = 0; i < entries.length; i++) {
    size += 30 + names[i].length + entries[i].data.length;
    size += 46 + names[i].length;
  }
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let pos = 0;
  const offsets = [];
  const u16 = (v) => {
    view.setUint16(pos, v, true);
    pos += 2;
  };
  const u32 = (v) => {
    view.setUint32(pos, v >>> 0, true);
    pos += 4;
  };
  const bytes = (b) => {
    out.set(b, pos);
    pos += b.length;
  };
  for (let i = 0; i < entries.length; i++) {
    offsets[i] = pos;
    u32(67324752);
    u16(20);
    u16(2048);
    u16(0);
    u16(time);
    u16(date);
    u32(crcs[i]);
    u32(entries[i].data.length);
    u32(entries[i].data.length);
    u16(names[i].length);
    u16(0);
    bytes(names[i]);
    bytes(entries[i].data);
  }
  const cdStart = pos;
  for (let i = 0; i < entries.length; i++) {
    u32(33639248);
    u16(20);
    u16(20);
    u16(2048);
    u16(0);
    u16(time);
    u16(date);
    u32(crcs[i]);
    u32(entries[i].data.length);
    u32(entries[i].data.length);
    u16(names[i].length);
    u16(0);
    u16(0);
    u16(0);
    u16(0);
    u32(0);
    u32(offsets[i]);
    bytes(names[i]);
  }
  const cdSize = pos - cdStart;
  u32(101010256);
  u16(0);
  u16(0);
  u16(entries.length);
  u16(entries.length);
  u32(cdSize);
  u32(cdStart);
  u16(0);
  return out;
}

// src/share.ts
function safeName(name, fallback = "\u672A\u547D\u540D") {
  const cleaned = (name || "").split("").filter((ch) => {
    if (ch.charCodeAt(0) < 32) return false;
    return !'\\/:*?"<>|'.includes(ch);
  }).join("").replace(/\s+/g, " ").trim();
  return cleaned.slice(0, 80) || fallback;
}
function textBytes(text) {
  return new TextEncoder().encode(text);
}
function packZip(files, name) {
  const entries = files.map((f) => ({
    name: f.name,
    data: typeof f.data === "string" ? textBytes(f.data) : f.data
  }));
  return { name, data: zipStore(entries), mime: "application/zip" };
}
function nodeModule(name) {
  var _a;
  const w = window;
  if (typeof w.require !== "function") return null;
  try {
    return (_a = w.require(name)) != null ? _a : null;
  } catch (e) {
    return null;
  }
}
function utf16z(text) {
  const out = new Uint8Array((text.length + 1) * 2);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[i * 2] = code & 255;
    out[i * 2 + 1] = code >> 8;
  }
  return out;
}
function winPath(path) {
  return /^[A-Za-z]:/.test(path) ? path.replace(/\//g, "\\") : path;
}
function toArrayBuffer(bytes) {
  const out = new ArrayBuffer(bytes.length);
  new Uint8Array(out).set(bytes);
  return out;
}
async function shareNative(files, title) {
  const nav = navigator;
  if (typeof nav.share !== "function") return false;
  let payload;
  try {
    payload = files.map((f) => {
      const part = typeof f.data === "string" ? f.data : toArrayBuffer(f.data);
      return new File([part], f.name, { type: f.mime });
    });
  } catch (e) {
    return false;
  }
  const data = { title, files: payload };
  if (typeof nav.canShare === "function" && !nav.canShare(data)) return false;
  try {
    await nav.share(data);
    return true;
  } catch (e) {
    return e instanceof Error && e.name === "AbortError";
  }
}
function shareDesktop(files) {
  var _a, _b, _c, _d;
  const fs = nodeModule("fs");
  const os = nodeModule("os");
  if (!(fs == null ? void 0 : fs.writeFileSync) || !(os == null ? void 0 : os.tmpdir)) return null;
  const base = os.tmpdir().replace(/[\\/]+$/, "");
  const dir = `${base}/living-stone-share`;
  try {
    (_a = fs.mkdirSync) == null ? void 0 : _a.call(fs, dir, { recursive: true });
  } catch (e) {
  }
  const wrote = [];
  for (const f of files) {
    const path = `${dir}/${f.name}`;
    try {
      fs.writeFileSync(path, typeof f.data === "string" ? textBytes(f.data) : f.data);
      wrote.push(path);
    } catch (e) {
    }
  }
  if (!wrote.length) return null;
  const electron = nodeModule("electron");
  if (import_obsidian10.Platform.isWin && ((_b = electron == null ? void 0 : electron.clipboard) == null ? void 0 : _b.writeBuffer)) {
    try {
      electron.clipboard.writeBuffer("FileNameW", utf16z(winPath(wrote[0])));
      new import_obsidian10.Notice(`\u5DF2\u590D\u5236\u300C${files[0].name}\u300D\uFF0C\u53EF\u76F4\u63A5\u7C98\u8D34\u5230\u5FAE\u4FE1\u6216\u6587\u4EF6\u5939\u3002`);
      return "clipboard-file";
    } catch (e) {
    }
  }
  (_d = (_c = electron == null ? void 0 : electron.shell) == null ? void 0 : _c.showItemInFolder) == null ? void 0 : _d.call(_c, wrote[0]);
  void copyText2(wrote[0], `\u6587\u4EF6\u5DF2\u653E\u5230 ${dir}\uFF0C\u8DEF\u5F84\u5DF2\u590D\u5236\uFF0C\u53EF\u7C98\u8D34\u5230\u5FAE\u4FE1\u6216\u6587\u4EF6\u5939\u3002`);
  return "clipboard-path";
}
async function copyText2(text, tip, failTip = "\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u9009\u4E2D\u590D\u5236\u3002") {
  try {
    await navigator.clipboard.writeText(text);
    new import_obsidian10.Notice(tip);
    return true;
  } catch (e) {
    new import_obsidian10.Notice(failTip);
    return false;
  }
}
async function deliverFiles(files, title, hooks = {}) {
  if (!files.length) return "failed";
  const first = files[0];
  if (import_obsidian10.Platform.isMobile) {
    if (await shareNative(files, title)) return "shared";
    if (typeof first.data === "string") {
      const ok2 = await copyText2(
        first.data,
        `\u5DF2\u590D\u5236\u300C${first.name}\u300D\u7684\u6B63\u6587\uFF0C\u53EF\u7C98\u8D34\u5230\u4EFB\u4F55\u5730\u65B9\u3002`
      );
      return ok2 ? "clipboard-text" : "failed";
    }
    if (hooks.saveToVault) {
      const path = await hooks.saveToVault(first);
      if (path) {
        new import_obsidian10.Notice(`\u5DF2\u4FDD\u5B58\u5230\u5E93\u5185\u300C${path}\u300D\uFF0C\u53EF\u5728\u7CFB\u7EDF\u300C\u6587\u4EF6\u300D\u91CC\u627E\u5230\u5E76\u5206\u4EAB\u3002`, 8e3);
        return "saved-to-vault";
      }
    }
    new import_obsidian10.Notice("\u5F53\u524D\u8BBE\u5907\u65E0\u6CD5\u76F4\u63A5\u5206\u4EAB\u6587\u4EF6\uFF1A\u8BF7\u5728\u7535\u8111\u4E0A\u5206\u4EAB\uFF0C\u6216\u5728\u624B\u673A\u300C\u6587\u4EF6\u300D\u91CC\u64CD\u4F5C\u3002");
    return "failed";
  }
  const desktop = shareDesktop(files);
  if (desktop) return desktop;
  if (typeof first.data !== "string") {
    new import_obsidian10.Notice("\u5206\u4EAB\u5931\u8D25\uFF1A\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\u53D1\u9001\u6587\u4EF6\uFF0C\u53EF\u5728\u684C\u9762\u7248\u6216\u624B\u673A\u4E0A\u91CD\u8BD5\u3002");
    return "failed";
  }
  const ok = await copyText2(first.data, `\u5DF2\u590D\u5236\u300C${first.name}\u300D\u7684\u6B63\u6587\uFF0C\u53EF\u7C98\u8D34\u5230\u4EFB\u4F55\u5730\u65B9\u3002`);
  return ok ? "clipboard-text" : "failed";
}

// src/onboarding.ts
var import_obsidian11 = require("obsidian");
var DEMO_BOOKS = [
  {
    cat: "07 \u4E66\u62A5",
    title: "\u5230\u5E95\u6709\u6CA1\u6709\u795E",
    text: "\u5B87\u5B99\u7684\u79E9\u5E8F\u6307\u5411\u4E00\u4F4D\u8BBE\u8BA1\u8005\uFF0C\u795E\u7684\u5B58\u5728\u4ECE\u53D7\u9020\u4E4B\u7269\u5C31\u80FD\u6653\u5F97\u3002"
  },
  {
    cat: "07 \u4E66\u62A5",
    title: "\u8F6C\u79FB\u65F6\u4EE3\u7684\u4EBA",
    text: "\u795E\u5728\u6BCF\u4E00\u4E2A\u65F6\u4EE3\u5BFB\u627E\u5408\u7528\u7684\u5668\u76BF\uFF0C\u4E3A\u7740\u8F6C\u79FB\u8FD9\u4E2A\u65F6\u4EE3\u3002"
  },
  {
    cat: "01 \u5723\u7ECF",
    title: "45 \u7F57\u9A6C\u4E66",
    text: "\u56E0\u4FE1\u79F0\u4E49\uFF1B\u751F\u547D\u4E4B\u7075\u7684\u5F8B\uFF0C\u5728\u57FA\u7763\u8036\u7A23\u91CC\u91CA\u653E\u4E86\u6211\u3002"
  },
  {
    cat: "01 \u5723\u7ECF",
    title: "03 \u5229\u672A\u8BB0",
    text: "\u732E\u796D\u4E0E\u8282\u671F\uFF0C\u5723\u522B\u751F\u6D3B\u7684\u6761\u4F8B\u3002"
  }
];
var DEMO_PASSAGES = [
  "\u5723\u7ECF\u5934\u4E00\u5E45\u56FE\u753B\u4E0D\u662F\u7F6A\uFF0C\u4E5F\u4E0D\u662F\u6551\u8D4E\uFF0C\u800C\u662F\u4E00\u4F4D\u521B\u9020\u4E07\u6709\u7684\u795E\u3002",
  "\u4EBA\u53D7\u9020\u6709\u4E09\u4E2A\u90E8\u5206\uFF1A\u7075\u3001\u9B42\u4E0E\u8EAB\u4F53\u3002\u7075\u662F\u63A5\u89E6\u795E\u7684\u5668\u5B98\u3002",
  "\u5F53\u6211\u4EEC\u547C\u6C42\u4E3B\u7684\u540D\uFF0C\u90A3\u7075\u5C31\u8FDB\u5230\u6211\u4EEC\u7684\u7075\u91CC\uFF0C\u4F7F\u6211\u4EEC\u5F97\u7740\u751F\u547D\u3002"
];
function onboardingSeenBefore(data) {
  var _a, _b;
  const d = data != null ? data : {};
  const lastVersion = typeof ((_a = d.settings) == null ? void 0 : _a.lastVersion) === "string" ? d.settings.lastVersion : "";
  const books = Array.isArray((_b = d.index) == null ? void 0 : _b.books) ? d.index.books.length : 0;
  const reading = Array.isArray(d.reading) ? d.reading.length : 0;
  const recent = Array.isArray(d.recent) ? d.recent.length : 0;
  return !!lastVersion || books > 0 || reading > 0 || recent > 0;
}
function paintMarks(parent, text, terms) {
  const list = terms.filter(Boolean);
  if (!list.length) {
    parent.appendChild(activeDocument.createTextNode(text));
    return;
  }
  const escaped = list.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${escaped.join("|")})`, "gi");
  for (const part of text.split(re)) {
    if (!part) continue;
    if (list.some((t) => t.toLowerCase() === part.toLowerCase())) {
      parent.createEl("mark", { text: part });
    } else {
      parent.appendChild(activeDocument.createTextNode(part));
    }
  }
}
function countOf(text, terms) {
  return terms.reduce((n, t) => {
    if (!t) return n;
    return n + text.toLowerCase().split(t.toLowerCase()).length - 1;
  }, 0);
}
var OnboardingModal = class extends import_obsidian11.Modal {
  constructor(app, opts = {}) {
    super(app);
    this.index = 0;
    this.stageEl = null;
    this.progressEl = null;
    this.prevBtn = null;
    this.nextBtn = null;
    this.stepNoEl = null;
    /** 本次引导里已经加进书库的目录：设置可能还没来得及回读，先自己记着 */
    this.applied = /* @__PURE__ */ new Set();
    this.done = false;
    this.opts = opts;
  }
  onOpen() {
    const el = this.contentEl;
    el.empty();
    el.addClass("ls-onb");
    el.setAttr("role", "dialog");
    el.setAttr("aria-label", "Living Stone \u65B0\u624B\u5F15\u5BFC");
    const head = el.createDiv({ cls: "ls-onb-head" });
    const brand = head.createDiv({ cls: "ls-onb-brand" });
    brand.createSpan({ cls: "ls-onb-brand-name", text: "Living Stone" });
    brand.createSpan({
      cls: "ls-onb-brand-tag",
      text: this.opts.firstRun ? "\u7B2C\u4E00\u6B21\u4F7F\u7528\uFF0C\u5148\u82B1\u4E00\u5206\u949F" : "\u65B0\u624B\u5F15\u5BFC"
    });
    const close = head.createEl("button", {
      cls: "ls-onb-close clickable-icon",
      attr: { "aria-label": "\u5173\u95ED\u5F15\u5BFC", title: "\u5173\u95ED" }
    });
    setPluginIcon(close, "x", "\xD7");
    close.addEventListener("click", () => this.close());
    this.progressEl = el.createDiv({ cls: "ls-onb-progress", attr: { role: "tablist" } });
    this.stageEl = el.createDiv({ cls: "ls-onb-stage" });
    const foot = el.createDiv({ cls: "ls-onb-foot" });
    this.stepNoEl = foot.createSpan({ cls: "ls-onb-stepno", text: "" });
    const skip = foot.createEl("button", { cls: "ls-onb-skip", text: "\u8DF3\u8FC7" });
    skip.addEventListener("click", () => this.close());
    const right = foot.createDiv({ cls: "ls-onb-foot-right" });
    this.prevBtn = right.createEl("button", { cls: "ls-onb-btn", text: "\u4E0A\u4E00\u6B65" });
    this.prevBtn.addEventListener("click", () => this.go(this.index - 1));
    this.nextBtn = right.createEl("button", { cls: "ls-onb-btn mod-cta", text: "\u4E0B\u4E00\u6B65" });
    this.nextBtn.addEventListener("click", () => {
      if (this.index >= this.steps().length - 1) this.close();
      else this.go(this.index + 1);
    });
    this.renderProgress();
    this.renderStep();
  }
  onClose() {
    var _a, _b;
    if (!this.done) {
      this.done = true;
      (_b = (_a = this.opts).onDone) == null ? void 0 : _b.call(_a);
    }
    this.contentEl.empty();
  }
  /** 说明条：交互后用一句话解释刚才发生了什么 */
  say(note, text) {
    note.empty();
    const ic = note.createSpan({ cls: "ls-onb-note-ic" });
    setPluginIcon(ic, "lightbulb", "\xB7");
    note.createSpan({ cls: "ls-onb-note-text", text });
  }
  /** 演示区左上角的小标签，提示这里可以点 */
  hint(parent, text) {
    parent.createSpan({ cls: "ls-onb-try", text });
  }
  steps() {
    return [
      {
        tab: "\u8BA4\u8BC6",
        title: "\u4E24\u5757\u5730\u65B9\uFF0C\u5404\u53F8\u5176\u804C",
        lead: "\u5DE6\u8FB9\u662F\u4E66\u5E93\u4FA7\u680F\uFF0C\u53F3\u8FB9\u662F\u9605\u8BFB\u5668\u6807\u7B7E\u9875\u3002\u70B9\u4E00\u70B9\u4E0B\u9762\u7684\u793A\u610F\u56FE\uFF0C\u770B\u770B\u5404\u81EA\u7BA1\u4EC0\u4E48\u3002",
        build: (ctx) => this.buildIntro(ctx)
      },
      {
        tab: "\u653E\u4E66",
        title: "\u4E00\u4E2A .md \u6587\u4EF6\uFF0C\u5C31\u662F\u4E00\u672C\u4E66",
        lead: "\u628A Markdown \u6587\u6863\u653E\u8FDB\u4ED3\u5E93\u91CC\u7684\u4EFB\u610F\u76EE\u5F55\uFF0C\u518D\u628A\u90A3\u4E2A\u76EE\u5F55\u586B\u6210\u300C\u4E66\u5E93\u300D\uFF1B\u5B50\u6587\u4EF6\u5939\u4F1A\u81EA\u52A8\u53D8\u6210\u5206\u7C7B\u3002",
        build: (ctx) => this.buildSetup(ctx)
      },
      {
        tab: "\u627E\u4E66",
        title: "\u6D4F\u89C8\u76EE\u5F55\uFF0C\u6216\u76F4\u63A5\u5728\u6B63\u6587\u91CC\u641C",
        lead: "\u4E66\u5E93\u9875\u6309\u76EE\u5F55\u6811\u6D4F\u89C8\u3001\u8F93\u5165\u5373\u7B5B\u4E66\u540D\uFF1B\u641C\u7D22\u9875\u9ED8\u8BA4\u5168\u6587\u68C0\u7D22\u6B63\u6587\uFF0C\u7A7A\u683C\u53EF\u4EE5\u5206\u9694\u591A\u4E2A\u5173\u952E\u8BCD\u3002",
        build: (ctx) => this.buildBrowse(ctx)
      },
      {
        tab: "\u9605\u8BFB",
        title: "\u8BFB\u8D77\u6765\uFF1A\u76EE\u5F55\u3001\u5B57\u53F7\u3001\u8FDB\u5EA6\u90FD\u5728\u624B\u8FB9",
        lead: "\u4E00\u672C\u4E66\u4E00\u4E2A\u6807\u7B7E\u9875\uFF0C\u81EA\u52A8\u8BB0\u4F4F\u8BFB\u5230\u54EA\u3002\u70B9\u76EE\u5F55\u6309\u94AE\u548C A\u2212 / A+ \u8BD5\u8BD5\uFF0C\u518D\u70B9\u70B9\u53F3\u4FA7\u6ED1\u8F68\u4E0A\u7684\u5706\u70B9\u3002",
        build: (ctx) => this.buildReader(ctx)
      }
    ];
  }
  go(next) {
    const last = this.steps().length - 1;
    const i = Math.max(0, Math.min(last, next));
    if (i === this.index) return;
    this.index = i;
    if (this.stageEl) this.stageEl.scrollTop = 0;
    this.renderProgress();
    this.renderStep();
  }
  renderProgress() {
    const bar = this.progressEl;
    if (!bar) return;
    bar.empty();
    this.steps().forEach((s, i) => {
      const b = bar.createEl("button", {
        cls: "ls-onb-step-chip" + (i === this.index ? " is-active" : "") + (i < this.index ? " is-done" : ""),
        attr: {
          role: "tab",
          "aria-selected": i === this.index ? "true" : "false",
          "aria-label": `\u7B2C ${i + 1} \u6B65\uFF1A${s.tab}`,
          title: s.tab
        }
      });
      b.createSpan({ cls: "ls-onb-chip-n", text: String(i + 1) });
      b.createSpan({ cls: "ls-onb-chip-label", text: s.tab });
      b.addEventListener("click", () => this.go(i));
    });
  }
  renderStep() {
    const stage = this.stageEl;
    if (!stage) return;
    stage.empty();
    const list = this.steps();
    const step = list[this.index];
    const wrap = stage.createDiv({ cls: "ls-onb-step" });
    wrap.createDiv({ cls: "ls-onb-step-title", text: step.title });
    wrap.createDiv({ cls: "ls-onb-step-lead", text: step.lead });
    const demo = wrap.createDiv({ cls: "ls-onb-demo" });
    const note = wrap.createDiv({ cls: "ls-onb-note" });
    const extra = wrap.createDiv({ cls: "ls-onb-extra" });
    step.build({ demo, note, extra });
    if (this.stepNoEl) this.stepNoEl.setText(`${this.index + 1} / ${list.length}`);
    if (this.prevBtn) {
      this.prevBtn.disabled = this.index === 0;
      this.prevBtn.toggleClass("is-hidden", this.index === 0);
    }
    if (this.nextBtn) {
      this.nextBtn.setText(this.index === list.length - 1 ? "\u5B8C\u6210" : "\u4E0B\u4E00\u6B65");
    }
  }
  // ------------------------------------------------------------ 第 1 步：认识界面
  buildIntro({ demo, note }) {
    this.hint(demo.createDiv({ cls: "ls-onb-hintrow" }), "\u70B9\u4E00\u4E0B\u5DE6\u53F3\u4E24\u4FA7");
    const mock = demo.createDiv({ cls: "ls-onb-mock" });
    const side = mock.createDiv({
      cls: "ls-onb-mock-side",
      attr: { role: "button", tabindex: "0", "aria-label": "\u4E66\u5E93\u4FA7\u680F\u793A\u610F\uFF0C\u70B9\u51FB\u67E5\u770B\u8BF4\u660E" }
    });
    const brand = side.createDiv({ cls: "ls-onb-mock-brand" });
    brand.createSpan({ text: "Living Stone" });
    brand.createSpan({ cls: "ls-onb-mock-sub", text: "4 \u7BC7 \xB7 2 \u7C7B" });
    const tabs = side.createDiv({ cls: "ls-onb-mock-tabs" });
    tabs.createSpan({ cls: "ls-onb-mock-tab is-active", text: "\u4E66\u5E93" });
    tabs.createSpan({ cls: "ls-onb-mock-tab", text: "\u641C\u7D22" });
    side.createDiv({ cls: "ls-onb-mock-input", text: "\u7B5B\u9009\u4E66\u540D\u2026" });
    const row1 = side.createDiv({ cls: "ls-onb-mock-row" });
    setPluginIcon(row1.createSpan({ cls: "ls-onb-mock-caret" }), "chevron-right", "\u25B8");
    row1.createSpan({ text: "07 \u4E66\u62A5" });
    row1.createSpan({ cls: "ls-onb-mock-n", text: "2" });
    side.createDiv({ cls: "ls-onb-mock-row is-leaf", text: "\u5230\u5E95\u6709\u6CA1\u6709\u795E" });
    side.createDiv({ cls: "ls-onb-mock-row is-leaf", text: "\u8F6C\u79FB\u65F6\u4EE3\u7684\u4EBA" });
    const row2 = side.createDiv({ cls: "ls-onb-mock-row" });
    setPluginIcon(row2.createSpan({ cls: "ls-onb-mock-caret" }), "chevron-right", "\u25B8");
    row2.createSpan({ text: "01 \u5723\u7ECF" });
    row2.createSpan({ cls: "ls-onb-mock-n", text: "2" });
    const main = mock.createDiv({
      cls: "ls-onb-mock-main",
      attr: { role: "button", tabindex: "0", "aria-label": "\u9605\u8BFB\u5668\u793A\u610F\uFF0C\u70B9\u51FB\u67E5\u770B\u8BF4\u660E" }
    });
    const top = main.createDiv({ cls: "ls-onb-mock-top" });
    setPluginIcon(top.createSpan({ cls: "ls-onb-mock-topic" }), "panel-left", "\u2630");
    top.createSpan({ cls: "ls-onb-mock-title", text: "\u5230\u5E95\u6709\u6CA1\u6709\u795E" });
    const article = main.createDiv({ cls: "ls-onb-mock-article" });
    article.createEl("h6", { text: "\u7B2C\u4E00\u7AE0\u3000\u5168\u672C\u5723\u7ECF\u7684\u4E00\u5E45\u56FE\u753B" });
    article.createDiv({ text: "\u795E\u662F\u4E00\u5207\u7684\u521B\u9020\u8005\u3002" });
    article.createEl("h6", { text: "\u7B2C\u4E8C\u7AE0\u3000\u4EBA\u7684\u4E09\u90E8\u5206" });
    article.createDiv({ text: "\u7075\u3001\u9B42\u4E0E\u8EAB\u4F53\u3002" });
    const status = main.createDiv({ cls: "ls-onb-mock-status" });
    status.createSpan({ text: "1,240 \u5B57" });
    status.createSpan({ text: "\u5168\u6587 32%" });
    const light = (zone) => {
      side.toggleClass("is-lit", zone === "side");
      main.toggleClass("is-lit", zone === "main");
      this.say(
        note,
        zone === "side" ? "\u4E66\u5E93\u4FA7\u680F\uFF1A\u4E0A\u9762\u662F\u300C\u4E66\u5E93 / \u641C\u7D22\u300D\u4E24\u4E2A\u5B50\u9875\u3002\u4E66\u5E93\u6309\u76EE\u5F55\u6811\u6D4F\u89C8\u3001\u8F93\u5165\u5373\u7B5B\u4E66\u540D\uFF1B\u641C\u7D22\u5728\u6B63\u6587\u91CC\u5168\u6587\u68C0\u7D22\u3002" : "\u9605\u8BFB\u5668\u6807\u7B7E\u9875\uFF1A\u4E00\u672C\u4E66\u4E00\u4E2A\u6807\u7B7E\uFF0C\u81EA\u52A8\u8BB0\u4F4F\u8BFB\u5230\u54EA\u3002\u9876\u680F\u6709\u76EE\u5F55\u3001\u672C\u6587\u68C0\u7D22\u3001\u9605\u8BFB\u8BBE\u7F6E\u548C\u5386\u53F2\u3002"
      );
    };
    const bindZone = (el, zone) => {
      el.addEventListener("click", () => light(zone));
      el.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        light(zone);
      });
    };
    bindZone(side, "side");
    bindZone(main, "main");
    light("side");
  }
  // ------------------------------------------------------------ 第 2 步：放书进来
  buildSetup({ demo, note, extra }) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const wrap = demo.createDiv({ cls: "ls-onb-setup" });
    const tree = wrap.createDiv({ cls: "ls-onb-tree" });
    tree.createDiv({ cls: "ls-onb-tree-cap", text: "\u4F60\u7684 Obsidian \u4ED3\u5E93" });
    const group = (name, count, files) => {
      const head = tree.createDiv({ cls: "ls-onb-tree-row" });
      setPluginIcon(head.createSpan({ cls: "ls-onb-tree-ic" }), "folder", "\u25B8");
      head.createSpan({ text: name });
      head.createSpan({ cls: "ls-onb-tree-n", text: count });
      for (const f of files) {
        const row = tree.createDiv({ cls: "ls-onb-tree-row is-file" });
        setPluginIcon(row.createSpan({ cls: "ls-onb-tree-ic" }), "file-text", "\xB7");
        row.createSpan({ text: f, attr: { title: f } });
      }
    };
    group("07 \u4E66\u62A5", "2", ["1001 \u5230\u5E95\u6709\u6CA1\u6709\u795E.md", "1002 \u8F6C\u79FB\u65F6\u4EE3\u7684\u4EBA.md"]);
    group("01 \u5723\u7ECF", "1", ["45 \u7F57\u9A6C\u4E66.md"]);
    tree.createDiv({
      cls: "ls-onb-tree-tip",
      text: "\u6587\u4EF6\u540D\u5C31\u662F\u4E66\u540D\uFF0C\u5B50\u6587\u4EF6\u5939\u5C31\u662F\u5206\u7C7B\u3002"
    });
    const form = wrap.createDiv({ cls: "ls-onb-form" });
    form.createDiv({ cls: "ls-onb-form-cap", text: "\u5E93\u5185\u8DEF\u5F84" });
    const input = form.createEl("input", {
      cls: "ls-onb-input",
      attr: {
        type: "text",
        placeholder: "\u5982 02 \u8D44\u6E90/03 \u4E66\u5E93",
        spellcheck: "false",
        "aria-label": "\u4E66\u5E93\u7684\u5E93\u5185\u8DEF\u5F84"
      }
    });
    const dirs = (_c = (_b = (_a = this.opts).dirs) == null ? void 0 : _b.call(_a)) != null ? _c : [];
    const firstRoot = (_g = (_f = (_e = (_d = this.opts).roots) == null ? void 0 : _e.call(_d)) == null ? void 0 : _f[0]) != null ? _g : "";
    input.value = firstRoot || ((_h = dirs[0]) == null ? void 0 : _h.path) || "";
    const add = form.createEl("button", { cls: "ls-onb-btn mod-cta ls-onb-add", text: "\u6DFB\u52A0\u4E66\u5E93" });
    const chips = form.createDiv({ cls: "ls-onb-chips" });
    const libHas = (p) => {
      var _a2, _b2, _c2;
      return this.applied.has(p) || ((_c2 = (_b2 = (_a2 = this.opts).roots) == null ? void 0 : _b2.call(_a2)) != null ? _c2 : []).some((r) => r === p);
    };
    const candidates = () => {
      var _a2, _b2, _c2;
      return ((_c2 = (_b2 = (_a2 = this.opts).dirs) == null ? void 0 : _b2.call(_a2)) != null ? _c2 : []).filter((d) => !libHas(d.path)).sort((a, b) => b.count - a.count).slice(0, 4);
    };
    const renderChips = () => {
      chips.empty();
      const list = candidates();
      if (!list.length) {
        chips.createSpan({
          cls: "ls-onb-chips-empty",
          text: dirs.length ? "\u5E26 .md \u7684\u76EE\u5F55\u90FD\u5DF2\u7ECF\u5728\u4E66\u5E93\u91CC\u4E86" : "\u8FD8\u6CA1\u627E\u5230\u5E26 .md \u7684\u76EE\u5F55"
        });
        return;
      }
      chips.createSpan({ cls: "ls-onb-chips-cap", text: "\u68C0\u6D4B\u5230\uFF1A" });
      for (const d of list) {
        const b = chips.createEl("button", {
          cls: "ls-onb-chip",
          text: `${d.path} \xB7 ${d.count} \u7BC7`,
          attr: { title: `\u586B\u5165\u300C${d.path}\u300D` }
        });
        b.addEventListener("click", () => {
          input.value = d.path;
          this.say(note, `\u300C${d.path}\u300D\u91CC\u6709 ${d.count} \u7BC7 Markdown\uFF0C\u70B9\u300C\u6DFB\u52A0\u4E66\u5E93\u300D\u5C31\u914D\u597D\u4E86\u3002`);
        });
      }
    };
    const submit = async () => {
      var _a2, _b2, _c2;
      const path = input.value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      if (!path) {
        this.say(note, "\u5148\u586B\u4E00\u4E2A\u5E93\u5185\u8DEF\u5F84\uFF1A\u5C31\u662F\u653E .md \u7684\u90A3\u4E2A\u6587\u4EF6\u5939\uFF0C\u4F8B\u5982\u300C02 \u8D44\u6E90/03 \u4E66\u5E93\u300D\u3002");
        input.focus();
        return;
      }
      if (libHas(path)) {
        this.say(note, `\u300C${path}\u300D\u5DF2\u7ECF\u5728\u4E66\u5E93\u91CC\u4E86\uFF0C\u4E0D\u7528\u91CD\u590D\u6DFB\u52A0\u3002`);
        return;
      }
      if (this.opts.applyRoot) {
        add.disabled = true;
        add.setText("\u6DFB\u52A0\u4E2D\u2026");
        let ok = false;
        try {
          ok = await this.opts.applyRoot(path);
        } catch (e) {
          ok = false;
        }
        add.disabled = false;
        add.setText("\u6DFB\u52A0\u4E66\u5E93");
        if (!ok) {
          this.say(note, "\u6CA1\u80FD\u5199\u5165\u8FD9\u4E2A\u76EE\u5F55\uFF0C\u53EF\u4EE5\u7A0D\u540E\u5230\u8BBE\u7F6E\u9875\u624B\u52A8\u6DFB\u52A0\u3002");
          return;
        }
      }
      this.applied.add(path);
      const n = (_c2 = (_b2 = (_a2 = this.opts).bookCount) == null ? void 0 : _b2.call(_a2)) != null ? _c2 : 0;
      this.say(
        note,
        n > 0 ? `\u5DF2\u52A0\u5165\u4E66\u5E93\uFF1A${path} \xB7 \u5171 ${n} \u7BC7\u3002\u5207\u5230\u5DE6\u4FA7\u300C\u4E66\u5E93\u300D\u5B50\u9875\u5C31\u80FD\u770B\u5230\u76EE\u5F55\u6811\u4E86\u3002` : `\u5DF2\u52A0\u5165\u4E66\u5E93\uFF1A${path}\u3002\u628A .md \u653E\u8FDB\u53BB\uFF0C\u4FA7\u680F\u7ACB\u523B\u5C31\u4F1A\u51FA\u73B0\u4E66\u76EE\u3002`
      );
      renderChips();
    };
    add.addEventListener("click", () => void submit());
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      void submit();
    });
    renderChips();
    this.say(
      note,
      dirs.length ? `\u4ED3\u5E93\u91CC\u5DF2\u7ECF\u627E\u5230 ${dirs.length} \u4E2A\u5E26 .md \u7684\u76EE\u5F55\uFF1A\u70B9\u4E0B\u9762\u7684\u5019\u9009\u586B\u8FDB\u8F93\u5165\u6846\uFF0C\u518D\u70B9\u300C\u6DFB\u52A0\u4E66\u5E93\u300D\u3002` : "\u4ED3\u5E93\u91CC\u8FD8\u6CA1\u6709 .md \u6587\u4EF6\u3002\u5148\u653E\u51E0\u672C\u4E66\u8FDB\u6765\uFF0C\u6216\u8005\u53BB\u7FA4\u91CC\u4E0B\u8F7D\u73B0\u6210\u7684\u4E66\u62A5\u6587\u6863\u3002"
    );
    const doc = extra.createEl("button", { cls: "ls-onb-link", text: "MD \u6587\u6863\u5236\u4F5C\u8BF4\u660E" });
    doc.addEventListener("click", () => new BookDocGuideModal(this.app).open());
    const qq = extra.createEl("button", { cls: "ls-onb-link", text: `\u590D\u5236\u7FA4\u53F7 ${QQ_GROUP}` });
    qq.addEventListener("click", () => void copyText(QQ_GROUP));
  }
  // ------------------------------------------------------------ 第 3 步：浏览与检索
  buildBrowse({ demo, note }) {
    var _a;
    const shell = demo.createDiv({ cls: "ls-onb-browse" });
    const tabs = shell.createDiv({ cls: "ls-onb-browse-tabs" });
    const libTab = tabs.createEl("button", { cls: "ls-onb-browse-tab is-active", text: "\u4E66\u5E93" });
    const searchTab = tabs.createEl("button", { cls: "ls-onb-browse-tab", text: "\u641C\u7D22" });
    const lib = shell.createDiv({ cls: "ls-onb-pane" });
    const cats = Array.from(new Set(DEMO_BOOKS.map((b) => b.cat)));
    const childRows = [];
    let expanded = /* @__PURE__ */ new Set([(_a = cats[0]) != null ? _a : ""]);
    const drawTree = () => {
      lib.empty();
      childRows.length = 0;
      for (const cat of cats) {
        const row = lib.createDiv({ cls: "ls-onb-cat" + (expanded.has(cat) ? " is-open" : "") });
        setPluginIcon(row.createSpan({ cls: "ls-onb-caret" }), "chevron-right", "\u25B8");
        row.createSpan({ text: cat });
        row.createSpan({
          cls: "ls-onb-mock-n",
          text: String(DEMO_BOOKS.filter((b) => b.cat === cat).length)
        });
        row.addEventListener("click", () => {
          if (expanded.has(cat)) expanded.delete(cat);
          else expanded.add(cat);
          this.say(
            note,
            expanded.has(cat) ? `\u5C55\u5F00\u4E86\u300C${cat}\u300D\u3002\u52FE\u7236\u76EE\u5F55\u5C31\u7B49\u4E8E\u6574\u68F5\u5B50\u6811\u4E00\u8D77\u8BA1\u5165\u68C0\u7D22\u8303\u56F4\u3002` : `\u6536\u8D77\u4E86\u300C${cat}\u300D\u3002\u4FA7\u680F\u91CC\u70B9\u5206\u7C7B\u540D\u5C31\u80FD\u5C55\u5F00\u6216\u6536\u8D77\u3002`
          );
          drawTree();
        });
        for (const book of DEMO_BOOKS.filter((b) => b.cat === cat)) {
          const leaf = lib.createDiv({ cls: "ls-onb-book" });
          leaf.createSpan({ text: book.title });
          leaf.addEventListener("click", () => {
            for (const r of childRows) r.removeClass("is-current");
            leaf.addClass("is-current");
            this.say(note, `\u5355\u51FB\u300C${book.title}\u300D\u5728\u9605\u8BFB\u5668\u91CC\u6253\u5F00\uFF1B\u957F\u6309\u6216\u53F3\u952E\u5219\u5728\u65B0\u6807\u7B7E\u9875\u53E6\u5F00\u4E00\u672C\u3002`);
          });
          leaf.toggleClass("is-hidden", !expanded.has(cat));
          childRows.push(leaf);
        }
      }
    };
    drawTree();
    const search = shell.createDiv({ cls: "ls-onb-pane is-hidden" });
    const field = search.createDiv({ cls: "ls-onb-searchfield" });
    setPluginIcon(field.createSpan({ cls: "ls-onb-searchic" }), "search", "\u2315");
    const find = field.createEl("input", {
      cls: "ls-onb-input",
      attr: {
        type: "text",
        placeholder: "\u68C0\u7D22\u6B63\u6587\uFF0C\u7A7A\u683C\u5206\u9694\u591A\u4E2A\u5173\u952E\u8BCD\u2026",
        spellcheck: "false",
        "aria-label": "\u6A21\u62DF\u5168\u6587\u68C0\u7D22"
      }
    });
    const sum = search.createDiv({ cls: "ls-onb-sum", text: "" });
    const results = search.createDiv({ cls: "ls-onb-results" });
    const run = () => {
      const terms = find.value.trim().split(/\s+/).filter(Boolean);
      results.empty();
      if (!terms.length) {
        for (const b of DEMO_BOOKS) {
          const hitEl = results.createDiv({ cls: "ls-onb-hit" });
          hitEl.createDiv({ cls: "ls-onb-hit-title", text: b.title });
          hitEl.createDiv({ cls: "ls-onb-hit-snip", text: b.text });
        }
        sum.setText(`\u5171 ${DEMO_BOOKS.length} \u7BC7 \xB7 \u8F93\u5165\u5173\u952E\u8BCD\u8BD5\u8BD5`);
        return;
      }
      let hits = 0;
      let mentions = 0;
      for (const b of DEMO_BOOKS) {
        const n = countOf(b.title + b.text, terms);
        if (!n) continue;
        hits++;
        mentions += n;
        const hitEl = results.createDiv({ cls: "ls-onb-hit" });
        const t = hitEl.createDiv({ cls: "ls-onb-hit-title" });
        paintMarks(t, b.title, terms);
        const s = hitEl.createDiv({ cls: "ls-onb-hit-snip" });
        paintMarks(s, b.text, terms);
      }
      if (!hits) {
        results.createDiv({ cls: "ls-onb-empty", text: "\u6CA1\u6709\u547D\u4E2D\uFF0C\u6362\u4E2A\u8BCD\u8BD5\u8BD5\u3002" });
        sum.setText("0 \u7BC7");
        return;
      }
      sum.setText(`${hits} \u7BC7 \xB7 ${mentions} \u5904`);
    };
    find.addEventListener("input", run);
    run();
    const setPane = (which) => {
      libTab.toggleClass("is-active", which === "lib");
      searchTab.toggleClass("is-active", which === "search");
      lib.toggleClass("is-hidden", which !== "lib");
      search.toggleClass("is-hidden", which !== "search");
      if (which === "search") find.focus();
      this.say(
        note,
        which === "lib" ? "\u4E66\u5E93\u9875\uFF1A\u76EE\u5F55\u6811 + \u8F93\u5165\u5373\u7B5B\u4E66\u540D\u3002\u70B9\u5206\u7C7B\u540D\u5C55\u5F00\uFF0C\u70B9\u4E66\u540D\u6253\u5F00\u3002" : "\u641C\u7D22\u9875\uFF1A\u9ED8\u8BA4\u5168\u6587\u68C0\u7D22\u6B63\u6587\uFF0C\u7A7A\u683C\u5206\u9694\u591A\u4E2A\u5173\u952E\u8BCD\uFF0C\u547D\u4E2D\u5904\u4F1A\u9AD8\u4EAE\u3002"
      );
    };
    libTab.addEventListener("click", () => setPane("lib"));
    searchTab.addEventListener("click", () => setPane("search"));
    this.say(note, "\u70B9\u4E0A\u9762\u7684\u300C\u641C\u7D22\u300D\u8BD5\u8BD5\uFF0C\u518D\u8F93\u5165\u300C\u795E\u300D\u6216\u300C\u751F\u547D\u300D\u3002");
  }
  // ------------------------------------------------------------ 第 4 步：开始阅读
  buildReader({ demo, note, extra }) {
    const shell = demo.createDiv({ cls: "ls-onb-reader" });
    const top = shell.createDiv({ cls: "ls-onb-reader-top" });
    const tocBtn = top.createEl("button", {
      cls: "ls-onb-icbtn clickable-icon",
      attr: { "aria-label": "\u5C55\u5F00\u6216\u6536\u8D77\u76EE\u5F55", title: "\u76EE\u5F55" }
    });
    setPluginIcon(tocBtn, "panel-left", "\u2630");
    top.createSpan({ cls: "ls-onb-reader-title", text: "\u5230\u5E95\u6709\u6CA1\u6709\u795E" });
    const fonts = top.createDiv({ cls: "ls-onb-fonts" });
    const minus = fonts.createEl("button", {
      cls: "ls-onb-icbtn",
      text: "A\u2212",
      attr: { "aria-label": "\u7F29\u5C0F\u5B57\u53F7", title: "\u5B57\u53F7 \u2212" }
    });
    const sizeTag = fonts.createSpan({ cls: "ls-onb-fontval", text: "15" });
    const plus = fonts.createEl("button", {
      cls: "ls-onb-icbtn",
      text: "A+",
      attr: { "aria-label": "\u653E\u5927\u5B57\u53F7", title: "\u5B57\u53F7 +" }
    });
    const body = shell.createDiv({ cls: "ls-onb-reader-body" });
    const toc = body.createDiv({ cls: "ls-onb-reader-toc" });
    toc.createDiv({ cls: "ls-onb-toc-cap", text: "\u76EE\u5F55" });
    const page = body.createDiv({ cls: "ls-onb-reader-page" });
    const rail = body.createDiv({ cls: "ls-onb-reader-rail" });
    const heads = [
      "\u7B2C\u4E00\u7AE0\u3000\u5168\u672C\u5723\u7ECF\u7684\u4E00\u5E45\u56FE\u753B",
      "\u7B2C\u4E8C\u7AE0\u3000\u4EBA\u7684\u4E09\u90E8\u5206",
      "\u7B2C\u4E09\u7AE0\u3000\u7075\u4E0E\u9B42"
    ];
    const headEls = [];
    const dots = [];
    heads.forEach((text, i) => {
      var _a;
      const tocRow = toc.createDiv({ cls: "ls-onb-toc-row" + (i === 0 ? " is-active" : "") });
      tocRow.createSpan({ cls: "ls-onb-toc-n", text: String(i + 1) });
      tocRow.createSpan({ cls: "ls-onb-toc-t", text: text.replace(/^第.章\u3000/, "") });
      const h = page.createEl("h5", { text });
      page.createDiv({ cls: "ls-onb-p", text: (_a = DEMO_PASSAGES[i]) != null ? _a : "" });
      headEls.push(h);
      const dot = rail.createSpan({
        cls: "ls-onb-dot" + (i === 0 ? " is-active" : ""),
        attr: { role: "button", tabindex: "0", "aria-label": `\u8DF3\u5230${text}`, title: text }
      });
      dots.push(dot);
      const jump = () => {
        dots.forEach((d, j) => d.toggleClass("is-active", j === i));
        headEls.forEach((el, j) => el.toggleClass("is-flash", j === i));
        tocRow.addClass("is-active");
        for (const r of Array.from(toc.children)) {
          if (r !== tocRow) r.removeClass("is-active");
        }
        if (headEls[i]) page.scrollTop = Math.max(0, headEls[i].offsetTop - 6);
        this.say(note, `\u8DF3\u5230\u300C${text}\u300D\u3002\u6ED1\u8F68\u4E0A\u7684\u5706\u70B9\u5BF9\u5E94\u6BCF\u4E2A\u7EB2\u76EE\u6807\u9898\uFF0C\u60AC\u505C\u80FD\u770B\u5230\u7AE0\u8282\u540D\u3002`);
      };
      dot.addEventListener("click", jump);
      dot.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        jump();
      });
    });
    const status = shell.createDiv({ cls: "ls-onb-reader-status" });
    status.createSpan({ text: "1,240 \u5B57" });
    status.createSpan({ text: "\u672C\u7AE0 48%" });
    status.createSpan({ text: "\u5168\u6587 32%" });
    let tocOpen = true;
    tocBtn.addEventListener("click", () => {
      tocOpen = !tocOpen;
      body.toggleClass("no-toc", !tocOpen);
      tocBtn.toggleClass("is-on", tocOpen);
      this.say(
        note,
        tocOpen ? "\u76EE\u5F55\u5C55\u5F00\u4E86\u3002\u5F00\u5408\u76EE\u5F55\u65F6\u6B63\u6587\u4F1A\u505C\u5728\u539F\u6765\u90A3\u4E00\u6BB5\uFF0C\u4E0D\u4F1A\u8DF3\u8D70\u3002" : "\u76EE\u5F55\u6536\u8D77\u4E86\uFF0C\u6B63\u6587\u53D8\u5BBD\uFF1B\u53F3\u4FA7\u6ED1\u8F68\u7684\u5706\u70B9\u8FD8\u5728\uFF0C\u968F\u65F6\u80FD\u8DF3\u7AE0\u8282\u3002"
      );
    });
    let size = 15;
    const applySize = (next) => {
      size = Math.max(12, Math.min(22, next));
      page.style.fontSize = `${size}px`;
      sizeTag.setText(String(size));
      this.say(note, `\u5B57\u53F7 ${size}px\u3002\u9605\u8BFB\u8BBE\u7F6E\u91CC\u8FD8\u80FD\u8C03\u884C\u8DDD\u3001\u6BB5\u8DDD\u548C\u7248\u5FC3\u5BBD\u5EA6\uFF0C\u6BCF\u9879\u90FD\u80FD\u5355\u72EC\u6062\u590D\u9ED8\u8BA4\u3002`);
    };
    minus.addEventListener("click", () => applySize(size - 1));
    plus.addEventListener("click", () => applySize(size + 1));
    applySize(size);
    this.say(note, "\u70B9\u76EE\u5F55\u6309\u94AE\u3001A\u2212 / A+\uFF0C\u6216\u8005\u53F3\u4FA7\u6ED1\u8F68\u4E0A\u7684\u5706\u70B9\uFF0C\u90FD\u80FD\u7ACB\u523B\u770B\u5230\u53D8\u5316\u3002");
    const start = extra.createEl("button", {
      cls: "ls-onb-btn mod-cta",
      text: "\u6253\u5F00\u4E66\u5E93\u4E0E\u9605\u8BFB\u5668"
    });
    start.addEventListener("click", () => {
      var _a, _b;
      this.close();
      (_b = (_a = this.opts).onStart) == null ? void 0 : _b.call(_a);
    });
    extra.createSpan({
      cls: "ls-onb-extra-tip",
      text: "\u4EE5\u540E\u60F3\u91CD\u770B\uFF1A\u547D\u4EE4\u9762\u677F\u641C\u300C\u65B0\u624B\u5F15\u5BFC\u300D\uFF0C\u6216\u63D2\u4EF6\u8BBE\u7F6E\u9875\u9876\u90E8\u3002"
    });
  }
};

// src/marks-index.ts
var CONCURRENCY = 12;
var EMIT_STEP = 16;
var SAVE_DELAY = 1500;
var ALL_KINDS = ["bold", "strike", "highlight", "underline"];
function covers(a, b) {
  for (const k of b) if (!a.has(k)) return false;
  return true;
}
var MarksIndex = class {
  /**
   * @param kinds 当前要列出来的格式（设置里可开关加粗 / 删除线）。
   *   扫描照样把四种全扫出来存着，这里只决定「看起来有多少」——
   *   改设置时不用重扫几千篇，重画一次列表就够。
   * @param cache 上次扫出来的结果（按 mtime / size 认领），可选
   */
  constructor(books, read, kinds = () => new Set(NOTE_KINDS_DEFAULT), cache2 = null) {
    this.books = books;
    this.read = read;
    this.kinds = kinds;
    this.cache = cache2;
    this.byPath = /* @__PURE__ */ new Map();
    this.listeners = /* @__PURE__ */ new Set();
    this.scanned = 0;
    this.total = 0;
    this.running = false;
    this.reused = 0;
    /** 每开一轮 +1：旧的一轮读到结果发现号变了就自己停手 */
    this.stamp = 0;
    /** 落盘缓存（未接时就是纯内存，行为和以前一样） */
    this.cacheMap = {};
    /** 这份缓存可信地覆盖了哪几种格式（勾上「加粗」时靠它判断要不要重扫） */
    this.cacheKinds = null;
    this.saveTimer = 0;
    this.saving = false;
  }
  /** 这篇里属于当前显示范围的那些标记 */
  visible(spans) {
    const kinds = this.kinds();
    return spans.filter((s) => kinds.has(s.kind));
  }
  subscribe(fn) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  emit() {
    for (const fn of Array.from(this.listeners)) fn();
  }
  /** 扫过没有（哪怕是上一轮扫的） */
  get started() {
    return this.stamp > 0;
  }
  status() {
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
      reused: this.reused
    };
  }
  /** 按书库顺序列出有标记的书（没有标记的不占地方） */
  entries() {
    const out = [];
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
  async run(stamp) {
    const books = this.books();
    this.total = books.length;
    const loaded = this.cache ? await this.cache.load() : { entries: {}, kinds: null };
    if (stamp !== this.stamp) return;
    const cur = this.kinds();
    let cached = loaded.entries;
    let known = loaded.kinds;
    if (!known || !covers(known, cur)) {
      cached = {};
      known = null;
    }
    this.cacheKinds = known;
    this.cacheMap = { ...cached };
    const next = {};
    let cursor = 0;
    const worker = async () => {
      while (true) {
        if (stamp !== this.stamp) return;
        const i = cursor++;
        if (i >= books.length) return;
        const book = books[i];
        const hit = cached[book.path];
        if (hit && hit.mtime === book.mtime && hit.size === book.size) {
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
            console.warn("[Living Stone] \u6807\u8BB0\u626B\u63CF\u8DF3\u8FC7", book.path, e);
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
    if (this.scanned - this.reused >= books.length) this.cacheKinds = new Set(ALL_KINDS);
    Object.assign(this.cacheMap, next);
    const alive = new Set(books.map((b) => b.path));
    for (const key of Object.keys(this.cacheMap)) if (!alive.has(key)) delete this.cacheMap[key];
    this.scheduleSave();
    this.emit();
  }
  /** 删除标记之后直接改内存里的那一篇，省一次读盘 */
  set(path, spans) {
    var _a;
    const book = this.books().find((b) => b.path === path);
    if (!spans.length) this.byPath.delete(path);
    else this.byPath.set(path, { path, title: (_a = book == null ? void 0 : book.title) != null ? _a : path, spans });
    if (book) this.cacheMap[path] = { mtime: book.mtime, size: book.size, spans };
    else delete this.cacheMap[path];
    this.scheduleSave();
    this.emit();
  }
  /** 某篇的正文变了（划词改格式、外部编辑）：重读它自己，别等一整轮 */
  async rescanPath(path) {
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
    } catch (e) {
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
  kindsChanged() {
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
  saveKinds() {
    const cur = this.kinds();
    if (!this.cacheKinds) return cur;
    const out = /* @__PURE__ */ new Set();
    for (const k of cur) if (this.cacheKinds.has(k)) out.add(k);
    return out;
  }
  /** 缓存落盘：合并成一次写，别每个改动都写 200KB */
  scheduleSave() {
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
  async flushCache() {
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
};

// src/marks-cache.ts
var CACHE_VERSION = 2;
var KIND_CODE = {
  bold: "b",
  strike: "s",
  highlight: "h",
  underline: "u"
};
var CODE_KIND = {
  b: "bold",
  s: "strike",
  h: "highlight",
  u: "underline"
};
var ALL_KINDS2 = ["bold", "strike", "highlight", "underline"];
function encodeKinds(kinds) {
  let out = "";
  for (const kind of ALL_KINDS2) if (kinds.has(kind)) out += KIND_CODE[kind];
  return out;
}
function decodeKinds(mk) {
  const set = /* @__PURE__ */ new Set();
  for (const ch of mk) {
    const kind = CODE_KIND[ch];
    if (kind) set.add(kind);
  }
  return set;
}
function encodeMarksCache(map, kinds) {
  var _a;
  const books = {};
  for (const [path, e] of Object.entries(map)) {
    const spans = [];
    for (const s of e.spans) {
      if (!kinds.has(s.kind)) continue;
      spans.push([(_a = KIND_CODE[s.kind]) != null ? _a : "h", s.text, s.open[0], s.open[1], s.close[0], s.close[1], s.line]);
    }
    books[path] = [e.mtime, e.size, spans];
  }
  return JSON.stringify({ v: CACHE_VERSION, mk: encodeKinds(kinds), books });
}
function decodeMarksCache(text) {
  var _a;
  const out = { entries: {}, kinds: null };
  if (!text) return out;
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return out;
  }
  const bag = data;
  if (!bag || typeof bag !== "object") return out;
  const legacy = bag.v === 1;
  if (bag.v !== CACHE_VERSION && !legacy) return out;
  const books = bag.books;
  if (!books || typeof books !== "object") return out;
  for (const [path, raw] of Object.entries(books)) {
    if (!Array.isArray(raw) || raw.length < 3) continue;
    const [mtime, size, spans] = raw;
    if (typeof mtime !== "number" || typeof size !== "number" || !Array.isArray(spans)) continue;
    const list = [];
    for (const s of spans) {
      if (!Array.isArray(s) || s.length < 7) continue;
      const kind = CODE_KIND[String(s[0])];
      if (!kind) continue;
      list.push({
        kind,
        text: String((_a = s[1]) != null ? _a : ""),
        open: [Number(s[2]) || 0, Number(s[3]) || 0],
        close: [Number(s[4]) || 0, Number(s[5]) || 0],
        line: Number(s[6]) || 0
      });
    }
    out.entries[path] = { mtime, size, spans: list };
  }
  if (legacy) out.kinds = new Set(ALL_KINDS2);
  else if (typeof bag.mk === "string") out.kinds = decodeKinds(bag.mk);
  return out;
}
function fileMarksCache(adapter, path) {
  return {
    async load() {
      try {
        if (!await adapter.exists(path)) return { entries: {}, kinds: null };
        return decodeMarksCache(await adapter.read(path));
      } catch (e) {
        console.warn("[Living Stone] \u6807\u8BB0\u7F13\u5B58\u8BFB\u53D6\u5931\u8D25\uFF0C\u6309\u5168\u91CF\u91CD\u626B\u5904\u7406", e);
        return { entries: {}, kinds: null };
      }
    },
    async save(map, kinds) {
      try {
        await adapter.write(path, encodeMarksCache(map, kinds));
      } catch (e) {
        console.warn("[Living Stone] \u6807\u8BB0\u7F13\u5B58\u5199\u5165\u5931\u8D25", e);
      }
    }
  };
}

// src/warm-cache.ts
var import_obsidian12 = require("obsidian");
var CacheWarmer = class extends import_obsidian12.Component {
  constructor(ctx) {
    var _a, _b, _c, _d;
    super();
    this.ctx = ctx;
    this.queue = [];
    this.running = false;
    this.token = 0;
    this.idleId = null;
    const w = window;
    this.idleCallback = (_b = (_a = w.requestIdleCallback) == null ? void 0 : _a.bind(w)) != null ? _b : null;
    this.cancelIdle = (_d = (_c = w.cancelIdleCallback) == null ? void 0 : _c.bind(w)) != null ? _d : null;
  }
  /** 排一批书等候预热；已在队列或已缓存的不重复排 */
  enqueue(books, limit = 3) {
    this.queue = books.filter((b) => !!(b == null ? void 0 : b.path) && !b.path.endsWith("/")).slice(0, limit).map((b) => b);
    if (!this.queue.length) return;
    this.schedule();
  }
  /** 用户开始读别的书：取消当前与排队中的预热 */
  cancel() {
    var _a;
    this.token++;
    this.queue = [];
    this.running = false;
    if (this.idleId !== null) {
      (_a = this.cancelIdle) == null ? void 0 : _a.call(this, this.idleId);
      this.idleId = null;
    }
  }
  schedule() {
    if (this.running || !this.queue.length) return;
    this.running = true;
    const run = () => {
      this.idleId = null;
      void this.drain();
    };
    this.idleId = this.idleCallback ? this.idleCallback(run, { timeout: 1500 }) : window.setTimeout(run, 600);
  }
  async drain() {
    const myToken = this.token;
    while (this.queue.length && myToken === this.token) {
      const book = this.queue.shift();
      if (book.path === this.ctx.activePath()) continue;
      try {
        await this.warmOne(book, myToken);
      } catch (e) {
      }
      if (myToken !== this.token) break;
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }
    this.running = false;
    if (this.queue.length && myToken === this.token) this.schedule();
  }
  async warmOne(book, myToken) {
    var _a;
    const { cache: cache2, read, app } = this.ctx;
    let raw;
    try {
      raw = await read(book);
    } catch (e) {
      return;
    }
    if (myToken !== this.token || book.path === this.ctx.activePath()) return;
    const fp = fingerprintOf(book.mtime, book.size, raw);
    if (await cache2.get(book.path, fp)) return;
    if (myToken !== this.token) return;
    const cached = (_a = getPrepared(book.path, book.mtime, book.size, raw)) != null ? _a : prepare(raw, {
      exists: (target) => !!app.metadataCache.getFirstLinkpathDest(target, book.path)
    });
    if (!getPrepared(book.path, book.mtime, book.size, raw)) {
      putPrepared(book.path, book.mtime, book.size, raw, cached);
    }
    if (myToken !== this.token) return;
    const sink = activeDocument.createElement("div");
    sink.className = "lsr-render-sink";
    activeDocument.body.appendChild(sink);
    try {
      if (cached.text.length >= 1e5 && canRenderPlain(cached.text)) {
        return;
      }
      await import_obsidian12.MarkdownRenderer.render(app, cached.text, sink, book.path, this);
      if (myToken !== this.token) return;
      await cache2.put(book.path, fp, cacheableHtml(sink), cached.text.length);
    } finally {
      sink.remove();
    }
  }
};

// src/persist.ts
var HISTORY_FILE = "history.json";
var READING_NOW_FILE = "reading-now.json";
var LIBRARY_INDEX_FILE = "library-index.json";
var HISTORY_VERSION = 1;
var READING_NOW_VERSION = 1;
function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function encodeHistory(records) {
  return JSON.stringify({
    version: HISTORY_VERSION,
    records: records.map((r) => ({
      path: r.path,
      at: num(r.at),
      scroll: num(r.scroll),
      maxScroll: num(r.maxScroll),
      headingDy: num(r.headingDy),
      heading: typeof r.heading === "string" ? r.heading : ""
    }))
  });
}
function decodeHistory(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return null;
  }
  const bag = data;
  if (!bag || typeof bag !== "object") return null;
  if (bag.version !== HISTORY_VERSION || !Array.isArray(bag.records)) return null;
  const out = [];
  for (const raw of bag.records) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw;
    if (typeof r.path !== "string" || !r.path) continue;
    out.push({
      path: r.path,
      at: num(r.at),
      scroll: num(r.scroll),
      maxScroll: num(r.maxScroll),
      headingDy: num(r.headingDy),
      heading: typeof r.heading === "string" ? r.heading : ""
    });
  }
  return out;
}
function encodeReadingNow(paths) {
  return JSON.stringify({
    version: READING_NOW_VERSION,
    paths: paths.filter((p) => typeof p === "string" && p)
  });
}
function decodeReadingNow(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return null;
  }
  const bag = data;
  if (!bag || typeof bag !== "object") return null;
  if (bag.version !== READING_NOW_VERSION || !Array.isArray(bag.paths)) return null;
  return bag.paths.filter((p) => typeof p === "string" && !!p);
}
function encodeIndex(record) {
  return JSON.stringify(record);
}
function decodeIndex(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return null;
  }
  const bag = data;
  if (!bag || typeof bag !== "object") return null;
  if (typeof bag.version !== "number" || !Array.isArray(bag.books)) return null;
  return {
    version: bag.version,
    root: typeof bag.root === "string" ? bag.root : "",
    roots: Array.isArray(bag.roots) ? bag.roots.filter((r) => typeof r === "string") : void 0,
    books: bag.books.filter(
      (b) => !!b && typeof b === "object" && typeof b.path === "string"
    ),
    ignore: Array.isArray(bag.ignore) ? bag.ignore.filter((s) => typeof s === "string") : [],
    ignoreBooks: Array.isArray(bag.ignoreBooks) ? bag.ignoreBooks.filter((s) => typeof s === "string") : []
  };
}
function settingsForDisk(settings) {
  const out = { ...settings };
  delete out.readingNow;
  return out;
}
function fileDataStore(adapter, dir) {
  const base = dir.replace(/\/+$/, "");
  const pathOf = (file) => `${base}/${file}`;
  const last = /* @__PURE__ */ new Map();
  const readText = async (file) => {
    const path = pathOf(file);
    try {
      if (!await adapter.exists(path)) return null;
      const text = await adapter.read(path);
      last.set(file, text);
      return text;
    } catch (e) {
      console.warn(`[Living Stone] \u8BFB\u53D6 ${file} \u5931\u8D25\uFF0C\u6309\u4E0D\u5B58\u5728\u5904\u7406`, e);
      return null;
    }
  };
  const writeText = async (file, text) => {
    if (last.get(file) === text) return;
    try {
      await adapter.write(pathOf(file), text);
      last.set(file, text);
    } catch (e) {
      console.warn(`[Living Stone] \u5199\u5165 ${file} \u5931\u8D25\uFF0C\u7A0D\u540E\u91CD\u8BD5`, e);
    }
  };
  return {
    async load() {
      const [h, r, i] = await Promise.all([
        readText(HISTORY_FILE),
        readText(READING_NOW_FILE),
        readText(LIBRARY_INDEX_FILE)
      ]);
      return {
        history: h === null ? null : decodeHistory(h),
        readingNow: r === null ? null : decodeReadingNow(r),
        index: i === null ? null : decodeIndex(i)
      };
    },
    async writeHistory(records) {
      await writeText(HISTORY_FILE, encodeHistory(records));
    },
    async writeReadingNow(paths) {
      await writeText(READING_NOW_FILE, encodeReadingNow(paths));
    },
    async writeIndex(record) {
      await writeText(LIBRARY_INDEX_FILE, encodeIndex(record));
    }
  };
}

// src/main.ts
function readVersion(text) {
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object") return null;
    const v = data.version;
    return typeof v === "string" ? v : "";
  } catch (e) {
    return null;
  }
}
var LivingStonePlugin = class extends import_obsidian13.Plugin {
  constructor() {
    super(...arguments);
    this.settings = { ...DEFAULT_SETTINGS };
    /** 正文签名索引：查询时先把候选从几千篇压到几十篇；不可用时自动退回全库扫描 */
    this.searchIndex = null;
    /** 渲染结果缓存：Obsidian 渲染好的 HTML 按文件指纹存 IndexedDB，重复打开秒开 */
    this.renderCache = null;
    /** 渲染缓存预热：空闲时把「正在阅读」的下一本提前渲好 */
    this.cacheWarmer = null;
    /** 兼容 v1 的 recent 路径清单；新数据统一放在 history 里 */
    this.recent = [];
    /** 按最近阅读时间倒序，最多 40 条；同一条同时保存该书的阅读位置 */
    this.history = [];
    /** 最近用过（或正在看）的阅读器标签页；多标签时单击书行切到这里 */
    this.lastReaderLeaf = null;
    this.persisted = {};
    /** 拆分落盘：历史 / 正在阅读 / 书目索引各自一个 json，data.json 只留设置 */
    this.splitStore = null;
    /** 上次写进 data.json 的设置文本：没变就不重复写 */
    this.lastSettingsText = "";
    this.saveTimer = 0;
    /** 本次会话里已经提示过的新版本，避免重复检查时刷屏 */
    this._updateNoticeShown = "";
    // ------------------------------------------------------------ 新手引导
    /** 本次会话只自动弹一次：重载插件不该反复打扰 */
    this.onboardingShown = false;
    /** 引导已经开着：命令面板 / 设置页再点一次不该叠出第二个 */
    this.onboardingOpen = false;
    // ------------------------------------------------------------ 索引
    /** 正文索引的防抖计时器：连续改动只重算一次 */
    this.searchIndexTimer = 0;
    this.indexTry = 0;
    this.indexTimer = 0;
    /** 「文件数稳了再落盘」的确认定时器 */
    this.settleTimer = 0;
    /** 最近一次扫描到的 vault 文件数，用来判断「vault 是不是还在陆续扫入」 */
    this.scanTotal = -1;
    this.scanSame = 0;
    /** 正在后台重试扫描：界面据此显示「正在扫描」而不是「没有文档」 */
    this.indexBusy = false;
    /** 同一篇连改几次只扫一次：写盘 + 重扫都要等手停下来 */
    this.markRescanTimers = /* @__PURE__ */ new Map();
    /** 外部改正文时防抖重画：编辑器连续输入会连发 modify，没必要一句一重画 */
    this.readerRefreshTimers = /* @__PURE__ */ new Map();
  }
  async onload() {
    var _a, _b, _c, _d;
    initDebug(this);
    dlog(`\u63D2\u4EF6\u52A0\u8F7D v${this.manifest.version} manifest=${this.manifest.id}`);
    const data = (_a = await this.loadData()) != null ? _a : {};
    this.persisted = data;
    this.splitStore = fileDataStore(this.app.vault.adapter, this.pluginDir());
    const split = await this.splitStore.load();
    const cachedIndex = (_b = split.index) != null ? _b : data.index;
    if (cachedIndex) this.persisted.index = cachedIndex;
    this.settings = { ...DEFAULT_SETTINGS, ...(_c = data.settings) != null ? _c : {} };
    if (!Array.isArray(this.settings.expanded)) this.settings.expanded = [];
    const legacyScope = (_d = data.settings) == null ? void 0 : _d.searchScope;
    if (typeof this.settings.railDots !== "boolean") this.settings.railDots = true;
    if (typeof this.settings.outlineFontSize !== "number" || !Number.isFinite(this.settings.outlineFontSize)) {
      this.settings.outlineFontSize = DEFAULT_SETTINGS.outlineFontSize;
    }
    this.settings.outlineFontSize = Math.min(20, Math.max(10, Math.round(this.settings.outlineFontSize)));
    if (typeof this.settings.outlineKeepOpen !== "boolean") {
      this.settings.outlineKeepOpen = DEFAULT_SETTINGS.outlineKeepOpen;
    }
    if (typeof this.settings.outlineFullTitle !== "boolean") {
      this.settings.outlineFullTitle = DEFAULT_SETTINGS.outlineFullTitle;
    }
    if (typeof this.settings.outlineDivider !== "boolean") {
      this.settings.outlineDivider = DEFAULT_SETTINGS.outlineDivider;
    }
    for (const key of ["statusChars", "statusOverall", "statusChapter"]) {
      if (typeof this.settings[key] !== "boolean") this.settings[key] = true;
    }
    if (typeof this.settings.historyLimit !== "number" || !Number.isFinite(this.settings.historyLimit)) {
      this.settings.historyLimit = DEFAULT_SETTINGS.historyLimit;
    }
    this.settings.historyLimit = Math.min(200, Math.max(5, Math.round(this.settings.historyLimit)));
    if (typeof this.settings.autoCheckUpdate !== "boolean") this.settings.autoCheckUpdate = true;
    if (typeof this.settings.lastVersion !== "string") this.settings.lastVersion = "";
    if (typeof this.settings.lastUpdateCheckAt !== "number") this.settings.lastUpdateCheckAt = 0;
    if (typeof this.settings.dismissedVersion !== "string") this.settings.dismissedVersion = "";
    if (!Array.isArray(this.settings.searchScopes)) {
      this.settings.searchScopes = typeof legacyScope === "string" && legacyScope ? [legacyScope] : [];
    }
    if (Array.isArray(legacyScope)) this.settings.searchScopes = legacyScope.filter((s) => typeof s === "string");
    this.recent = Array.isArray(data.recent) ? data.recent : [];
    if (split.history) {
      this.history = split.history;
    } else if (Array.isArray(data.reading)) {
      this.history = data.reading.filter(
        (r) => !!r && typeof r.path === "string"
      );
    } else if (this.recent.length) {
      this.history = this.recent.map((path) => ({
        path,
        at: 0,
        scroll: 0,
        maxScroll: 0,
        headingDy: 0,
        heading: ""
      }));
    }
    this.recent = this.history.map((r) => r.path);
    if (typeof this.settings.onboardingDone !== "boolean") {
      this.settings.onboardingDone = onboardingSeenBefore({
        ...data,
        index: cachedIndex,
        reading: this.history,
        recent: this.recent
      });
    }
    this.settings.ignoreFolders = normalizeIgnore(this.settings.ignoreFolders);
    this.settings.ignoreBooks = normalizeIgnoreBooks(this.settings.ignoreBooks);
    if (split.readingNow) this.settings.readingNow = split.readingNow;
    this.settings.readingNow = normalizeRoots(this.settings.readingNow);
    if (this.settings.coverSize !== "s" && this.settings.coverSize !== "l") this.settings.coverSize = "m";
    const legacyRoot = typeof this.settings.dataRoot === "string" ? this.settings.dataRoot : "";
    const migrated = normalizeRoots(this.settings.dataRoots);
    this.settings.dataRoots = migrated.length ? migrated : normalizeRoots(legacyRoot);
    const legacyNames = Array.isArray(this.settings.dataRootNames) ? this.settings.dataRootNames : [];
    this.settings.dataRootNames = this.settings.dataRoots.map(
      (_, i) => typeof legacyNames[i] === "string" ? legacyNames[i].trim() : ""
    );
    this.library = new Library(this.app);
    this.library.setIgnore(this.settings.ignoreFolders);
    this.library.setIgnoreBooks(this.settings.ignoreBooks);
    if (this.library.canUseCache(cachedIndex, this.settings.dataRoots)) {
      this.library.loadFrom(cachedIndex, this.settings.dataRoots);
      dlog(`\u7528\u7F13\u5B58\u79D2\u5F00 \u4E66\u76EE ${this.library.books.length} \u7BC7`);
    }
    void this.saveNow();
    this.ensureIndex("onload");
    this.searchIndex = new SearchIndex(
      new IdbSearchIndexStore(`${this.app.vault.getName()}|${this.app.vault.configDir}`),
      (b) => this.library.read(b)
    );
    this.renderCache = new IdbRenderCache(
      `living-stone-render|${this.app.vault.getName()}|${this.app.vault.configDir}`
    );
    const renderCache = this.renderCache;
    this.cacheWarmer = this.addChild(new CacheWarmer({
      app: this.app,
      cache: renderCache,
      read: (b) => this.library.read(b),
      activePath: () => this.activeReaderPath()
    }));
    this.marksIndex = new MarksIndex(
      () => this.library.books,
      (b) => this.library.read(b),
      () => noteKinds(this.settings.noteBold, this.settings.noteStrike),
      fileMarksCache(this.app.vault.adapter, `${this.pluginDir()}/marks-cache.json`)
    );
    const bump = this.debounce(() => {
      this.ensureIndex("vault-change");
      this.queueSearchIndex();
    }, 900);
    this.app.workspace.onLayoutReady(() => {
      this.ensureIndex("layout-ready");
      window.setTimeout(() => this.queueSearchIndex(), 2500);
      this.dropLegacySearchLeaves();
      void this.cleanupUpdateBackups();
      void this.onUpdateFlow();
      this.maybeShowOnboarding();
    });
    this.registerEvent(this.app.metadataCache.on("resolved", bump));
    this.registerEvent(this.app.vault.on("create", bump));
    this.registerEvent(this.app.vault.on("delete", bump));
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        this.handleRename(oldPath, file.path);
        bump();
      })
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (file.extension !== "md") return;
        this.queueMarkRescan(file.path);
        this.queueReaderRefresh(file.path);
      })
    );
    this.registerView(VIEW_TYPE_LIBRARY, (leaf) => new LibrarySidebarView(leaf, this));
    this.registerView(VIEW_TYPE_READER, (leaf) => new ReaderView(leaf, this));
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf && this.asReader(leaf.view)) this.lastReaderLeaf = leaf;
        this.markCurrentBook();
      })
    );
    this.registerView(VIEW_TYPE_SEARCH, (leaf) => new LegacySearchView(leaf, this));
    dlog(`\u89C6\u56FE\u5DF2\u6CE8\u518C \u4E66\u76EE ${this.library.books.length} \u7BC7 roots=${this.settings.dataRoots.join(" | ")}`);
    this.addRibbonIcon("book-open", "Living Stone\uFF1A\u4E66\u5E93 + \u9605\u8BFB", () => void this.openWorkspace());
    this.addCommand({
      id: "open-workspace",
      name: "\u6253\u5F00\u4E66\u5E93\u4E0E\u9605\u8BFB\u5668",
      callback: () => void this.openWorkspace()
    });
    this.addCommand({
      id: "open-library",
      name: "\u6253\u5F00\u4E66\u5E93\u4FA7\u680F",
      callback: () => void this.activateLibrary()
    });
    this.addCommand({
      id: "open-reader",
      name: "\u6253\u5F00\u9605\u8BFB\u5668\u6807\u7B7E\u9875",
      callback: () => void this.activateReader()
    });
    this.addCommand({
      id: "open-history",
      name: "\u6253\u5F00\u9605\u8BFB\u5386\u53F2",
      callback: () => void this.openHistory()
    });
    this.addCommand({
      id: "rebuild-index",
      name: "\u91CD\u5EFA\u4E66\u5E93\u7D22\u5F15",
      callback: async () => {
        await this.rebuildIndex();
        this.refreshViews();
      }
    });
    this.addCommand({
      id: "show-onboarding",
      name: "\u65B0\u624B\u5F15\u5BFC\uFF1A\u4E66\u5E93\u3001\u68C0\u7D22\u4E0E\u9605\u8BFB",
      callback: () => this.showOnboarding()
    });
    this.addSettingTab(new LibrarySettingTab(this.app, this));
  }
  onunload() {
    var _a, _b;
    window.clearTimeout(this.indexTimer);
    window.clearTimeout(this.settleTimer);
    window.clearTimeout(this.searchIndexTimer);
    for (const t of this.markRescanTimers.values()) window.clearTimeout(t);
    this.markRescanTimers.clear();
    for (const t of this.readerRefreshTimers.values()) window.clearTimeout(t);
    this.readerRefreshTimers.clear();
    (_a = this.marksIndex) == null ? void 0 : _a.destroy();
    (_b = this.cacheWarmer) == null ? void 0 : _b.cancel();
    this.cacheWarmer = null;
    this.renderCache = null;
    void this.saveNow(false);
  }
  /** 首次安装自动弹；老用户的 onboardingDone 早已是 true，直接跳过 */
  maybeShowOnboarding() {
    if (this.settings.onboardingDone || this.onboardingShown) return;
    this.onboardingShown = true;
    window.setTimeout(() => this.showOnboarding(true), 1200);
  }
  /** 命令面板与设置页的入口；firstRun 只影响开头那句文案 */
  showOnboarding(firstRun = false) {
    if (this.onboardingOpen) return;
    this.onboardingOpen = true;
    new OnboardingModal(this.app, {
      firstRun,
      dirs: () => {
        var _a, _b, _c;
        return foldersFromFiles((_c = (_b = (_a = this.app.vault).getFiles) == null ? void 0 : _b.call(_a)) != null ? _c : [], true);
      },
      roots: () => {
        var _a;
        return (_a = this.settings.dataRoots) != null ? _a : [];
      },
      bookCount: () => this.library.books.length,
      // 引导里点「添加书库」是真的写进设置：首次安装顺手就配好了
      applyRoot: async (path) => {
        var _a, _b;
        const roots = (_a = this.settings.dataRoots) != null ? _a : [];
        const next = normalizeRoots([...roots, path]);
        if (next.length === roots.length) return false;
        await this.setDataRoots(next, [...(_b = this.settings.dataRootNames) != null ? _b : [], ""]);
        return true;
      },
      onDone: () => {
        this.onboardingOpen = false;
        if (this.settings.onboardingDone) return;
        this.settings.onboardingDone = true;
        void this.saveNow();
      },
      onStart: () => void this.openWorkspace()
    }).open();
  }
  /** 书库根目录 / 忽略清单变了，整份索引作废重建 */
  searchFingerprint() {
    return JSON.stringify([
      this.settings.dataRoots,
      this.settings.ignoreFolders,
      this.settings.ignoreBooks
    ]);
  }
  queueSearchIndex() {
    if (!this.searchIndex) return;
    window.clearTimeout(this.searchIndexTimer);
    this.searchIndexTimer = window.setTimeout(() => {
      var _a;
      void ((_a = this.searchIndex) == null ? void 0 : _a.ensure(this.library.books, this.searchFingerprint()));
    }, 1500);
  }
  debounce(fn, wait) {
    let t = 0;
    return () => {
      window.clearTimeout(t);
      t = window.setTimeout(fn, wait);
    };
  }
  retryScan(tag, why) {
    const delays = [300, 600, 1200, 2e3, 3e3, 4e3, 5e3, 6e3];
    if (this.indexTry >= 12) {
      this.indexBusy = false;
      dlog(`\u5DF2\u91CD\u8BD5 ${this.indexTry} \u6B21\u4ECD\u62FF\u4E0D\u5230\u7ED3\u679C\uFF0C\u5148\u7EF4\u6301\u73B0\u72B6\uFF08${tag}\uFF09`);
      return;
    }
    const wait = delays[Math.min(this.indexTry, delays.length - 1)];
    this.indexTry++;
    this.indexBusy = true;
    dlog(`${why}\uFF0C${wait}ms \u540E\u91CD\u8BD5\uFF08${tag} \u7B2C ${this.indexTry} \u6B21\uFF09`);
    window.clearTimeout(this.indexTimer);
    this.indexTimer = window.setTimeout(() => this.ensureIndex(tag), wait);
  }
  /**
   * 从 vault 真实文件清单重建书库索引。
   * 有两个坑都不能踩：
   * 1. 插件 onload 时 getFiles() 往往是空的 → 退避重试，等 vault 就绪；
   * 2. vault 是**陆续**扫进来的，中途能拿到几百个文件、却一个书库文件都还没有。
   *    这时若直接采信「0 篇」，就会把原本 3360 篇的缓存覆盖成空，界面整片空白。
   *    所以：缓存里明明有书、这次却扫出 0 篇，就判定「还在扫描」，先哄着旧数据、稍后再试。
   */
  ensureIndex(tag = "init") {
    var _a, _b, _c;
    window.clearTimeout(this.settleTimer);
    const total = this.app.vault.getFiles().length;
    const before = this.library.books.length;
    if (total === this.scanTotal) this.scanSame++;
    else {
      this.scanSame = 0;
      this.scanTotal = total;
    }
    if (total === 0) {
      this.retryScan(tag, "vault \u8FD8\u6CA1\u626B\u5B8C");
      return;
    }
    const snapshot = before > 0 ? this.library.toRecord() : null;
    const books = this.library.build(this.settings.dataRoots);
    const partial = books.length === 0 && this.scanSame < 2;
    if (partial) {
      if (snapshot) this.library.loadFrom(snapshot, this.settings.dataRoots);
      this.retryScan(tag, `\u53EA\u626B\u5230 0 \u7BC7\uFF08vault \u5171 ${total} \u4E2A\u6587\u4EF6\u3001\u7F13\u5B58 ${before} \u7BC7\uFF09\u2192 \u4ECD\u5728\u626B\u63CF`);
      return;
    }
    this.indexTry = 0;
    this.indexBusy = false;
    dlog(`\u626B\u63CF\u5B8C\u6210 \u4E66\u76EE ${books.length} \u7BC7\uFF08vault \u5171 ${total} \u4E2A\u6587\u4EF6 \xB7 ${tag}\uFF09`);
    if (books.length !== before) this.refreshViews();
    const persisted = (_c = (_b = (_a = this.persisted.index) == null ? void 0 : _a.books) == null ? void 0 : _b.length) != null ? _c : -1;
    if (this.scanSame >= 1) {
      if (books.length !== persisted) void this.saveNow();
    } else {
      window.clearTimeout(this.settleTimer);
      this.settleTimer = window.setTimeout(() => this.ensureIndex("settle"), 2500);
    }
  }
  // ------------------------------------------------------------ 打开视图
  async ensureSidebar(kind, type) {
    const existing = this.app.workspace.getLeavesOfType(type);
    if (existing.length) {
      void this.app.workspace.revealLeaf(existing[0]);
      return existing[0];
    }
    const leaf = kind === "left" ? this.app.workspace.getLeftLeaf(false) : this.app.workspace.getRightLeaf(false);
    if (!leaf) return null;
    await leaf.setViewState({ type, active: true });
    void this.app.workspace.revealLeaf(leaf);
    return leaf;
  }
  /** 旧版右侧「检索」侧栏已经被左侧书库栏吸收，这里把遗留的叶子收掉 */
  dropLegacySearchLeaves() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_SEARCH)) {
      if (leaf.view.getViewType() === VIEW_TYPE_SEARCH) {
        try {
          leaf.detach();
        } catch (e) {
          dlog(`\u6536\u6389\u65E7\u68C0\u7D22\u4FA7\u680F\u5931\u8D25 ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
  }
  async activateLibrary() {
    await this.ensureSidebar("left", VIEW_TYPE_LIBRARY);
  }
  async openWorkspace() {
    await this.activateLibrary();
    const reader = this.app.workspace.getLeavesOfType(VIEW_TYPE_READER);
    if (!reader.length) await this.activateReader();
  }
  /**
   * 判断一个 leaf.view 是不是我们的阅读器。
   * 不看 instanceof（延迟视图/重复加载会假阴），也不看「有没有 open 方法」
   * —— View 自带 open()，那样谁都像。只认明确的类型标记 + 能力。
   */
  asReader(view) {
    const v = view;
    if (!v || typeof v.getViewType !== "function") return null;
    if (v.getViewType() !== VIEW_TYPE_READER) return null;
    if (v.isLivingStoneReader !== true || typeof v.openBook !== "function") return null;
    return view;
  }
  /** 把 leaf 上的延迟视图催起来（不同版本这个方法挂在 leaf 或 view 上） */
  async wakeLeaf(leaf) {
    const targets = [leaf, leaf.view];
    for (const target of targets) {
      const fn = target.loadIfDeferred;
      if (typeof fn !== "function") continue;
      try {
        await Promise.resolve(fn.call(target));
      } catch (e) {
      }
    }
  }
  nextFrame() {
    return new Promise((r) => window.requestAnimationFrame(() => r()));
  }
  /**
   * 打开阅读器。state 直接交给 setViewState，让 Obsidian 自己在建视图时送进 setState，
   * 这比「建好视图再调用 view.openBook()」可靠 —— 后者在延迟视图下拿不到实例。
   */
  async mountReader(leaf, book, opts = {}) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m, _n, _o, _p, _q, _r, _s;
    const state = book ? {
      path: book.path,
      query: (_a = opts.query) != null ? _a : "",
      context: (_b = opts.context) != null ? _b : "",
      line: (_c = opts.line) != null ? _c : -1,
      mark: (_d = opts.mark) != null ? _d : "",
      ...opts.fromHistory ? { fromHistory: true } : {}
    } : void 0;
    dlog(`mountReader \u5F00\u59CB path=${(_e = book == null ? void 0 : book.path) != null ? _e : "(\u65E0)"} leaf.view=${(_h = (_g = (_f = leaf.view) == null ? void 0 : _f.getViewType) == null ? void 0 : _g.call(_f)) != null ? _h : "?"}`);
    try {
      await leaf.setViewState({ type: VIEW_TYPE_READER, active: true, state });
      const probe = leaf.view;
      dlog(
        `setViewState \u8FD4\u56DE leaf.view=${(_j = (_i = probe == null ? void 0 : probe.getViewType) == null ? void 0 : _i.call(probe)) != null ? _j : "?"} contentEl=${describeEl(probe == null ? void 0 : probe.contentEl)}`
      );
    } catch (e) {
      dlog(`setViewState \u5931\u8D25 ${e instanceof Error ? e.stack : String(e)}`);
      console.error("[Living Stone] setViewState \u5931\u8D25", e);
    }
    await this.wakeLeaf(leaf);
    void this.app.workspace.revealLeaf(leaf);
    this.lastReaderLeaf = leaf;
    this.dumpReaderLeaves("setViewState+reveal \u4E4B\u540E");
    if (!book) return leaf;
    const view = this.asReader(leaf.view);
    if (view) {
      const cur = (_m = (_l = (_k = view.getState) == null ? void 0 : _k.call(view)) == null ? void 0 : _l.path) != null ? _m : "";
      dlog(`\u515C\u5E951 \u547D\u4E2D reader \u5B9E\u4F8B cur=${cur || "(\u7A7A)"} \u76EE\u6807=${book.path}`);
      if (cur !== book.path || opts.mark || opts.query) await view.openBook(book, opts);
      this.dumpReaderLeaves("\u515C\u5E951 \u5B8C\u6210\u540E");
      return leaf;
    }
    for (let i = 0; i < 20; i++) {
      await this.nextFrame();
      await this.wakeLeaf(leaf);
      const later = this.asReader(leaf.view);
      if (later) {
        const cur = (_p = (_o = (_n = later.getState) == null ? void 0 : _n.call(later)) == null ? void 0 : _o.path) != null ? _p : "";
        dlog(`\u515C\u5E952 \u7B2C ${i} \u5E27\u62FF\u5230 reader \u5B9E\u4F8B cur=${cur || "(\u7A7A)"}`);
        if (cur !== book.path) await later.openBook(book, opts);
        return leaf;
      }
    }
    dlog(`\u515C\u5E952 \u5931\u8D25\uFF1A20 \u5E27\u540E\u4ECD\u65E0 reader \u5B9E\u4F8B\uFF0Cleaf.view=${(_s = (_r = (_q = leaf.view) == null ? void 0 : _q.getViewType) == null ? void 0 : _r.call(_q)) != null ? _s : "?"}`);
    console.warn("[Living Stone] \u9605\u8BFB\u5668\u89C6\u56FE\u672A\u5C31\u7EEA", book.path);
    new import_obsidian13.Notice("\u300CLiving Stone\u300D\u9605\u8BFB\u5668\u6CA1\u52A0\u8F7D\u51FA\u6765\uFF0C\u8BF7\u6309 Ctrl+R \u91CD\u8F7D Obsidian \u518D\u8BD5\u3002");
    return leaf;
  }
  dumpReaderLeaves(tag) {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_READER);
    dlog(`${tag} \u9605\u8BFB\u5668 leaf \u5171 ${leaves.length} \u4E2A`);
    leaves.forEach((lf, i) => {
      var _a, _b, _c, _d;
      const v = lf.view;
      dlog(
        `  [${i}] viewType=${(_b = (_a = v == null ? void 0 : v.getViewType) == null ? void 0 : _a.call(v)) != null ? _b : "?"} contentEl=${describeEl(v == null ? void 0 : v.contentEl)} title=${(_d = (_c = v == null ? void 0 : v.getDisplayText) == null ? void 0 : _c.call(v)) != null ? _d : "?"}`
      );
    });
  }
  /** 当前正在看的书；侧栏用它标出已经打开的书 */
  activeReaderPath() {
    var _a, _b, _c;
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_READER);
    const leaf = this.preferredReaderLeaf(leaves);
    const view = leaf ? this.asReader(leaf.view) : null;
    return (_c = (_b = (_a = view == null ? void 0 : view.getState) == null ? void 0 : _a.call(view)) == null ? void 0 : _b.path) != null ? _c : "";
  }
  /**
   * 文件/文件夹改名后，把指向旧路径的本地记录一起搬到新路径。
   * 阅读进度、正在阅读清单都是我们自己存的路径，Obsidian 不会替我们改；
   * 以前不改的表现是：改完名，历史里那本点了打不开、正在阅读只剩个死路径。
   */
  handleRename(oldPath, newPath) {
    var _a, _b;
    if (!oldPath || !newPath || oldPath === newPath) return;
    const swap = (p) => p === oldPath ? newPath : p.startsWith(oldPath + "/") ? newPath + p.slice(oldPath.length) : p;
    let changed = false;
    const nextHistory = this.history.map((r) => {
      const p = swap(r.path);
      if (p === r.path) return r;
      changed = true;
      return { ...r, path: p };
    });
    if (changed) {
      this.history = nextHistory;
      this.recent = this.history.map((r) => r.path).slice(0, 12);
    }
    const shelf = normalizeRoots((_a = this.settings.readingNow) != null ? _a : []);
    const nextShelf = normalizeRoots(shelf.map(swap));
    if (nextShelf.length !== shelf.length || nextShelf.some((p, i) => p !== shelf[i])) {
      this.settings.readingNow = nextShelf;
      changed = true;
    }
    if (changed) void this.saveSoon();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      const view = this.asReader(leaf.view);
      (_b = view == null ? void 0 : view.retargetPath) == null ? void 0 : _b.call(view, oldPath, newPath);
    }
    this.markCurrentBook();
  }
  /**
   * 切书之后让左侧书库立刻认出「当前这本」。
   * 只改高亮用的 class，不重绘整棵树 —— 重绘会丢滚动位置和展开状态，也会闪一下。
   */
  markCurrentBook() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_LIBRARY)) {
      const probe = leaf.view;
      if (typeof probe.syncCurrent !== "function") continue;
      try {
        probe.syncCurrent();
      } catch (e) {
        dlog(`\u540C\u6B65\u4E66\u5E93\u5F53\u524D\u4E66\u9AD8\u4EAE\u5931\u8D25 ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  /** 单击书行时该切到哪个标签：优先当前激活的，其次是最近用过的，最后才是第一个 */
  preferredReaderLeaf(leaves) {
    var _a;
    const active = this.app.workspace.getMostRecentLeaf();
    if (active && leaves.includes(active)) return active;
    if (this.lastReaderLeaf && leaves.includes(this.lastReaderLeaf)) return this.lastReaderLeaf;
    return (_a = leaves[0]) != null ? _a : null;
  }
  /** 在正在看的阅读器标签页里切换书籍；没有阅读器就新建一个 */
  async activateReader(book, opts = {}) {
    var _a, _b;
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_READER);
    dlog(`activateReader \u5DF2\u6709\u9605\u8BFB\u5668 leaf ${existing.length} \u4E2A\uFF0Cbook=${(_a = book == null ? void 0 : book.path) != null ? _a : "(\u65E0)"}`);
    const leaf = (_b = this.preferredReaderLeaf(existing)) != null ? _b : this.app.workspace.getLeaf(true);
    return this.mountReader(leaf, book != null ? book : null, opts);
  }
  /** 始终新开一个标签页（长按书行、检索结果用这个） */
  async openInNewTab(book, opts = {}) {
    dlog(`openInNewTab ${book.path}`);
    return this.mountReader(this.app.workspace.getLeaf("tab"), book, opts);
  }
  // ------------------------------------------------------------ 状态
  async rebuildIndex() {
    this.library.setIgnore(this.settings.ignoreFolders);
    this.library.setIgnoreBooks(this.settings.ignoreBooks);
    this.library.build(this.settings.dataRoots);
    await this.saveNow();
    if (this.searchIndex) await this.searchIndex.clear();
    this.queueSearchIndex();
  }
  /**
   * 阅读器里改了正文（划词加高亮/删除线/加粗）之后调一次：
   * 重扫书目拿到新的 mtime/size，再排队增量重建检索索引。
   * 不动界面、不动阅读历史与「正在阅读」。
   */
  noteBookEdited(path) {
    this.library.build(this.settings.dataRoots);
    this.queueSearchIndex();
    if (path) this.queueMarkRescan(path);
  }
  queueReaderRefresh(path) {
    if (!path) return;
    const old = this.readerRefreshTimers.get(path);
    if (old) window.clearTimeout(old);
    this.readerRefreshTimers.set(
      path,
      window.setTimeout(() => {
        this.readerRefreshTimers.delete(path);
        this.refreshReaderFor([path]);
      }, 300)
    );
  }
  queueMarkRescan(path) {
    if (!path || !this.marksIndex.started) return;
    const old = this.markRescanTimers.get(path);
    if (old) window.clearTimeout(old);
    this.markRescanTimers.set(
      path,
      window.setTimeout(() => {
        this.markRescanTimers.delete(path);
        void this.marksIndex.rescanPath(path);
      }, 500)
    );
  }
  /** 侧栏删了标记 / 外部改了文件：正开着这篇的阅读器按新正文重画 */
  refreshReaderFor(paths) {
    var _a, _b, _c, _d;
    if (!paths.length) return;
    const want = new Set(paths);
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      const view = this.asReader(leaf.view);
      const cur = (_c = (_b = (_a = view == null ? void 0 : view.getState) == null ? void 0 : _a.call(view)) == null ? void 0 : _b.path) != null ? _c : "";
      if (cur && want.has(cur)) void ((_d = view == null ? void 0 : view.reloadFromDisk) == null ? void 0 : _d.call(view));
    }
  }
  /** 「增量更新」：只重读 mtime/size 变过的书，不动已经建好的签名 */
  async updateIndex() {
    this.library.setIgnore(this.settings.ignoreFolders);
    this.library.setIgnoreBooks(this.settings.ignoreBooks);
    this.library.build(this.settings.dataRoots);
    await this.saveNow();
    if (this.searchIndex) {
      await this.searchIndex.ensure(this.library.books, this.searchFingerprint());
    }
  }
  /**
   * 设置忽略的文件夹（增/删都走这里）。
   * 改完必须重建索引并刷新两侧栏 —— 忽略是「从库里拿掉」，不是只把界面藏起来：
   * 索引里没有这些书，检索也就不可能命中。
   */
  async setIgnoreFolders(list) {
    const next = normalizeIgnore(list);
    this.settings.ignoreFolders = next;
    this.library.setIgnore(next);
    this.library.setIgnoreBooks(this.settings.ignoreBooks);
    const before = this.library.books.length;
    this.library.build(this.settings.dataRoots);
    dlog(`\u5FFD\u7565\u6E05\u5355 ${next.length} \u4E2A\uFF1A${next.join(" | ") || "(\u7A7A)"}\uFF0C\u4E66\u76EE ${before} \u2192 ${this.library.books.length}`);
    await this.saveNow();
    this.refreshViews();
  }
  /** 更新书库根目录（可多个，顺序即书库界面顺序）：规范化、重建索引、刷新两侧栏 */
  async setDataRoots(list, names) {
    var _a;
    const next = normalizeRoots(list);
    const nameByRoot = /* @__PURE__ */ new Map();
    list.forEach((r, i) => {
      var _a2;
      const n = normalizeRoot(r);
      if (n && !nameByRoot.has(n)) nameByRoot.set(n, ((_a2 = names == null ? void 0 : names[i]) != null ? _a2 : "").trim());
    });
    this.settings.dataRoots = next;
    this.settings.dataRootNames = next.map((r) => {
      var _a2;
      return (_a2 = nameByRoot.get(r)) != null ? _a2 : "";
    });
    this.settings.dataRoot = (_a = next[0]) != null ? _a : "";
    this.library.build(next);
    await this.saveNow();
    this.refreshViews();
  }
  /** 追加一个忽略目录；已经在里面（或父目录已忽略）时不会有变化 */
  async addIgnoreFolder(rel) {
    await this.setIgnoreFolders([...this.settings.ignoreFolders, rel]);
  }
  /** 取消忽略一个目录 */
  async removeIgnoreFolder(rel) {
    await this.setIgnoreFolders(this.settings.ignoreFolders.filter((r) => r !== rel));
  }
  /**
   * 设置单独忽略的书（存 vault 相对路径）。
   * 和目录一样从索引里拿掉：书库看不到、检索也命中不了。
   */
  async setIgnoreBooks(list) {
    const next = normalizeIgnoreBooks(list);
    this.settings.ignoreBooks = next;
    this.library.setIgnoreBooks(next);
    this.library.setIgnore(this.settings.ignoreFolders);
    const before = this.library.books.length;
    this.library.build(this.settings.dataRoots);
    dlog(`\u5355\u4E66\u5FFD\u7565 ${next.length} \u672C\uFF1A${next.join(" | ") || "(\u7A7A)"}\uFF0C\u4E66\u76EE ${before} \u2192 ${this.library.books.length}`);
    await this.saveNow();
    this.refreshViews();
  }
  /** 忽略一本书；重复添加不会有变化 */
  async addIgnoreBook(path) {
    await this.setIgnoreBooks([...this.settings.ignoreBooks, path]);
  }
  /** 恢复一本书 */
  async removeIgnoreBook(path) {
    await this.setIgnoreBooks(this.settings.ignoreBooks.filter((p) => p !== path));
  }
  /** 一次性恢复所有被忽略的目录和书（只重建一次索引） */
  async clearIgnores() {
    this.settings.ignoreFolders = [];
    this.settings.ignoreBooks = [];
    this.library.setIgnore([]);
    this.library.setIgnoreBooks([]);
    this.library.build(this.settings.dataRoots);
    await this.saveNow();
    this.refreshViews();
  }
  // ------------------------------------------------------------ 正在阅读
  /** 加入 / 移出「正在阅读」，已有就当切换；返回切换后的状态 */
  async toggleReadingNow(path) {
    if (!path) return false;
    const list = normalizeRoots(this.settings.readingNow);
    const has = list.includes(path);
    this.settings.readingNow = has ? list.filter((p) => p !== path) : [...list, path];
    await this.saveNow();
    this.refreshViews();
    new import_obsidian13.Notice(has ? "\u5DF2\u79FB\u51FA\u300C\u6B63\u5728\u9605\u8BFB\u300D" : "\u5DF2\u52A0\u5165\u300C\u6B63\u5728\u9605\u8BFB\u300D");
    return !has;
  }
  /**
   * 把书（或「整夹算一本」的文件夹）加入「正在阅读」。
   * 加入文件夹时先把这个文件夹底下零散加入的 md 收掉，书架上只留文件夹这一本，
   * 否则用户会看到「一整本 + 十几章」挤在一起。
   */
  async addReadingNow(paths) {
    const list = normalizeRoots(this.settings.readingNow);
    const incoming = normalizeRoots(paths);
    const folders = incoming.filter((p) => !p.toLowerCase().endsWith(".md"));
    const kept = folders.length ? list.filter((p) => !folders.some((f) => p === f || p.startsWith(f + "/"))) : list;
    const add = incoming.filter((p) => !kept.includes(p));
    if (!add.length && kept.length === list.length) {
      new import_obsidian13.Notice("\u8FD9\u4E9B\u4E66\u5DF2\u7ECF\u5728\u300C\u6B63\u5728\u9605\u8BFB\u300D\u91CC\u4E86");
      return;
    }
    this.settings.readingNow = [...kept, ...add];
    await this.saveNow();
    this.refreshViews();
    new import_obsidian13.Notice(`\u5DF2\u628A ${add.length} \u672C\u52A0\u5165\u300C\u6B63\u5728\u9605\u8BFB\u300D`);
  }
  /** 在书库里显示当前打开的书（供阅读器工具栏调用） */
  revealCurrentInLibrary() {
    const path = this.activeReaderPath();
    if (!path) {
      new import_obsidian13.Notice("\u5F53\u524D\u6CA1\u6709\u6253\u5F00\u7684\u4E66");
      return;
    }
    void this.revealInLibrary(path);
  }
  /** 让左侧书库跳到指定书 / 文件夹并闪一下；文件夹路径请传 folder=true */
  async revealInLibrary(path, folder = false) {
    if (!path) return;
    const leaf = await this.ensureSidebar("left", VIEW_TYPE_LIBRARY);
    if (!leaf) return;
    await this.wakeLeaf(leaf);
    const probe = leaf.view;
    if (typeof probe.revealInLibrary !== "function") return;
    try {
      probe.revealInLibrary(path, folder);
    } catch (e) {
      dlog(`\u4E66\u5E93\u5B9A\u4F4D\u5931\u8D25 ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  /** 书架封面尺寸：只有小 / 中 / 大三档 */
  async setCoverSize(size) {
    this.settings.coverSize = size === "s" || size === "l" ? size : "m";
    await this.saveNow();
    this.refreshViews();
  }
  /**
   * 分享书：单本直接发 md；多本（整个分类）先打包成 zip 再发。
   * 移动端走系统分享面板（微信、文件、隔空投送都在里面）；
   * 桌面端把文件放进系统临时目录并复制文件本身，可直接粘到微信/资源管理器。
   */
  async shareBooks(books, label) {
    const list = (books != null ? books : []).filter((b) => !!(b == null ? void 0 : b.path));
    if (!list.length) {
      new import_obsidian13.Notice("\u8FD9\u91CC\u6CA1\u6709\u53EF\u5206\u4EAB\u7684 Markdown \u6587\u6863\u3002");
      return;
    }
    const used = /* @__PURE__ */ new Set();
    const files = [];
    for (const book of list) {
      let text = "";
      try {
        text = await this.library.read(book);
      } catch (e) {
        dlog(`\u5206\u4EAB\u65F6\u8BFB\u4E0D\u5230 ${book.path}\uFF1A${e instanceof Error ? e.message : String(e)}`);
        continue;
      }
      const base = safeName(book.title);
      let name = `${base}.md`;
      let n = 2;
      while (used.has(name)) name = `${base}-${n++}.md`;
      used.add(name);
      files.push({ name, data: text, mime: "text/markdown" });
    }
    if (!files.length) {
      new import_obsidian13.Notice("\u8BFB\u53D6\u6587\u6863\u5931\u8D25\uFF0C\u6CA1\u6CD5\u5206\u4EAB\u3002");
      return;
    }
    if (files.length === 1) {
      await deliverFiles(files, label || files[0].name, {
        saveToVault: (f) => this.saveShareFile(f)
      });
      return;
    }
    await deliverFiles([packZip(files, `${safeName(label, "\u4E66\u62A5\u6253\u5305")}.zip`)], label, {
      saveToVault: (f) => this.saveShareFile(f)
    });
  }
  /**
   * 手机端拿不到系统分享面板时的兜底：把打包好的文件写进库里的「Living Stone 分享」，
   * 用户可以去系统的「文件」App 里找到再分享。返回库内路径，失败返回 null。
   */
  async saveShareFile(file) {
    var _a, _b;
    const dir = "Living Stone \u5206\u4EAB";
    const ext = (_b = (_a = /\.[a-z0-9]+$/i.exec(file.name)) == null ? void 0 : _a[0]) != null ? _b : "";
    const base = ext ? file.name.slice(0, -ext.length) : file.name;
    const now = /* @__PURE__ */ new Date();
    const p2 = (n) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}`;
    const path = `${dir}/${base}-${stamp}${ext || ".zip"}`;
    try {
      if (!await this.app.vault.adapter.exists(dir)) await this.app.vault.createFolder(dir);
    } catch (e) {
    }
    const bytes = typeof file.data === "string" ? textBytes(file.data) : file.data;
    const buf = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    );
    try {
      await this.app.vault.adapter.writeBinary(path, buf);
      return path;
    } catch (e) {
      dlog(`\u5199\u5165\u5206\u4EAB\u6587\u4EF6\u5931\u8D25\uFF1A${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }
  // ------------------------------------------------------------ 更新
  /** 启动流程：先展示「刚更新到的新版本说明」（若有），再检查云端有无更新 */
  async onUpdateFlow() {
    let shown = false;
    try {
      shown = await this.checkAndShowChangelog();
    } catch (e) {
      console.warn("[Living Stone] \u66F4\u65B0\u8BF4\u660E\u5931\u8D25:", e);
    }
    try {
      if (shown) window.setTimeout(() => void this.checkForUpdate(), 4e3);
      else void this.checkForUpdate();
    } catch (e) {
      console.warn("[Living Stone] \u68C0\u67E5\u66F4\u65B0\u5931\u8D25:", e);
    }
  }
  /** 版本号变了（刚更新过）就弹一次说明；首次安装只记录版本，不打扰 */
  async checkAndShowChangelog() {
    const current = this.manifest.version;
    const last = this.settings.lastVersion || "";
    if (!last) {
      this.settings.lastVersion = current;
      await this.saveSettings();
      return false;
    }
    if (compareVersion(current, last) <= 0) {
      if (last !== current) {
        this.settings.lastVersion = current;
        await this.saveSettings();
      }
      return false;
    }
    const note = await this.getChangelogFor(current);
    this.settings.lastVersion = current;
    await this.saveSettings();
    new UpdateModal(this.app, this, current, note, {
      title: `\u{1F389} Living Stone \u5DF2\u66F4\u65B0\u81F3 v${current}`
    }).open();
    return true;
  }
  /** 设置页「查看」：当前版本改了什么 */
  async showCurrentChangelog() {
    const v = this.manifest.version;
    const note = await this.getChangelogFor(v);
    new UpdateModal(this.app, this, v, note, { title: `\u{1F4DC} Living Stone v${v} \u66F4\u65B0\u8BF4\u660E` }).open();
  }
  /** 设置页「查看历史更新」 */
  showUpdateHistory() {
    new UpdateModal(this.app, this, "", "", {
      historyOnly: true,
      title: "\u{1F4DC} Living Stone \u5386\u53F2\u66F4\u65B0"
    }).open();
  }
  /** 拉远端 manifest 比对版本；manual=true 时无论结果都给提示 */
  async checkForUpdate(manual = false) {
    try {
      if (!manual && !this.settings.autoCheckUpdate) return;
      const now = Date.now();
      if (!manual && now - (this.settings.lastUpdateCheckAt || 0) < 5e3) return;
      this.settings.lastUpdateCheckAt = now;
      try {
        await this.saveSettings();
      } catch (e) {
      }
      const res = await fetchRemote("manifest.json");
      if (!res) {
        if (manual) new import_obsidian13.Notice("\u68C0\u67E5\u66F4\u65B0\u5931\u8D25\uFF1A\u65E0\u6CD5\u83B7\u53D6\u4E91\u7AEF\u7248\u672C\u4FE1\u606F\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u540E\u91CD\u8BD5\u3002");
        return;
      }
      const parsed = readVersion(res.text);
      if (parsed === null) {
        if (manual) new import_obsidian13.Notice("\u68C0\u67E5\u66F4\u65B0\u5931\u8D25\uFF1A\u4E91\u7AEF\u7248\u672C\u4FE1\u606F\u683C\u5F0F\u5F02\u5E38\u3002");
        return;
      }
      const current = this.manifest.version;
      const latest = parsed;
      if (!latest) {
        if (manual) new import_obsidian13.Notice("\u68C0\u67E5\u66F4\u65B0\u5931\u8D25\uFF1A\u4E91\u7AEF\u6CA1\u6709\u7248\u672C\u53F7\u3002");
        return;
      }
      if (compareVersion(latest, current) > 0) {
        if (manual) {
          const note = await this.getChangelogFor(latest);
          new UpdateModal(this.app, this, latest, note, {
            title: `\u{1F4E2} Living Stone \u6709\u53EF\u7528\u66F4\u65B0 v${latest}`,
            downloadVersion: latest,
            onUpdate: () => void this.performUpdate(latest)
          }).open();
        } else if (this.settings.dismissedVersion !== latest) {
          this.showUpdateNotification(latest);
        }
      } else if (manual) {
        new import_obsidian13.Notice(`\u5F53\u524D\u5DF2\u662F\u6700\u65B0\u7248\u672C v${current}`);
      }
    } catch (e) {
      console.error("[Living Stone] \u68C0\u67E5\u66F4\u65B0\u5931\u8D25:", e);
      if (manual) new import_obsidian13.Notice(`\u68C0\u67E5\u66F4\u65B0\u5931\u8D25\uFF1A${e.message}`);
    }
  }
  /** 更新通知：常驻右上角，提供「立即更新 / 查看详情 / 不再提醒」 */
  showUpdateNotification(latest) {
    if (this._updateNoticeShown === latest) return;
    this._updateNoticeShown = latest;
    const notice = new import_obsidian13.Notice("", 0);
    const wrap = createDiv({ cls: "ls-upd-notice" });
    const title = wrap.createDiv({ cls: "ls-upd-notice-title", text: "\u{1F4E2} Living Stone \u6709\u65B0\u7248\u672C\u53EF\u66F4\u65B0" });
    const desc = wrap.createDiv({
      cls: "ls-upd-notice-desc",
      text: `\u6700\u65B0\u7248\u672C v${latest}\uFF08\u5F53\u524D v${this.manifest.version}\uFF09`
    });
    const bar = wrap.createDiv({ cls: "ls-upd-notice-bar" });
    const updateBtn = bar.createEl("button", { cls: "mod-cta", text: "\u7ACB\u5373\u66F4\u65B0" });
    const detailBtn = bar.createEl("button", { text: "\u67E5\u770B\u8BE6\u60C5" });
    const muteBtn = bar.createEl("button", { text: "\u4E0D\u518D\u63D0\u9192" });
    const frag = createFragment();
    frag.appendChild(wrap);
    notice.setMessage(frag);
    const openDetail = async () => {
      const note = await this.getChangelogFor(latest);
      new UpdateModal(this.app, this, latest, note, {
        title: `\u{1F4E2} Living Stone \u6709\u53EF\u7528\u66F4\u65B0 v${latest}`,
        downloadVersion: latest,
        onUpdate: () => void this.performUpdate(latest)
      }).open();
    };
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap || e.target === title || e.target === desc) void openDetail();
    });
    detailBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      void openDetail();
    });
    updateBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      notice.hide();
      void this.performUpdate(latest);
    });
    muteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.settings.dismissedVersion = latest;
      void this.saveSettings();
      notice.hide();
    });
  }
  /** 插件自身所在目录：manifest 里由 Obsidian 注入；兜底才按 vault 的实际配置目录拼 */
  pluginDir() {
    const injected = this.manifest.dir;
    if (injected) return injected;
    return `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
  }
  /** 下载并覆盖插件本体。备份只在替换过程中临时存在，成功后立即清除。 */
  async performUpdate(target) {
    const tip = new import_obsidian13.Notice("\u6B63\u5728\u4E0B\u8F7D\u66F4\u65B0\u2026", 0);
    const dir = this.pluginDir();
    const adapter = this.app.vault.adapter;
    const files = ["main.js", "manifest.json", "styles.css"];
    const decode = (b) => new TextDecoder().decode(b);
    const backed = [];
    let wrote = false;
    try {
      const got = {};
      for (const f of files) {
        const res = await fetchRemote(f);
        if (!res) throw new Error(`\u4E0B\u8F7D ${f} \u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u540E\u91CD\u8BD5`);
        got[f] = res.arrayBuffer;
      }
      const remoteVer = readVersion(decode(got["manifest.json"]));
      if (remoteVer === null) throw new Error("\u4E0B\u8F7D\u7684 manifest.json \u65E0\u6CD5\u89E3\u6790");
      if (remoteVer !== target) {
        throw new Error(`\u4E91\u7AEF\u7248\u672C\u4E3A ${remoteVer || "\u672A\u77E5"}\uFF0C\u4E0E\u76EE\u6807 v${target} \u4E0D\u4E00\u81F4`);
      }
      if (got["main.js"].byteLength < 5e3) throw new Error("\u4E0B\u8F7D\u7684 main.js \u4E0D\u5B8C\u6574");
      if (!await adapter.exists(dir)) await adapter.mkdir(dir);
      for (const f of files) {
        if (!await adapter.exists(`${dir}/${f}`)) continue;
        await adapter.writeBinary(`${dir}/${f}.old`, await adapter.readBinary(`${dir}/${f}`));
        backed.push(f);
      }
      for (const f of files) await adapter.writeBinary(`${dir}/${f}`, got[f]);
      wrote = true;
      const written = decode(await adapter.readBinary(`${dir}/manifest.json`));
      if (readVersion(written) !== target) throw new Error("\u5199\u5165\u6821\u9A8C\u5931\u8D25");
      await this.dropBackups(dir, backed);
      this.settings.lastVersion = target;
      this.settings.dismissedVersion = "";
      await this.saveNow();
      tip.hide();
      new import_obsidian13.Notice(`\u2705 Living Stone \u5DF2\u66F4\u65B0\u81F3 v${target}\uFF0C\u8BF7\u91CD\u542F Obsidian \u751F\u6548\u3002`, 1e4);
      const note = await this.getChangelogFor(target);
      new UpdateModal(this.app, this, target, note, {
        title: `\u{1F389} Living Stone \u5DF2\u66F4\u65B0\u81F3 v${target}`
      }).open();
    } catch (e) {
      if (wrote) {
        for (const f of backed) {
          try {
            await adapter.writeBinary(`${dir}/${f}`, await adapter.readBinary(`${dir}/${f}.old`));
          } catch (err) {
            console.warn(`[Living Stone] \u56DE\u6EDA ${f} \u5931\u8D25:`, err);
          }
        }
      }
      await this.dropBackups(dir, backed);
      tip.hide();
      console.error("[Living Stone] \u66F4\u65B0\u5931\u8D25:", e);
      new import_obsidian13.Notice(`\u66F4\u65B0\u5931\u8D25\uFF1A${e.message}\u3002\u53EF\u5728\u300C\u67E5\u770B\u8BE6\u60C5\u300D\u91CC\u524D\u5F80 Release \u9875\u9762\u624B\u52A8\u4E0B\u8F7D\u3002`, 8e3);
    }
  }
  /** 删除更新过程中留下的 .old 备份 */
  async dropBackups(dir, list) {
    const adapter = this.app.vault.adapter;
    for (const f of list) {
      try {
        if (await adapter.exists(`${dir}/${f}.old`)) await adapter.remove(`${dir}/${f}.old`);
      } catch (e) {
        console.warn(`[Living Stone] \u6E05\u7406 ${f}.old \u5931\u8D25:`, e);
      }
    }
  }
  /** 启动时清掉历史版本留下的 .old：更新成功就没必要再占着插件目录 */
  async cleanupUpdateBackups() {
    const dir = this.pluginDir();
    const adapter = this.app.vault.adapter;
    try {
      if (!await adapter.exists(dir)) return;
      const listed = await adapter.list(dir);
      for (const f of listed.files || []) {
        if (f.endsWith(".old")) await adapter.remove(f);
      }
    } catch (e) {
      console.warn("[Living Stone] \u6E05\u7406\u65E7\u5907\u4EFD\u5931\u8D25:", e);
    }
  }
  /** 某个版本的说明：先用内置兜底，再读仓库 CHANGELOG.md */
  async getChangelogFor(version) {
    const local = CHANGELOG_CONTENT[version];
    if (local && local.trim()) return local;
    const all = await this.fetchRemoteChangelogAll();
    const hit = all.find((s) => s.version === version);
    return hit ? hit.body.join("\n").trim() : "";
  }
  /** 解析远端 CHANGELOG.md；失败时回退到内置的那几条 */
  async fetchRemoteChangelogAll() {
    const out = [];
    const res = await fetchRemote("CHANGELOG.md");
    if (res && res.text) {
      let cur = null;
      for (const raw of String(res.text).split("\n")) {
        const line = raw.trim();
        const m = line.match(/^##\s*\[?v?([0-9][0-9.]*)\]?\s*[-–]?\s*(.*)$/);
        if (m) {
          if (cur) out.push(cur);
          cur = { version: m[1], date: (m[2] || "").trim(), body: [] };
        } else if (cur) {
          cur.body.push(raw);
        }
      }
      if (cur) out.push(cur);
    }
    if (!out.length) {
      for (const v of Object.keys(CHANGELOG_CONTENT)) {
        out.push({ version: v, date: "", body: CHANGELOG_CONTENT[v].split("\n") });
      }
    }
    out.sort((a, b) => compareVersion(b.version, a.version));
    return out;
  }
  async saveSettings() {
    await this.saveSoon();
  }
  async saveNow(queueIndex = true) {
    window.clearTimeout(this.saveTimer);
    if (queueIndex) this.queueSearchIndex();
    const settings = settingsForDisk(this.settings);
    const settingsText = JSON.stringify(settings);
    if (settingsText !== this.lastSettingsText) {
      try {
        await this.saveData({ settings });
        this.lastSettingsText = settingsText;
      } catch (e) {
        console.warn("[Living Stone] \u5199\u5165 data.json \u5931\u8D25", e);
      }
    }
    const record = this.library.toRecord();
    this.persisted.index = record;
    const store = this.splitStore;
    if (!store) return;
    await Promise.all([
      store.writeHistory(this.history),
      store.writeReadingNow(normalizeRoots(this.settings.readingNow)),
      store.writeIndex(record)
    ]);
  }
  async saveSoon() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.saveNow(), 600);
  }
  /** 找某本书上次的阅读位置（没有记录时返回空位置） */
  getReading(path) {
    var _a;
    return (_a = this.history.find((r) => r.path === path)) != null ? _a : {
      path,
      at: 0,
      scroll: 0,
      maxScroll: 0,
      headingDy: 0,
      heading: ""
    };
  }
  /**
   * 更新阅读进度；同一本书只留一条。
   * 默认置顶（第一次打开新书）；keepOrder 用于滚动时保存位置 —— 从历史点开旧书、
   * 恢复滚动位置、切走时补存进度都不改列表顺序，也不改「上次阅读」时间。
   */
  rememberReading(path, patch, opts = {}) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k;
    const idx = this.history.findIndex((r) => r.path === path);
    const old = idx >= 0 ? this.history[idx] : void 0;
    const next = {
      path,
      at: opts.keepOrder && old ? old.at : (_b = (_a = patch.at) != null ? _a : old == null ? void 0 : old.at) != null ? _b : Date.now(),
      scroll: (_d = (_c = patch.scroll) != null ? _c : old == null ? void 0 : old.scroll) != null ? _d : 0,
      maxScroll: (_f = (_e = patch.maxScroll) != null ? _e : old == null ? void 0 : old.maxScroll) != null ? _f : 0,
      headingDy: (_h = (_g = patch.headingDy) != null ? _g : old == null ? void 0 : old.headingDy) != null ? _h : 0,
      heading: (_j = (_i = patch.heading) != null ? _i : old == null ? void 0 : old.heading) != null ? _j : ""
    };
    if (opts.keepOrder && idx >= 0) {
      this.history[idx] = next;
    } else {
      this.history = [next, ...this.history.filter((r) => r.path !== path)].slice(
        0,
        Math.min(200, Math.max(5, (_k = this.settings.historyLimit) != null ? _k : DEFAULT_SETTINGS.historyLimit))
      );
    }
    this.recent = this.history.map((r) => r.path).slice(0, 12);
    void this.saveSoon();
  }
  /**
   * 打开一本书时记一笔：默认把这本书顶到历史第一条并更新「上次阅读」时间，
   * 即使列表里已经有它 —— 从书库 / 检索 / 正在阅读等入口点开都算一次新的阅读。
   * keepOrder 只给「从阅读历史点开」用：保持原来的顺序与时间，
   * 否则列表会在眼皮底下重排，也看不出「上次读到哪」。
   * 滚动时 flushProgress 只更新位置，同样不改顺序。
   */
  rememberRecent(path, opts = {}) {
    if (opts.keepOrder && this.history.some((r) => r.path === path)) return;
    this.rememberReading(path, { at: Date.now() });
  }
  /**
   * 一本书打开后，趁空闲把「正在阅读」里的下一本提前渲好。
   * 由阅读器在渲染完成后调用；预热全程可取消，不抢前台。
   */
  warmNearby(currentPath) {
    if (!this.cacheWarmer || !this.renderCache) return;
    this.cacheWarmer.cancel();
    const reading = normalizeRoots(this.settings.readingNow).map((p) => this.library.byPath.get(p)).filter((b) => !!b && b.path !== currentPath);
    const candidates = reading.length ? reading : this.history.map((r) => this.library.byPath.get(r.path)).filter((b) => !!b && b.path !== currentPath);
    if (candidates.length) this.cacheWarmer.enqueue(candidates);
  }
  /** 设置页调小本数后立刻裁剪已存历史 */
  trimHistory() {
    var _a;
    const n = Math.min(
      200,
      Math.max(5, (_a = this.settings.historyLimit) != null ? _a : DEFAULT_SETTINGS.historyLimit)
    );
    if (this.history.length <= n) return;
    this.history = this.history.slice(0, n);
    this.recent = this.history.map((r) => r.path).slice(0, 12);
    void this.saveSoon();
  }
  bumpHistoryLimit(delta) {
    var _a;
    const next = Math.min(
      200,
      Math.max(5, ((_a = this.settings.historyLimit) != null ? _a : DEFAULT_SETTINGS.historyLimit) + delta)
    );
    if (next === this.settings.historyLimit) return;
    this.settings.historyLimit = next;
    this.history = this.history.slice(0, next);
    this.recent = this.history.map((r) => r.path).slice(0, 12);
    void this.saveSoon();
  }
  resetHistoryLimit() {
    this.settings.historyLimit = DEFAULT_SETTINGS.historyLimit;
    void this.saveSoon();
  }
  /** 滑轨圆点开关：设置页与阅读设置浮层共用 */
  toggleRailDots() {
    this.settings.railDots = !this.settings.railDots;
    void this.saveSoon();
    this.notifyRail();
  }
  /** 底部状态栏的三项各自开关（阅读设置浮层用） */
  toggleStatusField(field) {
    var _a;
    this.settings[field] = !this.settings[field];
    void this.saveSoon();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      (_a = this.asReader(leaf.view)) == null ? void 0 : _a.applyStatusSetting();
    }
  }
  notifyRail() {
    var _a;
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      (_a = this.asReader(leaf.view)) == null ? void 0 : _a.applyRailSetting();
    }
  }
  /** 全局大纲字号：面板内设置按钮增减，字号同时作用于大纲条目与横条卡片 */
  bumpOutlineFontSize(delta) {
    var _a;
    const next = Math.min(20, Math.max(10, ((_a = this.settings.outlineFontSize) != null ? _a : 12) + delta));
    if (next === this.settings.outlineFontSize) return;
    this.settings.outlineFontSize = next;
    void this.saveSoon();
    this.notifyOutlineFont();
  }
  /** 点全局大纲标题跳转后是否保持面板打开 */
  toggleOutlineKeepOpen() {
    this.settings.outlineKeepOpen = !this.settings.outlineKeepOpen;
    void this.saveSoon();
  }
  /** 全局大纲过长标题是否换行显示全文（关则单行省略） */
  toggleOutlineFullTitle() {
    this.settings.outlineFullTitle = !this.settings.outlineFullTitle;
    void this.saveSoon();
    this.notifyOutlineFullTitle();
  }
  /** 全局大纲标题间是否显示分割线 */
  toggleOutlineDivider() {
    this.settings.outlineDivider = !this.settings.outlineDivider;
    void this.saveSoon();
    this.notifyOutlineDivider();
  }
  notifyOutlineFullTitle() {
    var _a;
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      (_a = this.asReader(leaf.view)) == null ? void 0 : _a.applyOutlineFullTitle();
    }
  }
  notifyOutlineDivider() {
    var _a;
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      (_a = this.asReader(leaf.view)) == null ? void 0 : _a.applyOutlineDivider();
    }
  }
  notifyOutlineFont() {
    var _a;
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      (_a = this.asReader(leaf.view)) == null ? void 0 : _a.applyOutlineFont();
    }
  }
  clearHistory() {
    this.history = [];
    this.recent = [];
    void this.saveSoon();
  }
  /** 从历史里拿掉一本：只删这条记录，书本身不动，下次打开还会重新记一笔 */
  forgetHistory(path) {
    const next = this.history.filter((r) => r.path !== path);
    if (next.length === this.history.length) return;
    this.history = next;
    this.recent = this.history.map((r) => r.path).slice(0, 12);
    void this.saveSoon();
  }
  /** 从命令面板打开阅读历史：没有阅读器标签就先建一个 */
  async openHistory() {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_READER);
    let leaf = leaves[0];
    if (!leaf) {
      await this.activateReader();
      leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)[0];
    }
    if (leaf) await this.wakeLeaf(leaf);
    const view = leaf ? this.asReader(leaf.view) : null;
    if (view) view.showHistory();
  }
  refreshViews() {
    for (const type of [VIEW_TYPE_LIBRARY]) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        const v = leaf.view;
        if (typeof (v == null ? void 0 : v.refresh) === "function") {
          try {
            v.refresh();
          } catch (e) {
            dlog(`refresh ${type} \u5931\u8D25 ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      }
    }
  }
  bumpFont(delta) {
    const next = Math.min(28, Math.max(13, this.settings.fontSize + delta));
    if (next === this.settings.fontSize) return;
    this.settings.fontSize = next;
    void this.saveSoon();
    this.notifyTypography();
  }
  bumpLineHeight(delta) {
    const next = Math.min(2.6, Math.max(1.3, Math.round((this.settings.lineHeight + delta) * 10) / 10));
    this.settings.lineHeight = next;
    void this.saveSoon();
    this.notifyTypography();
  }
  bumpParagraphGap(delta) {
    const next = Math.min(1.8, Math.max(0, Math.round((this.settings.paragraphGap + delta) * 20) / 20));
    this.settings.paragraphGap = next;
    void this.saveSoon();
    this.notifyTypography();
  }
  toggleIndent() {
    this.settings.indent = !this.settings.indent;
    void this.saveSoon();
    this.notifyTypography();
  }
  /** 单个排版项恢复默认（字号/行距/段距行末的 ↺ 按钮） */
  resetTypographyValue(key) {
    this.settings[key] = TYPO_DEFAULTS[key];
    void this.saveSoon();
    this.notifyTypography();
  }
  notifyTypography() {
    var _a;
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_READER)) {
      (_a = this.asReader(leaf.view)) == null ? void 0 : _a.applyTypography();
    }
  }
};
