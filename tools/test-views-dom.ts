// 阅读器 / 检索 / 书库 的 jsdom 回归测试
import * as fs from "fs";
import {
  Library,
  normalizeIgnore,
  normalizeIgnoreBooks,
  normalizeRoots,
  rootDisplayName,
} from "../src/library";
import { LibrarySidebarView } from "../src/views/library";
import { ReaderView } from "../src/views/reader";
import { SearchPane } from "../src/views/search-pane";
import { DEFAULT_SETTINGS, TYPO_DEFAULTS } from "../src/types";
import LivingStonePlugin from "../src/main";
import { LibrarySettingTab } from "../src/settings";
import { buildSnippet, fullTextSearch, parseTerms, searchTitles, snippetParts } from "../src/search";
import { prepare } from "../src/markdown";
import { setPluginIcon } from "../src/icons";
import { compareVersion } from "../src/update";
import { dlog, initDebug, isDebugEnabled, setDebugEnabled } from "../src/debug";

declare const document: any;
declare const window: any;

/** 轮询等待条件成立，避免用固定 sleep 猜时间 */
async function waitUntil(fn: () => boolean, timeout = 4000) {
  const t0 = Date.now();
  while (!fn() && Date.now() - t0 < timeout) {
    await new Promise((r) => setTimeout(r, 20));
  }
  return fn();
}

let fails = 0;
function check(name: string, cond: boolean, extra = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!cond) fails++;
}

const PATHS = [
  "书库/07 书报/1000福音类/1001 到底有没有神.md",
  "书库/07 书报/1000福音类/1002 第二篇.md",
  "书库/07 书报/2000造就类/2001 转移时代的人.md",
  "书库/01 圣经/和合本圣经/和合本圣经新约/45罗马书.md",
  "书库/01 圣经/恢复本圣经/03利未记.md",
];

function mkFiles(paths: string[]) {
  return paths.map((path) => ({
    path,
    extension: "md",
    stat: { size: 100, mtime: 1 },
  }));
}

function mkApp(paths: string[]) {
  return {
    vault: { getFiles: () => mkFiles(paths), on: () => ({}) },
    metadataCache: { getFirstLinkpathDest: () => null },
    workspace: { openLinkText: () => {} },
  };
}

/** 带真实文件夹（含空目录）的 vault 替身：TFolder 用 children 字段区分 */
function mkAppWithFolders(paths: string[], folders: string[]) {
  const files = mkFiles(paths);
  const loaded = [
    ...files,
    ...folders.map((path) => ({ path, children: [] })),
  ];
  return {
    vault: {
      getFiles: () => files,
      getAllLoadedFiles: () => loaded,
      on: () => ({}),
    },
    metadataCache: { getFirstLinkpathDest: () => null },
    workspace: { openLinkText: () => {} },
  };
}

function mkLibrary(paths: string[]) {
  const lib = new Library(mkApp(paths) as any);
  lib.build("书库");
  return lib;
}

function mkSettings(over: any = {}) {
  return { ...DEFAULT_SETTINGS, dataRoot: "书库", dataRoots: ["书库"], ...over };
}

// ============================================================ 1. 阅读器
async function testReader() {
  const library = mkLibrary(PATHS);
  const book = library.books[0];
  const settings = mkSettings();
  const app = mkApp(PATHS);
  let reads = 0;
  (library as any).read = async () => {
    reads++;
    return "# 第一章\n\n神是爱。神就是爱。\n\n## 小节\n\n正文一段。";
  };
  const plugin: any = {
    settings,
    library,
    rememberRecent: () => {},
    saveSettings: async () => {},
    bumpFont: () => {},
    bumpLineHeight: () => {},
    bumpParagraphGap: () => {},
    toggleIndent: () => {},
  };

  // ---- 关键回归：视图还没 onOpen 就调用 open()（Obsidian 延迟加载视图时的真实顺序）
  const view: any = new ReaderView({ app } as any, plugin);
  (document.body as any).appendChild(view.contentEl);
  await view.openBook(book);

  check("未 onOpen 时 open() 也能渲染", !!view.contentEl.querySelector(".lsr-main"));
  check("正文容器已出现", !!view.contentEl.querySelector(".lsr-article"));
  check(
    "正文内容非空",
    (view.contentEl.textContent || "").includes("神是爱"),
    (view.contentEl.textContent || "").slice(0, 20)
  );
  check("读取只发生一次", reads === 1, `reads=${reads}`);

  // ---- 之后 onOpen 不能再叠加一层
  await view.onOpen();
  check("onOpen 不重复渲染", view.contentEl.querySelectorAll(".lsr-main").length === 1);
  check("onOpen 后正文仍在", !!view.contentEl.querySelector(".lsr-article"));

  // ---- 空白视图应显示引导文案
  const blank: any = new ReaderView({ app } as any, plugin);
  (document.body as any).appendChild(blank.contentEl);
  await blank.onOpen();
  check("空视图有引导文案", !!blank.contentEl.querySelector(".lsr-empty"));

  // ---- 恢复状态（重启后标签页还原）
  const restored: any = new ReaderView({ app } as any, plugin);
  (document.body as any).appendChild(restored.contentEl);
  await restored.setState({ path: book.path }, {});
  check("setState 能还原某篇", !!restored.contentEl.querySelector(".lsr-article"));

  // ---- 关键回归 1：绝不能覆盖 Obsidian 的 View.open(parentEl)
  // 覆盖了它，leaf.setViewState() 里那一步「挂载 + load + onOpen」就整条断掉，
  // 表现就是标签页标题有、内容永远空白，且 onLoad/onOpen 一次都不触发。
  check("未覆盖 View.open", !Object.prototype.hasOwnProperty.call(ReaderView.prototype, "open"));
  check("实现了小写 onload", Object.prototype.hasOwnProperty.call(ReaderView.prototype, "onload"));

  // ---- 关键回归 2：按 Obsidian 真实时序挂载 leaf.open(view) → view.open(leaf.containerEl)
  const leafEl: any = document.createElement("div");
  (document.body as any).appendChild(leafEl);
  const mounted: any = new ReaderView({ app, containerEl: leafEl } as any, plugin);
  await mounted.open(leafEl);
  check("挂载后容器进入文档", mounted.contentEl.isConnected === true);
  check("挂载后骨架已渲染", !!mounted.contentEl.querySelector(".lsr-main"));
  check("挂载后工具条可见", !!mounted.contentEl.querySelector(".lsr-top"));

  await mounted.setState({ path: book.path }, {});
  check("挂载后能打开某篇", !!mounted.contentEl.querySelector(".lsr-article"));
  check("挂载后正文非空", (mounted.contentEl.textContent || "").includes("神是爱"));

  // ---- 目录必须在左边（DOM 顺序：toc 在 reader 之前）
  const mainEl = mounted.contentEl.querySelector(".lsr-main");
  // 本文检索：空格分隔多关键词，两个词都要标出来
  (mounted as any).doSearch("神 爱", "");
  const marks = Array.from(mounted.contentEl.querySelectorAll("mark.lsr-mark")) as any[];
  check(
    "本文检索支持空格分词（两个词都高亮）",
    marks.some((m) => m.textContent === "神") && marks.some((m) => m.textContent === "爱"),
    marks.map((m) => m.textContent).join(",")
  );

  check("目录是主区第一个子元素", mainEl.children[0].classList.contains("lsr-toc"));
  check("正文排在目录之后", mainEl.children[1].classList.contains("lsr-reader"));
}

// ============================================================ 1b. 索引缓存（启动不丢数据）
function testIndexCache() {
  const record = {
    version: 3,
    root: "书库",
    books: mkFiles(PATHS).map((f) => ({
      path: f.path,
      rel: f.path.slice("书库/".length),
      cat: f.path.split("/")[1] ?? "",
      group: "",
      title: f.path.split("/").pop()!.replace(/\.md$/, ""),
      size: f.size,
      mtime: f.mtime,
    })),
  };

  // 启动瞬间 vault 还没扫完：getFiles() 是空的
  const cold = new Library(mkApp([]) as any);
  check("vault 为空时仍认可缓存（不再每次启动都 0 篇）", cold.canUseCache(record as any, "书库") === true);

  // 根目录/版本不一致时必须作废
  check("根目录不同则不用缓存", cold.canUseCache(record as any, "别的目录") === false);
  check("版本不同则不用缓存", cold.canUseCache({ ...record, version: 2 } as any, "书库") === false);
  check("空缓存不顶用", cold.canUseCache({ ...record, books: [] } as any, "书库") === false);

  // 装载缓存后书目立即可用
  cold.loadFrom(record as any, "书库");
  check("缓存装载后书目非空", cold.books.length === PATHS.length, `${cold.books.length} 篇`);

  // vault 扫完后 build() 才覆盖缓存
  cold.build("书库");
  check("vault 扫完后以真实文件为准", cold.books.length === 0, `${cold.books.length} 篇`);
}

// ============================================================ 1b2. 多个书库根目录
async function testMultiRoot() {
  const paths = [
    "书库/01 圣经/创世记.md",
    "书库/07 书报/小册子.md",
    "另一个库/02 文集/文章一.md",
    "另一个库/02 文集/文章二.md",
    "无关目录/随便.md",
  ];
  const lib = new Library(mkApp(paths) as any);
  const books = lib.build(["书库", "另一个库"]);

  check("多个根目录的书都进索引", books.length === 4, `${books.length} 篇`);
  check("第二个根目录的书也进索引", books.some((b) => b.path === "另一个库/02 文集/文章一.md"));
  check("无关目录不进索引", !books.some((b) => b.path.startsWith("无关目录/")));
  check("rel 相对各自根目录计算", books.find((b) => b.path === "另一个库/02 文集/文章一.md")?.rel === "02 文集/文章一.md");
  check("分类取自各自根下的第一层", books.some((b) => b.cat === "02 文集") && books.some((b) => b.cat === "01 圣经"));

  // 嵌套根：更具体的根优先生效，且同一文件不重复收录
  const nested = new Library(mkApp(["书库/子目录/a.md", "书库/子目录/b.md"]) as any);
  const nestedBooks = nested.build(["书库", "书库/子目录"]);
  check("嵌套根不重复收录", nestedBooks.length === 2, `${nestedBooks.length} 篇`);
  check("嵌套根按最具体的根算 rel", nestedBooks.every((b) => b.rel === "a.md" || b.rel === "b.md"));

  // 缓存：根目录列表变化必须作废
  const rec = lib.toRecord();
  check("多根索引记录保存 roots 数组", Array.isArray(rec.roots) && rec.roots.length === 2);
  check("同一套根目录命中缓存", lib.canUseCache(rec, ["书库", "另一个库"]));
  check("少一个根目录则缓存作废", !lib.canUseCache(rec, ["书库"]));
  check("多一个根目录也作废", !lib.canUseCache(rec, ["书库", "另一个库", "第三个库"]));
  check("顺序不同视为同一套根目录", lib.canUseCache(rec, ["另一个库", "书库"]));

  // 老缓存只有 root 字段，仍能迁移使用
  const oldRec = { ...rec, roots: undefined, root: "书库" };
  check("老缓存单根字段可迁移", lib.canUseCache(oldRec as any, ["书库"]));

  // 规范化：反斜杠 / 首尾斜杠 / 重复项都统一
  const norm = new Library(mkApp(["书库/a.md"]) as any);
  check("根目录规范化后去重", norm.build(["/书库/", "书库", "书库/"]).length === 1);

  // 设置页能增删根目录，改完走 setDataRoots 重建
  const host: any = { plugin: null, tab: null };
  {
    const { plugin } = mkIgnorePlugin(paths);
    host.plugin = plugin;
    const tab: any = new LibrarySettingTab({ workspace: { getLeavesOfType: () => [] } } as any, plugin);
    tab.display();
    host.tab = tab;
    const rootInputs = Array.from(tab.containerEl.querySelectorAll(".ls-roots-input")) as any[];
    check("设置页书库卡片列出根目录", rootInputs.some((el) => el.value === "书库"));
    const addInput = tab.containerEl.querySelector(".ls-roots .ls-ignore-add input") as any;
    const addBtn = tab.containerEl.querySelector(".ls-roots .ls-ignore-add button") as any;
    addInput.value = "第三个库/";
    addBtn.click();
    await waitUntil(() => plugin.settings.dataRoots.length === 2);
    check("设置页可添加根目录并规范化", JSON.stringify(plugin.settings.dataRoots) === '["书库","第三个库"]', JSON.stringify(plugin.settings.dataRoots));
    const delBtn = tab.containerEl.querySelectorAll(".ls-roots-x")[0] as any;
    delBtn.click();
    await waitUntil(() => plugin.settings.dataRoots.length === 1);
    check("设置页可移除根目录", JSON.stringify(plugin.settings.dataRoots) === '["第三个库"]', JSON.stringify(plugin.settings.dataRoots));
  }
}

// ============================================================ 1b-2. 书库命名与调序
async function testRootNamesAndOrder() {
  const paths = ["书库/01 圣经/创世记.md", "另一个库/03 文学/小说.md"];
  const { plugin } = mkIgnorePlugin(paths, {
    dataRoots: ["书库", "另一个库"],
    dataRootNames: ["主库", "副库"],
  });
  const tab: any = new LibrarySettingTab({ workspace: { getLeavesOfType: () => [] } } as any, plugin);
  tab.display();
  const names = () =>
    (Array.from(tab.containerEl.querySelectorAll(".ls-roots-row .ls-roots-name")) as any[]).map(
      (i) => i.value
    );
  check("设置页为每个根目录提供命名框", names().join("|") === "主库|副库", names().join("|"));
  // 书库卡片：序号 + 带标签的两行字段 + 每库篇数 + 独立添加区
  const indexes = Array.from(tab.containerEl.querySelectorAll(".ls-roots-row .ls-roots-index")).map(
    (e: any) => e.textContent
  );
  check("书库卡片按行显示序号", indexes.join("|") === "01|02", indexes.join("|"));
  const labels = Array.from(tab.containerEl.querySelectorAll(".ls-roots-row .ls-roots-label")).map(
    (e: any) => e.textContent
  );
  check(
    "字段有书库名/库内路径标签",
    labels.join("|") === "书库名|库内路径|书库名|库内路径",
    labels.join("|")
  );
  check(
    "每行显示侧栏名称与篇数",
    (tab.containerEl.querySelector(".ls-roots-meta")?.textContent || "").includes("主库") &&
      (tab.containerEl.querySelector(".ls-roots-meta")?.textContent || "").includes("篇")
  );
  check("重建索引收进卡片头", !!tab.containerEl.querySelector(".ls-roots-head .ls-card-btn"));
  check(
    "添加书库是独立区块",
    (tab.containerEl.querySelector(".ls-roots-add-title")?.textContent || "").includes("添加书库")
  );

  const nameInput = tab.containerEl.querySelector(".ls-roots-row .ls-roots-name") as any;
  nameInput.value = "新主库";
  nameInput.dispatchEvent(new window.Event("change"));
  await waitUntil(() => plugin.settings.dataRootNames[0] === "新主库");
  check("改名只影响本库", plugin.settings.dataRootNames.join("|") === "新主库|副库", plugin.settings.dataRootNames.join("|"));

  const up = tab.containerEl.querySelectorAll(".ls-roots-up")[1] as any;
  up.click();
  await waitUntil(() => plugin.settings.dataRoots[0] === "另一个库");
  check(
    "上移后根目录与名字一起换",
    JSON.stringify(plugin.settings.dataRoots) === '["另一个库","书库"]' &&
      plugin.settings.dataRootNames.join("|") === "副库|新主库",
    JSON.stringify(plugin.settings.dataRoots) + " / " + plugin.settings.dataRootNames.join("|")
  );

  // 真实插件方法：规范化去重后名字不能串位
  const real: any = Object.create(LivingStonePlugin.prototype);
  real.app = plugin.app;
  real.settings = mkSettings({ dataRoots: ["书库", "另一个库"], dataRootNames: ["主库", "副库"] });
  real.library = new Library(plugin.app);
  real.refreshViews = () => {};
  real.saveNow = async () => {};
  await real.setDataRoots(["/书库/", "另一个库", "书库"], ["改名后", "副库二", "被去重"]);
  check(
    "真实 setDataRoots 去重后名字不错位",
    JSON.stringify(real.settings.dataRoots) === '["书库","另一个库"]' &&
      JSON.stringify(real.settings.dataRootNames) === '["改名后","副库二"]',
    JSON.stringify(real.settings.dataRoots) + " / " + JSON.stringify(real.settings.dataRootNames)
  );
}

// ============================================================ 1b-3. 侧栏按书库名分组
async function testRootGroups() {
  const paths = [
    "书库/01 圣经/创世记.md",
    "书库/02 书报/小册子.md",
    "另一个库/03 文学/小说.md",
  ];
  const lib = new Library(mkApp(paths) as any);
  lib.build(["书库", "另一个库"]);
  const b2 = lib.books.find((b) => b.path.startsWith("另一个库"));
  const b1 = lib.books.find((b) => b.path.startsWith("书库"));
  check("rootIndexOf 按根目录归属", !!b1 && !!b2 && lib.rootIndexOf(b1) === 0 && lib.rootIndexOf(b2) === 1);
  check("rootDisplayName 优先用命名", rootDisplayName("书库", "我的主库") === "我的主库");
  check("rootDisplayName 未命名取目录末段", rootDisplayName("02 资源/03 书库") === "03 书库");

  const t0 = lib.buildTreeOf(lib.books.filter((b) => lib.rootIndexOf(b) === 0));
  const t1 = lib.buildTreeOf(lib.books.filter((b) => lib.rootIndexOf(b) === 1));
  check("分组后各自只含本库书目", t0.count === 2 && t1.count === 1, `${t0.count}/${t1.count}`);
  check(
    "分组内分类互不相混",
    t0.children.map((c) => c.name).join("|") === "01 圣经|02 书报" && t1.children[0]?.name === "03 文学",
    t0.children.map((c) => c.name).join("|") + " / " + t1.children[0]?.name
  );

  const { plugin } = mkIgnorePlugin(paths, {
    dataRoots: ["书库", "另一个库"],
    dataRootNames: ["主库", "副库"],
    treeInitialized: false,
    expanded: [],
  });
  const view: any = new LibrarySidebarView({ app: plugin.app } as any, plugin);
  document.body.appendChild(view.contentEl);
  await view.onOpen();
  const libs = Array.from(view.contentEl.querySelectorAll(".lsb-lib")) as any[];
  check(
    "侧栏先显示书库名且按设置顺序",
    libs.length === 2 && libs.map((l) => l.querySelector(".lsb-dir-name")?.textContent).join("|") === "主库|副库",
    libs.map((l) => l.querySelector(".lsb-dir-name")?.textContent).join("|")
  );
  check(
    "书库名行显示本库篇数",
    libs[0]?.querySelector(".lsb-count")?.textContent === "2" &&
      libs[1]?.querySelector(".lsb-count")?.textContent === "1"
  );
  const kidNames = (i: number) =>
    Array.from(libs[i].nextElementSibling.querySelectorAll(".lsb-dir-name"))
      .map((n: any) => n.textContent)
      .join("|");
  check("书库名下面是各自的分类", kidNames(0) === "01 圣经|02 书报" && kidNames(1) === "03 文学", `${kidNames(0)} / ${kidNames(1)}`);
  libs[1].click();
  check(
    "书库名可单独折叠",
    libs[1].nextElementSibling.classList.contains("lsb-hidden") &&
      !libs[0].nextElementSibling.classList.contains("lsb-hidden")
  );

  const { plugin: p2 } = mkIgnorePlugin(paths, {
    dataRoots: ["书库", "另一个库"],
    dataRootNames: [],
    treeInitialized: false,
  });
  const v2: any = new LibrarySidebarView({ app: p2.app } as any, p2);
  document.body.appendChild(v2.contentEl);
  await v2.onOpen();
  const labels = Array.from(v2.contentEl.querySelectorAll(".lsb-lib .lsb-dir-name")).map((e: any) => e.textContent);
  check("未命名时按目录末段兜底", labels.join("|") === "书库|另一个库", labels.join("|"));

  // 老用户升级：记住了分类展开态但还没有分组键，分组要默认展开，别把原分类挡住
  const { plugin: p3 } = mkIgnorePlugin(paths, {
    dataRoots: ["书库", "另一个库"],
    dataRootNames: ["主库", "副库"],
    treeInitialized: true,
    expanded: ["01 圣经"],
    rootGroupsInitialized: false,
  });
  const v3: any = new LibrarySidebarView({ app: p3.app } as any, p3);
  document.body.appendChild(v3.contentEl);
  await v3.onOpen();
  const g3 = Array.from(v3.contentEl.querySelectorAll(".lsb-lib")) as any[];
  check("老用户升级后书库名默认展开", g3.length === 2 && g3.every((g) => !g.nextElementSibling.classList.contains("lsb-hidden")));
  check("升级标记已写入", p3.settings.rootGroupsInitialized === true);
  p3.settings.expanded = [];
  const v4: any = new LibrarySidebarView({ app: p3.app } as any, p3);
  document.body.appendChild(v4.contentEl);
  await v4.onOpen();
  const g4 = Array.from(v4.contentEl.querySelectorAll(".lsb-lib")) as any[];
  check("用户全部折叠后重载保持折叠", g4.length === 2 && g4.every((g) => g.nextElementSibling.classList.contains("lsb-hidden")));
}

// ============================================================ 1b-4. 书库路径输入自动补全
async function testPathAutocomplete() {
  const paths = [
    "书库/01 圣经/创世记.md",
    "书库/02 书报/日报.md",
    "另一个库/03 文学/小说.md",
  ];
  const { plugin } = mkIgnorePlugin(paths, { dataRoots: [] });
  const tab: any = new LibrarySettingTab({ workspace: { getLeavesOfType: () => [] } } as any, plugin);
  tab.display();
  const field = tab.containerEl.querySelector(".ls-roots-add-field") as any;
  const input = field.querySelector("input") as any;
  input.dispatchEvent(new window.Event("focus"));
  const box = field.querySelector(".ls-path-ac") as any;
  check("聚焦路径框弹出目录补全", !!box && !box.classList.contains("lsr-hidden"));
  const texts = () => Array.from(box.querySelectorAll(".ls-path-ac-path")).map((e: any) => e.textContent);
  check(
    "补全列出 vault 里的目录",
    texts().includes("书库/01 圣经") && texts().includes("另一个库/03 文学"),
    texts().join("|")
  );

  input.value = "另一个";
  input.dispatchEvent(new window.Event("input"));
  check("输入关键字过滤补全项", texts().length === 2 && texts().includes("另一个库/03 文学"), texts().join("|"));
  const hit = (Array.from(box.querySelectorAll(".ls-path-ac-item")) as any[]).find((r: any) =>
    r.textContent.includes("另一个库/03 文学")
  );
  hit.dispatchEvent(new window.Event("mousedown", { bubbles: true, cancelable: true }));
  await waitUntil(() => plugin.settings.dataRoots.length === 1);
  check(
    "点补全项写入书库路径",
    plugin.settings.dataRoots[0] === "另一个库/03 文学",
    JSON.stringify(plugin.settings.dataRoots)
  );

  // 键盘上下选 + 回车也能填入
  const tab2: any = new LibrarySettingTab({ workspace: { getLeavesOfType: () => [] } } as any, plugin);
  tab2.display();
  const field2 = tab2.containerEl.querySelector(".ls-roots-add-field") as any;
  const input2 = field2.querySelector("input") as any;
  input2.dispatchEvent(new window.Event("focus"));
  const key = (k: string) => {
    const e = new window.Event("keydown", { bubbles: true, cancelable: true }) as any;
    e.key = k;
    input2.dispatchEvent(e);
  };
  key("ArrowDown");
  key("Enter");
  await waitUntil(() => plugin.settings.dataRoots.length === 2);
  check("键盘选择补全项生效", plugin.settings.dataRoots[1].length > 0, JSON.stringify(plugin.settings.dataRoots));
}

// ============================================================ 1b-3. 多书打开：单击切换、长按另开
async function testMultiBookOpening() {
  const paths = ["书库/01 圣经/创世记.md", "书库/01 圣经/出埃及记.md"];
  const { plugin } = mkIgnorePlugin(paths, { dataRoots: ["书库"] });
  const view: any = new LibrarySidebarView({ app: plugin.app } as any, plugin);
  document.body.appendChild(view.contentEl);
  await view.onOpen();
  const rows = Array.from(view.contentEl.querySelectorAll(".lsb-book")) as any[];
  check("书库里列出两本书", rows.length === 2, String(rows.length));
  check("书行提示单击/长按两种打开方式", (rows[0].getAttribute("title") || "").includes("长按"));
  const byTitle = (name: string) =>
    rows.find((r: any) => r.querySelector(".lsb-book-title")?.textContent === name);
  const genesis = byTitle("创世记");
  const exodus = byTitle("出埃及记");

  const pointer = (row: any, type: string, x = 12, y = 12) => {
    const ev = new window.Event(type, { bubbles: true, cancelable: true }) as any;
    ev.clientX = x;
    ev.clientY = y;
    row.dispatchEvent(ev);
  };

  // 单击：在当前阅读器里切换
  genesis.click();
  check("单击切换当前书籍", plugin.opened?.path === "书库/01 圣经/创世记.md" && !plugin.newTabOpened);
  plugin.opened = null;

  // 长按：另开标签页，松开后的 click 不再重复切换
  pointer(exodus, "pointerdown");
  await new Promise((r) => window.setTimeout(r, 480));
  pointer(exodus, "pointerup");
  exodus.click();
  check("长按在新标签页打开", plugin.newTabOpened?.path === "书库/01 圣经/出埃及记.md", plugin.newTabOpened?.path);
  check("长按后不会再触发单击切换", plugin.opened === null);

  // 手指滑动视为滚动，取消长按
  plugin.newTabOpened = null;
  plugin.opened = null;
  pointer(genesis, "pointerdown");
  pointer(genesis, "pointermove", 80, 80);
  await new Promise((r) => window.setTimeout(r, 480));
  pointer(genesis, "pointerup");
  genesis.click();
  check("滑动取消长按，仍是单击切换", plugin.newTabOpened === null && plugin.opened?.path === "书库/01 圣经/创世记.md");

  // 右键给桌面提供同样的入口
  plugin.newTabOpened = null;
  exodus.dispatchEvent(new window.Event("contextmenu", { bubbles: true, cancelable: true }));
  check("右键同样另开标签页", plugin.newTabOpened?.path === "书库/01 圣经/出埃及记.md");

  // 真实插件：多标签时单击切到正在看的那个，而不是永远第一个
  const real: any = Object.create(LivingStonePlugin.prototype);
  real.app = { workspace: { getLeavesOfType: () => [], on: () => ({}) } };
  const mkLeaf = (path: string) => ({
    view: {
      getViewType: () => "living-stone-reader",
      isLivingStoneReader: true,
      openBook: async () => {},
      getState: () => ({ path }),
    },
  });
  const a = mkLeaf("a");
  const b = mkLeaf("b");
  real.app.workspace.activeLeaf = b;
  check("优先切到当前激活的阅读器标签", real.preferredReaderLeaf([a, b]) === b);
  real.app.workspace.activeLeaf = null;
  real.lastReaderLeaf = a;
  check("没有激活标签时用最近阅读的那个", real.preferredReaderLeaf([a, b]) === a);
  real.lastReaderLeaf = null;
  check("兜底才是第一个标签", real.preferredReaderLeaf([a, b]) === a);
  real.app.workspace.activeLeaf = b;
  real.app.workspace.getLeavesOfType = () => [a, b];
  check("activeReaderPath 报出当前书名", real.activeReaderPath() === "b");
}

// ============================================================ 1c. 检索范围多选
function testScopes() {
  const library = mkLibrary(PATHS);
  const settings = mkSettings();
  const plugin: any = {
    settings,
    library,
    saveSettings: async () => {},
    openInNewTab: () => {},
  };
  (library as any).read = async () => "";

  check("范围为空 = 全库", library.booksInScopes([]).length === PATHS.length);
  check("单个范围", library.booksInScopes(["07 书报"]).length === 3);
  check(
    "两个范围取并集",
    library.booksInScopes(["07 书报", "01 圣经"]).length === PATHS.length,
    `${library.booksInScopes(["07 书报", "01 圣经"]).length}`
  );
  check(
    "父子范围重叠不重复计数",
    library.booksInScopes(["07 书报", "07 书报/1000福音类"]).length ===
      library.booksInScopes(["07 书报"]).length
  );

  // 检索面板已并入书库侧栏：这里直接把它挂到临时容器上测
  const view: any = new SearchPane(plugin);
  const host = document.createElement("div");
  document.body.appendChild(host);
  view.mount(host);

  const toggle = host.querySelector(".lss-scope-toggle");
  check("范围是一个按钮（不是单选下拉）", !!toggle && !host.querySelector("select"));
  check("默认显示「全部」chip", (host.textContent || "").includes("全部"));
  const panel0 = host.querySelector(".lss-scope-panel");
  check("面板默认收起", !!panel0 && panel0.classList.contains("lsr-hidden"));

  toggle.click();
  const panel = host.querySelector(".lss-scope-panel");
  check("点开在侧栏内就地展开（不再用浮层）", !panel.classList.contains("lsr-hidden"));
  check("不再有挂在 body 上的浮层", !document.querySelector(".lss-scope-pop"));
  const rows = Array.from(panel.querySelectorAll(".lss-scope-row")) as any[];
  check("面板里有「全库」+ 各目录", rows.length === 1 + library.scopeNodes().length, `${rows.length}`);

  const gospelRow = rows.find(
    (r: any) => r.textContent.includes("1000福音类") && !r.textContent.includes("全库")
  );
  gospelRow.click();
  check("勾选后记录范围", view.scopes.length === 1, JSON.stringify(view.scopes));
  check("勾选后该行即时变为选中态", gospelRow.classList.contains("is-checked"));

  const rows2 = Array.from(panel.querySelectorAll(".lss-scope-row")) as any[];
  rows2.find((r: any) => r.textContent.includes("01 圣经")).click();
  check("可多选（并集）", view.scopes.length === 2, JSON.stringify(view.scopes));
  check(
    "并集篇数正确",
    (host.textContent || "").includes(`共 ${library.booksInScopes(view.scopes).length} 篇`)
  );
  check("已写入设置", JSON.stringify(plugin.settings.searchScopes) === JSON.stringify(view.scopes));
  check("chips 显示已选的两个范围", host.querySelectorAll(".lss-chip.is-on").length === 2);

  // 单个 chip 上的 × 可以只去掉一个范围
  (host.querySelector(".lss-chip-x") as any).click();
  check("点 × 单独移除一个范围", view.scopes.length === 1, JSON.stringify(view.scopes));

  // 面板里的筛选框
  const filter = panel.querySelector(".lss-scope-filter") as any;
  filter.value = "福音";
  filter.dispatchEvent(new window.Event("input"));
  const hidden = Array.from(panel.querySelectorAll(".lss-scope-row")).filter((r: any) =>
    r.classList.contains("lsr-hidden")
  );
  check(
    "筛选把不相关的目录藏起来",
    hidden.length > 0 && hidden.every((r: any) => !r.textContent.includes("福音")),
    hidden.map((r: any) => r.textContent.trim()).join("|")
  );
  filter.value = "";
  filter.dispatchEvent(new window.Event("input"));
  check(
    "清空筛选后全部恢复",
    Array.from(panel.querySelectorAll(".lss-scope-row")).every(
      (r: any) => !r.classList.contains("lsr-hidden")
    )
  );

  // 全库按钮清空
  (panel.querySelector(".lss-scope-reset") as any).click();
  check("「全库」清空范围", view.scopes.length === 0);
}


// ============================================================ 1c-2. 左侧栏的两个子分页
async function testSidebarSearch() {
  const ui = mkIgnorePlugin(PATHS);
  ui.plugin.openInNewTab = () => {};
  (ui.plugin.library as any).read = async () => "罗马书 神是爱，爱里没有惧怕。";

  const view: any = new LibrarySidebarView({ app: ui.app } as any, ui.plugin);
  ui.attach(view);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();

  const q = (sel: string) => view.contentEl.querySelector(sel) as any;
  const tabClick = (i: number) => (view.contentEl.querySelectorAll(".lsb-tab")[i] as any).click();
  const tabs = Array.from(view.contentEl.querySelectorAll(".lsb-tab")) as any[];

  check("侧栏有两个子分页：书库 / 搜索", tabs.length === 2, String(tabs.length));
  check(
    "子分页文案与顺序",
    tabs.map((t: any) => t.textContent).join("|") === "书库|搜索",
    tabs.map((t: any) => t.textContent).join("|")
  );
  check("默认停在书库页", tabs[0].classList.contains("is-active") && !tabs[1].classList.contains("is-active"));
  check("默认是书库页（有目录树）", !!q(".lsb-body .lsb-tree"));
  check("默认不挂检索面板", !q(".lss"));
  check("整页只有一个输入框", view.contentEl.querySelectorAll(".lsb-filter-input").length === 1);

  const input = q(".lsb-search .lsb-filter-input");
  // 书库页打字只筛书名，不触发全文检索
  input.value = "罗马";
  input.dispatchEvent(new window.Event("input"));
  check("书库页输入只筛选书名", (q(".lsb-tree")?.textContent || "").includes("罗马书"));
  check("书库页不出现检索面板", !q(".lss"));

  // 点「搜索」分页 → 全文检索面板
  tabClick(1);
  check("切到搜索页后挂上检索面板", !!q(".lsb-body .lss.lss-inline"));
  check("搜索页目录树收起", !q(".lsb-tree"));
  check("搜索页没有「全文 / 书名」分段按钮", !q(".lss-seg"));
  check("搜索页输入框占位是检索正文", input.placeholder.includes("检索正文"), input.placeholder);
  check("搜索页不复用书库的筛选词", input.value === "", JSON.stringify(input.value));

  // 搜索页：输入 + 回车即全文检索
  input.value = "神";
  input.dispatchEvent(new window.Event("input"));
  check("打字后不会立刻出结果（等防抖/回车）", view.contentEl.querySelectorAll(".lss-hit").length === 0);
  input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter" }));
  await waitUntil(() => view.contentEl.querySelectorAll(".lss-hit").length > 0);
  check(
    "回车后出结果（默认全文检索）",
    view.contentEl.querySelectorAll(".lss-hit").length > 0,
    `${view.contentEl.querySelectorAll(".lss-hit").length} 条`
  );
  check(
    "检索面板铺满侧栏（不是独立视图）",
    !!q(".lsb-body > .lss") && !q(".lss-head")
  );
  check("搜索页头部副标题是「全文检索」", (q(".lsb-sub")?.textContent || "") === "全文检索", q(".lsb-sub")?.textContent);
  check(
    "搜索页隐藏「全部折叠」（对检索结果无意义）",
    q(".lsb-head .lsb-icon-btn")?.classList.contains("lsr-hidden")
  );

  // 回书库：筛选词与目录树都原样还在
  tabClick(0);
  check("回到书库后检索面板移除", !q(".lss"));
  check("回到书库后目录树回来", !!q(".lsb-tree"));
  check("书库筛选词没被搜索词覆盖", input.value === "罗马", input.value);
  check(
    "回书库后「全部折叠」重新出现",
    !q(".lsb-head .lsb-icon-btn")?.classList.contains("lsr-hidden")
  );

  // 再回搜索：关键词与结果都保留，不重跑
  tabClick(1);
  check("搜索关键词保留", input.value === "神", input.value);
  check("搜索结果保留（切页不重搜）", view.contentEl.querySelectorAll(".lss-hit").length > 0);

  // Esc 直接回书库
  input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
  check("搜索页按 Esc 回书库", tabs[0].classList.contains("is-active") && !!q(".lsb-tree"));
}

// ============================================================ 1d. 启动扫描：半截结果不能覆盖缓存
function testIndexGuard() {
  let files: any[] = mkFiles(PATHS);
  const app: any = {
    vault: { getFiles: () => files, on: () => ({}) },
    metadataCache: { getFirstLinkpathDest: () => null, on: () => ({}) },
    workspace: { getLeavesOfType: () => [], openLinkText: () => {}, on: () => ({}) },
  };
  const plugin: any = new LivingStonePlugin(app, { version: "1.0.0", id: "living-stone" } as any);
  plugin.app = app;
  plugin.settings = mkSettings();
  plugin.library = new Library(app as any);
  plugin.library.build("书库");
  plugin.saveData = async () => {};
  let refreshed = 0;
  plugin.refreshViews = () => {
    refreshed++;
  };

  const cached = plugin.library.books.length;
  check("先有缓存书目", cached === PATHS.length, `${cached} 篇`);

  // vault 才扫到别处的 2 个文件，书库目录下一篇都还没出现
  files = [
    { path: "灵粮/其他/a.md", extension: "md", stat: { size: 1, mtime: 1 } },
    { path: "灵粮/其他/b.md", extension: "md", stat: { size: 1, mtime: 1 } },
  ];
  plugin.ensureIndex("test-partial");
  check("半截扫描不会把已有书目清空", plugin.library.books.length === cached, `${plugin.library.books.length} 篇`);
  check("半截扫描时标记「仍在扫描」", plugin.indexBusy === true);
  check("半截扫描不刷新界面（不会闪成空白）", refreshed === 0, `${refreshed} 次`);
  window.clearTimeout(plugin.indexTimer);

  // vault 扫完：文件齐了
  files = mkFiles(PATHS);
  plugin.ensureIndex("test-full");
  check("扫完后书目完整", plugin.library.books.length === cached);
  check("扫完后清掉扫描标记", plugin.indexBusy === false);

  // 书库真被删空：文件总数连续多次不变，最终应采信 0 篇
  files = [{ path: "灵粮/其他/a.md", extension: "md", stat: { size: 1, mtime: 1 } }];
  plugin.ensureIndex("empty-1");
  check("第一次扫到 0 篇仍当作还没扫完", plugin.library.books.length === cached);
  window.clearTimeout(plugin.indexTimer);
  plugin.ensureIndex("empty-2");
  check("第二次仍未采信", plugin.library.books.length === cached);
  window.clearTimeout(plugin.indexTimer);
  plugin.ensureIndex("empty-3");
  check("文件数稳定后接受真实的 0 篇", plugin.library.books.length === 0, `${plugin.library.books.length}`);
  check("真空库不再显示扫描中", plugin.indexBusy === false);
}


// ============================================================ 1e. 忽略文件夹
/** 带忽略能力的插件替身：setIgnoreFolders 与真实实现同序（规范化 → 重建 → 刷新） */
function mkIgnorePlugin(paths: string[], over: any = {}, folders: string[] = []) {
  const files = mkFiles(paths);
  const loaded = [...files, ...folders.map((path) => ({ path, children: [] }))];
  const app: any = {
    vault: { getFiles: () => files, getAllLoadedFiles: () => loaded, on: () => ({}) },
    metadataCache: { getFirstLinkpathDest: () => null, on: () => ({}) },
    workspace: { getLeavesOfType: () => [], openLinkText: () => {}, revealLeaf: () => {} },
  };
  let view: any = null;
  const plugin: any = {
    app,
    settings: mkSettings(over),
    indexBusy: false,
    saveSettings: async () => {},
    opened: null,
    newTabOpened: null,
    activateReader: (b: any) => {
      plugin.opened = b;
    },
    openInNewTab: (b: any) => {
      plugin.newTabOpened = b;
    },
    activeReaderPath: () => "",
    refreshViews: () => view?.refresh?.(),
  };
  plugin.library = new Library(app);
  plugin.library.setIgnore(plugin.settings.ignoreFolders);
  plugin.library.setIgnoreBooks(plugin.settings.ignoreBooks);
  plugin.library.build(plugin.settings.dataRoots);
  plugin.setIgnoreFolders = async (list: string[]) => {
    plugin.settings.ignoreFolders = normalizeIgnore(list);
    plugin.library.setIgnore(plugin.settings.ignoreFolders);
    plugin.library.setIgnoreBooks(plugin.settings.ignoreBooks);
    plugin.library.build(plugin.settings.dataRoots);
    plugin.refreshViews();
  };
  plugin.addIgnoreFolder = async (rel: string) =>
    plugin.setIgnoreFolders([...plugin.settings.ignoreFolders, rel]);
  plugin.removeIgnoreFolder = async (rel: string) =>
    plugin.setIgnoreFolders(plugin.settings.ignoreFolders.filter((r: string) => r !== rel));
  plugin.setIgnoreBooks = async (list: string[]) => {
    plugin.settings.ignoreBooks = normalizeIgnoreBooks(list);
    plugin.library.setIgnoreBooks(plugin.settings.ignoreBooks);
    plugin.library.setIgnore(plugin.settings.ignoreFolders);
    plugin.library.build(plugin.settings.dataRoots);
    plugin.refreshViews();
  };
  plugin.addIgnoreBook = async (path: string) =>
    plugin.setIgnoreBooks([...plugin.settings.ignoreBooks, path]);
  plugin.removeIgnoreBook = async (path: string) =>
    plugin.setIgnoreBooks(plugin.settings.ignoreBooks.filter((p: string) => p !== path));
  plugin.clearIgnores = async () => {
    plugin.settings.ignoreFolders = [];
    plugin.settings.ignoreBooks = [];
    plugin.library.setIgnore([]);
    plugin.library.setIgnoreBooks([]);
    plugin.library.build(plugin.settings.dataRoots);
    plugin.refreshViews();
  };
  plugin.rebuildIndex = async () => {
    plugin.library.setIgnore(plugin.settings.ignoreFolders);
    plugin.library.setIgnoreBooks(plugin.settings.ignoreBooks);
    plugin.library.build(plugin.settings.dataRoots);
  };
  plugin.setDataRoots = async (list: string[], names?: string[]) => {
    plugin.settings.dataRoots = normalizeRoots(list);
    if (names) plugin.settings.dataRootNames = names.slice();
    plugin.library.build(plugin.settings.dataRoots);
    plugin.refreshViews();
  };
  return { plugin, app, attach: (v: any) => (view = v) };
}

async function testIgnoreFolders() {
  check(
    "normalizeIgnore 去空格与首尾斜杠",
    JSON.stringify(normalizeIgnore([" 07 书报/ ", "07 书报", "", "  "])) === '["07 书报"]',
    JSON.stringify(normalizeIgnore([" 07 书报/ ", "07 书报", "", "  "]))
  );
  check(
    "normalizeIgnore 父目录覆盖子目录",
    JSON.stringify(normalizeIgnore(["07 书报/1000福音类", "07 书报"])) === '["07 书报"]'
  );
  check("normalizeIgnore 保留互不包含的目录", normalizeIgnore(["01 圣经", "07 书报"]).length === 2);

  // ---- 索引：忽略即从库里拿掉
  const { plugin } = mkIgnorePlugin(PATHS);
  check("初始全库 5 篇", plugin.library.books.length === 5, `${plugin.library.books.length}`);
  await plugin.setIgnoreFolders(["07 书报"]);
  check("忽略后书目减少 3 篇", plugin.library.books.length === 2, `${plugin.library.books.length}`);
  check(
    "被忽略目录下的书不在索引",
    !plugin.library.books.some((b: any) => b.rel.startsWith("07 书报/"))
  );
  check(
    "书库树不再有该分类",
    plugin.library.buildTree().children.every((c: any) => c.name !== "07 书报")
  );
  check(
    "检索范围候选也不含它",
    plugin.library.scopeNodes().every((n: any) => n.rel !== "07 书报")
  );
  check("范围检索取不到被忽略的书", plugin.library.booksInScopes(["07 书报"]).length === 0);
  check("顶栏统计跟着变", plugin.library.buildTree().count === 2, String(plugin.library.buildTree().count));

  // ---- 缓存指纹
  const plain = mkLibrary(PATHS);
  const recPlain = plain.toRecord();
  const ignoreLib = new Library(mkApp(PATHS) as any);
  ignoreLib.setIgnore(["07 书报"]);
  check("忽略清单不同 → 缓存作废", ignoreLib.canUseCache(recPlain, "书库") === false);
  ignoreLib.build("书库");
  check("同一套清单 → 缓存可用", ignoreLib.canUseCache(ignoreLib.toRecord(), "书库") === true);
  const stale = new Library(mkApp(PATHS) as any);
  stale.setIgnore(["07 书报"]);
  stale.loadFrom(recPlain, "书库");
  check("装载旧缓存时按新清单再筛一遍", stale.books.length === 2, `${stale.books.length}`);

  // ---- 只忽略子目录
  const sub = mkIgnorePlugin(PATHS);
  await sub.plugin.setIgnoreFolders(["07 书报/1000福音类"]);
  check("只忽略子目录时其它子分类仍在", sub.plugin.library.books.length === 3, `${sub.plugin.library.books.length}`);
  check(
    "父目录仍留在树里",
    sub.plugin.library.buildTree().children.some((c: any) => c.name === "07 书报")
  );

  // ---- 侧栏交互
  const ui = mkIgnorePlugin(PATHS);
  const view: any = new LibrarySidebarView({ app: ui.app } as any, ui.plugin);
  ui.attach(view);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();

  const findDir = (name: string) =>
    (Array.from(view.contentEl.querySelectorAll(".lsb-dir")) as any[]).find(
      (r: any) => (r.querySelector(".lsb-dir-name")?.textContent || "") === name
    );
  const catRow = findDir("07 书报");
  check("目录行带忽略按钮", !!catRow?.querySelector(".lsb-dir-ignore"));

  (catRow.querySelector(".lsb-dir-ignore") as any).click();
  await waitUntil(() => ui.plugin.settings.ignoreFolders.length === 1);
  check(
    "点忽略写入设置",
    JSON.stringify(ui.plugin.settings.ignoreFolders) === '["07 书报"]',
    JSON.stringify(ui.plugin.settings.ignoreFolders)
  );
  check("侧栏里该分类消失", !findDir("07 书报"));
  check("出现「已忽略」区块", (view.contentEl.textContent || "").includes("已忽略 1 个文件夹"));
  const ignoredKids = view.contentEl.querySelector(".lsb-ignored-kids") as any;
  check("已忽略区块默认折叠", !!ignoredKids && ignoredKids.classList.contains("lsb-hidden"));
  check("折叠时不渲染条目", !view.contentEl.querySelector(".lsb-ignored-restore"));
  check("书目同步减少", ui.plugin.library.books.length === 2, `${ui.plugin.library.books.length}`);

  // 点标题才展开，展开后能看到被拿掉的路径和「恢复」
  (view.contentEl.querySelector(".lsb-ignored-head") as any).click();
  check("点开已忽略区块后不再隐藏", !ignoredKids.classList.contains("lsb-hidden"));
  check("展开后能看到路径", (view.contentEl.textContent || "").includes("07 书报"));

  (view.contentEl.querySelector(".lsb-ignored-restore") as any).click();
  await waitUntil(() => ui.plugin.settings.ignoreFolders.length === 0);
  check("恢复后分类回到书库", !!findDir("07 书报"));
  check("恢复后书目补回 5 篇", ui.plugin.library.books.length === 5, `${ui.plugin.library.books.length}`);
  check("没有忽略项时不再显示区块", !(view.contentEl.textContent || "").includes("已忽略"));

  // ---- 设置页
  const tabPlugin = mkIgnorePlugin(PATHS).plugin;
  const tab: any = new LibrarySettingTab(
    { workspace: { getLeavesOfType: () => [] } } as any,
    tabPlugin
  );
  tab.display();
  check("设置页有忽略区块（空态）", (tab.containerEl.textContent || "").includes("还没有忽略任何文件夹"));

  const card = tab.containerEl.querySelector(".ls-ignore") as any;
  check("忽略设置收在一张卡片里", !!card && card.classList.contains("ls-card"));
  check("卡片内有统计行与恢复全部", !!card?.querySelector(".ls-ignore-head .ls-card-btn"));
  const addRow = (Array.from(card.querySelectorAll(".ls-ignore-add")) as any[]).find((r: any) =>
    r.textContent.includes("从现有目录")
  );
  check("设置页有「从现有目录」添加入口", !!addRow);
  const select = addRow.querySelector("select") as any;
  select.value = "07 书报";
  select.dispatchEvent(new window.Event("change"));
  const addBtn = (Array.from(addRow.querySelectorAll("button")) as any[]).find(
    (b: any) => b.textContent === "添加"
  );
  addBtn.click();
  // 设置页是「先改设置、再重绘」，所以要等重绘完成，而不是等设置位变了就断言 DOM
  await waitUntil(() => (tab.containerEl.textContent || "").includes("已忽略 1 个目录"));
  check(
    "设置页添加后写入设置",
    JSON.stringify(tabPlugin.settings.ignoreFolders) === '["07 书报"]',
    JSON.stringify(tabPlugin.settings.ignoreFolders)
  );
  check("设置页列出已忽略条目", (tab.containerEl.textContent || "").includes("已忽略 1 个目录"));
  check("设置页显示隐藏篇数", (tab.containerEl.textContent || "").includes("3 篇"), tab.containerEl.textContent);

  const x = tab.containerEl.querySelector(".ls-ignore .ls-ignore-x") as any;
  check("已忽略条目带恢复按钮", !!x);
  x.click();
  await waitUntil(() => tabPlugin.settings.ignoreFolders.length === 0);
  check("设置页可单个恢复", tabPlugin.settings.ignoreFolders.length === 0);
}


// ============================================================ 1e2. 忽略单本书
async function testIgnoreBooks() {
  const target = "书库/01 圣经/恢复本圣经/03利未记.md";

  check(
    "normalizeIgnoreBooks 去空格与首尾斜杠并去重",
    JSON.stringify(normalizeIgnoreBooks([` ${target} `, target, "", "  "])) === JSON.stringify([target]),
    JSON.stringify(normalizeIgnoreBooks([` ${target} `, target, "", "  "]))
  );

  // ---- 索引：单本书从库里拿掉，但目录和其它书不受影响
  const { plugin } = mkIgnorePlugin(PATHS);
  check("初始全库 5 篇", plugin.library.books.length === 5, `${plugin.library.books.length}`);
  await plugin.setIgnoreBooks([target]);
  check("忽略一本书后少 1 篇", plugin.library.books.length === 4, `${plugin.library.books.length}`);
  check("被忽略的书不在索引", !plugin.library.books.some((b: any) => b.path === target));
  check("byPath 里也拿掉了", !plugin.library.byPath.has(target));
  check("同目录其它书还在", plugin.library.books.some((b: any) => b.path.endsWith("45罗马书.md")));
  check(
    "目录本身还在树里",
    plugin.library.buildTree().children.some((c: any) => c.name === "01 圣经")
  );

  // ---- 缓存指纹
  const plain = mkLibrary(PATHS);
  const recPlain = plain.toRecord();
  const lib = new Library(mkApp(PATHS) as any);
  lib.setIgnoreBooks([target]);
  check("单书忽略清单不同 → 缓存作废", lib.canUseCache(recPlain, "书库") === false);
  lib.build("书库");
  check("同一套单书清单 → 缓存可用", lib.canUseCache(lib.toRecord(), "书库") === true);
  const stale = new Library(mkApp(PATHS) as any);
  stale.setIgnoreBooks([target]);
  stale.loadFrom(recPlain, "书库");
  check(
    "装载旧缓存时按单书清单再筛一遍",
    stale.books.length === 4 && !stale.books.some((b: any) => b.path === target),
    `${stale.books.length}`
  );

  // ---- 侧栏：书行的忽略按钮、已忽略区块、恢复
  const ui = mkIgnorePlugin(PATHS);
  const view: any = new LibrarySidebarView({ app: ui.app } as any, ui.plugin);
  ui.attach(view);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();

  // 默认只展开一级分类，先把目标书的父目录展开
  const subDir = (Array.from(view.contentEl.querySelectorAll(".lsb-dir")) as any[]).find(
    (r: any) => (r.querySelector(".lsb-dir-name")?.textContent || "") === "恢复本圣经"
  );
  check("找到目标书的父目录", !!subDir);
  (subDir as any).click();
  const rowOf = (title: string) =>
    (Array.from(view.contentEl.querySelectorAll(".lsb-book")) as any[]).find(
      (r: any) => (r.querySelector(".lsb-book-title")?.textContent || "") === title
    );
  const targetRow = rowOf("03利未记");
  check("书行带单本忽略按钮", !!targetRow?.querySelector(".lsb-book-ignore"));
  check(
    "书行忽略按钮与目录行同一套样式",
    targetRow?.querySelector(".lsb-book-ignore")?.classList.contains("lsb-dir-ignore") === true
  );
  check(
    "书行忽略按钮用原生 eye-off 图标",
    !!targetRow?.querySelector(".lsb-book-ignore svg")
  );
  (targetRow.querySelector(".lsb-book-ignore") as any).click();
  await waitUntil(() => ui.plugin.settings.ignoreBooks.length === 1);
  check("点单本忽略写入设置", ui.plugin.settings.ignoreBooks[0] === target, ui.plugin.settings.ignoreBooks[0]);
  check("点忽略不会打开书", ui.plugin.opened === null && ui.plugin.newTabOpened === null);
  check("侧栏里这本书消失", !rowOf("03利未记"));
  check(
    "父分类还在侧栏里",
    (Array.from(view.contentEl.querySelectorAll(".lsb-dir-name")) as any[]).some(
      (n: any) => (n.textContent || "") === "01 圣经"
    )
  );
  check("出现「已忽略 1 本书」", (view.contentEl.textContent || "").includes("已忽略 1 本书"));
  const kids = view.contentEl.querySelector(".lsb-ignored-kids") as any;
  check("已忽略区块默认折叠", !!kids && kids.classList.contains("lsb-hidden"));
  check("折叠时不渲染条目", !view.contentEl.querySelector(".lsb-ignored-restore"));
  (view.contentEl.querySelector(".lsb-ignored-head") as any).click();
  check("展开后能看到书名", (view.contentEl.textContent || "").includes("03利未记"));
  check("书条目带恢复按钮", !!view.contentEl.querySelector(".lsb-ignored-book .lsb-ignored-restore"));
  (view.contentEl.querySelector(".lsb-ignored-book .lsb-ignored-restore") as any).click();
  await waitUntil(() => ui.plugin.settings.ignoreBooks.length === 0);
  check("恢复后书回到侧栏", !!rowOf("03利未记"));
  check("恢复后书目补回 5 篇", ui.plugin.library.books.length === 5, `${ui.plugin.library.books.length}`);
  check("没有忽略项时不再显示区块", !(view.contentEl.textContent || "").includes("已忽略"));

  // ---- 设置页：从现有书选择、列出、恢复、一键清空
  const tabPlugin = mkIgnorePlugin(PATHS).plugin;
  const tab: any = new LibrarySettingTab(
    { workspace: { getLeavesOfType: () => [] } } as any,
    tabPlugin
  );
  tab.display();
  const text0 = tab.containerEl.textContent || "";
  check("设置页有「从现有书」入口", text0.includes("从现有书"));
  check("设置页有「手动输入书」入口", text0.includes("手动输入书"));
  const freshCard = () => tab.containerEl.querySelector(".ls-ignore") as any;
  const bookRow = (Array.from(freshCard().querySelectorAll(".ls-ignore-add")) as any[]).find((r: any) =>
    r.textContent.includes("从现有书")
  );
  check("从现有书入口带下拉框", !!bookRow?.querySelector("select"));
  const sel = bookRow.querySelector("select") as any;
  sel.value = target;
  const addBtn = (Array.from(bookRow.querySelectorAll("button")) as any[]).find(
    (b: any) => b.textContent === "添加"
  );
  addBtn.click();
  await waitUntil(() => (tab.containerEl.textContent || "").includes("1 本书"));
  check("设置页添加单本忽略写入设置", tabPlugin.settings.ignoreBooks[0] === target);
  check("设置页统计含书本数", (tab.containerEl.textContent || "").includes("1 本书"));
  await waitUntil(() =>
    (Array.from(freshCard().querySelectorAll(".ls-ignore-chip")) as any[]).some((c: any) =>
      (c.textContent || "").includes("03利未记")
    )
  );
  const bookChip = (Array.from(freshCard().querySelectorAll(".ls-ignore-chip")) as any[]).find((c: any) =>
    (c.textContent || "").includes("03利未记")
  );
  check("设置页列出被忽略的书", !!bookChip);
  (bookChip.querySelector(".ls-ignore-x") as any).click();
  await waitUntil(() => tabPlugin.settings.ignoreBooks.length === 0);
  check("设置页可恢复单本书", tabPlugin.settings.ignoreBooks.length === 0);

  await tabPlugin.addIgnoreFolder("07 书报");
  await tabPlugin.addIgnoreBook(target);
  tab.display();
  const both = tab.containerEl.textContent || "";
  check("目录和书可同时忽略", both.includes("已忽略 1 个目录") && both.includes("1 本书"), both.slice(0, 180));
  (freshCard().querySelector(".ls-ignore-head .ls-card-btn") as any).click();
  await waitUntil(
    () => tabPlugin.settings.ignoreFolders.length === 0 && tabPlugin.settings.ignoreBooks.length === 0
  );
  check(
    "恢复全部同时清掉目录和书",
    tabPlugin.settings.ignoreFolders.length === 0 && tabPlugin.settings.ignoreBooks.length === 0
  );
}

// ============================================================ 1e3. 空文件夹
async function testEmptyDirs() {
  const folders = [
    "书库/01 圣经/空附件",
    "书库/05 领域/空目录",
    "书库/05 领域/更深/也空",
  ];
  const lib = new Library(mkAppWithFolders(PATHS, folders) as any);
  lib.build(["书库"]);
  const empt = lib.emptyDirsOf(0);
  check(
    "递归没有 Markdown 的目录被识别为空",
    ["01 圣经/空附件", "05 领域/空目录", "05 领域/更深/也空"].every((r) => empt.includes(r)),
    JSON.stringify(empt)
  );
  check(
    "有书的目录不算空",
    !empt.includes("01 圣经") && !empt.includes("07 书报/1000福音类")
  );
  check("根目录本身不算空目录", !empt.includes(""));

  const pick = (n: any, name: string) => n.children.find((c: any) => c.name === name);
  const tree = lib.buildTree();
  const bible = pick(tree, "01 圣经");
  check("空目录挂进对应分类", !!pick(bible, "空附件"));
  check("空目录 count 为 0", pick(bible, "空附件")?.count === 0);
  check("空目录不含书", pick(bible, "空附件")?.books.length === 0);
  const deep = pick(pick(tree, "05 领域"), "更深");
  check("中间层空目录也进树", !!deep);
  check("中间层保留子节点且 count 为 0", !!pick(deep, "也空") && deep.count === 0);
  check("检索范围跳过空目录", lib.scopeNodes().every((n: any) => n.count > 0));

  // 忽略父目录后，它下面的空目录也不再显示
  lib.setIgnore(["05 领域"]);
  check(
    "忽略目录后其空子目录隐藏",
    lib.emptyDirsOf(0).every((r) => !r.startsWith("05 领域/")),
    JSON.stringify(lib.emptyDirsOf(0))
  );
  lib.setIgnore([]);

  // 多根：空目录按各自的书库归属，不会串库
  const multi = new Library(
    mkAppWithFolders([...PATHS, "领域库/某书.md"], ["书库/05 领域/空目录", "领域库/空资料"]) as any
  );
  multi.build(["书库", "领域库"]);
  check(
    "多根空目录归属正确",
    multi.emptyDirsOf(0).includes("05 领域/空目录") && multi.emptyDirsOf(1).includes("空资料"),
    `${JSON.stringify(multi.emptyDirsOf(0))} | ${JSON.stringify(multi.emptyDirsOf(1))}`
  );
  check("空目录不会串到别的书库", !multi.emptyDirsOf(1).includes("05 领域/空目录"));

  // 侧栏：空文件夹要显示出来，但不可展开
  const ui = mkIgnorePlugin(PATHS, {}, ["书库/05 领域/空目录"]);
  const view: any = new LibrarySidebarView({ app: ui.app } as any, ui.plugin);
  ui.attach(view);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();
  const emptyRow = (Array.from(view.contentEl.querySelectorAll(".lsb-dir")) as any[]).find(
    (r: any) => (r.querySelector(".lsb-dir-name")?.textContent || "") === "空目录"
  );
  check("侧栏显示空文件夹", !!emptyRow);
  check("空文件夹带 is-empty 标记", !!emptyRow && emptyRow.classList.contains("lsb-dir-empty"));
  check("空文件夹数量显示 0", emptyRow?.querySelector(".lsb-count")?.textContent === "0");
  check("空文件夹没有展开箭头", !!emptyRow && !emptyRow.querySelector(".lsb-caret"));
  check("空文件夹带隐藏按钮", !!emptyRow?.querySelector(".lsb-dir-ignore"));
  (emptyRow as any).click();
  check("点空文件夹不会展开出内容", !!emptyRow && !emptyRow.classList.contains("is-open"));

  // 隐藏空文件夹 → 进忽略清单；恢复后重新出现
  (emptyRow.querySelector(".lsb-dir-ignore") as any).click();
  await waitUntil(() => ui.plugin.settings.ignoreFolders.includes("05 领域/空目录"));
  check("空文件夹可隐藏", ui.plugin.settings.ignoreFolders.includes("05 领域/空目录"));
  const goneRow = (Array.from(view.contentEl.querySelectorAll(".lsb-dir")) as any[]).find(
    (r: any) => (r.querySelector(".lsb-dir-name")?.textContent || "") === "空目录"
  );
  check("隐藏后空文件夹消失", !goneRow);
  check("隐藏后进入「已忽略」", (view.contentEl.textContent || "").includes("已忽略 1 个文件夹"));
  (view.contentEl.querySelector(".lsb-ignored-head") as any).click();
  (view.contentEl.querySelector(".lsb-ignored-restore") as any).click();
  await waitUntil(() => !ui.plugin.settings.ignoreFolders.includes("05 领域/空目录"));
  const backRow = (Array.from(view.contentEl.querySelectorAll(".lsb-dir")) as any[]).find(
    (r: any) => (r.querySelector(".lsb-dir-name")?.textContent || "") === "空目录"
  );
  check("恢复后空文件夹重新出现", !!backRow);
}

// ============================================================ 1e4. 书库根下的散书
async function testRootLevelBooks() {
  const paths = ["书库/根目录下的书.md", "书库/另一本散书.md", ...PATHS];
  const ui = mkIgnorePlugin(paths);
  const view: any = new LibrarySidebarView({ app: ui.app } as any, ui.plugin);
  ui.attach(view);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();

  const rowOf = (title: string) =>
    (Array.from(view.contentEl.querySelectorAll(".lsb-book")) as any[]).find(
      (r: any) => (r.querySelector(".lsb-book-title")?.textContent || "") === title
    );
  check("书库根目录下的 md 也会显示", !!rowOf("根目录下的书"));
  check("根目录下多本散书都显示", !!rowOf("另一本散书"));
  check(
    "散书与分类同时存在",
    (Array.from(view.contentEl.querySelectorAll(".lsb-dir-name")) as any[]).some(
      (n: any) => (n.textContent || "") === "01 圣经"
    )
  );
  check("散书计入书库篇数", ui.plugin.library.books.length === 7, `${ui.plugin.library.books.length}`);
  check(
    "散书也算在书库分组的总数里",
    (Array.from(view.contentEl.querySelectorAll(".lsb-lib .lsb-count")) as any[]).some(
      (n: any) => n.textContent === "7"
    )
  );
}

// ============================================================ 1e5. 侧栏书库设置
async function testLibPanel() {
  const ui = mkIgnorePlugin(PATHS);
  const view: any = new LibrarySidebarView({ app: ui.app } as any, ui.plugin);
  ui.attach(view);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();

  const btn = view.contentEl.querySelector(".lsb-lib-btn") as any;
  check("侧栏头有书库设置按钮", !!btn);
  btn.click();
  check("点开后出现书库管理面板", !!view.contentEl.querySelector(".lsb-libpanel"));
  const panel = () => view.contentEl.querySelector(".lsb-libpanel") as any;
  check("面板列出当前书库", panel().querySelectorAll(".lsb-libpanel-row").length === 1);
  check("面板有完整设置入口", (panel().textContent || "").includes("完整设置"));
  check("第一个书库不能上移", panel().querySelector(".lsb-libpanel-btn").disabled === true);

  // 改名
  const nameInput = panel().querySelector(".lsb-libpanel-name") as any;
  nameInput.value = "主书库";
  nameInput.dispatchEvent(new window.Event("change"));
  await waitUntil(() => ui.plugin.settings.dataRootNames[0] === "主书库");
  check("面板可给书库改名", ui.plugin.settings.dataRootNames[0] === "主书库");

  // 添加
  const pathInput = panel().querySelector(".lsb-libpanel-add-path") as any;
  const nameAdd = panel().querySelector(".lsb-libpanel-add-name") as any;
  pathInput.value = " 第二个库/ ";
  nameAdd.value = "副库";
  (panel().querySelector(".lsb-libpanel-add-btn") as any).click();
  await waitUntil(() => ui.plugin.settings.dataRoots.length === 2);
  check(
    "面板可添加书库并规范化路径",
    JSON.stringify(ui.plugin.settings.dataRoots) === '["书库","第二个库"]',
    JSON.stringify(ui.plugin.settings.dataRoots)
  );
  check("新书库带名字", ui.plugin.settings.dataRootNames[1] === "副库");
  await waitUntil(() => panel().querySelectorAll(".lsb-libpanel-row").length === 2);

  // 排序
  const rows = () => Array.from(panel().querySelectorAll(".lsb-libpanel-row")) as any[];
  const secondUp = (Array.from(rows()[1].querySelectorAll(".lsb-libpanel-btn")) as any[])[0];
  secondUp.click();
  await waitUntil(() => ui.plugin.settings.dataRoots[0] === "第二个库");
  check(
    "面板可调整书库顺序",
    JSON.stringify(ui.plugin.settings.dataRoots) === '["第二个库","书库"]',
    JSON.stringify(ui.plugin.settings.dataRoots)
  );
  check("名字跟着书库一起换", ui.plugin.settings.dataRootNames[0] === "副库");

  // 删除第一行（第二个库），留下原书库
  await waitUntil(() => panel().querySelectorAll(".lsb-libpanel-row").length === 2);
  const del = (Array.from(rows()[0].querySelectorAll(".lsb-libpanel-btn")) as any[])[2];
  del.click();
  await waitUntil(() => ui.plugin.settings.dataRoots.length === 1);
  check("面板可删除书库", ui.plugin.settings.dataRoots.length === 1);
  check(
    "删除后剩下的是原书库",
    JSON.stringify(ui.plugin.settings.dataRoots) === '["书库"]',
    JSON.stringify(ui.plugin.settings.dataRoots)
  );

  // 关闭
  (panel().querySelector(".lsb-libpanel-close") as any).click();
  check("关闭按钮收起面板", !view.contentEl.querySelector(".lsb-libpanel"));
  check("关闭后书库设置按钮不再高亮", !view.contentEl.querySelector(".lsb-lib-btn.is-active"));
}

// ============================================================ 1h. 书报文档说明与更新
function settingByName(tab: any, name: string) {
  return (Array.from(tab.containerEl.querySelectorAll(".setting-item")) as any[]).find(
    (s: any) => (s.querySelector(".setting-item-name")?.textContent || "").trim() === name
  );
}

function testDocBannerAndUpdateSettings() {
  const plugin: any = mkIgnorePlugin(PATHS).plugin;
  plugin.manifest = { id: "living-stone", version: "1.1.0" };
  const tab: any = new LibrarySettingTab(
    { workspace: { getLeavesOfType: () => [] } } as any,
    plugin
  );
  tab.display();

  const banner = settingByName(tab, "需要 md 格式的书报文档");
  check("设置页顶部有 md 文档说明", !!banner);
  const bannerText = banner?.textContent || "";
  check("说明里写明需要 md 格式书报文档", bannerText.includes("本插件需要 md 格式的书报文档"));
  check("说明里带 QQ 群号", bannerText.includes("1128049033"));
  const btns = (Array.from(banner?.querySelectorAll("button") || []) as any[]).map(
    (b: any) => b.textContent
  );
  check("提供「复制群号」按钮", btns.includes("复制群号 1128049033"), btns.join("|"));
  check("提供「MD文档制作说明」按钮", btns.includes("MD文档制作说明"), btns.join("|"));

  (global as any).__modals = [];
  const guideBtn = (Array.from(banner?.querySelectorAll("button") || []) as any[]).find(
    (b: any) => b.textContent === "MD文档制作说明"
  );
  guideBtn.click();
  const modal = (global as any).__modals?.[0];
  check("点按钮弹出制作说明", !!modal);
  const guide = modal?.contentEl?.textContent || "";
  check("说明讲清「一个文件就是一本书」", guide.includes("一个文件就是一本书"));
  check("说明给出标题写法", guide.includes("第一章　全本圣经的一幅图画"));
  check("说明带最小示例", guide.includes("# 卷一　灵魂体的总论"));
  check("说明底部可复制群号", guide.includes("复制群号 1128049033"));
  modal?.close();

  const headings = (Array.from(tab.containerEl.querySelectorAll(".setting-item-heading")) as any[]).map(
    (h: any) => (h.textContent || "").trim()
  );
  check("设置页新增「更新」分组", headings.includes("更新"), headings.join("|"));
  check("有「自动检查更新」开关行", !!settingByName(tab, "自动检查更新"));
  check("有「检查更新」按钮行", !!settingByName(tab, "检查更新"));
  check("有「当前版本更新说明」", !!settingByName(tab, "当前版本更新说明"));
  check("有「历史更新」", !!settingByName(tab, "历史更新"));
  const checkRow = settingByName(tab, "检查更新");
  check(
    "检查更新行显示当前版本",
    (checkRow?.textContent || "").includes("v1.1.0"),
    checkRow?.textContent || ""
  );
}

function testVersionCompare() {
  check("版本比较 1.2.0 > 1.1.0", compareVersion("1.2.0", "1.1.0") === 1);
  check("版本比较 1.0.10 > 1.0.9", compareVersion("1.0.10", "1.0.9") === 1);
  check("版本比较 1.1 = 1.1.0", compareVersion("1.1", "1.1.0") === 0);
  check("版本比较 1.0.0 < 1.1", compareVersion("1.0.0", "1.1") === -1);
}

function mkUpdatePlugin(extra: any = {}) {
  const p: any = Object.create(LivingStonePlugin.prototype);
  p.manifest = { id: "living-stone", version: "1.1.0", dir: "/plugins/living-stone" };
  p.settings = mkSettings({ lastVersion: "1.1.0" });
  p.saveSettings = async () => {};
  p.saveNow = async () => {};
  p.showUpdateHistory = () => {};
  Object.assign(p, extra);
  return p;
}

async function testUpdateFlow() {
  const enc = (s: string) => new TextEncoder().encode(s).buffer;
  // main.js 要像真的构建产物一样有足够体积，否则会被「残包」校验挡下
  const NEW_MAIN = "new-main\n" + "/* filler */\n".repeat(600);
  const NEW_MANIFEST = JSON.stringify({ id: "living-stone", name: "Living Stone", version: "1.2.0" });
  const REMOTE: Record<string, any> = {
    "manifest.json": { status: 200, text: NEW_MANIFEST, arrayBuffer: enc(NEW_MANIFEST) },
    "main.js": { status: 200, text: NEW_MAIN, arrayBuffer: enc(NEW_MAIN) },
    "styles.css": { status: 200, text: "new-css", arrayBuffer: enc("new-css") },
    "CHANGELOG.md": {
      status: 200,
      text: "## [1.2.0] - 2026-12-01\n\n### 新增\n- **测试版本说明**：这条来自远端日志。\n\n## [1.1.0] - 2026-11-27\n\n- 上一版。\n",
      arrayBuffer: enc(""),
    },
  };
  const handler = async ({ url }: any) => {
    const name = String(url).split("/").pop()!;
    return REMOTE[name] ?? { status: 404, text: "", arrayBuffer: new ArrayBuffer(0) };
  };

  // ---- 一键更新：下载三个文件并覆盖插件本体
  const mkAdapter = (map: Map<string, any>) => ({
    exists: async (p: string) =>
      map.has(p) || Array.from(map.keys()).some((k) => k.startsWith(p + "/")),
    mkdir: async () => {},
    readBinary: async (p: string) => map.get(p),
    writeBinary: async (p: string, data: any) => {
      map.set(p, data);
    },
    remove: async (p: string) => {
      map.delete(p);
    },
    list: async (dir: string) => ({
      files: Array.from(map.keys()).filter(
        (k) => k.startsWith(dir + "/") && !k.slice(dir.length + 1).includes("/")
      ),
      folders: [],
    }),
  });
  const disk = new Map<string, any>([["/plugins/living-stone/main.js", "old-main"]]);
  const adapter = mkAdapter(disk);
  const p = mkUpdatePlugin({ app: { vault: { adapter } } });
  (global as any).__requestUrlHandler = handler;
  (global as any).__notices = [];
  await p.performUpdate("1.2.0");

  const dec = (b: any) => (typeof b === "string" ? b : new TextDecoder().decode(b));
  check("更新写入 main.js", dec(disk.get("/plugins/living-stone/main.js")).startsWith("new-main"));
  check(
    "更新写入 manifest.json",
    dec(disk.get("/plugins/living-stone/manifest.json")).includes('"1.2.0"')
  );
  check("更新写入 styles.css", dec(disk.get("/plugins/living-stone/styles.css")) === "new-css");
  check(
    "更新后不残留 .old 备份",
    !Array.from(disk.keys()).some((k) => k.endsWith(".old")),
    Array.from(disk.keys()).join("|")
  );
  check("更新后记下新版本号", p.settings.lastVersion === "1.2.0");
  check(
    "更新完成有提示",
    (global as any).__notices.some((n: string) => n.includes("已更新至 v1.2.0")),
    (global as any).__notices.join("|")
  );

  // ---- 坏包拦截：云端 manifest 版本对不上，就不动本地文件
  const badDisk = new Map<string, any>([["/plugins/living-stone/main.js", "old-main"]]);
  const pBad = mkUpdatePlugin({ app: { vault: { adapter: mkAdapter(badDisk) } } });
  const goodManifest = REMOTE["manifest.json"];
  REMOTE["manifest.json"] = {
    status: 200,
    text: '{"version":"9.9.9"}',
    arrayBuffer: enc(JSON.stringify({ version: "9.9.9" })),
  };
  (global as any).__requestUrlHandler = handler;
  (global as any).__notices = [];
  await pBad.performUpdate("1.2.0");
  check("版本不符时不动本地 main.js", badDisk.get("/plugins/living-stone/main.js") === "old-main");
  check("版本不符时不写入 manifest", !badDisk.has("/plugins/living-stone/manifest.json"));
  check(
    "版本不符有失败提示",
    (global as any).__notices.some((n: string) => n.includes("更新失败")),
    (global as any).__notices.join("|")
  );
  REMOTE["manifest.json"] = goodManifest;

  // ---- 启动清理：历史遗留的 .old 会被删掉，正式文件不受影响
  const cleanDisk = new Map<string, any>([
    ["/plugins/living-stone/main.js", "m"],
    ["/plugins/living-stone/main.js.old", "old-main"],
    ["/plugins/living-stone/styles.css.old", "old-css"],
  ]);
  const pClean = mkUpdatePlugin({ app: { vault: { adapter: mkAdapter(cleanDisk) } } });
  await pClean.cleanupUpdateBackups();
  check(
    "启动时清掉残留的 .old",
    !Array.from(cleanDisk.keys()).some((k) => k.endsWith(".old")),
    Array.from(cleanDisk.keys()).join("|")
  );
  check("清理时保留正式文件", cleanDisk.get("/plugins/living-stone/main.js") === "m");

  // ---- 手动检查：发现新版本弹说明
  (global as any).__requestUrlHandler = handler;
  (global as any).__notices = [];
  (global as any).__modals = [];
  const p2 = mkUpdatePlugin();
  await p2.checkForUpdate(true);
  const m1 = (global as any).__modals[0];
  check("手动检查弹出更新说明", !!m1);
  check(
    "更新说明标题带版本号",
    (m1?.contentEl?.querySelector("h2")?.textContent || "").includes("v1.2.0"),
    m1?.contentEl?.textContent || ""
  );
  check(
    "更新说明使用远端 CHANGELOG",
    (m1?.contentEl?.textContent || "").includes("这条来自远端日志"),
    m1?.contentEl?.textContent || ""
  );
  const dlBtn = (Array.from(m1?.contentEl?.querySelectorAll("button") || []) as any[]).find(
    (b: any) => b.textContent === "前往下载"
  );
  check("更新说明里提供「前往下载」", !!dlBtn);
  m1?.close();

  // ---- 自动检查：右上角通知，且「不再提醒」会记住版本
  (global as any).__modals = [];
  const p3 = mkUpdatePlugin();
  await p3.checkForUpdate(false);
  const title = document.querySelector(".ls-upd-notice-title")?.textContent || "";
  check("自动检查弹出右上角通知", title.includes("有新版本可更新"), title);
  const noticeBtns = (Array.from(document.querySelectorAll(".ls-upd-notice-bar button")) as any[]).map(
    (b: any) => b.textContent
  );
  check("通知提供「立即更新」", noticeBtns.includes("立即更新"), noticeBtns.join("|"));
  const muteBtn = (Array.from(document.querySelectorAll(".ls-upd-notice-bar button")) as any[]).find(
    (b: any) => b.textContent === "不再提醒"
  );
  check("通知带「不再提醒」", !!muteBtn);
  muteBtn?.click();
  check("点「不再提醒」记住该版本", p3.settings.dismissedVersion === "1.2.0");

  const noticeCount = document.querySelectorAll(".ls-upd-notice").length;
  const p4 = mkUpdatePlugin({ settings: mkSettings({ lastVersion: "1.1.0", dismissedVersion: "1.2.0" }) });
  await p4.checkForUpdate(false);
  check(
    "已忽略的版本不再自动弹通知",
    document.querySelectorAll(".ls-upd-notice").length === noticeCount
  );

  // ---- 没有新版 / 断网
  (global as any).__requestUrlHandler = async () => ({
    status: 200,
    text: JSON.stringify({ version: "1.1.0" }),
    arrayBuffer: new ArrayBuffer(0),
  });
  (global as any).__notices = [];
  await mkUpdatePlugin().checkForUpdate(true);
  check(
    "已是最新版本时给提示",
    (global as any).__notices.some((n: string) => n.includes("已是最新版本")),
    (global as any).__notices.join("|")
  );

  (global as any).__requestUrlHandler = async () => ({
    status: 404,
    text: "",
    arrayBuffer: new ArrayBuffer(0),
  });
  (global as any).__notices = [];
  await mkUpdatePlugin().checkForUpdate(true);
  check(
    "断网时提示检查失败",
    (global as any).__notices.some((n: string) => n.includes("检查更新失败")),
    (global as any).__notices.join("|")
  );

  delete (global as any).__requestUrlHandler;
}

// ============================================================ 1i. 调试日志默认关闭、且只走控制台
async function testDebugLogOff() {
  check("默认不开启调试日志", isDebugEnabled() === false);

  // 全局错误钩子走 registerDomEvent，卸载插件时自动解绑
  let hooked = 0;
  initDebug({ registerDomEvent: () => (hooked += 1) } as any);
  check("初始化注册了两个全局错误钩子", hooked === 2, String(hooked));

  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...a: any[]) => {
    logs.push(a.map(String).join(" "));
  };
  try {
    dlog("这条不该输出");
    check("关闭时 dlog 不输出到控制台", logs.length === 0, logs.join("|"));

    setDebugEnabled(true);
    dlog("开启后才有输出");
    check("开启后 dlog 输出到控制台", logs.join("|").includes("开启后才有输出"), logs.join("|"));

    setDebugEnabled(false);
    dlog("再次关闭后无输出");
    check("再次关闭后 dlog 不输出", !logs.join("|").includes("再次关闭后无输出"), logs.join("|"));
  } finally {
    console.log = origLog;
  }
}

// ============================================================ 1f. 限宽与行号
async function testReaderLayout() {
  const library = mkLibrary(PATHS);
  const book = library.books[0];
  const settings = mkSettings({ fullWidth: false, lineNumbers: false });
  (library as any).read = async () => "# 第一章\n\n神是爱。";
  const plugin: any = {
    settings,
    library,
    rememberRecent: () => {},
    saveSettings: async () => {},
    bumpFont: () => {},
    bumpLineHeight: () => {},
    bumpParagraphGap: () => {},
    toggleIndent: () => {},
    resetTypographyValue: (k: string) => {
      (settings as any)[k] = (TYPO_DEFAULTS as any)[k];
    },
  };

  const view: any = new ReaderView({ app: mkApp(PATHS) } as any, plugin);
  (document.body as any).appendChild(view.contentEl);
  await view.openBook(book);

  const article = view.contentEl.querySelector(".lsr-article") as any;
  check("默认限宽（没有 wide 类）", !article.classList.contains("lsr-wide"));
  check("默认不显示行号", !article.classList.contains("lsr-linenums"));
  check("默认正文没有编号", !view.contentEl.querySelector("[data-ln]"));

  // 检索框与按钮必须在同一个 .lsr-actions 里：窄屏整块换行，按钮永远跟在检索框后面
  const actions = view.contentEl.querySelector(".lsr-actions") as any;
  check(
    "检索框与按钮同处一个 .lsr-actions",
    !!actions && !!actions.querySelector(".lsr-find") && !!actions.querySelector(".lsr-tools"),
    actions ? actions.children.length + " 个子节点" : "没有 .lsr-actions"
  );
  check(
    "按钮在检索框之后（DOM 顺序）",
    !!actions &&
      Array.from(actions.children).indexOf(actions.querySelector(".lsr-find")) <
        Array.from(actions.children).indexOf(actions.querySelector(".lsr-tools"))
  );

  const btnByLabel = (label: string) =>
    (Array.from(view.contentEl.querySelectorAll(".lsr-btn")) as any[]).find(
      (b: any) => b.getAttribute("aria-label") === label
    );

  // 字号 ±、行宽、行号都已经收进排版面板，工具栏不该再留这些按钮（否则窄屏必然溢出）
  check("工具栏没有字号 ±", !btnByLabel("缩小字号") && !btnByLabel("放大字号"));
  check("工具栏没有限宽按钮", !btnByLabel("不限行宽") && !btnByLabel("限制行宽"));
  check("工具栏没有行号按钮", !btnByLabel("显示行号") && !btnByLabel("隐藏行号"));

  // 双层边框的根因是 Obsidian 给 input[type=search] 自带描边，改成 text 并压住默认样式
  const findInput = view.contentEl.querySelector(".lsr-find .lsr-find-input") as any;
  check(
    "本文检索输入框只有一个外框（输入框为 text 型、无自带描边）",
    !!findInput && findInput.getAttribute("type") === "text",
    findInput?.getAttribute("type") ?? "未找到"
  );

  view.openLayoutPanel(btnByLabel("阅读设置"));
  const popText = (view.contentEl.querySelector(".lsr-pop") as any)?.textContent || "";
  check("排版面板有限宽与行号开关", popText.includes("限制行宽") && popText.includes("显示行号"), popText);
  check("排版面板有字号/行距/段距", ["字号", "行距", "段距"].every((t) => popText.includes(t)), popText);
  const popRow = (label: string) =>
    (Array.from(view.contentEl.querySelectorAll(".lsr-pop-row")) as any[]).find((r: any) =>
      r.textContent.includes(label)
    );
  const popReset = (label: string) => popRow(label)?.querySelector(".lsr-pop-reset");
  check(
    "字号/行距/段距各有一个 ↺",
    ["字号", "行距", "段距"].every((t) => popReset(t)?.textContent === "↺"),
    ["字号", "行距", "段距"].map((t) => popReset(t)?.textContent).join("|")
  );

  const popToggle = (label: string) =>
    (Array.from(view.contentEl.querySelectorAll(".lsr-pop-row")) as any[]).find((r: any) =>
      r.textContent.includes(label)
    )?.querySelector(".lsr-pop-toggle");

  check("面板里「限制行宽」默认是开", popToggle("限制行宽")?.textContent === "开");

  // ---- 不限行宽（走面板）
  popToggle("限制行宽").click();
  check("面板关闭限宽后容器带 wide 类", article.classList.contains("lsr-wide"));
  check("面板关闭限宽后写入设置", settings.fullWidth === true);
  check("面板「限制行宽」变成关", popToggle("限制行宽")?.textContent === "关");
  popToggle("限制行宽").click();
  check("再开回到限宽", !article.classList.contains("lsr-wide") && settings.fullWidth === false);

  // ---- 行号：MarkdownRenderer 在测试里只塞纯文本，这里手动造真实结构
  const body = view.contentEl.querySelector(".lsr-body") as any;
  body.innerHTML =
    "<h1>第一章</h1><p>神是爱。</p><ul><li><p>列表项一</p></li><li>列表项二</li></ul><blockquote><p>引用</p></blockquote><pre><code>code</code></pre><p>   </p>";
  view.paintLineNumbers();

  popToggle("显示行号").click();
  check("开启后容器带 linenums 类", article.classList.contains("lsr-linenums"));
  check("开启后写入设置", settings.lineNumbers === true);
  check("面板「显示行号」变成开", popToggle("显示行号")?.textContent === "开");

  const marked = Array.from(body.querySelectorAll("[data-ln]")) as any[];
  const nums = marked.map((el: any) => el.getAttribute("data-ln"));
  check("标题/段落/列表/引用/代码块都编号", marked.length === 5, `${marked.length} 个：${nums}`);
  check("编号从 1 开始连续", nums.join(",") === "1,2,3,4,5", nums.join(","));
  check("列表整体占一个号，内部不再重复", !!body.querySelector("ul[data-ln]") && !body.querySelector("li[data-ln]") && !body.querySelector("ul p[data-ln]"));
  check("空白段落不占号", !Array.from(body.querySelectorAll("p")).some((p: any) => !p.textContent.trim() && p.hasAttribute("data-ln")));

  // 再点一次全部撤掉
  popToggle("显示行号").click();
  check("关闭后类名移除", !article.classList.contains("lsr-linenums"));
  check("关闭后编号全部撤掉", !body.querySelector("[data-ln]"));

  // ---- 各自的 ↺：只回自己那一项，别的不动
  settings.fontSize = 23;
  settings.lineHeight = 2.4;
  settings.paragraphGap = 1.6;

  popReset("字号").click();
  check("字号 ↺ 只把字号改回默认", settings.fontSize === TYPO_DEFAULTS.fontSize && settings.lineHeight === 2.4);
  check("字号 ↺ 后面板数值刷新", (popRow("字号") as any)?.textContent.includes(`${TYPO_DEFAULTS.fontSize} px`), (popRow("字号") as any)?.textContent);

  popReset("行距").click();
  check("行距 ↺ 只把行距改回默认", settings.lineHeight === TYPO_DEFAULTS.lineHeight && settings.paragraphGap === 1.6);
  check(
    "行距 ↺ 后面板数值刷新",
    (popRow("行距") as any)?.textContent.includes(TYPO_DEFAULTS.lineHeight.toFixed(1))
  );

  popReset("段距").click();
  check("段距 ↺ 只把段距改回默认", settings.paragraphGap === TYPO_DEFAULTS.paragraphGap);
  check(
    "段距 ↺ 后面板数值刷新",
    (popRow("段距") as any)?.textContent.includes(TYPO_DEFAULTS.paragraphGap.toFixed(2))
  );
}

// ============================================================ 1f-2. 目录开合不跳位
async function testTocAnchor() {
  const library = mkLibrary(PATHS);
  const book = library.books[0];
  const settings = mkSettings();
  (library as any).read = async () => "# 第一章\n\n第一段。\n\n第二段。\n\n第三段。";
  const plugin: any = {
    settings,
    library,
    rememberRecent: () => {},
    saveSettings: async () => {},
    bumpFont: () => {},
    bumpLineHeight: () => {},
    bumpParagraphGap: () => {},
    toggleIndent: () => {},
  };
  const view: any = new ReaderView({ app: mkApp(PATHS) } as any, plugin);
  (document.body as any).appendChild(view.contentEl);
  await view.openBook(book);

  const scroller = view.contentEl.querySelector(".lsr-reader") as any;
  const body = view.contentEl.querySelector(".lsr-body") as any;
  check("阅读器有正文滚动容器", !!scroller && !!body);

  // jsdom 没有排版：伪造矩形。收起目录后正文变窄、整体下移 30px（模拟重排）
  const blocks = Array.from(body.children) as any[];
  blocks.forEach((el, i) => {
    el.getBoundingClientRect = () => {
      const shift = view.contentEl.classList.contains("lsr-no-toc") ? 30 : 0;
      const top = 20 + i * 120 + shift;
      return { top, bottom: top + 100, left: 0, right: 700, width: 700, height: 100, x: 0, y: top };
    };
  });
  scroller.getBoundingClientRect = () => ({ top: 0, bottom: 600, left: 0, right: 700, width: 700, height: 600, x: 0, y: 0 });
  let scroll = 500;
  Object.defineProperty(scroller, "scrollTop", {
    configurable: true,
    get: () => scroll,
    set: (v: number) => {
      scroll = v;
    },
  });

  const tocBtn = (Array.from(view.contentEl.querySelectorAll(".lsr-btn")) as any[]).find(
    (b: any) => b.getAttribute("aria-label") === "收起目录"
  );
  check("工具栏有目录按钮", !!tocBtn);
  tocBtn.click();
  check(
    "收起目录后滚动位置按重排量补偿（500 → 530）",
    scroll === 530,
    String(scroll)
  );
  check("目录按钮提示同步为「展开目录」", !!view.contentEl.querySelector('.lsr-btn[aria-label="展开目录"]'));
}

// ============================================================ 1g. 设置页排版项
async function testLayoutSettings() {
  const plugin: any = mkIgnorePlugin(PATHS).plugin;
  const tab: any = new LibrarySettingTab(
    { workspace: { getLeavesOfType: () => [] } } as any,
    plugin
  );
  tab.display();
  const text = tab.containerEl.textContent || "";
  check("设置页有「不限制行宽」", text.includes("不限制行宽"));
  check("设置页有「显示行号」", text.includes("显示行号"));
  check("设置页有「段间距」", text.includes("段间距"));
  check("设置页可设历史本数", text.includes("阅读历史保留本数"));
  check("设置页可开关滑轨圆点", text.includes("显示滑轨圆点"));

  // 分组：书库 / 忽略的文件夹与书 / 排版 / 阅读
  const headings = (Array.from(tab.containerEl.querySelectorAll(".setting-item-heading")) as any[]).map(
    (h: any) => (h.textContent || "").trim()
  );
  check(
    "设置页按功能分组",
    ["书库", "忽略的文件夹与书", "排版", "阅读"].every((h) => headings.includes(h)),
    headings.join("|")
  );

  // 字号/行距/段距行末各有一个 ↺（extra-button），点了只影响自己
  const settingByName = (name: string) =>
    (Array.from(tab.containerEl.querySelectorAll(".setting-item")) as any[]).find(
      (s: any) => (s.querySelector(".setting-item-name")?.textContent || "") === name
    );
  const resetOf = (name: string) => settingByName(name)?.querySelector(".extra-button");
  check(
    "字号/行距/段距各带 ↺",
    ["正文字号", "行距", "段间距"].every((n) => resetOf(n)?.getAttribute("data-icon") === "rotate-ccw"),
    ["正文字号", "行距", "段间距"].map((n) => resetOf(n)?.getAttribute("data-icon")).join("|")
  );

  plugin.settings.fontSize = 24;
  plugin.settings.lineHeight = 2.5;
  plugin.settings.paragraphGap = 1.7;
  tab.display(); // 让滑块先反映「改乱」后的值
  const sliderVal = (name: string) => settingByName(name)?.querySelector('input[type="range"]')?.value;
  check("重绘后行距滑块是改乱的值", sliderVal("行距") === "2.5", sliderVal("行距"));

  resetOf("行距").click();
  await waitUntil(() => sliderVal("行距") === String(TYPO_DEFAULTS.lineHeight));
  check("行距 ↺ 只把行距改回默认", plugin.settings.lineHeight === TYPO_DEFAULTS.lineHeight);
  check("行距 ↺ 不动字号与段距", plugin.settings.fontSize === 24 && plugin.settings.paragraphGap === 1.7);
  check("行距 ↺ 后滑块回到默认值", sliderVal("行距") === String(TYPO_DEFAULTS.lineHeight), sliderVal("行距"));
}

// ============================================================ 1h. 工具栏换行（CSS 约束）
// 说明：这里只用字符串匹配，不写正则 —— 换行判定靠 flex-basis，
// 断言也就只需要确认那几个基准值还在。
function testToolbarCss() {
  const css = fs.readFileSync("styles.css", "utf8").split("\r\n").join("\n");

  const ruleOf = (sel: string) => {
    const start = css.indexOf(sel + " {");
    if (start < 0) return "";
    return css.slice(start, css.indexOf("}", start) + 1);
  };
  const brief = (t: string) => t.slice(0, 110);

  // 窄屏要把检索框整体移到第二行，所以必须允许 wrap；换行时机交给 flex-basis
  const topRule = ruleOf(".lsr-top");
  check(
    "工具栏允许换行（flex-wrap: wrap）",
    topRule.includes("flex-wrap: wrap;") && !topRule.includes("nowrap"),
    brief(topRule)
  );

  const crumbRule = ruleOf(".lsr-crumb");
  check("书名用固定基准 140px，不拿整串标题宽度参与换行判定", crumbRule.includes("flex: 1 1 140px;"), brief(crumbRule));
  // 其它项都是默认 order:0，书名一旦写 order 就会排到 .lsr-actions 之后（倒序三行）
  check(
    "书名不设 order，靠 DOM 顺序留在检索框之前",
    !crumbRule.includes("\n  order:"),
    brief(crumbRule)
  );

  const findRule = ruleOf(".lsr-find");
  check("检索框基准 190px，决定换行阈值", findRule.includes("flex: 1 1 190px;"));
  check("检索框可一直收缩（min-width: 0）", findRule.includes("min-width: 0;"));
  check("检索框换行后不会拉得过长（max-width: 420px）", findRule.includes("max-width: 420px;"));

  const actionsRule = ruleOf(".lsr-actions");
  check("检索框与按钮打包成一个换行单元（.lsr-actions）", actionsRule.length > 0, actionsRule.slice(0, 110));
  check("该单元整体换行：基准 250px", actionsRule.includes("flex: 1 1 250px;"));
  check("该单元右对齐（检索框在左、按钮在右）", actionsRule.includes("justify-content: flex-end;"));

  // 书名任何情况下都不隐藏 —— 窄屏分行本来就是为了给它留位置
  let hidden = false;
  let at = css.indexOf(".lsr-crumb {");
  while (at >= 0) {
    const end = css.indexOf("}", at);
    if (css.slice(at, end).includes("display: none")) hidden = true;
    at = css.indexOf(".lsr-crumb {", end);
  }
  check("书名任何断点都不隐藏", !hidden);
  check("没有残留的 460px 强制压缩档", !css.includes("max-width: 460px"));
}

// ============================================================ 2. 检索分页与排序
async function testSearch() {
  // 120 篇各不相同的书，便于验证分页不重复、不错位
  const many = Array.from(
    { length: 120 },
    (_, i) => `书库/07 书报/1000福音类/${String(i + 1).padStart(3, "0")} 第${i + 1}篇.md`
  );
  const library = mkLibrary(many);
  const books = library.books;
  const settings = mkSettings();
  const plugin: any = {
    settings,
    library,
    saveSettings: async () => {},
    openInNewTab: () => {},
  };
  (library as any).read = async () => "";

  const view: any = new SearchPane(plugin);
  const host = document.createElement("div");
  document.body.appendChild(host);
  view.mount(host);

  // 造 120 条命中；命中处数递减，正好检验「相关度」排序
  const hits: any[] = [];
  for (let i = 0; i < 120; i++) {
    hits.push({
      book: books[i],
      snippet: "",
      ranges: [],
      count: 120 - i,
      offset: 0,
      matchStart: 0,
      matchLength: 1,
    });
  }
  view.query = "神";
  view.results = hits;
  view.renderResults();

  const box = view.listEl as any;
  const fixed = (view as any).fixedEl as any;
  const rows = () => box.querySelectorAll(".lss-hit");
  const sortBtnsDefault = Array.from(fixed.querySelectorAll(".lss-sort-btn")) as any[];
  check("默认排序为书库序", view.sort === "lib", view.sort);
  check(
    "排序按钮默认高亮「书库序」",
    sortBtnsDefault.find((b: any) => b.classList.contains("is-active"))?.textContent === "书库序",
    sortBtnsDefault.map((b: any) => `${b.textContent}${b.classList.contains("is-active") ? "*" : ""}`).join("|")
  );
  check("每页只渲染 50 条", rows().length === 50, `${rows().length} 条`);
  check("分页条存在", !!fixed.querySelector(".lss-pager"));
  check("分页条在结果列表之外（滚动不会移走）", !box.querySelector(".lss-pager"));
  check("分页条位于结果列表之前", fixed.compareDocumentPosition(box) === 4);
  check("统计行也在固定区", !!fixed.querySelector(".lss-results-head"));
  check("页码按钮数量合理", fixed.querySelectorAll(".lss-page-btn").length >= 3);

  const p1First = rows()[0].querySelector(".lss-hit-title").textContent;

  // 第 2 页
  const pageBtns = () => Array.from(fixed.querySelectorAll(".lss-page-btn")) as any[];
  pageBtns()
    .find((b) => b.textContent === "2")
    .click();
  check("翻到第 2 页仍是 50 条", rows().length === 50, `${rows().length} 条`);
  const p2First = rows()[0].querySelector(".lss-hit-title").textContent;
  check("第 2 页内容是后续条目", p2First !== p1First, `${p1First} → ${p2First}`);

  // 末页 = 3 页（120/50）
  pageBtns()
    .find((b) => b.textContent === "3")
    .click();
  check("末页只剩 20 条", rows().length === 20, `${rows().length} 条`);

  // 相关度排序：第一条应是命中处数最多的那篇
  view.sort = "rel";
  view.page = 1;
  view.renderResults();
  const top = view.sortedHits(hits)[0];
  check("相关度排序把命中最多放最前", top.count === 120, `count=${top.count}`);

  // 书库顺序：应等于 books 里的先后
  view.sort = "lib";
  const libSorted = view.sortedHits(hits);
  const idx = new Map(books.map((b: any, i: number) => [b.path, i]));
  let monotonic = true;
  for (let i = 1; i < libSorted.length; i++) {
    if ((idx.get(libSorted[i - 1].book.path) ?? 0) > (idx.get(libSorted[i].book.path) ?? 0)) {
      monotonic = false;
      break;
    }
  }
  check("书库顺序单调不倒退", monotonic);

  // 排序切换按钮
  const sortBtns = Array.from(fixed.querySelectorAll(".lss-sort-btn")) as any[];
  check("有排序切换按钮", sortBtns.length === 2, `${sortBtns.length} 个`);
  view.sort = "rel";
  view.renderResults();
  const libBtn = (Array.from(fixed.querySelectorAll(".lss-sort-btn")) as any[]).find(
    (b) => b.textContent === "书库序"
  );
  libBtn.click();
  check("点「书库序」后排序生效", view.sort === "lib");
}


// ============================================================ 2b. 多关键词（空格分词）
async function testMultiKeyword() {
  const docs: Record<string, string> = {
    "神与爱": "神就是爱，爱里没有惧怕。",
    "神与光": "神是光，在他毫无黑暗。",
    "爱与忍耐": "爱是恒久忍耐，又有恩慈。",
  };
  const books = Object.keys(docs).map((title, i) => ({
    path: `书库/07 书报/${title}.md`,
    rel: `07 书报/${title}.md`,
    cat: "07 书报",
    group: "",
    title,
    size: 10,
    mtime: 1,
    seq: i,
  }));
  const read = async (b: any) => docs[b.title];

  check("parseTerms 按空格拆分", JSON.stringify(parseTerms("神 爱")) === '["神","爱"]');
  check("parseTerms 认全角空格", JSON.stringify(parseTerms("神　爱")) === '["神","爱"]');
  check("parseTerms 去重", JSON.stringify(parseTerms("神 神 爱")) === '["神","爱"]', JSON.stringify(parseTerms("神 神 爱")));

  const andHits = await fullTextSearch("神 爱", books as any, read);
  check("多关键词必须同时包含（AND）", andHits.length === 1, `${andHits.length} 篇`);
  check("命中的是两词都有的那篇", andHits[0]?.book.title === "神与爱", andHits[0]?.book.title);

  const single = await fullTextSearch("神", books as any, read);
  check("单关键词仍是包含匹配", single.length === 2, `${single.length} 篇`);

  const fullWidth = await fullTextSearch("神　爱", books as any, read);
  check("全角空格分隔同样生效", fullWidth.length === 1, `${fullWidth.length} 篇`);

  check("书名检索也是 AND", searchTitles(books as any, "神 爱").length === 1);
  check("书名检索单词正常", searchTitles(books as any, "神").length === 2);

  const info = buildSnippet(docs["神与爱"], "神 爱");
  check("片段里两个关键词都拿到位置", !!info && info.ranges.length >= 2, `${info?.ranges.length}`);
  const parts = snippetParts(info!.snippet, info!.ranges);
  check("片段切成多段且有两处高亮", parts.filter((p) => p.mark).length >= 2, JSON.stringify(parts));
  check(
    "分段拼回原文不丢字",
    parts.map((p) => p.text).join("") === info!.snippet,
    parts.map((p) => p.text).join("")
  );

  const multi = await fullTextSearch("神", books as any, read, {
    cancelled: () => false,
    concurrency: 2,
  });
  check("并发数可调且结果稳定", multi.length === 2);
}

// ============================================================ 2c. 改关键词即时中断旧检索
async function testSearchRestart() {
  const many = Array.from(
    { length: 120 },
    (_, i) => `书库/07 书报/1000福音类/${String(i + 1).padStart(3, "0")} 第${i + 1}篇.md`
  );
  const library = mkLibrary(many);
  const plugin: any = {
    settings: mkSettings(),
    library,
    saveSettings: async () => {},
    openInNewTab: () => {},
  };
  let reads = 0;
  (library as any).read = async () => {
    reads++;
    await new Promise((r) => setTimeout(r, 4));
    return "神就是爱，爱里没有惧怕。";
  };

  const view: any = new SearchPane(plugin);
  const host = document.createElement("div");
  document.body.appendChild(host);
  view.mount(host);

  // 先按 Enter 的路径直接开跑一次，模拟「正在检索」
  view.query = "神";
  const inflight = view.run();
  await new Promise((r) => setTimeout(r, 40));
  check("检索确实在读文件", reads > 0, `reads=${reads}`);

  const tokenBefore = view.token;
  view.onQueryChange("爱");

  check("输入一变就作废旧检索（令牌立刻变化）", view.token > tokenBefore);
  check("进度条立刻隐藏", view.progressEl.classList.contains("lsr-hidden"));
  check("旧结果立刻清空", view.results === null);
  check(
    "立刻给出「正在检索」提示",
    (view.listEl.textContent || "").includes("正在检索"),
    view.listEl.textContent
  );

  await inflight;
  const readsAtCancel = reads;
  check("旧检索读到一半就停手（没有扫完 120 篇）", readsAtCancel < 120, `reads=${readsAtCancel}`);
  check("旧检索的结果不会被画到屏幕上", view.results === null);

  // 防抖结束后应针对新关键词重新检索
  await waitUntil(() => Array.isArray(view.results));
  check(
    "新关键词重新检索出结果",
    Array.isArray(view.results) && view.results!.length === 120,
    `${view.results ? view.results.length : "null"}`
  );
  check("结果区渲染的是新一次检索", host.querySelectorAll(".lss-hit").length === 50);
  check("进度条已收起", view.progressEl.classList.contains("lsr-hidden"));

  // 清空关键词 → 回到引导态
  view.onQueryChange("");
  check("清空关键词后结果清空", view.results === null);
  check("清空关键词后显示引导文案", (view.listEl.textContent || "").includes("输入关键词"));
}

// ============================================================ 3. 全部折叠
async function testCollapseAll() {
  const library = mkLibrary(PATHS);
  const settings = mkSettings({ expanded: [] });
  const plugin: any = {
    settings,
    library,
    saveSettings: async () => {},
    rebuildIndex: async () => {},
    activateReader: () => {},
  };
  const view: any = new LibrarySidebarView({ app: mkApp(PATHS) } as any, plugin);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();

  const root = view.contentEl;
  const kidsOfTop = () => Array.from(root.querySelectorAll(".lsb-kids")) as any[];
  check("初始已展开（有未隐藏的子树）", kidsOfTop().some((k) => !k.classList.contains("lsb-hidden")));

  const btn = Array.from(root.querySelectorAll(".lsb-icon-btn")) as any[];
  const collapseBtn = btn.find((b) => (b.getAttribute("aria-label") || "").includes("折叠"));
  check("找到全部折叠按钮", !!collapseBtn, btn.map((b) => b.getAttribute("aria-label")).join("|"));

  collapseBtn.click();
  check("全部折叠后无展开子树", kidsOfTop().every((k) => k.classList.contains("lsb-hidden")));
  check("expanded 已清空", view.expanded.size === 0, String(view.expanded.size));
  check("按钮变为全部展开", !!Array.from(root.querySelectorAll(".lsb-icon-btn")).find((b: any) => (b.getAttribute("aria-label") || "").includes("展开")));

  // 再点一次应重新展开一级分类
  (Array.from(root.querySelectorAll(".lsb-icon-btn")) as any[])
    .find((b) => (b.getAttribute("aria-label") || "").includes("展开"))
    .click();
  check("再点可恢复展开", kidsOfTop().some((k) => !k.classList.contains("lsb-hidden")));
  check(
    "恢复的是书库分组 + 一级分类",
    view.expanded.size === library.buildTree().children.length + view.rootGroups().length
  );
}


// ============================================================ 4. 进度 / 历史 / 滑轨圆点
async function testReadingFeatures() {
  const library = mkLibrary(PATHS);
  const book = library.books[0];
  const other = library.books[1];
  (library as any).read = async () => "# 第一章\n\n正文。\n\n## 第二节与主同死(己)\n\n更多正文。";
  const plugin: any = {
    settings: mkSettings(),
    library,
    history: [],
    rememberRecent(path: string) {
      this.rememberReading(path, { at: Date.now() });
    },
    getReading(path: string) {
      return (
        this.history.find((r: any) => r.path === path) ?? {
          path, at: 0, scroll: 0, maxScroll: 0, heading: "", headingDy: 0,
        }
      );
    },
    rememberReading(path: string, patch: any) {
      const old = this.history.find((r: any) => r.path === path) ?? {};
      const next = {
        path,
        at: patch.at ?? old.at ?? Date.now(),
        scroll: patch.scroll ?? old.scroll ?? 0,
        maxScroll: patch.maxScroll ?? old.maxScroll ?? 0,
        heading: patch.heading ?? old.heading ?? "",
        headingDy: patch.headingDy ?? old.headingDy ?? 0,
      };
      this.history = [next, ...this.history.filter((r: any) => r.path !== path)];
    },
    clearHistory() {
      this.history = [];
    },
    bumpHistoryLimit(delta: number) {
      this.settings.historyLimit = Math.min(
        200,
        Math.max(5, (this.settings.historyLimit ?? 40) + delta)
      );
    },
    resetHistoryLimit() {
      this.settings.historyLimit = 40;
    },
    toggleRailDots() {
      this.settings.railDots = !this.settings.railDots;
    },
    toggleStatusField(field: string) {
      this.settings[field] = !this.settings[field];
    },
    activateReader(b: any) {
      this.opened = b;
    },
    saveSettings: async () => {},
    bumpFont: () => {},
    bumpLineHeight: () => {},
    bumpParagraphGap: () => {},
    toggleIndent: () => {},
    resetTypographyValue: () => {},
  };

  const view: any = new ReaderView({ app: mkApp(PATHS) } as any, plugin);
  (document.body as any).appendChild(view.contentEl);
  await view.openBook(book);

  const btnByLabel = (label: string) =>
    (Array.from(view.contentEl.querySelectorAll(".lsr-btn")) as any[]).find(
      (b: any) => b.getAttribute("aria-label") === label
    );
  check("工具栏有阅读历史入口", !!btnByLabel("阅读历史"));
  check(
    "按钮走 Obsidian 原生 setIcon（各端外观一致）",
    btnByLabel("阅读设置")?.getAttribute("data-icon") === "settings-2" &&
      btnByLabel("收起目录")?.getAttribute("data-icon") === "panel-left" &&
      btnByLabel("在 Obsidian 中打开原文")?.getAttribute("data-icon") === "file-text" &&
      !!btnByLabel("阅读设置")?.querySelector("svg.svg-icon")
  );
  check("正文右侧有滑轨", !!view.contentEl.querySelector(".lsr-rail"));

  const reader: any = view.contentEl.querySelector(".lsr-reader");
  Object.defineProperty(reader, "scrollHeight", { value: 4000, configurable: true });
  Object.defineProperty(reader, "clientHeight", { value: 1000, configurable: true });
  reader.getBoundingClientRect = () => ({ top: 0, bottom: 1000, left: 0, right: 600, width: 600, height: 1000 });

  // 底部状态栏：总字数 + 进度
  const status = view.contentEl.querySelector(".lsr-status") as any;
  check(
    "阅读区底部有状态栏（字数 / 全文 / 章节）",
    !!status &&
      !!status.querySelector(".lsr-status-chars") &&
      !!status.querySelector(".lsr-status-pct") &&
      !!status.querySelector(".lsr-status-chapter")
  );
  const chars = view.prepared.chars;
  check(
    "状态栏显示文档总字数",
    status?.querySelector(".lsr-status-chars")?.textContent === `${chars.toLocaleString()} 字`,
    status?.textContent
  );
  reader.scrollTop = 1500;
  view.updateStatus();
  check("状态栏按滚动位置显示进度", status.querySelector(".lsr-status-pct").textContent === "进度 50%", status.textContent);
  reader.scrollTop = 3000;
  view.updateStatus();
  check("滑到底进度显示 100%", status.querySelector(".lsr-status-pct").textContent === "进度 100%");
  reader.scrollTop = 0; // 还原，后面的圆点定位断言从顶部算起

  // MarkdownRenderer 在测试里只塞纯文本，手动造出与目录 id 对应的标题节点
  const tocItems = Array.from(view.contentEl.querySelectorAll(".lsr-toc-item")) as any[];
  const body: any = view.contentEl.querySelector(".lsr-body");
  body.innerHTML = "";
  const ids = tocItems.map((i) => i.dataset.id);
  ids.forEach((id: string, idx: number) => {
    const h: any = document.createElement("h2");
    h.id = id;
    h.dataset.lsrToc = id;
    h.textContent = tocItems[idx].textContent;
    // 真实 DOM 里滚动后 rect.top 会跟着变，测试桩也要模拟，否则章节进度算不准
    h.getBoundingClientRect = () => ({
      top: (idx === 0 ? 0 : 1500) - reader.scrollTop,
      bottom: (idx === 0 ? 60 : 1560) - reader.scrollTop,
      left: 0, right: 600, width: 600, height: 60,
    });
    body.appendChild(h);
  });

  // 章节进度：当前标题到下一标题之间的滚动比例；最后一章以文末为终点
  reader.scrollTop = 750;
  view.activeTocId = ids[0];
  view.updateStatus();
  check(
    "状态栏按章节计算进度",
    status.querySelector(".lsr-status-chapter").textContent === "章节 50%",
    status.querySelector(".lsr-status-chapter").textContent
  );
  reader.scrollTop = 3000;
  view.activeTocId = ids[1];
  view.updateStatus();
  check("最后一章读到底显示章节 100%", status.querySelector(".lsr-status-chapter").textContent === "章节 100%");
  reader.scrollTop = 0;
  view.activeTocId = ids[0];

  view.renderRail();
  const dots = Array.from(view.contentEl.querySelectorAll(".lsr-rail-dot")) as any[];
  check("圆点数量与目录标题一一对应", dots.length === tocItems.length && dots.length === 2, `${dots.length}/${tocItems.length}`);
  check("圆点带标题标签", dots[1]?.getAttribute("aria-label") === tocItems[1]?.textContent);
  check(
    "悬停标签文字就是标题",
    dots[1]?.querySelector(".lsr-rail-label")?.textContent === tocItems[1]?.textContent
  );
  check(
    "圆点/横线/标题分三层，悬停不圆点尺寸不变",
    !!dots[1]?.querySelector(".lsr-rail-point") && !!dots[1]?.querySelector(".lsr-rail-line"),
    dots[1]?.innerHTML.slice(0, 80)
  );
  check(
    "横线长度随标题字数设置",
    Number.parseFloat(dots[1]?.style.getPropertyValue("--rail-w") || "0") >
      Number.parseFloat(dots[0]?.style.getPropertyValue("--rail-w") || "0"),
    `${dots[0]?.style.getPropertyValue("--rail-w")} → ${dots[1]?.style.getPropertyValue("--rail-w")}`
  );
  const dotTop = (d: any) => Number.parseFloat(d.style.top);
  check("靠前标题的圆点在滑轨顶部", dotTop(dots[0]) < 1, dots[0]?.style.top);
  check("靠后标题的圆点按正文位置下移", dotTop(dots[1]) > 45 && dotTop(dots[1]) < 55, dots[1]?.style.top);

  dots[1].click();
  check("点圆点跳转到对应标题", dots[1].classList.contains("is-active"));
  check("圆点与目录高亮同步", tocItems[1].classList.contains("is-active"));

  // 目录面板收起不应影响圆点；只有「滑轨圆点」开关才控制它
  const tocBtn = (Array.from(view.contentEl.querySelectorAll(".lsr-btn")) as any[]).find(
    (b: any) => b.getAttribute("aria-label") === "收起目录"
  );
  tocBtn.click();
  check("目录收起后圆点仍在", !view.contentEl.querySelector(".lsr-rail").classList.contains("lsr-hidden"));
  plugin.settings.railDots = false;
  view.applyRailSetting();
  check("关闭开关后圆点隐藏", view.contentEl.querySelector(".lsr-rail").classList.contains("lsr-hidden"));
  plugin.settings.railDots = true;
  view.applyRailSetting();

  view.openLayoutPanel(btnByLabel("阅读设置"));
  const setPop: any = view.contentEl.querySelector(".lsr-pop.lsr-hist") ?? view.contentEl.querySelector(".lsr-pop");
  check(
    "阅读设置里可改历史本数",
    (setPop?.textContent || "").includes("历史") && (setPop?.textContent || "").includes("40 本"),
    setPop?.textContent
  );
  check("阅读设置里有滑轨圆点开关", (setPop?.textContent || "").includes("滑轨圆点"));
  const popRow = (label: string) =>
    (Array.from(setPop.querySelectorAll(".lsr-pop-row")) as any[]).find((r: any) =>
      r.textContent.includes(label)
    );
  (popRow("历史").querySelector(".lsr-pop-btn") as any).click();
  check("阅读设置里减历史本数生效", plugin.settings.historyLimit === 39, String(plugin.settings.historyLimit));
  (popRow("历史").querySelector(".lsr-pop-reset") as any).click();
  check("阅读设置里历史本数可恢复默认", plugin.settings.historyLimit === 40);
  const railToggle = popRow("滑轨圆点")?.querySelector(".lsr-pop-toggle");
  railToggle.click();
  check("阅读设置里关圆点生效", plugin.settings.railDots === false);
  railToggle.click();
  check("阅读设置里开圆点生效", plugin.settings.railDots === true);

  const statusToggles = [
    ["状态栏·字数", "statusChars", ".lsr-status-chars"],
    ["状态栏·全文进度", "statusOverall", ".lsr-status-pct"],
    ["状态栏·章节进度", "statusChapter", ".lsr-status-chapter"],
  ] as const;
  for (const [label, field, sel] of statusToggles) {
    const row = popRow(label);
    const toggle = row?.querySelector(".lsr-pop-toggle") as any;
    check(`阅读设置里有${label}开关`, !!toggle);
    toggle.click();
    check(`关闭${label}生效`, (plugin.settings as any)[field] === false);
    view.applyStatusSetting();
    check(`关闭${label}后状态栏项隐藏`, status.querySelector(sel).classList.contains("lsr-hidden"));
    toggle.click();
    view.applyStatusSetting();
    check(
      `重新打开${label}生效`,
      (plugin.settings as any)[field] === true && !status.querySelector(sel).classList.contains("lsr-hidden")
    );
  }
  btnByLabel("阅读设置").click(); // 关闭浮层

  // 重开：优先按「标题 + 偏移」还原
  plugin.history = [{ path: book.path, at: Date.now(), scroll: 1500, maxScroll: 3000, heading: ids[1], headingDy: 200 }];
  reader.scrollTop = 0;
  view.restoreProgress();
  check("重开按标题+偏移回到原处", reader.scrollTop === 1700, `scrollTop=${reader.scrollTop}`);

  // 标题找不到时按比例还原
  plugin.history = [{ path: book.path, at: Date.now(), scroll: 750, maxScroll: 1500, heading: "已删除的标题", headingDy: 0 }];
  reader.scrollTop = 0;
  view.restoreProgress();
  check("标题找不到时按滚动比例还原", reader.scrollTop === 1500, `scrollTop=${reader.scrollTop}`);

  reader.scrollTop = 1200;
  view.flushProgress();
  const saved = plugin.getReading(book.path);
  check("滚动时保存位置", saved.scroll === 1200 && saved.maxScroll === 3000, JSON.stringify(saved));
  check("保存时记录当前时间", saved.at > 0);

  // 历史浮层
  plugin.history = [
    { path: book.path, at: Date.now(), scroll: 1500, maxScroll: 3000, heading: "", headingDy: 0 },
    { path: other.path, at: Date.now() - 60000, scroll: 0, maxScroll: 1000, heading: "", headingDy: 0 },
  ];
  view.showHistory();
  const pop: any = view.contentEl.querySelector(".lsr-hist");
  check("阅读历史浮层已打开", !!pop);
  check("历史列出书名", (pop?.textContent || "").includes(book.title));
  check("历史显示阅读百分比", (pop?.textContent || "").includes("读到 50%"), pop?.textContent);
  const items = Array.from(pop.querySelectorAll(".lsr-hist-item")) as any[];
  check("历史条目数量正确", items.length === 2, String(items.length));
  items[1].click();
  check("点历史条目会打开对应书", plugin.opened?.path === other.path);

  view.showHistory();
  (view.contentEl.querySelector(".lsr-hist-clear") as any).click();
  check("清空历史生效", plugin.history.length === 0);

  // 插件侧的记录模型（真实方法）与样式
  const p: any = Object.create(LivingStonePlugin.prototype);
  p.history = [];
  p.recent = [];
  p.settings = mkSettings();
  p.saveSoon = () => {};
  p.rememberReading("x.md", { scroll: 10, maxScroll: 100 });
  p.rememberRecent("y.md");
  check("插件按路径回读进度", p.getReading("x.md").scroll === 10);
  check("最近阅读置顶", p.history[0].path === "y.md");
  p.clearHistory();
  check("插件可清空历史", p.history.length === 0);

  const css = fs.readFileSync("styles.css", "utf8");
  check(
    "样式里圆点与历史浮层都在",
    css.includes(".lsr-rail-dot") &&
      css.includes(".lsr-rail-dot.is-active") &&
      css.includes(".lsr-rail-dot:hover") &&
      css.includes(".lsr-rail-point") &&
      css.includes(".lsr-rail-line") &&
      css.includes(".lsr-rail-label") &&
      css.includes(".lsr-no-rail") &&
      css.includes(".lsr-hist-item")
  );
  check(
    "已移除 iPad 特判样式，改用统一的原生图标 + 文字兜底",
    !css.includes(".ls-icon-mask") &&
      !css.includes(".ls-tablet") &&
      css.includes(".ls-icon-fallback")
  );
}


// ============================================================ 5. 目录标题反转义
function testTocUnescape() {
  const p = prepare(
    "# 十字架的道－与主同死\\(己\\)\n\n正文一段。\n\n## 另一节\\(上\\)\n\n正文。\n",
    { exists: () => false }
  );
  check(
    "标题里的 \\(己\\) 在目录显示为 (己)",
    p.toc[0]?.text === "十字架的道－与主同死(己)",
    p.toc[0]?.text ?? "无目录"
  );
  check("反转义覆盖各级标题", p.toc[1]?.text === "另一节(上)", p.toc[1]?.text ?? "无目录");

  const q = prepare("第一章\\(上\\)\n\n正文。\n\n第二章\\(下\\)\n\n正文。", {
    exists: () => false,
  });
  check(
    "伪章节标题同样去掉转义",
    q.toc.length === 2 && q.toc.every((t) => !t.text.includes("\\")),
    q.toc.map((t) => t.text).join("|")
  );

  // 有些书的标题整行套 **，目录里不该出现星号（截图里的「**版权信息**」）
  const b = prepare(
    "# **版权信息**\n\n正文。\n\n# **02 专注力** **比勒陀利亚，20世纪70年代**\n\n正文。\n\n# 学龄儿童==应有的属灵教育==\n",
    { exists: () => false }
  );
  check(
    "目录去掉标题里的 ** 粗体标记",
    b.toc[0]?.text === "版权信息",
    b.toc[0]?.text ?? "无目录"
  );
  check(
    "多段粗体标记都去掉且保留中间空格",
    b.toc[1]?.text === "02 专注力 比勒陀利亚，20世纪70年代",
    b.toc[1]?.text ?? "无目录"
  );
  check("目录去掉 ==高亮== 标记", b.toc[2]?.text === "学龄儿童应有的属灵教育", b.toc[2]?.text ?? "无目录");
  check("清理后目录没有任何星号", b.toc.every((t) => !t.text.includes("*")));

  // 转义的星号要先反转义再保留，不能被当成定界符吃掉
  const e = prepare("# 字面\\*星号\\*说明\\(己\\)\n\n正文。\n", { exists: () => false });
  check(
    "转义星号保留、转义括号照常反转义",
    e.toc[0]?.text === "字面*星号*说明(己)",
    e.toc[0]?.text ?? "无目录"
  );
}


// ============================================================ 6. iPad 图标回退
// ============================================================ 7. 原生图标 + 文字兜底
function testIcons() {
  const el = document.createElement("span");
  setPluginIcon(el, "settings-2", "设置");
  check("走 Obsidian 原生 setIcon", el.getAttribute("data-icon") === "settings-2");
  check("注入 svg-icon", !!el.querySelector("svg.svg-icon"));
  check("有 svg 时不写文字", el.textContent === "");

  // 哨兵图标让 setIcon 不产生 svg：验证「取不到图标就退回文字，绝不空白」
  const fb = document.createElement("span");
  setPluginIcon(fb, "__no_svg__", "设置");
  check("无 svg 时写入文字兜底", fb.textContent === "设置");
  check("兜底按钮打上 ls-icon-fallback 类", fb.classList.contains("ls-icon-fallback"));

  const multi = document.createElement("span");
  setPluginIcon(multi, "__no_svg__", "在 Obsidian 中打开原文");
  check("多字兜底也完整写入", multi.textContent === "在 Obsidian 中打开原文");
}

(async () => {
  await testReader();
  testIndexCache();
  await testMultiRoot();
  await testRootNamesAndOrder();
  await testRootGroups();
  await testPathAutocomplete();
  await testMultiBookOpening();
  testIndexGuard();
  await testIgnoreFolders();
  await testIgnoreBooks();
  await testEmptyDirs();
  await testRootLevelBooks();
  await testLibPanel();
  await testReaderLayout();
  await testTocAnchor();
  await testLayoutSettings();
  testDocBannerAndUpdateSettings();
  testVersionCompare();
  await testUpdateFlow();
  await testDebugLogOff();
  testToolbarCss();
  testScopes();
  await testSidebarSearch();
  await testMultiKeyword();
  await testSearch();
  await testSearchRestart();
  await testCollapseAll();
  await testReadingFeatures();
  testTocUnescape();
  testIcons();
  console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`);
  process.exit(fails === 0 ? 0 : 1);
})();
