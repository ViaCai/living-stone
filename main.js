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
var import_obsidian8 = require("obsidian");

// src/library.ts
var import_obsidian = require("obsidian");
var INDEX_VERSION = 3;
function naturalCompare(a, b) {
  var _a, _b;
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
  dataRoot: "02 \u8D44\u6E90/03 \u4E66\u5E93",
  dataRoots: ["02 \u8D44\u6E90/03 \u4E66\u5E93"],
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
  statusChars: true,
  statusOverall: true,
  statusChapter: true,
  historyLimit: 40,
  searchScopes: [],
  ignoreFolders: [],
  ignoreBooks: [],
  expanded: [],
  treeInitialized: false,
  rootGroupsInitialized: false,
  autoCheckUpdate: true,
  lastVersion: "",
  lastUpdateCheckAt: 0,
  dismissedVersion: ""
};
var TYPO_DEFAULTS = {
  fontSize: DEFAULT_SETTINGS.fontSize,
  lineHeight: DEFAULT_SETTINGS.lineHeight,
  paragraphGap: DEFAULT_SETTINGS.paragraphGap
};

// src/views/library.ts
var import_obsidian3 = require("obsidian");

// src/icons.ts
var import_obsidian2 = require("obsidian");
function setPluginIcon(el, name, fallback) {
  let hasIcon = false;
  try {
    (0, import_obsidian2.setIcon)(el, name);
  } catch (_e) {
  }
  try {
    hasIcon = !!(el.querySelector && el.querySelector("svg"));
  } catch (_e) {
  }
  if (!hasIcon) {
    el.setText(fallback);
    el.addClass("ls-icon-fallback");
  }
}

// src/markdown.ts
var NAV_VOCAB = ["\u4E0A\u4E00\u7BC7", "\u4E0B\u4E00\u7BC7", "\u56DE\u76EE\u5F55", "\u56DE\u9875\u9996", "\u8FD4\u56DE\u76EE\u5F55", "\u8FD4\u56DE\u9875\u9996", "\u56DE\u4E66\u76EE", "\u4E0A\u4E00\u7BC7", "\u4E0B\u4E00\u7BC7"];
var NAV_RE = new RegExp(
  "^\\s*(?:(?:" + NAV_VOCAB.join("|") + ")\\|?[\\s\u3000]*)+$"
);
var WIKI_EMBED_RE = /^\s*!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*$/;
var MD_EMBED_RE = /^\s*!\[[^\]]*\]\(([^)]+)\)\s*$/;
var ESCAPED_PUNCT_RE = /\\([\\`*_{}\[\]()#+\-.!>~|])/g;
var MD_LINK_RE = /!?\[([^\]]*)\]\([^)]*\)/g;
var MD_INLINE_RE = /(\*\*|__|~~|==|`)(.+?)\1/g;
function tocText(raw) {
  return raw.replace(MD_LINK_RE, "$1").replace(MD_INLINE_RE, "$2").replace(ESCAPED_PUNCT_RE, "$1").trim();
}
var TOC_SECTION_RE = /^(?:\*\*)?\s*(?:目\s*录|目\s*次|contents?)\s*(?:\*\*)?$/i;
var HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
var VOLUME_RE = /^(?:卷\s*[一二三四五六七八九十百千零〇\d]+|第\s*[一二三四五六七八九十百千零〇\d]+\s*卷)[\s　]+\S/;
var CHAPTER_RE = /^第\s*[一二三四五六七八九十百千零〇\d]+\s*(部分|部|章|篇|讲|课|节)\s*[　 \t:：、.．,，·—–\-－]*\s*(\S.*)$/;
var CHAPTER_STOP_RE = /^[是的中里有着把被将就都也又还而并或但却很太更最不没无要会能可应如若因所]|^(?:里|中|上|下)(?:的|所|有)/;
var CHAPTER_MAX = 40;
var VERSE_RE = /^([1-3]?[A-Za-z]{2,3}|[\u4e00-\u9fff]{1,3})\s+(\d+):(\d+)\s/;
function stripTrailingBookName(line) {
  if (line.length > 60) return line;
  return line.replace(/书名[:：][^。]*$/, "").replace(/[\s\u3000]+$/, "");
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
    if (NAV_RE.test(trimmed)) continue;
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
      const text2 = tocText(h[2].trim());
      if (text2) {
        toc.push({
          level,
          text: text2,
          line: i,
          id: `ls-h-${headingCount++}`,
          kind: "heading"
        });
      }
      inTocSection = TOC_SECTION_RE.test(text2);
      continue;
    }
    if (VERSE_RE.test(trimmed)) verseLines++;
    if (trimmed.length <= 30 && VOLUME_RE.test(trimmed)) {
      volumes.push({ text: trimmed, line: i, occ: bumpOcc(norm(trimmed)), norm: norm(trimmed) });
      continue;
    }
    const ch = trimmed.length <= CHAPTER_MAX ? CHAPTER_RE.exec(trimmed) : null;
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

// src/search.ts
var sleep = (ms = 0) => new Promise((r) => setTimeout(r, ms));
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
function lineOfTerm(text, term) {
  if (!term) return 0;
  const i = text.toLowerCase().indexOf(term);
  return i < 0 ? 0 : lineOfOffset(text, i);
}
function flatten(raw) {
  return raw.replace(/\r\n?/g, "\n").replace(/\n+/g, " ");
}
async function fullTextSearch(query, books, read, hooks = {}) {
  var _a, _b, _c;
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
  const worker = async () => {
    var _a2, _b2, _c2, _d, _e, _f, _g;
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
            const prepared = prepare(raw);
            hits.push({
              book,
              heading: headingForLine(prepared.toc, lineOfTerm(prepared.text, info.term)),
              snippet: info.snippet,
              ranges: info.ranges,
              count: info.count,
              offset: info.offset,
              matchStart: (_d = (_c2 = info.ranges[0]) == null ? void 0 : _c2.start) != null ? _d : 0,
              matchLength: (_f = (_e = info.ranges[0]) == null ? void 0 : _e.length) != null ? _f : 0
            });
            if (hits.length >= limit) stopped = true;
          }
        }
      } catch (e) {
        console.warn("[Living Stone] \u8BFB\u53D6\u5931\u8D25", book.path, e);
      }
      done++;
      if (done % 8 === 0 || stopped) {
        (_g = hooks.onProgress) == null ? void 0 : _g.call(hooks, done, total);
        await sleep(0);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, total || 1) }, worker));
  (_c = hooks.onProgress) == null ? void 0 : _c.call(hooks, done, total);
  return hits.sort((a, b) => b.count - a.count);
}

// src/views/search-pane.ts
var DEFAULT_SORT = "lib";
var PAGE_SIZE = 50;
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
    this.progressLabel = null;
    this.progressFill = null;
    // 范围选择：chips 行 + 内嵌面板（不是浮层）
    this.scopeRowEl = null;
    this.scopePanelEl = null;
    this.scopeToggleEl = null;
    this.scopeFilterEl = null;
    this.scopeRows = /* @__PURE__ */ new Map();
    this.scopeOpen = false;
    this.scopeFilter = "";
    const saved = plugin.settings.searchScopes;
    this.scopes = Array.isArray(saved) ? saved.slice() : [];
  }
  // ---------------------------------------------------------------- 生命周期
  mount(parent, initialQuery) {
    if (initialQuery !== void 0) this.query = initialQuery;
    this.root = parent.createDiv({ cls: "lss lss-inline" });
    this.render();
  }
  unmount() {
    var _a;
    window.clearTimeout(this.runTimer);
    this.token++;
    (_a = this.root) == null ? void 0 : _a.remove();
    this.root = null;
    this.listEl = null;
    this.progressEl = null;
    this.fixedEl = null;
    this.progressLabel = null;
    this.progressFill = null;
    this.scopeRowEl = null;
    this.scopePanelEl = null;
    this.scopeToggleEl = null;
    this.scopeFilterEl = null;
    this.scopeRows.clear();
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
    (_a = this.progressEl) == null ? void 0 : _a.addClass("lsr-hidden");
    if (this.progressFill) this.progressFill.style.width = "0%";
    (_b = this.progressLabel) == null ? void 0 : _b.setText("");
  }
  showPending() {
    var _a;
    const box = this.listEl;
    if (!box) return;
    box.empty();
    (_a = this.fixedEl) == null ? void 0 : _a.empty();
    const q = this.query.trim();
    box.createDiv({ cls: "lss-hint", text: `\u6B63\u5728\u68C0\u7D22\u300C${q}\u300D\u2026` });
  }
  // ---------------------------------------------------------------- 渲染
  render() {
    const root = this.root;
    if (!root) return;
    window.clearTimeout(this.runTimer);
    this.token++;
    root.empty();
    this.pruneScopes();
    this.scopeRows.clear();
    this.scopeRowEl = root.createDiv({ cls: "lss-scope" });
    this.renderScopeRow();
    this.scopePanelEl = root.createDiv({
      cls: "lss-scope-panel" + (this.scopeOpen ? "" : " lsr-hidden")
    });
    if (this.scopeOpen) this.fillScopePanel();
    this.progressEl = root.createDiv({ cls: "lss-progress lsr-hidden" });
    this.progressLabel = this.progressEl.createDiv({ cls: "lss-progress-label", text: "" });
    const track = this.progressEl.createDiv({ cls: "lss-progress-track" });
    this.progressFill = track.createDiv({ cls: "lss-progress-fill" });
    this.fixedEl = root.createDiv({ cls: "lss-fixed" });
    this.listEl = root.createDiv({ cls: "lss-results" });
    this.renderResults();
    if (this.query.trim() && !this.results) window.setTimeout(() => void this.run(), 0);
  }
  // ---------------------------------------------------------------- 范围（多选）
  /** 去掉已经不存在的目录（改过库结构后老设置可能失效） */
  pruneScopes() {
    const valid = new Set(this.plugin.library.scopeNodes().map((n) => n.rel));
    const kept = this.scopes.filter((s) => valid.has(s));
    if (kept.length !== this.scopes.length) this.scopes = kept;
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
  renderScopeRow() {
    const row = this.scopeRowEl;
    if (!row) return;
    row.empty();
    const total = this.plugin.library.books.length;
    const chips = row.createDiv({ cls: "lss-chips" });
    if (!this.scopes.length) {
      chips.createSpan({ cls: "lss-chip is-on", text: `\u5168\u90E8 ${total}` });
    } else {
      for (const rel of this.scopes) {
        const chip = chips.createSpan({ cls: "lss-chip is-on", attr: { title: rel } });
        chip.createSpan({ cls: "lss-chip-name", text: rel.split("/").pop() || rel });
        const x = chip.createSpan({ cls: "lss-chip-x", text: "\xD7", attr: { title: "\u79FB\u9664\u8FD9\u4E2A\u8303\u56F4" } });
        x.addEventListener("click", (ev) => {
          ev.stopPropagation();
          this.commitScopes(this.scopes.filter((s) => s !== rel));
        });
      }
      chips.createSpan({ cls: "lss-chip-note", text: `\u5171 ${this.books().length} \u7BC7` });
    }
    const btn = row.createEl("button", {
      cls: "lss-scope-toggle" + (this.scopeOpen ? " is-open" : ""),
      text: this.scopeOpen ? "\u6536\u8D77 \u25B4" : "\u8303\u56F4 \u25BE",
      attr: { title: "\u9009\u62E9\u68C0\u7D22\u8303\u56F4\uFF08\u53EF\u591A\u9009\uFF09" }
    });
    this.scopeToggleEl = btn;
    btn.addEventListener("click", () => this.toggleScopePanel());
  }
  toggleScopePanel() {
    var _a, _b;
    this.scopeOpen = !this.scopeOpen;
    const panel = this.scopePanelEl;
    if (panel) {
      if (this.scopeOpen) {
        panel.removeClass("lsr-hidden");
        this.fillScopePanel();
        this.focusScopeFilter();
      } else {
        panel.addClass("lsr-hidden");
      }
    }
    (_a = this.scopeToggleEl) == null ? void 0 : _a.setText(this.scopeOpen ? "\u6536\u8D77 \u25B4" : "\u8303\u56F4 \u25BE");
    (_b = this.scopeToggleEl) == null ? void 0 : _b.toggleClass("is-open", this.scopeOpen);
  }
  fillScopePanel() {
    const panel = this.scopePanelEl;
    if (!panel) return;
    panel.empty();
    this.scopeRows.clear();
    const top = panel.createDiv({ cls: "lss-scope-top" });
    const filter = top.createEl("input", {
      cls: "lss-scope-filter",
      attr: { type: "text", placeholder: "\u7B5B\u9009\u5206\u7C7B\u2026", spellcheck: "false" }
    });
    filter.value = this.scopeFilter;
    this.scopeFilterEl = filter;
    filter.addEventListener("input", () => {
      this.scopeFilter = filter.value;
      this.applyScopeFilter();
    });
    const reset = top.createEl("button", {
      cls: "lss-scope-reset",
      text: "\u5168\u5E93",
      attr: { title: "\u6E05\u7A7A\u8303\u56F4\uFF0C\u68C0\u7D22\u6574\u4E2A\u4E66\u5E93" }
    });
    reset.addEventListener("click", () => this.commitScopes([]));
    const list = panel.createDiv({ cls: "lss-scope-list" });
    const addRow = (rel, label, count, depth) => {
      const row = list.createDiv({ cls: "lss-scope-row" });
      row.style.paddingLeft = 6 + depth * 12 + "px";
      const box = row.createDiv({ cls: "lss-scope-box" });
      if (this.isOn(rel)) {
        box.setText("\u2713");
        row.addClass("is-checked");
      }
      row.createSpan({ cls: "lss-scope-name", text: label });
      row.createSpan({ cls: "lss-scope-count", text: String(count) });
      row.addEventListener("click", () => {
        if (rel === "") {
          this.commitScopes([]);
          return;
        }
        this.commitScopes(
          this.isOn(rel) ? this.scopes.filter((s) => s !== rel) : [...this.scopes, rel]
        );
      });
      this.scopeRows.set(rel, { row, box });
    };
    addRow("", "\u5168\u5E93", this.plugin.library.books.length, 0);
    list.createDiv({ cls: "lss-scope-sep" });
    for (const node of this.plugin.library.scopeNodes()) {
      addRow(node.rel, node.name, node.count, node.rel.split("/").length - 1);
    }
    const foot = panel.createDiv({ cls: "lss-scope-foot" });
    foot.createSpan({ cls: "lss-scope-tip", text: "\u7236\u76EE\u5F55\u542B\u5176\u4E0B\u5168\u90E8\u5B50\u76EE\u5F55" });
    const done = foot.createEl("button", { cls: "lss-scope-done", text: "\u5B8C\u6210" });
    done.addEventListener("click", () => this.toggleScopePanel());
    this.applyScopeFilter();
  }
  isOn(rel) {
    return rel === "" ? this.scopes.length === 0 : this.scopes.includes(rel);
  }
  syncScopePanel() {
    for (const [rel, { row, box }] of this.scopeRows) {
      const on = this.isOn(rel);
      row.toggleClass("is-checked", on);
      box.setText(on ? "\u2713" : "");
    }
  }
  /** 筛选只影响显示：命中的目录及其匹配的上级都要留下，否则结构看不出来 */
  applyScopeFilter() {
    const f = this.scopeFilter.trim().toLowerCase();
    const rels = Array.from(this.scopeRows.keys()).filter((r) => r !== "");
    for (const [rel, { row }] of this.scopeRows) {
      if (!f || rel === "") {
        row.removeClass("lsr-hidden");
        continue;
      }
      const low = rel.toLowerCase();
      const self = low.includes(f);
      const childMatch = rels.some(
        (r) => r !== rel && r.startsWith(rel + "/") && r.toLowerCase().includes(f)
      );
      if (self || childMatch) row.removeClass("lsr-hidden");
      else row.addClass("lsr-hidden");
    }
  }
  commitScopes(next) {
    const uniq = Array.from(new Set(next.filter(Boolean)));
    this.scopes = uniq;
    this.plugin.settings.searchScopes = uniq.slice();
    void this.plugin.saveSettings();
    this.renderScopeRow();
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
    var _a, _b, _c, _d, _e;
    if (!this.listEl) return;
    const q = this.query.trim();
    const token = ++this.token;
    if (!q) {
      this.results = null;
      this.renderResults();
      return;
    }
    const books = this.books();
    this.results = null;
    this.listEl.empty();
    (_a = this.fixedEl) == null ? void 0 : _a.empty();
    this.listEl.createDiv({
      cls: "lss-hint",
      text: `\u6B63\u5728\u68C0\u7D22\u300C${q}\u300D\u2026\uFF08${books.length} \u7BC7\uFF09`
    });
    (_b = this.progressEl) == null ? void 0 : _b.removeClass("lsr-hidden");
    if (this.progressFill) this.progressFill.style.width = "0%";
    (_c = this.progressLabel) == null ? void 0 : _c.setText(`0 / ${books.length}\uFF080%\uFF09`);
    const hits = await fullTextSearch(q, books, (b) => this.plugin.library.read(b), {
      limit: 2e3,
      cancelled: () => token !== this.token,
      onProgress: (done, total) => {
        var _a2;
        if (token !== this.token) return;
        const pct = total ? Math.round(done / total * 100) : 0;
        if (this.progressFill) this.progressFill.style.width = pct + "%";
        (_a2 = this.progressLabel) == null ? void 0 : _a2.setText(`${done} / ${total}\uFF08${pct}%\uFF09`);
      }
    });
    if (token !== this.token) return;
    if (q !== this.query.trim()) return;
    if (!((_d = this.listEl) == null ? void 0 : _d.isConnected)) return;
    (_e = this.progressEl) == null ? void 0 : _e.addClass("lsr-hidden");
    this.results = hits;
    this.renderResults();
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
  renderResults() {
    var _a, _b;
    const box = this.listEl;
    if (!box) return;
    box.empty();
    (_a = this.fixedEl) == null ? void 0 : _a.empty();
    const q = this.query.trim();
    const terms = parseTerms(q);
    if (!q) {
      box.createDiv({
        cls: "lss-hint",
        text: `\u5728\u4E0A\u9762\u7684\u8F93\u5165\u6846\u91CC\u8F93\u5165\u5173\u952E\u8BCD\u5E76\u56DE\u8F66\uFF0C\u5728\u300C${this.scopeLabel()}\u300D\u5185\u68C0\u7D22\u6B63\u6587\u3002\u591A\u4E2A\u5173\u952E\u8BCD\u7528\u7A7A\u683C\u9694\u5F00\u3002`
      });
      return;
    }
    const raw = this.results;
    if (!raw) return;
    if (!raw.length) {
      box.createDiv({ cls: "lss-hint", text: `\u6CA1\u6709\u627E\u5230\u300C${q}\u300D\u3002` });
      if (terms.length > 1) {
        box.createDiv({
          cls: "lss-hint-dim",
          text: `\u5F53\u524D\u8981\u6C42\u540C\u65F6\u5305\u542B\uFF1A${terms.map((t) => `\u300C${t}\u300D`).join(" ")}\uFF0C\u53EF\u51CF\u5C11\u5173\u952E\u8BCD\u6216\u6362\u4E2A\u8BF4\u6CD5\u3002`
        });
      }
      return;
    }
    const hits = this.sortedHits(raw);
    const pageCount = Math.max(1, Math.ceil(hits.length / PAGE_SIZE));
    if (this.page > pageCount) this.page = pageCount;
    if (this.page < 1) this.page = 1;
    const from = (this.page - 1) * PAGE_SIZE;
    const slice = hits.slice(from, from + PAGE_SIZE);
    const totalMentions = hits.reduce((s, h) => s + h.count, 0);
    const fixed = (_b = this.fixedEl) != null ? _b : box;
    const head = fixed.createDiv({ cls: "lss-results-head" });
    const info = head.createDiv({ cls: "lss-results-info" });
    info.createSpan({ cls: "lss-results-n", text: `${hits.length} \u7BC7` });
    if (totalMentions) {
      info.createSpan({ cls: "lss-results-extra", text: `${totalMentions} \u5904` });
    }
    if (terms.length > 1) {
      info.createSpan({ cls: "lss-results-extra", text: `${terms.length} \u4E2A\u5173\u952E\u8BCD` });
    }
    if (hits.length > PAGE_SIZE) {
      info.createSpan({
        cls: "lss-results-extra",
        text: `${from + 1}\u2013${Math.min(from + PAGE_SIZE, hits.length)}`
      });
    }
    if (hits.length >= 2e3) {
      info.createSpan({ cls: "lss-results-extra", text: "\u5DF2\u8FBE 2000 \u7BC7\u4E0A\u9650\uFF0C\u5EFA\u8BAE\u7F29\u5C0F\u8303\u56F4" });
    }
    const sortWrap = head.createDiv({ cls: "lss-sort" });
    sortWrap.createSpan({ cls: "lss-sort-label", text: "\u6392\u5E8F" });
    const mkSort = (label, value, title) => {
      const b = sortWrap.createEl("button", {
        cls: "lss-sort-btn" + (this.sort === value ? " is-active" : ""),
        text: label,
        attr: { title }
      });
      b.addEventListener("click", () => {
        if (this.sort === value) return;
        this.sort = value;
        this.page = 1;
        this.renderResults();
      });
    };
    mkSort("\u4E66\u5E93\u5E8F", "lib", "\u6309\u5DE6\u4FA7\u4E66\u5E93\u7684\u76EE\u5F55\u4E0E\u4E66\u540D\u987A\u5E8F\uFF08\u9ED8\u8BA4\uFF09");
    mkSort("\u76F8\u5173\u5EA6", "rel", "\u547D\u4E2D\u5904\u6570\u591A\u7684\u6392\u524D\u9762\uFF0C\u540C\u5206\u6309\u4E66\u5E93\u987A\u5E8F");
    if (pageCount > 1) this.renderPager(fixed, pageCount);
    for (const h of slice) {
      const row = box.createDiv({ cls: "lss-hit" });
      row.createDiv({ cls: "lss-hit-title", text: h.book.title });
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
      row.addEventListener("click", () => {
        const first = h.ranges[0];
        const before = first ? h.snippet.slice(0, first.start).replace(/^…/, "") : "";
        void this.plugin.openInNewTab(h.book, { query: q, context: before });
        row.addClass("is-open");
        window.setTimeout(() => row.removeClass("is-open"), 800);
      });
    }
  }
  renderPager(box, pageCount) {
    const pager = box.createDiv({ cls: "lss-pager" });
    const step = (label, to, disabled) => {
      const b = pager.createEl("button", {
        cls: "lss-page-step" + (disabled ? " is-disabled" : ""),
        text: label
      });
      if (disabled) b.setAttr("disabled", "true");
      b.addEventListener("click", () => {
        if (disabled) return;
        this.goPage(to);
      });
    };
    step("\u2039", this.page - 1, this.page <= 1);
    for (const p of this.pageWindow(pageCount)) {
      if (p === 0) {
        pager.createSpan({ cls: "lss-page-gap", text: "\u2026" });
        continue;
      }
      const b = pager.createEl("button", {
        cls: "lss-page-btn" + (p === this.page ? " is-active" : ""),
        text: String(p)
      });
      b.addEventListener("click", () => this.goPage(p));
    }
    step("\u203A", this.page + 1, this.page >= pageCount);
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

// src/views/library.ts
var VIEW_TYPE_LIBRARY = "living-stone-library";
var BOOKS_PER_PAGE = 300;
var TAB_META = {
  library: { label: "\u4E66\u5E93", icon: "library" },
  search: { label: "\u641C\u7D22", icon: "search" }
};
var LibrarySidebarView = class extends import_obsidian3.ItemView {
  constructor(leaf, plugin) {
    var _a;
    super(leaf);
    /** 当前子页：书库目录 / 全文检索 */
    this.tab = "library";
    /** 书库子页的筛选词（只筛书名，不动目录结构） */
    this.libFilter = "";
    /** 搜索子页的关键词，与书库筛选各记各的，切页不会互相覆盖 */
    this.searchQuery = "";
    this.pane = null;
    this.bodyEl = null;
    /** 头部副标题：书库页显示篇数/分类数，搜索页显示检索范围 */
    this.subEl = null;
    this.inputEl = null;
    this.tabsEl = null;
    /** 「全部折叠」只在书库页有意义，搜索页隐藏 */
    this.collapseBtn = null;
    this.treeEl = null;
    /** 「已忽略」区块是否展开：默认折叠，只留一行计数，点开才列出被拿掉的目录 */
    this.ignoreOpen = false;
    /** 书库管理面板：排序 / 添加 / 删除书库，就地操作不跳设置页 */
    this.libPanelOpen = false;
    this.scheduleRebuild = (0, import_obsidian3.debounce)(
      () => {
        this.library.build(this.plugin.settings.dataRoots);
        this.render();
      },
      1500,
      true
    );
    this.persistExpanded = (0, import_obsidian3.debounce)(() => {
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
      // 空文件夹也补进树里，书库能反映真实目录结构
      tree: this.library.buildTreeOf(buckets[i], this.library.emptyDirsOf(i))
    }));
    const orphans = this.library.books.filter((b) => this.library.rootIndexOf(b) < 0);
    if (orphans.length) {
      groups.push({ key: "@root:other", name: "\u5176\u4ED6", path: "", tree: this.library.buildTreeOf(orphans) });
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
    this.contentEl.empty();
  }
  refresh() {
    this.library = this.plugin.library;
    this.render();
  }
  // ------------------------------------------------------------------ 渲染
  render() {
    const root = this.contentEl;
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
    refreshBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      await this.plugin.rebuildIndex();
      this.refresh();
    });
    const libBtn = head.createEl("button", {
      cls: "lsb-icon-btn lsb-lib-btn" + (this.libPanelOpen ? " is-active" : ""),
      attr: { "aria-label": "\u4E66\u5E93\u8BBE\u7F6E", title: "\u4E66\u5E93\u8BBE\u7F6E\uFF1A\u6392\u5E8F\u3001\u6DFB\u52A0\u3001\u5220\u9664\u4E66\u5E93" }
    });
    setPluginIcon(libBtn, "settings", "\u4E66\u5E93");
    libBtn.addEventListener("click", (e) => {
      e.preventDefault();
      this.libPanelOpen = !this.libPanelOpen;
      this.render();
    });
    if (this.libPanelOpen) this.renderLibPanel(root);
    this.tabsEl = root.createDiv({ cls: "lsb-tabs", attr: { role: "tablist" } });
    for (const key of ["library", "search"]) {
      const meta = TAB_META[key];
      const b = this.tabsEl.createEl("button", {
        cls: "lsb-tab",
        attr: { role: "tab", title: key === "library" ? "\u6309\u76EE\u5F55\u6D4F\u89C8\u4E66\u5E93" : "\u5168\u6587\u68C0\u7D22\u6B63\u6587" }
      });
      b.setAttr("data-tab", key);
      const ic = b.createSpan({ cls: "lsb-tab-ic" });
      setPluginIcon(ic, meta.icon, meta.label.charAt(0));
      b.createSpan({ cls: "lsb-tab-label", text: meta.label });
      b.addEventListener("click", () => this.setTab(key));
    }
    const searchWrap = root.createDiv({ cls: "lsb-search" });
    const input = searchWrap.createEl("input", {
      cls: "lsb-filter-input",
      attr: { type: "text", spellcheck: "false" }
    });
    this.inputEl = input;
    input.addEventListener("input", () => {
      var _a;
      if (this.tab === "search") {
        this.searchQuery = input.value;
        (_a = this.pane) == null ? void 0 : _a.onQueryChange(this.searchQuery);
      } else {
        this.libFilter = input.value;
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
    this.bodyEl = root.createDiv({ cls: "lsb-body" });
    this.syncChrome();
    this.renderBody();
  }
  /** 书库管理面板：就地排序、改名、删除、添加，改动立即重建索引 */
  renderLibPanel(parent) {
    var _a, _b;
    const roots = (_a = this.plugin.settings.dataRoots) != null ? _a : [];
    const names = (_b = this.plugin.settings.dataRootNames) != null ? _b : [];
    const panel = parent.createDiv({ cls: "lsb-libpanel" });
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
        new import_obsidian3.Notice("\u8BF7\u5230 \u8BBE\u7F6E \u2192 \u7B2C\u4E09\u65B9\u63D2\u4EF6 \u2192 Living Stone \u7BA1\u7406\u4E66\u5E93");
      }
    });
    const close = head.createEl("button", {
      cls: "lsb-icon-btn lsb-libpanel-close",
      text: "\xD7",
      attr: { "aria-label": "\u6536\u8D77\u4E66\u5E93\u8BBE\u7F6E", title: "\u6536\u8D77" }
    });
    close.addEventListener("click", () => {
      this.libPanelOpen = false;
      this.render();
    });
    const commit = async (nextRoots, nextNames) => {
      await this.plugin.setDataRoots(nextRoots, nextNames);
      this.library = this.plugin.library;
      this.render();
    };
    const countOf = (i) => this.library.books.filter((b) => this.library.rootIndexOf(b) === i).length;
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
      fields.createSpan({
        cls: "lsb-libpanel-meta",
        text: `${root} \xB7 ${countOf(i)} \u7BC7`,
        attr: { title: root }
      });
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
    const add = panel.createDiv({ cls: "lsb-libpanel-add" });
    const pathInput = add.createEl("input", {
      cls: "lsb-libpanel-add-path",
      attr: { type: "text", placeholder: "\u5E93\u5185\u8DEF\u5F84\uFF0C\u5982 02 \u8D44\u6E90/03 \u4E66\u5E93", spellcheck: "false" }
    });
    const addRow = add.createDiv({ cls: "lsb-libpanel-add-row" });
    const nameInput = addRow.createEl("input", {
      cls: "lsb-libpanel-add-name",
      attr: { type: "text", placeholder: "\u4E66\u5E93\u540D\uFF08\u53EF\u9009\uFF09", spellcheck: "false" }
    });
    const addBtn = addRow.createEl("button", { cls: "lsb-libpanel-add-btn", text: "\u6DFB\u52A0" });
    const submit = () => {
      const path = normalizeRoot(pathInput.value.trim());
      if (!path) return;
      if (roots.some((r) => normalizeRoot(r) === path)) {
        new import_obsidian3.Notice("\u8FD9\u4E2A\u4E66\u5E93\u5DF2\u7ECF\u6DFB\u52A0\u8FC7\u4E86");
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
    var _a;
    if (this.tabsEl) {
      for (const b of Array.from(this.tabsEl.querySelectorAll(".lsb-tab"))) {
        const on = b.getAttribute("data-tab") === this.tab;
        b.toggleClass("is-active", on);
        b.setAttr("aria-selected", on ? "true" : "false");
      }
    }
    if (this.inputEl) {
      const search = this.tab === "search";
      this.inputEl.value = search ? this.searchQuery : this.libFilter;
      this.inputEl.placeholder = search ? "\u68C0\u7D22\u6B63\u6587\uFF0C\u7A7A\u683C\u5206\u9694\u591A\u4E2A\u5173\u952E\u8BCD\u2026" : "\u7B5B\u9009\u4E66\u540D\u2026";
    }
    (_a = this.collapseBtn) == null ? void 0 : _a.toggleClass("lsr-hidden", this.tab !== "library");
    if (this.subEl) {
      const groups = this.rootGroups();
      this.subEl.setText(
        this.tab === "search" ? "\u5168\u6587\u68C0\u7D22" : `${this.library.books.length} \u7BC7 \xB7 ${this.library.buildTree().children.length} \u7C7B` + (groups.length > 1 ? ` \xB7 ${groups.length} \u5E93` : "")
      );
    }
  }
  renderBody() {
    var _a;
    const body = this.bodyEl;
    if (!body) return;
    body.empty();
    if (this.tab === "search") {
      if (!this.pane) this.pane = new SearchPane(this.plugin);
      this.pane.unmount();
      this.pane.mount(body);
      return;
    }
    (_a = this.pane) == null ? void 0 : _a.unmount();
    this.treeEl = body.createDiv({ cls: "lsb-tree" });
    this.renderTree();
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
  renderTree() {
    const box = this.treeEl;
    if (!box) return;
    box.empty();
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
    for (const g of this.rootGroups()) {
      if (g.tree.count > 0 || g.tree.children.length > 0) this.renderRootGroup(box, g);
    }
    this.renderIgnored(box);
  }
  /** 书库名这一层：可开合，下面挂该库的分类；名字取设置里的命名，没命名取目录末段 */
  renderRootGroup(parent, group) {
    const row = parent.createDiv({ cls: "lsb-dir lsb-lib" });
    const caret = row.createSpan({ cls: "lsb-caret" });
    setPluginIcon(caret, "chevron-right", "\u25B8");
    row.createSpan({
      cls: "lsb-dir-name",
      text: group.name,
      attr: { title: group.path || group.name }
    });
    row.createSpan({ cls: "lsb-count", text: String(group.tree.count) });
    const kids = parent.createDiv({ cls: "lsb-kids" });
    let filled = false;
    const fill = () => {
      if (filled) return;
      filled = true;
      this.renderChildren(kids, group.tree, 0);
    };
    const apply = (open) => {
      row.toggleClass("is-open", open);
      caret.toggleClass("is-open", open);
      kids.toggleClass("lsb-hidden", !open);
      if (open) fill();
    };
    row.addEventListener("click", () => {
      if (this.expanded.has(group.key)) this.expanded.delete(group.key);
      else this.expanded.add(group.key);
      void this.persistExpanded();
      apply(this.expanded.has(group.key));
    });
    apply(this.expanded.has(group.key));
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
  renderFlat(box) {
    const q = this.libFilter.toLowerCase();
    const hits = this.library.books.filter(
      (b) => (b.title + " " + b.rel).toLowerCase().includes(q)
    );
    if (!hits.length) {
      box.createDiv({ cls: "lsb-empty", text: `\u6CA1\u6709\u5339\u914D\u300C${this.libFilter}\u300D\u7684\u4E66\u540D\u3002` });
      return;
    }
    box.createDiv({ cls: "lsb-flat-head", text: `${hits.length} \u7BC7` });
    for (const b of hits.slice(0, 300)) {
      const row = box.createDiv({ cls: "lsb-book lsb-flat" });
      this.decorateBookRow(row, b);
    }
    if (hits.length > 300) {
      box.createDiv({ cls: "lsb-more", text: `\u8FD8\u6709 ${hits.length - 300} \u7BC7\uFF0C\u8BF7\u8F93\u5165\u66F4\u7CBE\u786E\u7684\u5173\u952E\u8BCD` });
    }
  }
  decorateBookRow(row, book) {
    var _a, _b, _c;
    row.createSpan({ cls: "lsb-book-icon" }).setText("\u2022");
    const main = row.createDiv({ cls: "lsb-book-main" });
    main.createDiv({ cls: "lsb-book-title", text: book.title });
    if (book.group) main.createDiv({ cls: "lsb-book-meta", text: book.group });
    row.setAttribute("title", "\u5355\u51FB\u5207\u6362\u4E66\u7C4D \xB7 \u957F\u6309\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00");
    const ignoreBtn = row.createEl("button", {
      cls: "lsb-dir-ignore lsb-book-ignore clickable-icon",
      attr: {
        "aria-label": `\u5FFD\u7565\u300C${book.title}\u300D`,
        title: "\u5FFD\u7565\u8FD9\u672C\u4E66\uFF08\u4E0D\u5728\u4E66\u5E93\u663E\u793A\uFF0C\u4E5F\u4E0D\u53C2\u4E0E\u68C0\u7D22\uFF09"
      }
    });
    setPluginIcon(ignoreBtn, "eye-off", "\u5FFD\u7565");
    for (const evt of ["pointerdown", "pointerup", "click", "contextmenu"]) {
      ignoreBtn.addEventListener(evt, (e) => e.stopPropagation());
    }
    ignoreBtn.addEventListener("click", (e) => {
      e.preventDefault();
      void this.ignoreBook(book);
    });
    const current = (_c = (_b = (_a = this.plugin).activeReaderPath) == null ? void 0 : _b.call(_a)) != null ? _c : "";
    row.toggleClass("is-current", !!current && current === book.path);
    let timer = 0;
    let fired = false;
    let startX = 0;
    let startY = 0;
    const clear = () => {
      if (timer) window.clearTimeout(timer);
      timer = 0;
    };
    const openAnother = () => {
      fired = true;
      void this.plugin.openInNewTab(book);
      row.addClass("is-open");
      window.setTimeout(() => row.removeClass("is-open"), 600);
    };
    row.addEventListener("pointerdown", (e) => {
      var _a2, _b2;
      if ((_b2 = (_a2 = e.target) == null ? void 0 : _a2.closest) == null ? void 0 : _b2.call(_a2, "button")) return;
      fired = false;
      startX = e.clientX;
      startY = e.clientY;
      clear();
      timer = window.setTimeout(() => {
        timer = 0;
        openAnother();
      }, 450);
    });
    row.addEventListener("pointermove", (e) => {
      if (timer && Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 10) clear();
    });
    row.addEventListener("pointerup", clear);
    row.addEventListener("pointercancel", clear);
    row.addEventListener("pointerleave", clear);
    row.addEventListener("contextmenu", (e) => {
      var _a2, _b2;
      if ((_b2 = (_a2 = e.target) == null ? void 0 : _a2.closest) == null ? void 0 : _b2.call(_a2, "button")) return;
      e.preventDefault();
      clear();
      openAnother();
    });
    row.addEventListener("click", () => {
      if (fired) {
        fired = false;
        return;
      }
      void this.plugin.activateReader(book);
      row.addClass("is-open");
      window.setTimeout(() => row.removeClass("is-open"), 600);
    });
  }
  renderNode(parent, node, depth) {
    const row = parent.createDiv({ cls: "lsb-dir" });
    row.style.paddingLeft = 6 + depth * 12 + "px";
    if (node.count === 0 && node.children.length === 0 && node.books.length === 0) {
      row.addClass("lsb-dir-empty");
      row.style.paddingLeft = 6 + depth * 12 + 20 + "px";
      row.createSpan({ cls: "lsb-dir-name", text: node.name });
      row.createSpan({ cls: "lsb-count", text: "0" });
      row.setAttribute("title", "\u7A7A\u6587\u4EF6\u5939\uFF08\u6CA1\u6709 Markdown \u6587\u6863\uFF09");
      const hideBtn = row.createEl("button", {
        cls: "lsb-dir-ignore clickable-icon",
        attr: {
          "aria-label": `\u9690\u85CF\u7A7A\u6587\u4EF6\u5939\u300C${node.name}\u300D`,
          title: "\u9690\u85CF\u8FD9\u4E2A\u7A7A\u6587\u4EF6\u5939\uFF08\u53EF\u5728\u300C\u5DF2\u5FFD\u7565\u300D\u91CC\u6062\u590D\uFF09"
        }
      });
      setPluginIcon(hideBtn, "eye-off", "\u9690\u85CF");
      hideBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        void this.ignoreDir(node.rel);
      });
      return;
    }
    const caret = row.createSpan({ cls: "lsb-caret" });
    setPluginIcon(caret, "chevron-right", "\u25B8");
    row.createSpan({ cls: "lsb-dir-name", text: node.name });
    row.createSpan({ cls: "lsb-count", text: String(node.count) });
    const ignoreBtn = row.createEl("button", {
      cls: "lsb-dir-ignore clickable-icon",
      attr: {
        "aria-label": `\u5FFD\u7565\u300C${node.name}\u300D`,
        title: "\u5FFD\u7565\u6B64\u6587\u4EF6\u5939\uFF08\u4E0D\u5728\u4E66\u5E93\u663E\u793A\uFF0C\u4E5F\u4E0D\u53C2\u4E0E\u68C0\u7D22\uFF09"
      }
    });
    setPluginIcon(ignoreBtn, "eye-off", "\u5FFD\u7565");
    ignoreBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void this.ignoreDir(node.rel);
    });
    const kids = parent.createDiv({ cls: "lsb-kids" });
    let filled = false;
    const fill = () => {
      if (filled) return;
      filled = true;
      this.renderChildren(kids, node, depth);
    };
    const apply = (open) => {
      row.toggleClass("is-open", open);
      caret.toggleClass("is-open", open);
      kids.toggleClass("lsb-hidden", !open);
      if (open) fill();
    };
    row.addEventListener("click", () => {
      const next = !this.expanded.has(node.rel);
      if (next) this.expanded.add(node.rel);
      else this.expanded.delete(node.rel);
      void this.persistExpanded();
      apply(next);
    });
    apply(this.expanded.has(node.rel));
  }
  renderChildren(kids, node, depth) {
    for (const child of node.children) this.renderNode(kids, child, depth + 1);
    const pad = 18 + depth * 12 + "px";
    let shown = 0;
    const more = kids.createDiv({ cls: "lsb-more", text: `\u8FD8\u6709 ${node.books.length} \u7BC7\u2026` });
    more.style.paddingLeft = pad;
    const loadMore = () => {
      const slice = node.books.slice(shown, shown + BOOKS_PER_PAGE);
      for (const book of slice) {
        const r = kids.createDiv({ cls: "lsb-book" });
        r.style.paddingLeft = pad;
        this.decorateBookRow(r, book);
        kids.insertBefore(r, more);
      }
      shown += slice.length;
      const left = node.books.length - shown;
      if (left <= 0) more.remove();
      else more.setText(`\u8FD8\u6709 ${left} \u7BC7\u2026`);
    };
    more.addEventListener("click", (e) => {
      e.stopPropagation();
      loadMore();
    });
    loadMore();
  }
};

// src/views/reader.ts
var import_obsidian4 = require("obsidian");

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
    var _a, _b;
    const r = ev.reason;
    dlog(`UNHANDLED REJECTION: ${(_b = (_a = r == null ? void 0 : r.stack) != null ? _a : r == null ? void 0 : r.message) != null ? _b : String(r)}`);
  });
  plugin.registerDomEvent(window, "error", (ev) => {
    dlog(`WINDOW ERROR: ${ev.message} @ ${ev.filename}:${ev.lineno}`);
  });
  dlog("========= \u4F1A\u8BDD\u5F00\u59CB =========");
}
function dlog(msg) {
  if (!enabled) return;
  console.log("[Living Stone]", msg);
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
var DEBUG_BADGE = false;
var ReaderView = class extends import_obsidian4.ItemView {
  constructor(leaf, plugin) {
    var _a, _b, _c;
    super(leaf);
    /** 供外部识别自己（不能用 instanceof / 方法存在性判断，见 main.ts 的说明） */
    this.isLivingStoneReader = true;
    this.currentBook = null;
    this.prepared = null;
    this.loading = false;
    this.loadToken = 0;
    this.activeTocId = "";
    this.scrollMemo = /* @__PURE__ */ new Map();
    /** 有检索/跳标题目标时不还原上次位置，否则两处跳转会互相打架 */
    this.skipRestore = false;
    this.lastProgressAt = 0;
    this.railDims = "";
    this.readerEl = null;
    this.bodyEl = null;
    this.tocEl = null;
    this.railEl = null;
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
    // 注意：不能靠 onOpen 的 Promise 来等视图就绪。Obsidian 可能把新标签页的视图
    // 延迟加载（deferred view），onOpen 迟迟不触发，await 在这里就会变成永远挂起，
    // 表现就是「点开一篇，标签页一片空白」。contentEl 在构造时就已存在，直接渲染即可。
    this.pendingState = null;
    this.badgeEl = null;
    this.badgeTimer = 0;
    this.finderCounter = null;
    this.lastScrollAt = 0;
    this.onScroll = () => {
      const el = this.readerEl;
      if (!el) return;
      if (this.currentBook) this.scrollMemo.set(this.currentBook.path, el.scrollTop);
      const now = Date.now();
      if (now - this.lastProgressAt > 800) {
        this.lastProgressAt = now;
        this.flushProgress();
      }
      if (now - this.lastScrollAt < 120) return;
      this.lastScrollAt = now;
      this.syncActiveFromScroll();
      this.updateStatus();
      const dims = `${el.scrollHeight}|${el.clientHeight}`;
      if (dims !== this.railDims) this.layoutRail();
    };
    this.plugin = plugin;
    this.tocVisible = (_b = (_a = plugin.settings) == null ? void 0 : _a.tocVisible) != null ? _b : true;
    try {
      this.contentEl.addClass("lsr");
      this.render();
      dlog(`ReaderView \u6784\u9020\u5E76\u6E32\u67D3 ${describeEl(this.contentEl)}`);
    } catch (e) {
      dlog(`ReaderView \u6784\u9020\u671F\u6E32\u67D3\u5931\u8D25 ${(_c = e == null ? void 0 : e.stack) != null ? _c : e}`);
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
  /** 注意是小写 onload：Obsidian 的 Component.load() 调的是 this.onload() */
  async onload() {
    dlog(`onload ${describeEl(this.contentEl)}`);
    this.contentEl.addClass("lsr");
    if (!this.contentEl.querySelector(".lsr-main")) this.render();
  }
  async onOpen() {
    var _a, _b, _c, _d, _e;
    dlog(`onOpen ${describeEl(this.contentEl)} \u5DF2\u6E32\u67D3=${!!this.contentEl.querySelector(".lsr-main")}`);
    this.contentEl.addClass("lsr");
    if (!this.contentEl.querySelector(".lsr-main")) this.render();
    const s = this.pendingState;
    this.pendingState = null;
    if (s == null ? void 0 : s.path) {
      void this.applyState(s);
      return;
    }
    const st = (_d = (_c = (_b = (_a = this.leaf) == null ? void 0 : _a.getViewState) == null ? void 0 : _b.call(_a)) == null ? void 0 : _c.state) != null ? _d : {};
    if (st.path && st.path !== ((_e = this.currentBook) == null ? void 0 : _e.path)) void this.applyState(st);
  }
  async onClose() {
    var _a;
    this.flushProgress();
    (_a = this.readerEl) == null ? void 0 : _a.removeEventListener("scroll", this.onScroll);
    this.contentEl.empty();
  }
  // ---------------------------------------------------------------- 状态
  getState() {
    var _a, _b;
    return { path: (_b = (_a = this.currentBook) == null ? void 0 : _a.path) != null ? _b : "" };
  }
  async setState(state, result) {
    const s = state != null ? state : {};
    if (s.path) {
      const book = this.resolveBook(s.path);
      if (book) await this.openBook(book, { query: s.query, context: s.context });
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
    await this.openBook(book, { query: s.query, context: s.context });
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
    var _a, _b, _c, _d, _e, _f;
    if (!book || !book.path) {
      dlog(`openBook \u6536\u5230\u65E0\u6548\u4E66\u7C4D ${String(book == null ? void 0 : book.path)}`);
      return;
    }
    if (((_a = this.currentBook) == null ? void 0 : _a.path) === book.path && this.prepared && !opts.query && !this.loading) {
      dlog(`openBook \u8DF3\u8FC7\u91CD\u590D\u6253\u5F00 ${book.path}`);
      return;
    }
    dlog(
      `openBook \u5F00\u59CB path=${book.path} contentEl=${describeEl(this.contentEl)} connected=${(_b = this.contentEl) == null ? void 0 : _b.isConnected}`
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
    this.jumpQuery = (_c = opts.query) != null ? _c : "";
    this.jumpContext = (_d = opts.context) != null ? _d : "";
    this.skipRestore = !!(opts.query || opts.heading);
    this.activeTocId = "";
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
      dlog(`\u8BFB\u53D6\u5931\u8D25 ${(_e = e == null ? void 0 : e.message) != null ? _e : e}`);
      console.error("[Living Stone] \u8BFB\u53D6\u5931\u8D25", e);
      if (token !== this.loadToken) return;
      this.loading = false;
      this.render();
      return;
    }
    if (token !== this.loadToken) return;
    this.loading = false;
    dlog(`\u8BFB\u53D6\u5230 ${raw.length} \u5B57\u7B26`);
    try {
      this.prepared = prepare(raw, {
        exists: (target) => !!this.app.metadataCache.getFirstLinkpathDest(target, book.path)
      });
    } catch (e) {
      dlog(`prepare \u5931\u8D25 ${(_f = e == null ? void 0 : e.stack) != null ? _f : e}`);
      throw e;
    }
    dlog(`prepare \u5B8C\u6210 \u6B63\u6587 ${this.prepared.text.length} \u5B57 / \u76EE\u5F55 ${this.prepared.toc.length} \u8282`);
    this.plugin.rememberRecent(book.path);
    this.render();
    dlog(`openBook \u5B8C\u6210\u6E32\u67D3 ${describeEl(this.contentEl)}`);
  }
  // ---------------------------------------------------------------- 渲染
  render() {
    var _a, _b;
    try {
      this.renderInner();
    } catch (e) {
      dlog(`render \u5F02\u5E38 ${(_a = e == null ? void 0 : e.stack) != null ? _a : e}`);
      const root = this.contentEl;
      root.empty();
      const box = root.createDiv({ cls: "lsr-crash" });
      box.createDiv({ cls: "lsr-crash-title", text: "\u6E32\u67D3\u51FA\u9519\u4E86" });
      box.createDiv({
        cls: "lsr-crash-msg",
        text: String((_b = e == null ? void 0 : e.message) != null ? _b : e)
      });
      box.createDiv({ cls: "lsr-crash-hint", text: "\u8BE6\u60C5\u89C1\u5E93\u6839\u7684\u300CLiving Stone-\u8C03\u8BD5.log\u300D\u3002" });
    }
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
    const prepared = this.prepared;
    const token = this.loadToken;
    import_obsidian4.MarkdownRenderer.render(this.app, prepared.text, body, this.currentBook.path, this).then(() => {
      if (token !== this.loadToken) return;
      this.decorateBody(body);
      this.renderToc(toc);
      this.restoreProgress();
      this.updateStatus();
      if (this.jumpQuery) {
        this.doSearch(this.jumpQuery, this.jumpContext);
        this.jumpQuery = "";
        this.jumpContext = "";
      }
    }).catch((e) => {
      if (token !== this.loadToken) return;
      console.error("[Living Stone] \u6E32\u67D3\u5931\u8D25", e);
      body.createEl("pre", { cls: "lsr-fallback", text: prepared.text });
      this.renderToc(toc);
      this.updateStatus();
    });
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
    titleWrap.setText((_b = (_a = this.currentBook) == null ? void 0 : _a.title) != null ? _b : "\u9605\u8BFB");
    if (this.currentBook) titleWrap.setAttr("title", this.currentBook.path);
    const actions = bar.createDiv({ cls: "lsr-actions" });
    const findWrap = actions.createDiv({ cls: "lsr-find" });
    const findIcon = findWrap.createSpan({ cls: "lsr-find-icon" });
    setPluginIcon(findIcon, "search", "\u2315");
    const findInput = findWrap.createEl("input", {
      cls: "lsr-find-input",
      attr: { type: "text", placeholder: "\u672C\u6587\u68C0\u7D22\uFF08\u7A7A\u683C\u5206\u8BCD\uFF09", spellcheck: "false" }
    });
    findInput.value = this.inQuery;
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
      "file-text",
      "\u5728 Obsidian \u4E2D\u6253\u5F00\u539F\u6587",
      () => {
        if (this.currentBook) this.app.workspace.openLinkText(this.currentBook.path, "", false);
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
    const smooth = scroller.style.scrollBehavior;
    scroller.style.scrollBehavior = "auto";
    scroller.scrollTop = Math.max(0, scrollBefore + dy);
    scroller.style.scrollBehavior = smooth;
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
        document.removeEventListener("mousedown", close);
      }
    };
    window.setTimeout(() => document.addEventListener("mousedown", close), 0);
  }
  // ---------------------------------------------------------------- 目录
  get tocEntries() {
    var _a, _b;
    return (_b = (_a = this.prepared) == null ? void 0 : _a.toc) != null ? _b : [];
  }
  decorateBody(body) {
    var _a, _b, _c, _d;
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
    (_d = this.readerEl) == null ? void 0 : _d.addEventListener("scroll", this.onScroll, { passive: true });
    this.paintLineNumbers();
  }
  renderTocPlaceholder(parent) {
    parent.empty();
    const head = parent.createDiv({ cls: "lsr-toc-head" });
    head.createSpan({ text: "\u76EE\u5F55" });
    parent.createDiv({ cls: "lsr-toc-empty", text: this.loading ? "\u8F7D\u5165\u4E2D\u2026" : "\u2014" });
  }
  renderToc(parent) {
    this.renderRail();
    parent.empty();
    const toc = this.tocEntries;
    const head = parent.createDiv({ cls: "lsr-toc-head" });
    head.createSpan({ text: "\u76EE\u5F55" });
    head.createSpan({ cls: "lsr-toc-n", text: String(toc.length) });
    if (!toc.length) {
      parent.createDiv({ cls: "lsr-toc-empty", text: "\u8FD9\u7BC7\u6CA1\u6709\u6807\u9898\u5C42\u7EA7\u3002" });
      return;
    }
    const list = parent.createDiv({ cls: "lsr-toc-list" });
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
  jumpTo(id) {
    var _a, _b;
    const el = id ? (_a = this.readerEl) == null ? void 0 : _a.querySelector("#" + id) : null;
    if (!el || !this.readerEl) return;
    const reader = this.readerEl;
    const y = el.getBoundingClientRect().top - reader.getBoundingClientRect().top + reader.scrollTop - 12;
    reader.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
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
  /** 视口顶部落在哪个标题上：目录高亮和进度锚点共用同一套判定 */
  syncActiveFromScroll() {
    var _a;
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
    this.plugin.rememberReading(book.path, {
      at: Date.now(),
      scroll,
      maxScroll,
      heading,
      headingDy
    });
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
      const smooth = reader.style.scrollBehavior;
      reader.style.scrollBehavior = "auto";
      reader.scrollTop = target;
      reader.style.scrollBehavior = smooth;
    }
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
    const toc = this.tocEntries;
    if (!toc.length || !this.plugin.settings.railDots) {
      rail.addClass("lsr-hidden");
      return;
    }
    rail.removeClass("lsr-hidden");
    for (const t of toc) {
      const dot = rail.createDiv({
        cls: "lsr-rail-dot" + (t.kind === "volume" ? " is-vol" : ""),
        attr: { "aria-label": t.text, role: "button" }
      });
      dot.dataset.id = t.id;
      dot.style.setProperty("--rail-w", Math.min(320, Math.max(96, 26 + t.text.length * 14)) + "px");
      dot.createSpan({ cls: "lsr-rail-line" });
      dot.createSpan({ cls: "lsr-rail-label", text: t.text });
      dot.createSpan({ cls: "lsr-rail-point" });
      dot.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.jumpTo(t.id);
      });
    }
    this.layoutRail();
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
    for (const dot of dots) {
      const id = (_a = dot.dataset.id) != null ? _a : "";
      const el = reader.querySelector("#" + id);
      if (!el) continue;
      const y = el.getBoundingClientRect().top - readerTop + reader.scrollTop;
      const ratio = maxScroll > 1 ? y / maxScroll : y / total;
      const pct = Math.min(99.4, Math.max(0.6, ratio * 100));
      dot.style.top = pct.toFixed(2) + "%";
      dot.classList.toggle("label-below", pct < 20);
    }
  }
  /** 设置页 / 阅读设置浮层切换「滑轨圆点」后立刻生效 */
  applyRailSetting() {
    this.contentEl.toggleClass("lsr-no-rail", !this.plugin.settings.railDots);
    this.renderRail();
  }
  // ---------------------------------------------------------------- 阅读历史
  /** 命令面板入口：没有锚点按钮时贴在右上角 */
  showHistory() {
    this.openHistoryPanel();
  }
  openHistoryPanel(anchor) {
    var _a, _b, _c, _d, _e, _f;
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
      pop.style.top = "6px";
      pop.style.right = "8px";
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
    for (const rec of history.slice(0, 30)) {
      const book = (_b = (_a = this.plugin.library) == null ? void 0 : _a.byPath) == null ? void 0 : _b.get(rec.path);
      const title = (_e = (_d = book == null ? void 0 : book.title) != null ? _d : (_c = rec.path.split("/").pop()) == null ? void 0 : _c.replace(/\.md$/, "")) != null ? _e : rec.path;
      const pct = rec.maxScroll > 0 ? Math.round(Math.min(100, Math.max(0, rec.scroll / rec.maxScroll * 100))) : 0;
      const date = rec.at ? new Date(rec.at).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
      }) : "\u8F83\u65E9";
      const item = list.createDiv({
        cls: "lsr-hist-item" + (book ? "" : " is-missing"),
        attr: { title: rec.path }
      });
      item.createDiv({ cls: "lsr-hist-title", text: title });
      item.createDiv({
        cls: "lsr-hist-meta",
        text: `${(_f = book == null ? void 0 : book.cat) != null ? _f : ""} \xB7 \u8BFB\u5230 ${pct}% \xB7 ${date}`
      });
      if (book) {
        item.addEventListener("click", () => {
          var _a2, _b2;
          pop.remove();
          void ((_b2 = (_a2 = this.plugin).activateReader) == null ? void 0 : _b2.call(_a2, book, {}));
        });
      }
    }
    const foot = pop.createDiv({ cls: "lsr-hist-foot" });
    const clear = foot.createEl("button", { cls: "lsr-hist-clear", text: "\u6E05\u7A7A\u5386\u53F2" });
    clear.addEventListener("click", () => {
      var _a2, _b2;
      (_b2 = (_a2 = this.plugin).clearHistory) == null ? void 0 : _b2.call(_a2);
      pop.remove();
    });
    const close = (ev) => {
      if (!pop.contains(ev.target)) {
        pop.remove();
        document.removeEventListener("mousedown", close);
      }
    };
    window.setTimeout(() => document.addEventListener("mousedown", close), 0);
  }
  // ---------------------------------------------------------------- 本文检索
  clearMarks() {
    var _a;
    if (!this.bodyEl) return;
    for (const m of this.marks) {
      const parent = m.parentNode;
      if (!parent) continue;
      parent.replaceChild(document.createTextNode((_a = m.textContent) != null ? _a : ""), m);
      parent.normalize();
    }
    this.marks = [];
    this.markIndex = -1;
    this.updateCounter();
  }
  /** 在正文里查找并高亮；空格分隔的多个关键词都会标出来。context 用于挑出全局检索指向的那一处 */
  doSearch(rawQuery, context) {
    var _a, _b;
    const terms = parseTerms(rawQuery);
    this.inQuery = rawQuery;
    this.clearMarks();
    if (!terms.length || !this.bodyEl) {
      this.updateCounter();
      return;
    }
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(terms.map(esc).join("|"), "gi");
    const walker = document.createTreeWalker(this.bodyEl, NodeFilter.SHOW_TEXT, {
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
      if (this.marks.length >= MAX_MARKS) break;
      const text = (_a = node.nodeValue) != null ? _a : "";
      if (!text) continue;
      re.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let last = 0;
      let m;
      while ((m = re.exec(text)) && this.marks.length < MAX_MARKS) {
        const len = m[0].length;
        if (!len) {
          re.lastIndex++;
          continue;
        }
        const idx = m.index;
        if (idx > last) frag.appendChild(document.createTextNode(text.slice(last, idx)));
        const mark = document.createElement("mark");
        mark.className = "lsr-mark";
        mark.textContent = m[0];
        frag.appendChild(mark);
        this.marks.push(mark);
        last = idx + len;
      }
      if (!frag.childNodes.length) continue;
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      (_b = node.parentNode) == null ? void 0 : _b.replaceChild(frag, node);
    }
    if (!this.marks.length) {
      this.updateCounter();
      return;
    }
    let start = 0;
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
    this.markIndex = start;
    this.updateCounter();
    this.scrollToMark(start, true);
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
};

// src/views/search-legacy.ts
var import_obsidian5 = require("obsidian");
var VIEW_TYPE_SEARCH = "living-stone-search";
var LegacySearchView = class extends import_obsidian5.ItemView {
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
var import_obsidian7 = require("obsidian");

// src/update.ts
var import_obsidian6 = require("obsidian");
var UPDATE_REPO = "ViaCai/living-stone";
var UPDATE_BRANCH = "main";
var UPDATE_BASE = `https://raw.githubusercontent.com/${UPDATE_REPO}/${UPDATE_BRANCH}/`;
function releaseUrl(version) {
  return version ? `https://github.com/${UPDATE_REPO}/releases/tag/${version}` : `https://github.com/${UPDATE_REPO}/releases`;
}
var QQ_GROUP = "1128049033";
var MD_DOC_TIP = "\u672C\u63D2\u4EF6\u9700\u8981 md \u683C\u5F0F\u7684\u4E66\u62A5\u6587\u6863\u3002\u7531\u4E8E\u6587\u4EF6\u8F83\u5927\uFF0C\u8BF7\u52A0 QQ \u7FA4 " + QQ_GROUP + " \u4E0B\u8F7D 800+ \u4EFD md \u6587\u6863\uFF0C\u89E3\u538B\u540E\u653E\u8FDB Obsidian \u4ED3\u5E93\u7684\u4EFB\u610F\u76EE\u5F55\uFF0C\u518D\u5230\u4E0B\u65B9\u300C\u4E66\u5E93\u300D\u91CC\u586B\u5199\u8BE5\u76EE\u5F55\u5373\u53EF\u3002";
var CHANGELOG_CONTENT = {
  "1.0.0": `## [1.0.0] - 2026-11-27

### \u65B0\u589E
- **\u4E66\u5E93\u4FA7\u680F**\uFF1A\u5DE6\u4FA7\u680F\u6309\u76EE\u5F55\u6811\u6D4F\u89C8\u4E66\u5E93\uFF0C\u6587\u4EF6\u540D\u5373\u4E66\u540D\uFF1B\u9876\u90E8\u8F93\u5165\u6846\u5373\u65F6\u7B5B\u9009\u4E66\u540D\u3002\u53EF\u6DFB\u52A0\u591A\u4E2A\u4E66\u5E93\u6839\u76EE\u5F55\uFF0C\u5206\u522B\u547D\u540D\u3001\u6392\u5E8F\uFF0C\u4FA7\u680F\u9F7F\u8F6E\u6309\u94AE\u91CC\u5C31\u5730\u6539\u540D / \u4E0A\u4E0B\u79FB\u52A8 / \u79FB\u9664 / \u6DFB\u52A0\u3002
- **\u68C0\u7D22**\uFF1A\u5DE6\u4FA7\u680F\u5206\u300C\u4E66\u5E93 / \u641C\u7D22\u300D\u4E24\u4E2A\u5B50\u9875\uFF0C\u641C\u7D22\u9ED8\u8BA4\u5168\u6587\u68C0\u7D22\u6B63\u6587\uFF0C\u547D\u4E2D\u7247\u6BB5\u9AD8\u4EAE\uFF0C\u7A7A\u683C\u5206\u9694\u591A\u4E2A\u5173\u952E\u8BCD\u3002
- **\u9605\u8BFB\u5668**\uFF1A\u5728\u72EC\u7ACB\u6807\u7B7E\u9875\u91CC\u9605\u8BFB\uFF0C\u5E26\u76EE\u5F55\u9762\u677F\uFF1B\u76EE\u5F55\u5F00\u5408\u65F6\u4FDD\u6301\u6B63\u6587\u6EDA\u52A8\u4F4D\u7F6E\u3002
- **\u9605\u8BFB\u6392\u7248**\uFF1A\u5B57\u53F7\u3001\u884C\u8DDD\u3001\u6BB5\u8DDD\u3001\u7248\u5FC3\u5BBD\u5EA6\u3001\u9996\u884C\u7F29\u8FDB\u3001\u884C\u53F7\u3001\u76EE\u5F55\u663E\u9690\u5747\u53EF\u8C03\uFF0C\u6BCF\u4E00\u9879\u90FD\u80FD\u5355\u72EC\u6062\u590D\u9ED8\u8BA4\u3002
- **\u72B6\u6001\u680F**\uFF1A\u9605\u8BFB\u533A\u5E95\u90E8\u663E\u793A\u603B\u5B57\u6570\u3001\u5168\u6587\u8FDB\u5EA6\u3001\u7AE0\u8282\u8FDB\u5EA6\uFF0C\u4E09\u9879\u53EF\u72EC\u7ACB\u5F00\u5173\u3002
- **\u9605\u8BFB\u8FDB\u5EA6\u4E0E\u5386\u53F2**\uFF1A\u81EA\u52A8\u8BB0\u4F4F\u6BCF\u672C\u4E66\u8BFB\u5230\u54EA\uFF0C\u4E0B\u6B21\u6253\u5F00\u76F4\u63A5\u7EED\u8BFB\uFF1B\u4FDD\u7559\u6700\u8FD1\u9605\u8BFB\u8BB0\u5F55\uFF0C\u672C\u6570\u53EF\u914D\u7F6E\u3002
- **\u6ED1\u8F68\u5706\u70B9**\uFF1A\u6B63\u6587\u53F3\u4FA7\u6EDA\u52A8\u6ED1\u8F68\u6309\u7EB2\u76EE\u6807\u9898\u6253\u70B9\uFF0C\u60AC\u505C\u663E\u793A\u7AE0\u8282\u540D\uFF0C\u53EF\u5173\u95ED\u3002
- **\u591A\u4E66\u6253\u5F00**\uFF1A\u5355\u51FB\u5207\u6362\u4E66\u7C4D\uFF0C\u957F\u6309\uFF08\u6216\u53F3\u952E\uFF09\u5728\u65B0\u6807\u7B7E\u9875\u53E6\u5F00\u4E00\u672C\u3002
- **\u5FFD\u7565**\uFF1A\u76EE\u5F55\u4E0E\u5355\u672C\u4E66\u90FD\u80FD\u5FFD\u7565\uFF0C\u4E0D\u663E\u793A\u4E5F\u4E0D\u53C2\u4E0E\u68C0\u7D22\uFF0C\u968F\u65F6\u53EF\u6062\u590D\uFF1B\u7A7A\u6587\u4EF6\u5939\u4EE5\u300C0 \u7BC7\u300D\u5217\u51FA\u5E76\u53EF\u9690\u85CF\u3002
- **\u4E66\u5E93\u6839\u76EE\u5F55\u4E0B\u7684 Markdown**\uFF1A\u6839\u76EE\u5F55\u76F4\u63A5\u5B58\u653E\u7684\u4E66\u4E5F\u4F1A\u51FA\u73B0\u5728\u76EE\u5F55\u6811\u91CC\u3002
- **MD \u6587\u6863\u5236\u4F5C\u8BF4\u660E**\uFF1A\u8BBE\u7F6E\u9875\u9876\u90E8\u8BF4\u660E\u6587\u6863\u8981\u6C42\u5E76\u63D0\u4F9B\u5236\u4F5C\u8BF4\u660E\u5F39\u7A97\uFF0C\u53EF\u4E00\u952E\u590D\u5236\u4E66\u5E93 QQ \u7FA4\u53F7\u3002
- **\u81EA\u52A8\u66F4\u65B0**\uFF1A\u542F\u52A8\u65F6\u68C0\u67E5 GitHub \u4E0A\u7684\u65B0\u7248\u672C\uFF0C\u901A\u77E5\u91CC\u53EF\u300C\u7ACB\u5373\u66F4\u65B0\u300D\uFF0C\u76F4\u63A5\u4E0B\u8F7D main.js / manifest.json / styles.css \u8986\u76D6\u63D2\u4EF6\u672C\u4F53\uFF1B\u4E0B\u8F7D\u540E\u5148\u6821\u9A8C\u7248\u672C\u4E0E\u5B8C\u6574\u6027\uFF0C\u5931\u8D25\u81EA\u52A8\u56DE\u6EDA\uFF0C\u4E0D\u5728\u63D2\u4EF6\u76EE\u5F55\u7559\u5907\u4EFD\u6587\u4EF6\uFF1B\u4E5F\u53EF\u67E5\u770B\u8BE5\u7248\u672C\u8BF4\u660E\u3001\u5386\u53F2\u66F4\u65B0\uFF0C\u6216\u9009\u62E9\u300C\u4E0D\u518D\u63D0\u9192\u300D\u3002

### \u8BF4\u660E
- \u63D2\u4EF6\u672C\u4F53\u4E0D\u542B\u4E66\u62A5\u6587\u6863\uFF0C\u9700\u81EA\u5907 Markdown \u683C\u5F0F\u7684\u4E66\u62A5\u6587\u6863\uFF08800+ \u4EFD\u7684\u4E66\u5E93\u53EF\u52A0 QQ \u7FA4 1128049033 \u4E0B\u8F7D\uFF09\u3002
- \u68C0\u67E5\u66F4\u65B0\u4E0E\u4E0B\u8F7D\u53EA\u8BBF\u95EE\u672C\u4ED3\u5E93\u5728 raw.githubusercontent.com \u4E0A\u7684\u516C\u5F00\u6587\u4EF6\uFF0C\u4E0D\u4E0A\u4F20\u4EFB\u4F55\u6570\u636E\u3002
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
    new import_obsidian6.Notice(`\u5DF2\u590D\u5236\uFF1A${text}`);
    return;
  } catch (e) {
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
    new import_obsidian6.Notice(`\u5DF2\u590D\u5236\uFF1A${text}`);
  } catch (e) {
    new import_obsidian6.Notice(`\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u8BB0\u4E0B\uFF1A${text}`);
  }
  ta.remove();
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
      parent.appendChild(document.createTextNode(part.replace(/`([^`]+)`/g, "$1")));
    }
  }
}
var UpdateModal = class extends import_obsidian6.Modal {
  constructor(app, plugin, version, content, opts = {}) {
    super(app);
    this.plugin = plugin;
    this.version = version || "";
    this.content = content || "";
    this.title = opts.title || "";
    this.historyOnly = !!opts.historyOnly;
    this.downloadVersion = opts.downloadVersion || "";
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
      const dl = right.createEl("button", { cls: "mod-cta", text: "\u524D\u5F80\u4E0B\u8F7D" });
      dl.addEventListener("click", () => {
        window.open(releaseUrl(this.downloadVersion), "_blank");
        this.close();
      });
    }
    const ok = right.createEl("button", { text: "\u5173\u95ED" });
    ok.addEventListener("click", () => this.close());
  }
  async renderHistory(container) {
    const loading = container.createDiv({ cls: "ls-upd-empty", text: "\u6B63\u5728\u52A0\u8F7D\u5386\u53F2\u66F4\u65B0\u2026" });
    const sections = await this.plugin.fetchRemoteChangelogAll();
    loading.remove();
    if (!sections.length) {
      container.createDiv({ cls: "ls-upd-empty", text: "\u6682\u65E0\u5386\u53F2\u66F4\u65B0\u8BB0\u5F55\u3002" });
      return;
    }
    for (const sec of sections) {
      const item = container.createDiv({ cls: "ls-upd-hist" });
      const head = item.createDiv({ cls: "ls-upd-hist-head" });
      head.createEl("strong", { text: `v${sec.version}` });
      if (sec.date) head.createEl("span", { cls: "ls-upd-hist-date", text: sec.date });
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
var BookDocGuideModal = class extends import_obsidian6.Modal {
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
    const res = await (0, import_obsidian6.requestUrl)({ url: UPDATE_BASE + file, method: "GET", throw: false });
    if (!res || res.status !== 200) return null;
    return res;
  } catch (e) {
    return null;
  }
}

// src/settings.ts
var LibrarySettingTab = class extends import_obsidian7.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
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
    var _a, _b;
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("ls-settings");
    this.desc(
      containerEl,
      "\u5DE6\u4FA7\u680F\u5206\u300C\u4E66\u5E93\u300D\u300C\u641C\u7D22\u300D\u4E24\u4E2A\u5B50\u9875\uFF1A\u4E66\u5E93\u6309\u76EE\u5F55\u6D4F\u89C8\u3001\u8F93\u5165\u5373\u7B5B\u9009\u4E66\u540D\uFF1B\u641C\u7D22\u9875\u9ED8\u8BA4\u5168\u6587\u68C0\u7D22\u6B63\u6587\uFF08\u7A7A\u683C\u5206\u9694\u591A\u4E2A\u5173\u952E\u8BCD\uFF09\u3002\u9605\u8BFB\u5668\u5728\u6807\u7B7E\u9875\u3002\u547D\u4EE4\u9762\u677F\u91CC\u641C\u300CLiving Stone\u300D\u53EF\u4EE5\u968F\u65F6\u5355\u72EC\u6253\u5F00\u3002"
    );
    new import_obsidian7.Setting(containerEl).setName("\u9700\u8981 md \u683C\u5F0F\u7684\u4E66\u62A5\u6587\u6863").setDesc(MD_DOC_TIP).addButton(
      (b) => b.setButtonText(`\u590D\u5236\u7FA4\u53F7 ${QQ_GROUP}`).setTooltip("\u590D\u5236 QQ \u7FA4\u53F7\uFF0C\u53BB\u7FA4\u91CC\u4E0B\u8F7D md \u6587\u6863").setCta().onClick(() => void copyText(QQ_GROUP))
    ).addButton(
      (b) => b.setButtonText("MD\u6587\u6863\u5236\u4F5C\u8BF4\u660E").setTooltip("\u67E5\u770B\u4E66\u62A5\u6587\u6863\u7684\u683C\u5F0F\u8981\u6C42\u4E0E\u5236\u4F5C\u65B9\u6CD5").onClick(() => new BookDocGuideModal(this.app).open())
    );
    new import_obsidian7.Setting(containerEl).setName("\u4E66\u5E93").setHeading();
    this.desc(
      containerEl,
      "\u5E93\u5185\u76F8\u5BF9\u8DEF\u5F84\uFF1B\u53EF\u4EE5\u6DFB\u52A0\u591A\u4E2A\u6839\u76EE\u5F55\uFF0C\u5404\u76EE\u5F55\u4E0B\u7684 Markdown \u90FD\u4F1A\u5E76\u5165\u540C\u4E00\u4E2A\u4E66\u5E93\u3002\u5B50\u6587\u4EF6\u5939\u81EA\u52A8\u8BC6\u522B\u4E3A\u5206\u7C7B\u3002"
    );
    this.renderRootsCard(containerEl);
    new import_obsidian7.Setting(containerEl).setName("\u5FFD\u7565\u7684\u6587\u4EF6\u5939\u4E0E\u4E66").setHeading();
    this.desc(
      containerEl,
      "\u88AB\u5FFD\u7565\u7684\u76EE\u5F55\u6216\u5355\u672C\u4E66\u90FD\u4E0D\u8FDB\u7D22\u5F15\uFF1A\u5DE6\u4FA7\u4E66\u5E93\u770B\u4E0D\u5230\uFF0C\u68C0\u7D22\u4E5F\u4E0D\u4F1A\u547D\u4E2D\u3002\u76EE\u5F55\u53EF\u591A\u4E2A\uFF0C\u4E66\u4E5F\u53EF\u4EE5\u4E00\u672C\u4E00\u672C\u5355\u72EC\u5FFD\u7565\u3002"
    );
    this.renderIgnoreCard(containerEl);
    new import_obsidian7.Setting(containerEl).setName("\u6392\u7248").setHeading();
    this.desc(containerEl, "\u9605\u8BFB\u5668\u91CC\u7684\u300C\u9605\u8BFB\u8BBE\u7F6E\u300D\u9762\u677F\u4E0E\u8FD9\u91CC\u6539\u7684\u662F\u540C\u4E00\u5957\u8BBE\u7F6E\uFF0C\u884C\u672B\u7684 \u21BA \u5206\u522B\u6062\u590D\u5404\u9879\u9ED8\u8BA4\u503C\u3002");
    this.numSetting(containerEl, {
      name: "\u6B63\u6587\u5B57\u53F7",
      desc: `\u6B63\u6587\u6587\u5B57\u5927\u5C0F\uFF0C\u5355\u4F4D px\u3002\u9ED8\u8BA4 ${DEFAULT_SETTINGS.fontSize}px\u3002`,
      field: "fontSize",
      min: 13,
      max: 28,
      step: 1
    });
    this.numSetting(containerEl, {
      name: "\u884C\u8DDD",
      desc: `\u6BB5\u843D\u5185\u90E8\u7684\u758F\u5BC6\u3002\u957F\u6587\u5EFA\u8BAE 1.8\u20132.0\uFF0C\u9ED8\u8BA4 ${DEFAULT_SETTINGS.lineHeight}\u3002`,
      field: "lineHeight",
      min: 1.3,
      max: 2.6,
      step: 0.1
    });
    this.numSetting(containerEl, {
      name: "\u6BB5\u95F4\u8DDD",
      desc: `\u6BB5\u4E0E\u6BB5\u4E4B\u95F4\u7684\u8DDD\u79BB\uFF0C\u5355\u4F4D em\u3002\u9ED8\u8BA4 ${DEFAULT_SETTINGS.paragraphGap}em\uFF0C\u5F00\u542F\u9996\u884C\u7F29\u8FDB\u65F6\u53EF\u4EE5\u8C03\u5C0F\u4E00\u4E9B\u3002`,
      field: "paragraphGap",
      min: 0,
      max: 1.8,
      step: 0.05
    });
    new import_obsidian7.Setting(containerEl).setName("\u7248\u5FC3\u5BBD\u5EA6").setDesc(`\u6B63\u6587\u6700\u5927\u5BBD\u5EA6\uFF0C\u5355\u4F4D px\u3002\u7A84\u4E00\u4E9B\u66F4\u9002\u5408\u957F\u6587\u9605\u8BFB\uFF0C\u9ED8\u8BA4 ${DEFAULT_SETTINGS.contentWidth}px\u3002`).addSlider(
      (s) => s.setLimits(560, 1e3, 20).setValue(this.plugin.settings.contentWidth).setDynamicTooltip().onChange(async (v) => {
        this.plugin.settings.contentWidth = v;
        await this.save();
      })
    ).addExtraButton((b) => {
      var _a2;
      b.setTooltip("\u6062\u590D\u9ED8\u8BA4\u7248\u5FC3\u5BBD\u5EA6").onClick(() => {
        this.plugin.settings.contentWidth = DEFAULT_SETTINGS.contentWidth;
        void this.plugin.saveSettings().then(() => {
          this.typography();
          this.display();
        });
      });
      const el = (_a2 = b.buttonEl) != null ? _a2 : b.extraButtonEl;
      if (el) setPluginIcon(el, "rotate-ccw", "\u21BA");
    });
    new import_obsidian7.Setting(containerEl).setName("\u4E0D\u9650\u5236\u884C\u5BBD").setDesc("\u5F00\u542F\u540E\u6B63\u6587\u6A2A\u8DE8\u6574\u4E2A\u6807\u7B7E\u9875\uFF1B\u5173\u95ED\u65F6\u6309\u4E0A\u9762\u7684\u300C\u7248\u5FC3\u5BBD\u5EA6\u300D\u9650\u5236\u3002").addToggle(
      (t) => t.setValue(!!this.plugin.settings.fullWidth).onChange(async (v) => {
        this.plugin.settings.fullWidth = v;
        await this.save();
      })
    );
    new import_obsidian7.Setting(containerEl).setName("\u9996\u884C\u7F29\u8FDB\u4E24\u5B57").setDesc("\u4E2D\u6587\u957F\u6587\u6309\u4F20\u7EDF\u6392\u7248\u7F29\u8FDB\u3002").addToggle(
      (t) => t.setValue(this.plugin.settings.indent).onChange(async (v) => {
        this.plugin.settings.indent = v;
        await this.save();
      })
    );
    new import_obsidian7.Setting(containerEl).setName("\u663E\u793A\u884C\u53F7").setDesc("\u5728\u6B63\u6587\u5DE6\u4FA7\u663E\u793A\u81EA\u7136\u6BB5\u7F16\u53F7\uFF08\u6BB5\u843D\u3001\u6807\u9898\u3001\u5F15\u7528\u3001\u5217\u8868\u3001\u4EE3\u7801\u5757\uFF09\u3002\u53F7\u7801\u4E0D\u8FDB\u5165\u6587\u5B57\uFF0C\u9009\u4E2D\u590D\u5236\u65F6\u4E0D\u4F1A\u88AB\u5E26\u4E0A\u3002").addToggle(
      (t) => t.setValue(!!this.plugin.settings.lineNumbers).onChange(async (v) => {
        this.plugin.settings.lineNumbers = v;
        await this.save();
      })
    );
    new import_obsidian7.Setting(containerEl).setName("\u9605\u8BFB").setHeading();
    new import_obsidian7.Setting(containerEl).setName("\u8FDB\u5165\u9605\u8BFB\u65F6\u5C55\u5F00\u76EE\u5F55").setDesc("\u5173\u95ED\u540E\uFF0C\u6253\u5F00\u6587\u7AE0\u9ED8\u8BA4\u9690\u85CF\u76EE\u5F55\u9762\u677F\uFF0C\u53EF\u7528\u9605\u8BFB\u5668\u5DE5\u5177\u680F\u7684\u76EE\u5F55\u6309\u94AE\u4E34\u65F6\u5C55\u5F00\u3002").addToggle(
      (t) => t.setValue(this.plugin.settings.tocVisible).onChange(async (v) => {
        this.plugin.settings.tocVisible = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian7.Setting(containerEl).setName("\u9605\u8BFB\u5386\u53F2\u4FDD\u7559\u672C\u6570").setDesc("\u8BB0\u4F4F\u6700\u8FD1\u8BFB\u8FC7\u54EA\u4E9B\u4E66\u4EE5\u53CA\u8BFB\u5230\u54EA\u91CC\uFF1B\u8D85\u51FA\u672C\u6570\u540E\u6700\u65E7\u7684\u8BB0\u5F55\u4F1A\u88AB\u6E05\u6389\uFF085\u2013200 \u672C\uFF09\u3002").addSlider(
      (sl) => {
        var _a2;
        return sl.setLimits(5, 200, 1).setValue((_a2 = this.plugin.settings.historyLimit) != null ? _a2 : DEFAULT_SETTINGS.historyLimit).setDynamicTooltip().onChange(async (v) => {
          this.plugin.settings.historyLimit = v;
          this.plugin.trimHistory();
          await this.plugin.saveSettings();
        });
      }
    ).addExtraButton((b) => {
      var _a2;
      b.setTooltip(`\u6062\u590D\u9ED8\u8BA4\u9605\u8BFB\u5386\u53F2\u4FDD\u7559\u672C\u6570\uFF08${DEFAULT_SETTINGS.historyLimit}\uFF09`).onClick(() => {
        this.plugin.resetHistoryLimit();
        void this.plugin.saveSettings().then(() => this.display());
      });
      const el = (_a2 = b.buttonEl) != null ? _a2 : b.extraButtonEl;
      if (el) setPluginIcon(el, "rotate-ccw", "\u21BA");
    });
    new import_obsidian7.Setting(containerEl).setName("\u663E\u793A\u6ED1\u8F68\u5706\u70B9").setDesc("\u5728\u6B63\u6587\u53F3\u4FA7\u7684\u6EDA\u52A8\u6ED1\u8F68\u4E0A\uFF0C\u4E3A\u6BCF\u4E2A\u7EB2\u76EE\u6807\u9898\u6807\u4E00\u4E2A\u5706\u70B9\uFF1B\u4E0E\u76EE\u5F55\u9762\u677F\u662F\u5426\u5C55\u5F00\u65E0\u5173\u3002").addToggle(
      (t) => t.setValue(this.plugin.settings.railDots !== false).onChange(async (v) => {
        this.plugin.settings.railDots = v;
        await this.plugin.saveSettings();
        this.rail();
      })
    );
    new import_obsidian7.Setting(containerEl).setName("\u66F4\u65B0").setHeading();
    const current = (_b = (_a = this.plugin.manifest) == null ? void 0 : _a.version) != null ? _b : "";
    new import_obsidian7.Setting(containerEl).setName("\u81EA\u52A8\u68C0\u67E5\u66F4\u65B0").setDesc("\u6BCF\u6B21\u542F\u52A8 Obsidian \u65F6\u90FD\u4F1A\u68C0\u67E5\u4E00\u6B21\u4E91\u7AEF\u7248\u672C\uFF0C\u53D1\u73B0\u65B0\u7248\u672C\u5373\u5728\u53F3\u4E0A\u89D2\u5F39\u51FA\u901A\u77E5\uFF0C\u53EF\u524D\u5F80 GitHub \u4E0B\u8F7D\u5B89\u88C5\u3002\u5173\u95ED\u540E\u4ECD\u53EF\u5728\u4E0B\u65B9\u624B\u52A8\u68C0\u67E5\u3002").addToggle(
      (t) => t.setValue(this.plugin.settings.autoCheckUpdate !== false).onChange(async (v) => {
        this.plugin.settings.autoCheckUpdate = v;
        if (v) this.plugin.settings.dismissedVersion = "";
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian7.Setting(containerEl).setName("\u68C0\u67E5\u66F4\u65B0").setDesc(`\u5F53\u524D\u5DF2\u5B89\u88C5\u7248\u672C\uFF1Av${current}\u3002\u70B9\u51FB\u5373\u62C9\u53D6\u4E91\u7AEF\u6700\u65B0\u7248\u672C\u53F7\u505A\u6BD4\u5BF9\u3002`).addButton(
      (b) => b.setButtonText("\u7ACB\u5373\u68C0\u67E5\u66F4\u65B0").setCta().onClick(async () => {
        b.setDisabled(true);
        b.setButtonText("\u68C0\u67E5\u4E2D\u2026");
        await this.plugin.checkForUpdate(true);
        b.setDisabled(false);
        b.setButtonText("\u7ACB\u5373\u68C0\u67E5\u66F4\u65B0");
      })
    );
    new import_obsidian7.Setting(containerEl).setName("\u5F53\u524D\u7248\u672C\u66F4\u65B0\u8BF4\u660E").setDesc(`\u67E5\u770B v${current} \u7684\u66F4\u65B0\u5185\u5BB9\u3002`).addButton((b) => b.setButtonText("\u67E5\u770B").onClick(() => void this.plugin.showCurrentChangelog()));
    new import_obsidian7.Setting(containerEl).setName("\u5386\u53F2\u66F4\u65B0").setDesc("\u67E5\u770B\u6240\u6709\u5386\u53F2\u7248\u672C\u7684\u66F4\u65B0\u5185\u5BB9\u3002").addButton((b) => b.setButtonText("\u67E5\u770B\u5386\u53F2\u66F4\u65B0").onClick(() => this.plugin.showUpdateHistory()));
  }
  /** 滑块 + 行末 ↺：三个数值项结构一致，重置只影响自己这一项 */
  numSetting(parent, opt) {
    const s = this.plugin.settings;
    new import_obsidian7.Setting(parent).setName(opt.name).setDesc(opt.desc).addSlider(
      (sl) => sl.setLimits(opt.min, opt.max, opt.step).setValue(s[opt.field]).setDynamicTooltip().onChange(async (v) => {
        this.plugin.settings[opt.field] = v;
        await this.save();
      })
    ).addExtraButton((b) => {
      var _a;
      b.setTooltip(`\u6062\u590D\u9ED8\u8BA4${opt.name}`).onClick(() => {
        this.plugin.settings[opt.field] = TYPO_DEFAULTS[opt.field];
        void this.plugin.saveSettings().then(() => {
          this.typography();
          this.display();
        });
      });
      const el = (_a = b.buttonEl) != null ? _a : b.extraButtonEl;
      if (el) setPluginIcon(el, "rotate-ccw", "\u21BA");
    });
  }
  /** vault 里所有出现过的目录（库内相对路径）及文件数，给书库路径输入做补全 */
  vaultDirs() {
    var _a, _b, _c, _d, _e;
    const map = /* @__PURE__ */ new Map();
    const files = (_d = (_c = (_b = (_a = this.plugin.app) == null ? void 0 : _a.vault) == null ? void 0 : _b.getFiles) == null ? void 0 : _c.call(_b)) != null ? _d : [];
    for (const f of files) {
      const parts = f.path.split("/");
      parts.pop();
      let cur = "";
      for (const seg of parts) {
        cur = cur ? cur + "/" + seg : seg;
        map.set(cur, ((_e = map.get(cur)) != null ? _e : 0) + 1);
      }
    }
    return Array.from(map.entries()).map(([path, count]) => ({ path, count })).sort((a, b) => naturalCompare(a.path, b.path));
  }
  /**
   * 给路径输入框挂一个就地补全列表：聚焦即列出目录，输入即过滤；
   * ↑↓ 选中、Enter 或点条目填入，并照常触发原来的 change 逻辑。
   */
  attachPathCompletion(input, host, dirs, configured, onPick) {
    const box = host.createDiv({ cls: "ls-path-ac lsr-hidden" });
    let items = [];
    let active = -1;
    const pick = (path) => {
      input.value = path;
      box.addClass("lsr-hidden");
      if (onPick) onPick(path);
      else input.dispatchEvent(new window.Event("change", { bubbles: true }));
    };
    const render = () => {
      const q = input.value.trim().toLowerCase();
      items = dirs.filter((d) => !q || d.path.toLowerCase().includes(q)).slice(0, 40);
      box.empty();
      active = Math.min(active, items.length - 1);
      if (!items.length) {
        box.addClass("lsr-hidden");
        return;
      }
      items.forEach((d, i) => {
        const row = box.createDiv({
          cls: "ls-path-ac-item" + (i === active ? " is-active" : "") + (configured.includes(d.path) ? " is-configured" : "")
        });
        row.createSpan({ cls: "ls-path-ac-path", text: d.path, attr: { title: d.path } });
        row.createSpan({ cls: "ls-path-ac-count", text: String(d.count) });
        row.addEventListener("mousedown", (e) => {
          e.preventDefault();
          pick(d.path);
        });
      });
      box.removeClass("lsr-hidden");
    };
    input.addEventListener("focus", render);
    input.addEventListener("input", render);
    input.addEventListener("blur", () => window.setTimeout(() => box.addClass("lsr-hidden"), 120));
    input.addEventListener("keydown", (e) => {
      if (box.classList.contains("lsr-hidden")) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        active = Math.min(items.length - 1, active + 1);
        render();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        active = Math.max(0, active - 1);
        render();
      } else if (e.key === "Enter" && active >= 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        pick(items[active].path);
      } else if (e.key === "Escape") {
        box.addClass("lsr-hidden");
      }
    });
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
    const rebuild = head.createEl("button", {
      cls: "ls-card-btn",
      text: "\u91CD\u5EFA\u7D22\u5F15",
      attr: { "aria-label": "\u91CD\u5EFA\u4E66\u5E93\u7D22\u5F15", title: "\u6309\u5F53\u524D\u6839\u76EE\u5F55\u91CD\u65B0\u626B\u63CF Markdown \u6587\u6863" }
    });
    rebuild.addEventListener("click", async () => {
      await this.plugin.rebuildIndex();
      this.plugin.refreshViews();
      rebuild.setText("\u5DF2\u91CD\u5EFA");
      window.setTimeout(() => rebuild.setText("\u91CD\u5EFA\u7D22\u5F15"), 1500);
    });
    const list = card.createDiv({ cls: "ls-ignore-list ls-roots-list" });
    const commit = async (nextRoots, nextNames) => {
      await this.plugin.setDataRoots(nextRoots, nextNames);
      this.display();
    };
    const countOf = (i) => this.plugin.library.books.filter((b) => this.plugin.library.rootIndexOf(b) === i).length;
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
      this.attachPathCompletion(input2, pathWrap2, dirs, roots);
      const label = rootDisplayName(r, names[i]);
      fields.createSpan({
        cls: "ls-roots-meta",
        text: `\u4FA7\u680F\u663E\u793A\u300C${label}\u300D \xB7 ${countOf(i)} \u7BC7`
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
    this.attachPathCompletion(
      input,
      pathWrap,
      dirs,
      roots,
      (path) => commit([...roots, path], [...names, nameAdd.value.trim()])
    );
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
    const countOf = (rel) => {
      var _a2, _b2;
      return (_b2 = (_a2 = dirs.find((d) => d.rel === rel)) == null ? void 0 : _a2.count) != null ? _b2 : 0;
    };
    const bookOf = (path) => allBooks.find((b) => b.path === path);
    const nameOf = (path) => path.split("/").pop() || path;
    const card = parent.createDiv({ cls: "ls-card ls-ignore" });
    const head = card.createDiv({ cls: "ls-ignore-head" });
    if (ignoredDirs.length || ignoredBooks.length) {
      const hidden = ignoredDirs.reduce((n, rel) => n + countOf(rel), 0) + ignoredBooks.length;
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
    clear.addEventListener("click", async () => {
      await this.plugin.clearIgnores();
      this.display();
    });
    const restoreX = (parentEl, label, title, onClick) => {
      const x = parentEl.createEl("button", {
        cls: "ls-ignore-x",
        text: "\xD7",
        attr: { "aria-label": label, title }
      });
      x.addEventListener("click", async (e) => {
        e.preventDefault();
        await onClick();
        this.display();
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
          text: dirs.some((d) => d.rel === rel) ? `${countOf(rel)} \u7BC7` : "\u76EE\u5F55\u4E0D\u5B58\u5728"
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
      add.addEventListener("click", async () => {
        if (!sel.value) return;
        await this.plugin.addIgnoreFolder(sel.value);
        this.display();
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
      add.addEventListener("click", async () => {
        if (!sel.value) return;
        await this.plugin.addIgnoreBook(sel.value);
        this.display();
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
      this.display();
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
      this.display();
    };
    add3.addEventListener("click", () => void submitBook());
    bookInput.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      void submitBook();
    });
  }
};

// src/main.ts
var LivingStonePlugin = class extends import_obsidian8.Plugin {
  constructor() {
    super(...arguments);
    this.settings = { ...DEFAULT_SETTINGS };
    /** 兼容 v1 的 recent 路径清单；新数据统一放在 history 里 */
    this.recent = [];
    /** 按最近阅读时间倒序，最多 40 条；同一条同时保存该书的阅读位置 */
    this.history = [];
    /** 最近用过（或正在看）的阅读器标签页；多标签时单击书行切到这里 */
    this.lastReaderLeaf = null;
    this.persisted = {};
    this.saveTimer = 0;
    /** 本次会话里已经提示过的新版本，避免重复检查时刷屏 */
    this._updateNoticeShown = "";
    // ------------------------------------------------------------ 索引
    this.indexTry = 0;
    this.indexTimer = 0;
    /** 「文件数稳了再落盘」的确认定时器 */
    this.settleTimer = 0;
    /** 最近一次扫描到的 vault 文件数，用来判断「vault 是不是还在陆续扫入」 */
    this.scanTotal = -1;
    this.scanSame = 0;
    /** 正在后台重试扫描：界面据此显示「正在扫描」而不是「没有文档」 */
    this.indexBusy = false;
  }
  async onload() {
    var _a, _b, _c;
    initDebug(this);
    dlog(`\u63D2\u4EF6\u52A0\u8F7D v${this.manifest.version} manifest=${this.manifest.id}`);
    const data = (_a = await this.loadData()) != null ? _a : {};
    this.persisted = data;
    this.settings = { ...DEFAULT_SETTINGS, ...(_b = data.settings) != null ? _b : {} };
    if (!Array.isArray(this.settings.expanded)) this.settings.expanded = [];
    const legacyScope = (_c = data.settings) == null ? void 0 : _c.searchScope;
    if (typeof this.settings.railDots !== "boolean") this.settings.railDots = true;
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
    if (Array.isArray(data.reading)) {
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
    this.settings.ignoreFolders = normalizeIgnore(this.settings.ignoreFolders);
    this.settings.ignoreBooks = normalizeIgnoreBooks(this.settings.ignoreBooks);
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
    if (this.library.canUseCache(data.index, this.settings.dataRoots)) {
      this.library.loadFrom(data.index, this.settings.dataRoots);
      dlog(`\u7528\u7F13\u5B58\u79D2\u5F00 \u4E66\u76EE ${this.library.books.length} \u7BC7`);
    }
    this.ensureIndex("onload");
    const bump = this.debounce(() => this.ensureIndex("vault-change"), 900);
    this.app.workspace.onLayoutReady(() => {
      this.ensureIndex("layout-ready");
      this.dropLegacySearchLeaves();
      void this.cleanupUpdateBackups();
      void this.onUpdateFlow();
    });
    this.registerEvent(this.app.metadataCache.on("resolved", bump));
    this.registerEvent(this.app.vault.on("create", bump));
    this.registerEvent(this.app.vault.on("delete", bump));
    this.registerEvent(this.app.vault.on("rename", bump));
    this.registerView(VIEW_TYPE_LIBRARY, (leaf) => new LibrarySidebarView(leaf, this));
    this.registerView(VIEW_TYPE_READER, (leaf) => new ReaderView(leaf, this));
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf && this.asReader(leaf.view)) this.lastReaderLeaf = leaf;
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
    this.addSettingTab(new LibrarySettingTab(this.app, this));
  }
  onunload() {
    window.clearTimeout(this.indexTimer);
    window.clearTimeout(this.settleTimer);
    void this.saveData({
      settings: this.settings,
      recent: this.recent,
      reading: this.history,
      index: this.library.toRecord()
    });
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
      this.app.workspace.revealLeaf(existing[0]);
      return existing[0];
    }
    const leaf = kind === "left" ? this.app.workspace.getLeftLeaf(false) : this.app.workspace.getRightLeaf(false);
    if (!leaf) return null;
    await leaf.setViewState({ type, active: true });
    this.app.workspace.revealLeaf(leaf);
    return leaf;
  }
  /** 旧版右侧「检索」侧栏已经被左侧书库栏吸收，这里把遗留的叶子收掉 */
  dropLegacySearchLeaves() {
    var _a, _b;
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_SEARCH)) {
      const v = leaf.view;
      if (((_a = v == null ? void 0 : v.getViewType) == null ? void 0 : _a.call(v)) === VIEW_TYPE_SEARCH) {
        try {
          leaf.detach();
        } catch (e) {
          dlog(`\u6536\u6389\u65E7\u68C0\u7D22\u4FA7\u680F\u5931\u8D25 ${(_b = e == null ? void 0 : e.message) != null ? _b : e}`);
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
   * 不用 instanceof：Obsidian 的延迟视图、以及插件模块被重复加载时，
   * 拿到的实例可能不是同一个类对象，instanceof 会假阴。
   * 也不看「有没有 open 方法」—— View 自带 open()，那样谁都像。
   */
  asReader(view) {
    const v = view;
    if (!v) return null;
    try {
      if (typeof v.getViewType !== "function" || v.getViewType() !== VIEW_TYPE_READER) return null;
      return v.isLivingStoneReader === true && typeof v.openBook === "function" ? v : null;
    } catch (e) {
      return null;
    }
  }
  /** 把 leaf 上的延迟视图催起来（不同版本这个方法挂在 leaf 或 view 上） */
  async wakeLeaf(leaf) {
    const anyLeaf = leaf;
    for (const target of [anyLeaf, leaf.view]) {
      const fn = target == null ? void 0 : target.loadIfDeferred;
      if (typeof fn === "function") {
        try {
          await fn.call(target);
        } catch (e) {
        }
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
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m, _n, _o, _p, _q, _r, _s, _t;
    const state = book ? { path: book.path, query: (_a = opts.query) != null ? _a : "", context: (_b = opts.context) != null ? _b : "" } : void 0;
    dlog(`mountReader \u5F00\u59CB path=${(_c = book == null ? void 0 : book.path) != null ? _c : "(\u65E0)"} leaf.view=${(_f = (_e = (_d = leaf.view) == null ? void 0 : _d.getViewType) == null ? void 0 : _e.call(_d)) != null ? _f : "?"}`);
    try {
      await leaf.setViewState({ type: VIEW_TYPE_READER, active: true, state });
      dlog(
        `setViewState \u8FD4\u56DE leaf.view=${(_i = (_h = (_g = leaf.view) == null ? void 0 : _g.getViewType) == null ? void 0 : _h.call(_g)) != null ? _i : "?"} contentEl=${describeEl(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (_j = leaf.view) == null ? void 0 : _j.contentEl
        )}`
      );
    } catch (e) {
      dlog(`setViewState \u5931\u8D25 ${(_k = e == null ? void 0 : e.stack) != null ? _k : e}`);
      console.error("[Living Stone] setViewState \u5931\u8D25", e);
    }
    await this.wakeLeaf(leaf);
    this.app.workspace.revealLeaf(leaf);
    this.lastReaderLeaf = leaf;
    this.dumpReaderLeaves("setViewState+reveal \u4E4B\u540E");
    if (!book) return leaf;
    const view = this.asReader(leaf.view);
    if (view) {
      const cur = (_n = (_m = (_l = view.getState) == null ? void 0 : _l.call(view)) == null ? void 0 : _m.path) != null ? _n : "";
      dlog(`\u515C\u5E951 \u547D\u4E2D reader \u5B9E\u4F8B cur=${cur || "(\u7A7A)"} \u76EE\u6807=${book.path}`);
      if (cur !== book.path) await view.openBook(book, opts);
      this.dumpReaderLeaves("\u515C\u5E951 \u5B8C\u6210\u540E");
      return leaf;
    }
    for (let i = 0; i < 20; i++) {
      await this.nextFrame();
      await this.wakeLeaf(leaf);
      const later = this.asReader(leaf.view);
      if (later) {
        const cur = (_q = (_p = (_o = later.getState) == null ? void 0 : _o.call(later)) == null ? void 0 : _p.path) != null ? _q : "";
        dlog(`\u515C\u5E952 \u7B2C ${i} \u5E27\u62FF\u5230 reader \u5B9E\u4F8B cur=${cur || "(\u7A7A)"}`);
        if (cur !== book.path) await later.openBook(book, opts);
        return leaf;
      }
    }
    dlog(`\u515C\u5E952 \u5931\u8D25\uFF1A20 \u5E27\u540E\u4ECD\u65E0 reader \u5B9E\u4F8B\uFF0Cleaf.view=${(_t = (_s = (_r = leaf.view) == null ? void 0 : _r.getViewType) == null ? void 0 : _s.call(_r)) != null ? _t : "?"}`);
    console.warn("[Living Stone] \u9605\u8BFB\u5668\u89C6\u56FE\u672A\u5C31\u7EEA", book.path);
    new import_obsidian8.Notice("\u300CLiving Stone\u300D\u9605\u8BFB\u5668\u6CA1\u52A0\u8F7D\u51FA\u6765\uFF0C\u8BF7\u6309 Ctrl+R \u91CD\u8F7D Obsidian \u518D\u8BD5\u3002");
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
  /** 单击书行时该切到哪个标签：优先当前激活的，其次是最近用过的，最后才是第一个 */
  preferredReaderLeaf(leaves) {
    var _a;
    const active = this.app.workspace.activeLeaf;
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
        if (manual) new import_obsidian8.Notice("\u68C0\u67E5\u66F4\u65B0\u5931\u8D25\uFF1A\u65E0\u6CD5\u83B7\u53D6\u4E91\u7AEF\u7248\u672C\u4FE1\u606F\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u540E\u91CD\u8BD5\u3002");
        return;
      }
      let remote = {};
      try {
        remote = JSON.parse(res.text);
      } catch (e) {
        if (manual) new import_obsidian8.Notice("\u68C0\u67E5\u66F4\u65B0\u5931\u8D25\uFF1A\u4E91\u7AEF\u7248\u672C\u4FE1\u606F\u683C\u5F0F\u5F02\u5E38\u3002");
        return;
      }
      const current = this.manifest.version;
      const latest = String(remote.version || "");
      if (!latest) {
        if (manual) new import_obsidian8.Notice("\u68C0\u67E5\u66F4\u65B0\u5931\u8D25\uFF1A\u4E91\u7AEF\u6CA1\u6709\u7248\u672C\u53F7\u3002");
        return;
      }
      if (compareVersion(latest, current) > 0) {
        if (manual) {
          const note = await this.getChangelogFor(latest);
          new UpdateModal(this.app, this, latest, note, {
            title: `\u{1F4E2} Living Stone \u6709\u53EF\u7528\u66F4\u65B0 v${latest}`,
            downloadVersion: latest
          }).open();
        } else if (this.settings.dismissedVersion !== latest) {
          this.showUpdateNotification(latest);
        }
      } else if (manual) {
        new import_obsidian8.Notice(`\u5F53\u524D\u5DF2\u662F\u6700\u65B0\u7248\u672C v${current}`);
      }
    } catch (e) {
      console.error("[Living Stone] \u68C0\u67E5\u66F4\u65B0\u5931\u8D25:", e);
      if (manual) new import_obsidian8.Notice(`\u68C0\u67E5\u66F4\u65B0\u5931\u8D25\uFF1A${e.message}`);
    }
  }
  /** 更新通知：常驻右上角，提供「立即更新 / 查看详情 / 不再提醒」 */
  showUpdateNotification(latest) {
    if (this._updateNoticeShown === latest) return;
    this._updateNoticeShown = latest;
    const notice = new import_obsidian8.Notice("", 0);
    const wrap = document.createElement("div");
    wrap.className = "ls-upd-notice";
    const title = document.createElement("div");
    title.className = "ls-upd-notice-title";
    title.textContent = "\u{1F4E2} Living Stone \u6709\u65B0\u7248\u672C\u53EF\u66F4\u65B0";
    const desc = document.createElement("div");
    desc.className = "ls-upd-notice-desc";
    desc.textContent = `\u6700\u65B0\u7248\u672C v${latest}\uFF08\u5F53\u524D v${this.manifest.version}\uFF09`;
    const bar = document.createElement("div");
    bar.className = "ls-upd-notice-bar";
    const updateBtn = document.createElement("button");
    updateBtn.className = "mod-cta";
    updateBtn.textContent = "\u7ACB\u5373\u66F4\u65B0";
    const detailBtn = document.createElement("button");
    detailBtn.textContent = "\u67E5\u770B\u8BE6\u60C5";
    const muteBtn = document.createElement("button");
    muteBtn.textContent = "\u4E0D\u518D\u63D0\u9192";
    bar.append(updateBtn, detailBtn, muteBtn);
    wrap.append(title, desc, bar);
    const frag = document.createDocumentFragment();
    frag.appendChild(wrap);
    notice.setMessage(frag);
    const openDetail = async () => {
      const note = await this.getChangelogFor(latest);
      new UpdateModal(this.app, this, latest, note, {
        title: `\u{1F4E2} Living Stone \u6709\u53EF\u7528\u66F4\u65B0 v${latest}`,
        downloadVersion: latest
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
  /** 下载并覆盖插件本体。备份只在替换过程中临时存在，成功后立即清除。 */
  async performUpdate(target) {
    const tip = new import_obsidian8.Notice("\u6B63\u5728\u4E0B\u8F7D\u66F4\u65B0\u2026", 0);
    const dir = this.manifest.dir || `.obsidian/plugins/${this.manifest.id}`;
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
      let remoteVer = "";
      try {
        remoteVer = String(JSON.parse(decode(got["manifest.json"])).version || "");
      } catch (e) {
        throw new Error("\u4E0B\u8F7D\u7684 manifest.json \u65E0\u6CD5\u89E3\u6790");
      }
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
      if (String(JSON.parse(written).version || "") !== target) throw new Error("\u5199\u5165\u6821\u9A8C\u5931\u8D25");
      await this.dropBackups(dir, backed);
      this.settings.lastVersion = target;
      this.settings.dismissedVersion = "";
      await this.saveNow();
      tip.hide();
      new import_obsidian8.Notice(`\u2705 Living Stone \u5DF2\u66F4\u65B0\u81F3 v${target}\uFF0C\u8BF7\u91CD\u542F Obsidian \u751F\u6548\u3002`, 1e4);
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
      new import_obsidian8.Notice(`\u66F4\u65B0\u5931\u8D25\uFF1A${e.message}\u3002\u53EF\u5728\u300C\u67E5\u770B\u8BE6\u60C5\u300D\u91CC\u524D\u5F80 Release \u9875\u9762\u624B\u52A8\u4E0B\u8F7D\u3002`, 8e3);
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
    const dir = this.manifest.dir || `.obsidian/plugins/${this.manifest.id}`;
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
  async saveNow() {
    window.clearTimeout(this.saveTimer);
    await this.saveData({
      settings: this.settings,
      recent: this.recent,
      reading: this.history,
      index: this.library.toRecord()
    });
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
  /** 更新阅读进度；同一本书只留一条，并置顶 */
  rememberReading(path, patch) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k;
    const old = this.history.find((r) => r.path === path);
    const next = {
      path,
      at: (_b = (_a = patch.at) != null ? _a : old == null ? void 0 : old.at) != null ? _b : Date.now(),
      scroll: (_d = (_c = patch.scroll) != null ? _c : old == null ? void 0 : old.scroll) != null ? _d : 0,
      maxScroll: (_f = (_e = patch.maxScroll) != null ? _e : old == null ? void 0 : old.maxScroll) != null ? _f : 0,
      headingDy: (_h = (_g = patch.headingDy) != null ? _g : old == null ? void 0 : old.headingDy) != null ? _h : 0,
      heading: (_j = (_i = patch.heading) != null ? _i : old == null ? void 0 : old.heading) != null ? _j : ""
    };
    this.history = [next, ...this.history.filter((r) => r.path !== path)].slice(
      0,
      Math.min(200, Math.max(5, (_k = this.settings.historyLimit) != null ? _k : DEFAULT_SETTINGS.historyLimit))
    );
    this.recent = this.history.map((r) => r.path).slice(0, 12);
    void this.saveSoon();
  }
  /** 打开一本书时先更新历史时间，位置等滚动时再补（不会冲掉上次的位置） */
  rememberRecent(path) {
    this.rememberReading(path, { at: Date.now() });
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
  clearHistory() {
    this.history = [];
    this.recent = [];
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
    var _a;
    for (const type of [VIEW_TYPE_LIBRARY]) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        const v = leaf.view;
        if (typeof (v == null ? void 0 : v.refresh) === "function") {
          try {
            v.refresh();
          } catch (e) {
            dlog(`refresh ${type} \u5931\u8D25 ${(_a = e == null ? void 0 : e.message) != null ? _a : e}`);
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
