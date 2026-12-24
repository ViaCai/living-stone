// 阅读器 / 检索 / 书库 的 jsdom 回归测试
import * as fs from "fs";
import {
  Library,
  naturalCompare,
  normalizeIgnore,
  normalizeIgnoreBooks,
  normalizeRoots,
  rootDisplayName,
} from "../src/library";
import { LibrarySidebarView } from "../src/views/library";
import { ReaderView } from "../src/views/reader";
import { closePopup } from "../src/menu";
import { SearchPane } from "../src/views/search-pane";
import { DEFAULT_SETTINGS, TYPO_DEFAULTS } from "../src/types";
import LivingStonePlugin from "../src/main";
import { LibrarySettingTab } from "../src/settings";
import { buildSnippet, fullTextSearch, parseTerms, searchTitles, snippetParts } from "../src/search";
import { prepare } from "../src/markdown";
import { canRenderPlain, renderPlain } from "../src/plain-render";
import { fingerprintOf, MemoryRenderCache, RENDER_CACHE_VERSION } from "../src/render-cache";
import { MemoryMarksCache, decodeMarksCache, encodeMarksCache } from "../src/marks-cache";
import { setPluginIcon } from "../src/icons";
import { compareVersion } from "../src/update";
import { dlog, initDebug, isDebugEnabled, setDebugEnabled } from "../src/debug";
import { coverLink, plainPreview } from "../src/cover";
import { crc32, zipStore } from "../src/zip";
import { deliverFiles, packZip, safeName } from "../src/share";
import { OnboardingModal, onboardingSeenBefore } from "../src/onboarding";
import {
  decodeHistory,
  decodeIndex,
  decodeReadingNow,
  encodeHistory,
  encodeIndex,
  encodeReadingNow,
  fileDataStore,
  settingsForDisk,
} from "../src/persist";
import {
  decodeMarkTarget,
  encodeMarkTarget,
  noteKinds,
  removeFormatAt,
  scanFormats,
  wrapSelection,
} from "../src/annotate";
import { Platform, Setting, TFile } from "obsidian";
import { MemorySearchIndexStore, SearchIndex } from "../src/search-index";
import { MarksIndex } from "../src/marks-index";
import type { SearchIndexStatus } from "../src/search-index";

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
    revealedCurrent: 0,
    revealCurrentInLibrary() {
      this.revealedCurrent++;
    },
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
  check(
    "索引更新按钮收进「搜索」分组",
    !!tab.containerEl.querySelector(".ls-index-head .ls-index-update"),
    tab.containerEl.querySelector(".ls-index-head")?.textContent || ""
  );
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
  const flatRows = (v: any) => Array.from(v.contentEl.querySelectorAll(".lsb-window > .lsb-vrow")) as any[];
  const libs = flatRows(view).filter((r) => r.getAttribute("data-row") === "lib");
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
  const kidNames = (v: any, i: number) =>
    flatRows(v)
      .filter((r) => r.getAttribute("data-row") === "dir" &&
        r.getAttribute("data-depth") === "1" && r.getAttribute("data-root-index") === String(i))
      .map((r) => r.querySelector(".lsb-dir-name")?.textContent)
      .join("|");
  check("书库名下面是各自的分类", kidNames(view, 0) === "01 圣经|02 书报" && kidNames(view, 1) === "03 文学", `${kidNames(view, 0)} / ${kidNames(view, 1)}`);
  libs[1].click();
  check(
    "书库名可单独折叠",
    flatRows(view).filter((r) => r.getAttribute("data-row") === "lib")[1]?.classList.contains("is-open") === false &&
      flatRows(view).filter((r) => r.getAttribute("data-row") === "lib")[0]?.classList.contains("is-open") === true &&
      kidNames(view, 1) === ""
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
  const g3 = flatRows(v3).filter((r) => r.getAttribute("data-row") === "lib");
  check("老用户升级后书库名默认展开", g3.length === 2 && g3.every((g) => g.classList.contains("is-open")));
  check("升级标记已写入", p3.settings.rootGroupsInitialized === true);
  p3.settings.expanded = [];
  const v4: any = new LibrarySidebarView({ app: p3.app } as any, p3);
  document.body.appendChild(v4.contentEl);
  await v4.onOpen();
  const g4 = flatRows(v4).filter((r) => r.getAttribute("data-row") === "lib");
  check("用户全部折叠后重载保持折叠", g4.length === 2 && g4.every((g) => !g.classList.contains("is-open")));

  // 新装：默认不预置书库，侧栏要引导用户自己添加，而不是报「路径下没有文档」
  check(
    "新装默认不带书库",
    DEFAULT_SETTINGS.dataRoots.length === 0 && DEFAULT_SETTINGS.dataRoot === "",
    JSON.stringify(DEFAULT_SETTINGS.dataRoots)
  );
  const { plugin: p5 } = mkIgnorePlugin(paths, { dataRoots: [], dataRoot: "" });
  const v5: any = new LibrarySidebarView({ app: p5.app } as any, p5);
  document.body.appendChild(v5.contentEl);
  await v5.onOpen();
  const empty5 = v5.contentEl.querySelector(".lsb-empty-nolib") as any;
  check("没有书库时给出添加引导", !!empty5 && /还没有添加书库/.test(empty5.textContent || ""));
  check("没有书库时不误报「下没有 Markdown」", !/下没有 Markdown/.test(v5.contentEl.textContent || ""));
  const add5 = empty5?.querySelector(".lsb-empty-btn") as any;
  check("引导里有「添加书库」按钮", !!add5 && add5.textContent === "添加书库");
  add5?.click();
  check(
    "点「添加书库」直接弹出书库管理浮窗",
    !!document.querySelector(".lsb-libpop .lsb-libpanel-add-path")
  );
  (document.querySelector(".lsb-libpop") as any)?.remove();

  // 书名筛选结果：按书库 → 分类分组，每层都能收起，且不再截断前 300 篇
  view.libFilter = ".md";
  view.render();
  const fRoots = Array.from(view.contentEl.querySelectorAll(".lsb-filter-root")) as any[];
  const fRootNames = fRoots.map((r) => r.querySelector(".lsb-dir-name")?.textContent).join("|");
  check("筛选结果按书库顺序分组", fRoots.length === 2 && fRootNames === "主库|副库", fRootNames);
  const fCats = Array.from(view.contentEl.querySelectorAll(".lsb-filter-cat")) as any[];
  const fCatNames = fCats.map((c) => c.querySelector(".lsb-dir-name")?.textContent).join("|");
  check("筛选结果按分类分组", fCatNames === "01 圣经|02 书报|03 文学", fCatNames);
  check(
    "筛选结果列出全部命中",
    view.contentEl.querySelectorAll(".lsb-filter-book").length === 3,
    String(view.contentEl.querySelectorAll(".lsb-filter-book").length)
  );
  fCats[0].click();
  check("分类可收起", fCats[0].nextElementSibling.classList.contains("lsb-hidden"));
  fCats[0].click();
  check("分类可展开", !fCats[0].nextElementSibling.classList.contains("lsb-hidden"));
  fRoots[1].click();
  check(
    "书库分组可收起且不影响另一库",
    fRoots[1].nextElementSibling.classList.contains("lsb-hidden") &&
      !fRoots[0].nextElementSibling.classList.contains("lsb-hidden")
  );
}

// ============================================================ 1b-3b. 筛选命中很多时分批渲染
async function testFlatFilterPaging() {
  const paths: string[] = [];
  for (let i = 0; i < 260; i++) {
    const root = i < 130 ? "书库" : "另一个库";
    // 一个大类吃掉大半命中：收起它之后，别挡住别的类
    const cat = i < 170 ? "01 分类" : "02 分类";
    const title = i < 200 ? `命中 ${i}` : `书 ${i}`;
    paths.push(`${root}/${cat}/${title}.md`);
  }
  const { plugin } = mkIgnorePlugin(paths, {
    dataRoots: ["书库", "另一个库"],
    dataRootNames: ["主库", "副库"],
  });
  const view: any = new LibrarySidebarView({ app: plugin.app } as any, plugin);
  document.body.appendChild(view.contentEl);
  await view.onOpen();

  const input = view.contentEl.querySelector(".lsb-filter-input") as any;
  const rows = () => view.contentEl.querySelectorAll(".lsb-filter-book").length;
  const cats = () => Array.from(view.contentEl.querySelectorAll(".lsb-filter-cat")) as any[];
  const headText = () => view.contentEl.querySelector(".lsb-flat-head")?.textContent || "";
  input.value = "命中";
  input.dispatchEvent(new window.Event("input"));
  check("所有分类默认展开", cats().length === 3 && rows() === 60, String(rows()));
  check("总数与分类数一眼可见", /找到 200 篇 · 3 类/.test(headText()), headText());
  const first = cats()[0];
  const second = cats()[1];
  const third = cats()[2];
  const marks = () => Array.from(view.contentEl.querySelectorAll(".ls-hit")) as any[];
  check(
    "命中的关键词被高亮标出",
    marks().length === rows() && marks().every((m) => m.textContent === "命中"),
    `marks=${marks().length} rows=${rows()}`
  );
  check("每组先画前 20 本", first.nextElementSibling.querySelectorAll(".lsb-filter-book").length === 20);
  check(
    "组末可继续加载本类",
    (first.nextElementSibling.querySelector(".lsb-more")?.textContent || "").includes("剩余 110 本"),
    first.nextElementSibling.querySelector(".lsb-more")?.textContent
  );

  // 收起大组只清掉它自己的书行，其他组的书仍然直接可见
  first.click();
  check("收起大组清掉它自己的书行", rows() === 40, String(rows()));
  check(
    "其他组仍直接显示",
    second.nextElementSibling.querySelectorAll(".lsb-filter-book").length === 20 &&
      third.nextElementSibling.querySelectorAll(".lsb-filter-book").length === 20 &&
      !second.nextElementSibling.classList.contains("lsb-hidden")
  );
  (second.nextElementSibling.querySelector(".lsb-more") as any).click();
  check("加载本类不影响别组", second.nextElementSibling.querySelectorAll(".lsb-filter-book").length === 40 && rows() === 60, String(rows()));

  // 再展开大组，它按自己的加载量重建
  first.click();
  check("重新展开仍从 20 本开始", first.nextElementSibling.querySelectorAll(".lsb-filter-book").length === 20 && rows() === 80, String(rows()));
  (first.nextElementSibling.querySelector(".lsb-more") as any).click();
  check("本类继续显示追加到 40 本", first.nextElementSibling.querySelectorAll(".lsb-filter-book").length === 40 && rows() === 100, String(rows()));
  check("小类不受影响", third.nextElementSibling.querySelectorAll(".lsb-filter-book").length === 20);

  // 换词后各类的加载量重置
  input.value = "命中 25";
  input.dispatchEvent(new window.Event("input"));
  check("换词后回到每组 20 本", rows() === 1 && /找到 1 篇 · 1 类/.test(headText()), headText());
  check(
    "多个关键词分别高亮",
    marks().length === 2 && marks().map((m) => m.textContent).join("|") === "命中|25",
    marks().map((m) => m.textContent).join("|")
  );
  view.contentEl.remove();
}

// ============================================================ 1b-3b. 更多菜单：定位与删除
async function testDeleteAndReveal() {
  const paths = ["书库/分类/甲.md", "书库/分类/乙.md", "书库/其他/丙.md"];
  const { plugin } = mkIgnorePlugin(paths);
  const files: any[] = plugin.app.vault.getFiles();
  const folders: any[] = ["书库", "书库/分类", "书库/其他"].map((p) => ({
    path: p,
    children: files.filter((f) => f.path.startsWith(p + "/")),
  }));
  plugin.app.vault.getAbstractFileByPath = (p: string) =>
    files.find((f) => f.path === p) ?? folders.find((f) => f.path === p) ?? null;
  const trashed: string[] = [];
  plugin.app.vault.trash = async (f: any) => {
    trashed.push(f.path);
  };
  // 文件列表内部条目：展开父目录 + 给目标行加闪一下的类；定位绝不能打开文件
  const expanded: string[] = [];
  const targetEl = document.createElement("div");
  document.body.appendChild(targetEl);
  const targetItem: any = {
    selfEl: targetEl,
    parent: {
      setCollapsed: (v: boolean) => {
        if (!v) expanded.push("书库/分类");
      },
    },
  };
  plugin.app.workspace.getLeavesOfType = (type: string) =>
    type === "file-explorer"
      ? [{ view: { fileItems: { "书库/分类/甲.md": targetItem } }, containerEl: document.createElement("div") }]
      : [];
  let opened = "";
  plugin.app.workspace.openLinkText = (p: string) => {
    opened = p;
  };
  const view: any = new LibrarySidebarView({ app: plugin.app } as any, plugin);
  document.body.appendChild(view.contentEl);
  await view.onOpen();

  const anchor = document.createElement("button");
  document.body.appendChild(anchor);
  const clickItem = (pop: any, label: string) => {
    const item = (Array.from(pop.querySelectorAll(".ls-pop-item")) as any[]).find((i: any) =>
      (i.textContent || "").includes(label)
    );
    check(`菜单里有「${label}」`, !!item, pop?.textContent);
    item?.click();
  };
  const openBook = () => {
    (view as any).openBookMenu(
      anchor,
      plugin.library.books.find((b: any) => b.path === "书库/分类/甲.md")
    );
    return document.querySelector(".ls-pop") as any;
  };

  let pop = openBook();
  check(
    "书行菜单同时提供定位与删除",
    (pop?.textContent || "").includes("在文件列表中定位") &&
      (pop?.textContent || "").includes("删除这本书"),
    pop?.textContent
  );
  const bookLabels = Array.from(pop.querySelectorAll(".ls-pop-item")).map((i: any) => i.textContent || "");
  check("删除是书行菜单的最后一项", bookLabels[bookLabels.length - 1].includes("删除这本书"), bookLabels.join("|"));
  clickItem(pop, "在文件列表中定位");
  check(
    "定位到文件列表对应文件（展开父目录并高亮）",
    expanded.join(",") === "书库/分类" && targetEl.classList.contains("ls-reveal-flash"),
    `${expanded.join(",")} / ${targetEl.className}`
  );
  check("定位不会打开文件正文", opened === "", opened);

  pop = openBook();
  clickItem(pop, "删除这本书");
  check("删除前弹出二次确认", !!document.querySelector(".ls-confirm-title"));
  check(
    "确认文案说明数量与恢复方式",
    (document.querySelector(".ls-confirm-msg")?.textContent || "").includes("回收站"),
    document.querySelector(".ls-confirm-msg")?.textContent
  );
  (Array.from(document.querySelectorAll(".ls-confirm-btn")) as any[]).find(
    (b: any) => b.textContent === "取消"
  )?.click();
  await waitUntil(() => !document.querySelector(".ls-confirm-title"));
  check("取消后没有删除文件", trashed.length === 0, trashed.join(","));

  pop = openBook();
  clickItem(pop, "删除这本书");
  (document.querySelector(".ls-confirm-btn.mod-warning") as any)?.click();
  await waitUntil(() => trashed.length === 1);
  check("确认后把书移入回收站", trashed[0] === "书库/分类/甲.md", trashed.join(","));

  const node = plugin.library.buildTree().children.find((n) => n.name === "分类");
  (view as any).openDirMenu(anchor, node, "书库");
  pop = document.querySelector(".ls-pop") as any;
  check(
    "分类菜单提供定位与整类删除",
    (pop?.textContent || "").includes("删除整个分类") &&
      (pop?.textContent || "").includes("在文件列表中定位"),
    pop?.textContent
  );
  const dirLabels = Array.from(pop.querySelectorAll(".ls-pop-item")).map((i: any) => i.textContent || "");
  check("删除是分类菜单的最后一项", dirLabels[dirLabels.length - 1].includes("删除整个分类"), dirLabels.join("|"));
  check("整类删除提示连文件夹一起删", dirLabels[dirLabels.length - 1].includes("文件夹"), dirLabels.join("|"));
  clickItem(pop, "删除整个分类");
  check("整类删除也要二次确认", !!document.querySelector(".ls-confirm-msg"));
  check(
    "确认文案说明整个文件夹与里面所有文件都会删",
    (document.querySelector(".ls-confirm-msg")?.textContent || "").includes("整个文件夹") &&
      (document.querySelector(".ls-confirm-msg")?.textContent || "").includes("所有文件"),
    document.querySelector(".ls-confirm-msg")?.textContent
  );
  (document.querySelector(".ls-confirm-btn.mod-warning") as any)?.click();
  await waitUntil(() => trashed.length === 2);
  check(
    "整类删除移走整个文件夹（不是逐篇删 md）",
    trashed.length === 2 && trashed[1] === "书库/分类",
    trashed.join(",")
  );

  view.contentEl.remove();
  anchor.remove();
  targetEl.remove();
}

// ============================================================ 1b-3d. 重命名
async function testRename() {
  const paths = ["书库/分类/甲.md", "书库/分类/乙.md"];
  const { plugin } = mkIgnorePlugin(paths, {}, ["书库/分类"]);
  const files: any[] = plugin.app.vault.getFiles();
  const folder: any = { path: "书库/分类", children: files };
  plugin.app.vault.getAbstractFileByPath = (p: string) =>
    files.find((f) => f.path === p) ?? (folder.path === p ? folder : null);
  const calls: string[] = [];
  (plugin.app as any).fileManager = {
    renameFile: async (f: any, p: string) => {
      calls.push(`${f.path}→${p}`);
      f.path = p;
    },
  };
  const view: any = new LibrarySidebarView({ app: plugin.app } as any, plugin);
  document.body.appendChild(view.contentEl);
  await view.onOpen();
  const anchor = document.createElement("button");
  document.body.appendChild(anchor);
  const submit = () => (document.querySelector(".ls-confirm-btn.mod-cta") as any)?.click();
  const err = () => document.querySelector(".ls-confirm-err")?.textContent ?? "";

  view.openBookMenu(anchor, plugin.library.books.find((b: any) => b.path === "书库/分类/甲.md"));
  check("书行菜单提供重命名", (document.querySelector(".ls-pop")?.textContent || "").includes("重命名"));

  view.renameBook(plugin.library.books.find((b: any) => b.path === "书库/分类/甲.md"));
  const input = document.querySelector(".ls-prompt-input") as any;
  check("重命名弹窗预填原文件名（不含扩展名）", input?.value === "甲", String(input?.value));
  input.value = "甲:非法";
  submit();
  check("文件名里的非法字符当场拦下", err().includes("不能用"), err());
  check("非法名字不会提交", calls.length === 0, calls.join(","));
  input.value = "甲 改名";
  submit();
  await waitUntil(() => calls.length === 1);
  check(
    "重命名书改的是同目录的 md",
    calls[0] === "书库/分类/甲.md→书库/分类/甲 改名.md",
    calls[0]
  );

  // 撞名：目标位置已经有这个文件
  calls.length = 0;
  view.renameBook(plugin.library.books.find((b: any) => b.path === "书库/分类/乙.md"));
  const dup = document.querySelector(".ls-prompt-input") as any;
  dup.value = "甲 改名";
  submit();
  check("同名文件会被拦下", err().includes("同名"), err());
  check("撞名不会提交", calls.length === 0, calls.join(","));
  // 关掉没提交的弹窗，别把下一个弹窗的输入框搞混
  (Array.from(document.querySelectorAll(".ls-confirm-btn")) as any[])
    .find((b: any) => b.textContent === "取消")
    ?.click();
  await waitUntil(() => !document.querySelector(".ls-prompt-input"));

  // 文件夹重命名：只换最后一段，子文件跟着走
  calls.length = 0;
  const node = plugin.library.buildTree().children.find((n) => n.name === "分类");
  view.openDirMenu(anchor, node, "书库");
  check(
    "目录菜单提供重命名",
    (document.querySelector(".ls-pop")?.textContent || "").includes("重命名文件夹")
  );
  closePopup();
  view.renameFolder(node, "书库");
  const finput = document.querySelector(".ls-prompt-input") as any;
  check("文件夹重命名预填目录名", finput?.value === "分类", String(finput?.value));
  finput.value = "分类2";
  submit();
  await waitUntil(() => calls.length === 1);
  check("重命名文件夹只改路径最后一段", calls[0] === "书库/分类→书库/分类2", calls[0]);

  // 改名后，我们自己存的路径（阅读进度 / 正在阅读清单）也要跟着搬
  const fake: any = {
    history: [
      { path: "书库/分类/甲.md", at: 1, scroll: 0, maxScroll: 0, headingDy: 0, heading: "" },
      { path: "书库/其他/丙.md", at: 2, scroll: 0, maxScroll: 0, headingDy: 0, heading: "" },
    ],
    recent: [],
    settings: { readingNow: ["书库/分类/甲.md", "书库/其他/丙.md"] },
    saveSoon: () => {},
    markCurrentBook: () => {},
    app: { workspace: { getLeavesOfType: () => [] } },
  };
  (LivingStonePlugin.prototype as any).handleRename.call(fake, "书库/分类", "书库/分类2");
  check("文件夹改名后阅读进度跟着搬", fake.history[0].path === "书库/分类2/甲.md", fake.history[0].path);
  check("改名不影响无关记录", fake.history[1].path === "书库/其他/丙.md", fake.history[1].path);
  check(
    "正在阅读清单同步改名",
    fake.settings.readingNow[0] === "书库/分类2/甲.md" && fake.settings.readingNow[1] === "书库/其他/丙.md",
    fake.settings.readingNow.join(",")
  );
  (LivingStonePlugin.prototype as any).handleRename.call(fake, "书库/分类2/甲.md", "书库/分类2/甲 改名.md");
  check("单篇改名只换那一条", fake.history[0].path === "书库/分类2/甲 改名.md", fake.history[0].path);
  check(
    "单篇改名同步正在阅读",
    fake.settings.readingNow[0] === "书库/分类2/甲 改名.md",
    fake.settings.readingNow.join(",")
  );

  // 阅读器正开着这本身时，路径也要跟着换（不重新加载正文）
  const rv: any = new ReaderView({ app: plugin.app } as any, plugin);
  (rv as any).currentBook = {
    path: "书库/分类/甲.md",
    rel: "分类/甲.md",
    cat: "分类",
    group: "",
    title: "甲",
    size: 0,
    mtime: 0,
  };
  rv.retargetPath("书库/分类", "书库/分类2");
  check("阅读器路径跟着文件夹改名", rv.getState().path === "书库/分类2/甲.md", rv.getState().path);
  check(
    "阅读器标题不变",
    (rv.contentEl.querySelector(".lsr-crumb")?.textContent || "") === "甲",
    rv.contentEl.querySelector(".lsr-crumb")?.textContent
  );
  rv.retargetPath("书库/别的目录", "书库/别的目录2");
  check("无关改名不会动阅读器", rv.getState().path === "书库/分类2/甲.md", rv.getState().path);

  view.contentEl.remove();
  anchor.remove();
}

// ============================================================ 1b-3c. 定位时标出目标并从长列表里滚到可见处
function testRevealScrollAndFolder() {
  const { plugin } = mkIgnorePlugin(["书库/分类/甲.md", "书库/分类/乙.md"], {}, ["书库/分类"]);
  plugin.app.vault.getAbstractFileByPath = (p: string) =>
    ["书库/分类/甲.md", "书库/分类/乙.md", "书库/分类"].includes(p) ? { path: p } : null;

  const scroller = document.createElement("div");
  scroller.style.overflowY = "auto";
  Object.defineProperty(scroller, "clientHeight", { value: 300, configurable: true });
  scroller.getBoundingClientRect = () =>
    ({ top: 0, bottom: 300, left: 0, right: 100, height: 300, width: 100 } as DOMRect);
  document.body.appendChild(scroller);
  const inner = document.createElement("div");
  inner.style.minHeight = "4000px";
  scroller.appendChild(inner);
  const fileEl = document.createElement("div");
  fileEl.getBoundingClientRect = () =>
    ({ top: 1800, bottom: 1822, left: 0, right: 100, height: 22, width: 100 } as DOMRect);
  inner.appendChild(fileEl);
  const folderEl = document.createElement("div");
  folderEl.getBoundingClientRect = () =>
    ({ top: 3000, bottom: 3022, left: 0, right: 100, height: 22, width: 100 } as DOMRect);
  inner.appendChild(folderEl);

  const fileItem: any = {
    selfEl: fileEl,
    parent: { selfEl: folderEl, setCollapsed: () => {}, parent: null },
  };
  const folderItem: any = { selfEl: folderEl, setCollapsed: () => {}, parent: null };
  const explorerEl = document.createElement("div");
  const revealed: string[] = [];
  const focused: string[] = [];
  plugin.app.workspace.getLeavesOfType = (type: string) =>
    type === "file-explorer"
      ? [
          {
            view: {
              fileItems: { "书库/分类/甲.md": fileItem, "书库/分类": folderItem },
              containerEl: explorerEl,
              revealInFolder: (f: any) => revealed.push(f.path),
              tree: {
                setFocusedItem: (it: any, scroll: boolean) =>
                  focused.push(`${it === fileItem ? "file" : "folder"}:${scroll}`),
              },
            },
            containerEl: explorerEl,
          },
        ]
      : [];

  const view: any = new LibrarySidebarView({ app: plugin.app } as any, plugin);
  document.body.appendChild(view.contentEl);

  // 直接调私有方法，避开 rAF 重试造成的异步交错
  (view as any).revealInFiles("书库/分类/甲.md", "甲");
  check("定位把目标文件标出", fileEl.classList.contains("ls-reveal-flash"));
  check("定位把父文件夹也标出", folderEl.classList.contains("ls-reveal-parent"));
  check("长列表里把目标文件滚到中央", scroller.scrollTop === 1661, String(scroller.scrollTop));
  check("先用文件列表自带的 reveal 展开目标", revealed.join(",") === "书库/分类/甲.md", revealed.join(","));
  check("聚焦目标时要求滚动进视野", focused.join(",") === "file:true", focused.join(","));

  scroller.scrollTop = 0;
  (view as any).revealInFiles("书库/分类", "分类", true);
  check("定位文件夹时文件夹是主标记", folderEl.classList.contains("ls-reveal-flash"));
  check("切到文件夹后不再留父级标记", !folderEl.classList.contains("ls-reveal-parent"));
  check("文件夹定位也滚到可见处", scroller.scrollTop === 2861, String(scroller.scrollTop));
  check("文件夹也走内置 reveal", revealed.join(",") === "书库/分类/甲.md,书库/分类", revealed.join(","));

  // 目标还没被虚拟列表渲染出来时，也必须先把容器滚到估算位置
  scroller.scrollTop = 0;
  const detachedEl = document.createElement("div");
  const detachedItem: any = { selfEl: detachedEl, parent: null };
  plugin.app.workspace.getLeavesOfType = (type: string) =>
    type === "file-explorer"
      ? [
          {
            view: {
              fileItems: {
                "书库/分类/甲.md": fileItem,
                "书库/分类": folderItem,
                "书库/分类/乙.md": detachedItem,
              },
              containerEl: scroller,
            },
            containerEl: explorerEl,
          },
        ]
      : [];
  (view as any).revealInFiles("书库/分类/乙.md", "乙");
  check("目标未渲染时先估算滚动", scroller.scrollTop === 3850, String(scroller.scrollTop));

  view.contentEl.remove();
  scroller.remove();
}

// ============================================================ 1b-3d. 连续定位：旧重试不能挤走新目标
async function testRevealConsecutive() {
  const paths = ["书库/分类/A.md", "书库/分类/B.md"];
  const { plugin } = mkIgnorePlugin(paths);
  plugin.app.vault.getAbstractFileByPath = (p: string) =>
    paths.includes(p) ? { path: p } : null;

  const scroller = document.createElement("div");
  scroller.style.overflowY = "auto";
  Object.defineProperty(scroller, "clientHeight", { value: 300, configurable: true });
  scroller.getBoundingClientRect = () =>
    ({ top: 0, bottom: 300, left: 0, right: 100, height: 300, width: 100 } as DOMRect);
  document.body.appendChild(scroller);
  const inner = document.createElement("div");
  inner.style.minHeight = "4000px";
  scroller.appendChild(inner);
  // rect 随 scrollTop 变化，贴近真实浏览器
  const elA = document.createElement("div");
  elA.getBoundingClientRect = () => {
    const top = 1000 - scroller.scrollTop;
    return { top, bottom: top + 22, left: 0, right: 100, height: 22, width: 100 } as DOMRect;
  };
  inner.appendChild(elA);
  const elB = document.createElement("div");
  elB.getBoundingClientRect = () => {
    const top = 3000 - scroller.scrollTop;
    return { top, bottom: top + 22, left: 0, right: 100, height: 22, width: 100 } as DOMRect;
  };
  inner.appendChild(elB);
  plugin.app.workspace.getLeavesOfType = (type: string) =>
    type === "file-explorer"
      ? [
          {
            view: {
              fileItems: {
                [paths[0]]: { selfEl: elA, parent: null },
                [paths[1]]: { selfEl: elB, parent: null },
              },
              containerEl: scroller,
            },
            containerEl: scroller,
          },
        ]
      : [];

  const view: any = new LibrarySidebarView({ app: plugin.app } as any, plugin);
  document.body.appendChild(view.contentEl);

  (view as any).revealInFiles(paths[0], "A");
  check("第一次定位到 A", scroller.scrollTop === 861, String(scroller.scrollTop));
  (view as any).revealInFiles(paths[1], "B");
  check("第二次定位到 B", scroller.scrollTop === 2861, String(scroller.scrollTop));

  // 上一轮还有 80/220/500ms 的重试在排队，不能让它们把视图滚回 A
  await new Promise((r) => setTimeout(r, 650));
  check("旧重试不会把新目标挤走", scroller.scrollTop === 2861, String(scroller.scrollTop));
  check("新目标保持标记", elB.classList.contains("ls-reveal-flash"));
  check("旧目标标记已清掉", !elA.classList.contains("ls-reveal-flash"));

  view.contentEl.remove();
  scroller.remove();
}

// ============================================================ 1b-3e. 首次定位：虚拟列表的行/条目晚一拍才出现
async function testRevealFirstClick() {
  const path = "书库/分类/甲.md";
  const { plugin } = mkIgnorePlugin([path]);
  plugin.app.vault.getAbstractFileByPath = (p: string) => (p === path ? { path } : null);
  const scroller = document.createElement("div");
  scroller.style.overflowY = "auto";
  Object.defineProperty(scroller, "clientHeight", { value: 300, configurable: true });
  scroller.getBoundingClientRect = () =>
    ({ top: 0, bottom: 300, left: 0, right: 100, height: 300, width: 100 } as DOMRect);
  document.body.appendChild(scroller);
  const inner = document.createElement("div");
  inner.style.minHeight = "4000px";
  scroller.appendChild(inner);
  const freshEl = document.createElement("div");
  freshEl.getBoundingClientRect = () => {
    const top = 1800 - scroller.scrollTop;
    return { top, bottom: top + 22, left: 0, right: 100, height: 22, width: 100 } as DOMRect;
  };
  inner.appendChild(freshEl);

  // 第一次点定位时 fileItems 里还没有条目，内置 reveal 之后才补上
  const explorer: any = { fileItems: {}, containerEl: scroller };
  explorer.revealInFolder = () => {
    explorer.fileItems[path] = { selfEl: freshEl, parent: null };
  };
  plugin.app.workspace.getLeavesOfType = (type: string) =>
    type === "file-explorer" ? [{ view: explorer, containerEl: scroller }] : [];

  const view: any = new LibrarySidebarView({ app: plugin.app } as any, plugin);
  document.body.appendChild(view.contentEl);
  (view as any).revealInFiles(path, "甲");
  check("首次定位能标记随后出现的行", freshEl.classList.contains("ls-reveal-flash"));
  check("首次定位也能滚到目标行", scroller.scrollTop === 1661, String(scroller.scrollTop));

  // 另一种常见情况：条目早就在，但虚拟列表把行元素换掉了
  freshEl.classList.remove("ls-reveal-flash");
  scroller.scrollTop = 0;
  const staleEl = document.createElement("div");
  const newerEl = document.createElement("div");
  newerEl.getBoundingClientRect = () =>
    ({ top: 900 - scroller.scrollTop, bottom: 922 - scroller.scrollTop, left: 0, right: 100, height: 22, width: 100 } as DOMRect);
  inner.appendChild(newerEl);
  explorer.fileItems[path] = { selfEl: staleEl, parent: null };
  explorer.revealInFolder = () => {
    explorer.fileItems[path].selfEl = newerEl;
  };
  (view as any).revealInFiles(path, "甲");
  check("行元素被虚拟列表替换后标在新行上", newerEl.classList.contains("ls-reveal-flash"));
  check("旧行不会留下高亮", !staleEl.classList.contains("ls-reveal-flash"));

  view.contentEl.remove();
  scroller.remove();
}

// ============================================================ 1b-3f. 首次启动：文件列表视图还在占位，晚一步才建好
async function testRevealExplorerAppearsLater() {
  const path = "书库/分类/甲.md";
  const { plugin } = mkIgnorePlugin([path]);
  plugin.app.vault.getAbstractFileByPath = (p: string) => (p === path ? { path } : null);

  const scroller = document.createElement("div");
  scroller.style.overflowY = "auto";
  Object.defineProperty(scroller, "clientHeight", { value: 300, configurable: true });
  scroller.getBoundingClientRect = () =>
    ({ top: 0, bottom: 300, left: 0, right: 100, height: 300, width: 100 } as DOMRect);
  document.body.appendChild(scroller);
  const inner = document.createElement("div");
  inner.style.minHeight = "4000px";
  scroller.appendChild(inner);
  const fileEl = document.createElement("div");
  fileEl.getBoundingClientRect = () => {
    const top = 1800 - scroller.scrollTop;
    return { top, bottom: top + 22, left: 0, right: 100, height: 22, width: 100 } as DOMRect;
  };
  inner.appendChild(fileEl);

  // 刚启动时这个 leaf 的 view 还是占位对象：没有 fileItems，也没有行元素
  const leaf: any = { view: {}, containerEl: scroller };
  plugin.app.workspace.getLeavesOfType = (type: string) =>
    type === "file-explorer" ? [leaf] : [];

  const view: any = new LibrarySidebarView({ app: plugin.app } as any, plugin);
  document.body.appendChild(view.contentEl);
  (view as any).revealInFiles(path, "甲");
  check("文件列表还没建好时先不标亮", !fileEl.classList.contains("ls-reveal-flash"));

  // 侧栏真正切过去、视图建起来了：leaf.view 被替换成真正的文件列表
  await new Promise((r) => setTimeout(r, 100));
  leaf.view = {
    fileItems: { [path]: { selfEl: fileEl, parent: null } },
    containerEl: scroller,
    revealInFolder: () => {},
  };

  await new Promise((r) => setTimeout(r, 200));
  check(
    "文件列表晚一步建好时，第一次点击也能定位并标亮",
    fileEl.classList.contains("ls-reveal-flash"),
    fileEl.className
  );
  check("…并且滚到目标位置", scroller.scrollTop === 1661, String(scroller.scrollTop));

  view.contentEl.remove();
  scroller.remove();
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
    ev.button = 0;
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

  // 手指滑动视为滚动：取消长按，松手后若 WebView 还补发 click 也不能切书 / 开菜单
  plugin.newTabOpened = null;
  plugin.opened = null;
  pointer(genesis, "pointerdown");
  pointer(genesis, "pointermove", 80, 80);
  await new Promise((r) => window.setTimeout(r, 480));
  pointer(genesis, "pointerup");
  genesis.click();
  check("滑动取消长按，松手后补发的 click 不切书", plugin.newTabOpened === null && plugin.opened === null);
  // 重新点一下（新的手势）仍正常切换
  pointer(genesis, "pointerdown");
  pointer(genesis, "pointerup");
  genesis.click();
  check("滑动后重新轻点仍能切书", plugin.newTabOpened === null && plugin.opened?.path === "书库/01 圣经/创世记.md");

  // 手指按住时列表开始滚动：长按计时作废，滚动后紧接的 click 也不切书
  plugin.newTabOpened = null;
  plugin.opened = null;
  const treeEl = view.contentEl.querySelector(".lsb-tree") as any;
  pointer(genesis, "pointerdown");
  treeEl.dispatchEvent(new window.Event("scroll"));
  await new Promise((r) => window.setTimeout(r, 480));
  pointer(treeEl, "pointerup");
  const reRow = view.contentEl.querySelector('.lsb-book[data-path="书库/01 圣经/创世记.md"]') as any;
  reRow.click();
  check("滚动中不触发长按、滚动后的 click 不切书", plugin.newTabOpened === null && plugin.opened === null);

  // 右键 = 行末「更多」按钮，不再另开标签页
  plugin.newTabOpened = null;
  const exodusNow = view.contentEl.querySelector('.lsb-book[data-path="书库/01 圣经/出埃及记.md"]') as any;
  exodusNow.dispatchEvent(new window.Event("contextmenu", { bubbles: true, cancelable: true }));
  const cmMenu = document.querySelector(".ls-pop") as any;
  check(
    "右键弹出书行的更多菜单",
    !!cmMenu &&
      (cmMenu.textContent || "").includes("删除这本书") &&
      plugin.newTabOpened === null,
    cmMenu?.textContent ?? "无菜单"
  );
  closePopup();

  const dirRow = Array.from(view.contentEl.querySelectorAll(".lsb-dir")).find(
    (r: any) => (r.querySelector(".lsb-dir-name")?.textContent || "") === "01 圣经"
  ) as any;
  check("书库里有分类行供右键测试", !!dirRow);
  dirRow?.dispatchEvent(new window.Event("contextmenu", { bubbles: true, cancelable: true }));
  const dirCm = document.querySelector(".ls-pop") as any;
  check(
    "右键分类行弹出和更多按钮一样的菜单",
    !!dirCm && (dirCm.textContent || "").includes("删除整个分类"),
    dirCm?.textContent ?? "无菜单"
  );
  closePopup();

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
  let recent: unknown = b;
  real.app.workspace.getMostRecentLeaf = () => recent;
  check("优先切到当前激活的阅读器标签", real.preferredReaderLeaf([a, b]) === b);
  recent = null;
  real.lastReaderLeaf = a;
  check("没有激活标签时用最近阅读的那个", real.preferredReaderLeaf([a, b]) === a);
  real.lastReaderLeaf = null;
  check("兜底才是第一个标签", real.preferredReaderLeaf([a, b]) === a);
  recent = b;
  real.app.workspace.getLeavesOfType = () => [a, b];
  check("activeReaderPath 报出当前书名", real.activeReaderPath() === "b");
}

// ============================================================ 1c. 检索范围多选
async function testScopes() {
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

  // 没有书库时，搜索页也要指路，别只说「输入关键词检索」
  const { plugin: noLibPlugin } = mkIgnorePlugin(PATHS, { dataRoots: [], dataRoot: "" });
  const noLibView: any = new SearchPane(noLibPlugin);
  const noLibHost = document.createElement("div");
  document.body.appendChild(noLibHost);
  noLibView.mount(noLibHost);
  check(
    "没有书库时搜索页提示先添加书库",
    /还没有添加书库/.test(noLibHost.textContent || ""),
    (noLibHost.textContent || "").slice(0, 40)
  );
  noLibView.unmount();
  noLibHost.remove();

  // 侧栏把「范围」图标按钮放在搜索框右边，再把按钮交给面板：这里用一个等价锚点
  const anchor = document.createElement("button");
  anchor.className = "lsb-icon-btn lsb-scope-btn";
  const badge = document.createElement("span");
  badge.className = "lsb-scope-badge is-empty";
  anchor.appendChild(badge);
  document.body.appendChild(anchor);
  anchor.addEventListener("click", () => view.toggleScopePanel(anchor));
  view.bindScopeButton(anchor, badge);

  const pop = () => document.querySelector(".lss-scope-pop") as any;
  const rows = () => Array.from(pop().querySelectorAll(".lss-scope-row")) as any[];
  const chipCount = () => (pop() ? pop().querySelectorAll(".lss-chip").length : 0);

  check("范围入口不再占侧栏一行", !host.querySelector(".lss-scope") && !host.querySelector(".lss-scope-panel"));
  check("入口默认没有选中态", !anchor.classList.contains("is-active") && badge.classList.contains("is-empty"));
  check(
    "入口带「全库 + 篇数」的无障碍说明",
    /全库.*\d+ 篇/.test(anchor.getAttribute("title") || ""),
    anchor.getAttribute("title")
  );
  check("面板默认收起", !pop());

  anchor.click();
  check("点按钮弹出浮窗", !!pop());
  check("浮窗挂在 body 上（侧栏再矮也挤不掉）", pop()?.parentElement === document.body);
  check("浮窗按按钮位置 fixed 定位", !!pop()?.style.left && !!pop()?.style.top, `${pop()?.style.left}/${pop()?.style.top}`);
  check("打开时按钮标为展开", anchor.getAttribute("aria-expanded") === "true");

  check("默认只铺一级目录", rows().length === 2, rows().map((r: any) => r.textContent.trim()).join("|"));
  check("深层目录先收着", !(pop().textContent || "").includes("1000福音类"));

  // 展开「07 书报」才露出子目录
  const gospelParent = rows().find((r: any) => r.textContent.includes("07 书报"));
  (gospelParent.querySelector(".lss-scope-caret") as any).click();
  check("点三角展开子目录", (pop().textContent || "").includes("1000福音类"));

  rows().find((r: any) => r.textContent.includes("1000福音类")).click();
  check("勾选后记录范围", view.scopes.length === 1, JSON.stringify(view.scopes));
  check(
    "勾选后该行即时变为选中态",
    rows().find((r: any) => r.textContent.includes("1000福音类")).classList.contains("is-checked")
  );
  check(
    "浮窗下方显示已选与篇数",
    /已选 1 个目录 · \d+ 篇/.test(pop().querySelector(".lss-scope-sum")?.textContent || ""),
    pop().querySelector(".lss-scope-sum")?.textContent
  );
  check("已选范围在浮窗内、不在侧栏里", chipCount() === 1 && host.querySelectorAll(".lss-chip").length === 0);
  check("按钮徽标显示范围数", (badge.textContent || "") === "1" && !badge.classList.contains("is-empty"));

  rows().find((r: any) => r.textContent.includes("01 圣经")).click();
  check("可多选（并集）", view.scopes.length === 2, JSON.stringify(view.scopes));
  check(
    "并集篇数正确",
    (pop().textContent || "").includes(`已选 2 个目录 · ${library.booksInScopes(view.scopes).length} 篇`)
  );
  check("已写入设置", JSON.stringify(plugin.settings.searchScopes) === JSON.stringify(view.scopes));
  check("浮窗里列出两个已选范围", chipCount() === 2);
  check("徽标跟到 2", (badge.textContent || "") === "2", badge.textContent);

  // 单个 chip 上的 × 可以只去掉一个范围
  (pop().querySelector(".lss-chip-x") as any).click();
  check("点 × 单独移除一个范围", view.scopes.length === 1, JSON.stringify(view.scopes));

  // 面板里的筛选框：只留命中项和它的上级
  const filter = pop().querySelector(".lss-scope-filter") as any;
  filter.value = "福音";
  filter.dispatchEvent(new window.Event("input"));
  check(
    "筛选只留命中项与上级",
    (pop().textContent || "").includes("1000福音类") &&
      !(pop().textContent || "").includes("2000造就类") &&
      (pop().textContent || "").includes("07 书报"),
    pop().textContent.trim()
  );
  filter.value = "";
  filter.dispatchEvent(new window.Event("input"));
  check("清空筛选后恢复原样", (pop().textContent || "").includes("2000造就类"));

  // 顶部的「全库」把范围清空
  (pop().querySelector(".lss-scope-reset") as any).click();
  check("「全库」清空范围", view.scopes.length === 0);
  check(
    "清空后浮窗回到全库、徽标收起",
    chipCount() === 0 &&
      /^全库 · \d+ 篇$/.test(pop().querySelector(".lss-scope-sum")?.textContent || "") &&
      badge.classList.contains("is-empty")
  );

  // 已选范围排在目录树下方、页脚上方
  const order = Array.from(pop().children).map((el: any) => (el.className || "").split(" ")[0]);
  check(
    "已选范围在浮窗列表下方",
    order.indexOf("lss-scope-picked") > order.indexOf("lss-scope-list") &&
      order.indexOf("lss-scope-picked") < order.indexOf("lss-scope-foot"),
    order.join("|")
  );

  // 再点一次按钮收起浮窗
  anchor.click();
  check("再点按钮收起浮窗", !pop());
  check("收起后按钮标为关闭", anchor.getAttribute("aria-expanded") === "false");

  // 每次打开都从一级重新收起
  anchor.click();
  check("每次打开自动折叠所有选项", !(pop().textContent || "").includes("1000福音类"));
  check("折叠后只剩一级目录", rows().length === 2, rows().map((r: any) => r.textContent.trim()).join("|"));

  // 勾父目录＝整棵子树一起勾
  const bibleRow = () => rows().find((r: any) => r.textContent.includes("01 圣经"));
  bibleRow().click();
  check("勾父目录存成最上层范围", JSON.stringify(view.scopes) === JSON.stringify(["01 圣经"]), JSON.stringify(view.scopes));
  check("父目录呈现选中态", bibleRow().classList.contains("is-checked"));
  check("徽标只算最上层目录", (badge.textContent || "") === "1" && chipCount() === 1);

  // 展开后子目录跟着勾上
  (bibleRow().querySelector(".lss-scope-caret") as any).click();
  const childRows = () => rows().filter((r: any) => /和合本圣经|恢复本圣经/.test(r.textContent));
  check("子目录跟着勾上", childRows().length === 2 && childRows().every((r: any) => r.classList.contains("is-checked")));

  // 子目录缺一个 → 父目录自动取消勾选
  rows().find((r: any) => r.textContent.includes("恢复本圣经")).click();
  check(
    "子目录没全选时父目录自动取消",
    JSON.stringify(view.scopes) === JSON.stringify(["01 圣经/和合本圣经"]),
    JSON.stringify(view.scopes)
  );
  check("父目录不再高亮", !rows().find((r: any) => r.textContent.includes("01 圣经")).classList.contains("is-checked"));

  // 子目录全勾上 → 父目录自动勾上
  rows().find((r: any) => r.textContent.includes("恢复本圣经")).click();
  check("子目录全部勾上时父目录自动勾上", JSON.stringify(view.scopes) === JSON.stringify(["01 圣经"]), JSON.stringify(view.scopes));

  // 取消父目录 → 子目录一起取消
  rows().find((r: any) => r.textContent.includes("01 圣经")).click();
  check("取消父目录时子目录一起取消", view.scopes.length === 0, JSON.stringify(view.scopes));
  check(
    "子行也不再高亮",
    rows().filter((r: any) => /和合本圣经|恢复本圣经/.test(r.textContent)).every((r: any) => !r.classList.contains("is-checked"))
  );

  // 点浮窗以外 → 关闭（监听器是延后挂的，等这一拍）
  await new Promise((r) => setTimeout(r, 0));
  anchor.dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true }));
  check("点按钮本身不会先被「点外面」关掉", !!pop());
  document.body.dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true }));
  check("点浮窗以外的区域关闭浮窗", !pop());

  // Esc 同样关掉
  anchor.click();
  check("重新打开", !!pop());
  await new Promise((r) => setTimeout(r, 0));
  activeDocument.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  check("按 Esc 关闭浮窗", !pop());

  // 手机横屏那种矮窗口：按钮上下都放不下 200px 时，改成撑满窗口的浮层，绝不越出窗口底边
  const vhOwn = Object.getOwnPropertyDescriptor(window, "innerHeight");
  anchor.getBoundingClientRect = () =>
    ({ top: 170, bottom: 200, left: 0, right: 300, width: 300, height: 30, x: 0, y: 0 }) as any;
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 360 });
  anchor.click();
  check("矮窗口里改用撑满窗口的浮层", pop()?.classList.contains("is-sheet"), pop()?.className);
  check(
    "浮层高度不超过窗口（上下各留 8px）",
    parseFloat(pop()?.style.maxHeight || "0") === 344,
    pop()?.style.maxHeight
  );
  check("浮层顶边贴住 8px", pop()?.style.top === "8px", pop()?.style.top);
  anchor.click();

  // 窗口够高时回到「贴着按钮」的形态
  delete (anchor as any).getBoundingClientRect;
  if (vhOwn) Object.defineProperty(window, "innerHeight", vhOwn);
  else delete (window as any).innerHeight;
  anchor.click();
  check("窗口够高时不铺满窗口", !pop()?.classList.contains("is-sheet"));
  check("窗口够高时最高 520px", parseFloat(pop()?.style.maxHeight || "0") === 520, pop()?.style.maxHeight);
  anchor.click();

  view.unmount();
  check("面板卸载时不会把浮窗留在 body 上", !pop());
  document.body.removeChild(anchor);
  host.remove();
}

async function testScopeGroups() {
  const paths = [
    "书库/01 圣经/创世记.md",
    "书库/01 圣经/诗篇.md",
    "书库/02 诗歌/颂歌.md",
    "另一个库/01 闪念/随笔.md",
    "另一个库/02 教程/入门.md",
  ];
  const lib = new Library(mkApp(paths) as any);
  lib.build(["书库", "另一个库"]);
  const plugin: any = {
    settings: mkSettings({ dataRoots: ["书库", "另一个库"], dataRootNames: ["主库", "副库"] }),
    library: lib,
    saveSettings: async () => {},
    openInNewTab: () => {},
  };
  (lib as any).read = async () => "";

  const view: any = new SearchPane(plugin);
  const host = document.createElement("div");
  document.body.appendChild(host);
  view.mount(host);
  const anchor = document.createElement("button");
  document.body.appendChild(anchor);
  view.bindScopeButton(anchor);
  view.toggleScopePanel(anchor);

  const pop = () => document.querySelector(".lss-scope-pop") as any;
  const heads = () => Array.from(pop().querySelectorAll(".lss-scope-root")) as any[];
  const headNames = () => heads().map((h) => h.querySelector(".lss-scope-root-name")?.textContent).join("|");
  check("范围浮窗按书库顺序分组", heads().length === 2 && headNames() === "主库|副库", headNames());
  check(
    "书库之间有分割线（首组不加线）",
    heads()[0].classList.contains("is-first") && !heads()[1].classList.contains("is-first")
  );
  const rowNames = () =>
    (Array.from(pop().querySelectorAll(".lss-scope-row")) as any[])
      .map((r) => r.querySelector(".lss-scope-name")?.textContent)
      .join("|");
  check(
    "一级目录按书库顺序排列",
    rowNames() === "01 圣经|02 诗歌|01 闪念|02 教程",
    rowNames()
  );

  // 书库头的三态全选框：一点整库选上，再点整库取消
  const headBox = (i: number) => heads()[i].querySelector(".lss-scope-root-box") as any;
  const scopeRows = () => Array.from(pop().querySelectorAll(".lss-scope-row")) as any[];
  check("每个书库头都有全选框", !!headBox(0) && !!headBox(1));
  check(
    "初始都是未选",
    headBox(0).textContent === "" && heads()[0].getAttribute("aria-checked") === "false"
  );
  (heads()[0] as any).click();
  check("点书库头全选该书库", headBox(0).textContent === "✓" && heads()[0].getAttribute("aria-checked") === "true");
  check(
    "全选只影响该书库",
    scopeRows().slice(0, 2).every((r) => r.classList.contains("is-checked")) &&
      scopeRows().slice(2).every((r) => !r.classList.contains("is-checked")),
    scopeRows().map((r) => r.classList.contains("is-checked")).join("|")
  );
  check(
    "设置里只留最上层范围",
    plugin.settings.searchScopes.join("|") === "01 圣经|02 诗歌",
    plugin.settings.searchScopes.join("|")
  );
  (scopeRows()[0] as any).click();
  check(
    "取消一个分类后书库头变半选",
    headBox(0).textContent === "–" && heads()[0].getAttribute("aria-checked") === "mixed"
  );
  (heads()[0] as any).click();
  check("半选时点书库头补齐全库", headBox(0).textContent === "✓" && heads()[0].getAttribute("aria-checked") === "true");
  (heads()[0] as any).click();
  check(
    "全选后再点取消整个书库",
    headBox(0).textContent === "" &&
      heads()[0].getAttribute("aria-checked") === "false" &&
      plugin.settings.searchScopes.length === 0,
    plugin.settings.searchScopes.join("|")
  );

  const filter = pop().querySelector(".lss-scope-filter") as any;
  filter.value = "闪念";
  filter.dispatchEvent(new window.Event("input"));
  check("筛选时只留下命中的书库", heads().length === 1 && headNames() === "副库", headNames());
  check("筛选仍能展开显示命中目录", rowNames() === "01 闪念", rowNames());

  view.closeScopePanel();
  host.remove();
  anchor.remove();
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

  check("侧栏有三个子分页：书库 / 搜索 / 标记", tabs.length === 3, String(tabs.length));
  check(
    "子分页文案与顺序",
    tabs.map((t: any) => t.textContent).join("|") === "书库|搜索|标记",
    tabs.map((t: any) => t.textContent).join("|")
  );
  check("默认停在书库页", tabs[0].classList.contains("is-active") && !tabs[1].classList.contains("is-active"));
  check("默认是书库页（有目录树）", !!q(".lsb-body .lsb-tree"));
  check("默认不挂检索面板", !q(".lss"));
  check("整页只有一个输入框", view.contentEl.querySelectorAll(".lsb-filter-input").length === 1);

  const input = q(".lsb-search .lsb-filter-input");
  const clearBtn = q(".lsb-search .ls-input-clear");
  check("搜索框带一键清空按钮", !!clearBtn);
  check("空搜索框时清空按钮不显示", !clearBtn?.classList.contains("is-shown"));
  // 「清空」是绝对定位在输入框里的，所以输入框得单独包一层
  check(
    "清空按钮定位在输入框这一层",
    clearBtn?.parentElement?.classList.contains("lsb-search-field")
  );

  const scopeBtn = q(".lsb-search .lsb-scope-btn");
  check("范围入口在搜索框右边", !!scopeBtn && scopeBtn.previousElementSibling?.classList.contains("lsb-search-field"));
  check("范围入口只用符号、不写文字", (scopeBtn?.textContent || "").trim() === "", JSON.stringify(scopeBtn?.textContent));
  check("书库页不显示范围入口", scopeBtn?.classList.contains("lsr-hidden"));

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
  check("搜索页显示范围入口", !scopeBtn?.classList.contains("lsr-hidden"));

  // 点范围入口 → 浮窗挂在 body 上，点外面关闭
  (scopeBtn as any).click();
  const pop = () => document.querySelector(".lss-scope-pop") as any;
  check("点范围入口弹出浮窗", !!pop());
  check("浮窗不在侧栏内容里", !view.contentEl.querySelector(".lss-scope-pop"));
  await new Promise((r) => setTimeout(r, 0));
  document.body.dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true }));
  check("点浮窗以外关闭", !pop());
  check("浮窗关掉后范围入口仍在原位", !!q(".lsb-search .lsb-scope-btn"));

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

  // 一键清空：有内容才亮，点一下清空并让目录回到全量
  check("有筛选词时清空按钮亮起", clearBtn.classList.contains("is-shown"));
  clearBtn.click();
  check("点清空后输入框为空", input.value === "", JSON.stringify(input.value));
  check("点清空后清空按钮隐藏", !clearBtn.classList.contains("is-shown"));
  check(
    "点清空后目录恢复全量",
    ["书报", "圣经"].every((t) => (q(".lsb-tree")?.textContent || "").includes(t)),
    (q(".lsb-tree")?.textContent || "").slice(0, 40)
  );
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


// ============================================================ 1c-3. 侧栏「标记」子页（全库）
async function testSidebarMarks() {
  // ---- 扫原文：四种标记、嵌套、代码、CRLF
  const raw = "# 第一章\n\n前文 ==高亮甲== 中间 **加粗乙**。\n\n~~删除丙~~ 与 <u>下划线丁</u>\n";
  const spans = scanFormats(raw);
  check(
    "扫出四种标记",
    spans.map((s) => s.kind).join("|") === "highlight|bold|strike|underline",
    spans.map((s) => s.kind).join("|")
  );
  check(
    "标记文字是去掉记号后的正文",
    spans.map((s) => s.text).join("|") === "高亮甲|加粗乙|删除丙|下划线丁",
    spans.map((s) => s.text).join("|")
  );

  const drop = new Uint8Array(raw.length);
  for (const s of spans) {
    for (let i = s.open[0]; i < s.open[1]; i++) drop[i] = 1;
    for (let i = s.close[0]; i < s.close[1]; i++) drop[i] = 1;
  }
  let bare = "";
  for (let i = 0; i < raw.length; i++) if (!drop[i]) bare += raw[i];
  check(
    "按扫出来的切口全删掉 = 只剩正文",
    bare === "# 第一章\n\n前文 高亮甲 中间 加粗乙。\n\n删除丙 与 下划线丁\n",
    bare
  );

  const nested = scanFormats("**==甲==**");
  check(
    "嵌套的两层都扫出来",
    nested.length === 2 && nested[0].kind === "bold" && nested[1].kind === "highlight",
    nested.map((s) => s.kind).join("|")
  );
  check("代码块里的记号不算标记", scanFormats("```\n==不是标记==\n```\n").length === 0);
  check("行内代码里的记号不算标记", scanFormats("正文 `==不是标记==` 尾巴").length === 0);
  check("空标记不占一行", scanFormats("****").length === 0);

  // `<u>==甲</u>`：高亮只开不闭，`==` 的配对会跨过 <u> 把下划线整段吞掉。
  // 阅读视图按渲染后的 DOM 收，HTML 容错让人看得见，侧栏要是漏了就两边对不上。
  const mixed = scanFormats("前文 ==高亮一== 中间。==高亮二。<u>==可惜下划线。</u>\n");
  check(
    "高亮没闭合时下划线不丢",
    mixed.map((s) => s.kind).join("|") === "highlight|highlight|underline",
    mixed.map((s) => `${s.kind}:${s.text}`).join(" ")
  );
  check("下划线文字去掉混在里面的 == 记号", mixed[2]?.text === "可惜下划线。", String(mixed[2]?.text));
  check("按位置排出原文顺序", mixed.every((s, i) => i === 0 || mixed[i - 1].open[0] <= s.open[0]));
  check(
    "行内代码里的 <u> 不算下划线",
    scanFormats("写法是 `<u>甲</u>` 这样\n").length === 0
  );

  const crlf = "第一行\r\n前文 ==甲== 后文";
  const crlfSpan = scanFormats(crlf)[0];
  check(
    "CRLF 文件里切口也对得上（写回不用改换行）",
    !!crlfSpan && crlf.slice(crlfSpan.open[0], crlfSpan.open[1]) === "==" &&
      crlf.slice(crlfSpan.close[0], crlfSpan.close[1]) === "=="
  );

  // ---- 侧栏：切到「标记」页 → 全库扫描 → 分组列表 → 筛选 / 打开 / 批量删除
  const ui = mkIgnorePlugin(PATHS);
  ui.plugin.openInNewTab = () => {};
  const p1 = PATHS[0];
  const p2 = PATHS[1];
  const disk: Record<string, string> = {
    [p1]: "# 第一本\n\n前文 ==高亮甲== 后文\n\n**加粗乙**\n",
    [p2]: "# 第二本\n\n~~删除丙~~ 和 <u>下划线丁</u>\n",
  };
  (ui.plugin.library as any).read = async (b: any) => disk[b.path] ?? "";
  const vault: any = ui.app.vault;
  vault.getAbstractFileByPath = (p: string) => (p in disk ? new TFile(p) : null);
  vault.read = async (f: any) => disk[f.path];
  vault.modify = async (f: any, text: string) => {
    disk[f.path] = text;
  };

  const view: any = new LibrarySidebarView({ app: ui.app } as any, ui.plugin);
  ui.attach(view);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();

  (view.contentEl.querySelectorAll(".lsb-tab")[2] as any).click();
  check("点「标记」页会挂上列表", await waitUntil(() => !!view.contentEl.querySelector(".lsb-marks-list")));

  const status = () => view.contentEl.querySelector(".lsb-marks-status")?.textContent ?? "";
  const rows = () => Array.from(view.contentEl.querySelectorAll(".lsb-mark-row")) as any[];
  const kindsOf = () =>
    rows().map((r) => r.querySelector(".lsb-mark-kind")?.textContent).join("|");

  // 默认只认高亮与下划线：加粗、删除线要在设置里打开
  check("默认只列高亮与下划线（2 处）", await waitUntil(() => rows().length === 2), String(rows().length));
  check("默认的处数也只算这 2 处", status().includes("2 处"), status());
  check("默认的格式只有高亮与下划线", kindsOf() === "高亮|下划线", kindsOf());
  check(
    "列表上说明加粗 / 删除线可在设置里打开",
    (view.contentEl.querySelector(".lsb-marks-hint")?.textContent ?? "").includes("设置"),
    view.contentEl.querySelector(".lsb-marks-hint")?.textContent ?? ""
  );

  // 设置页打开两个开关后会调 refreshViews()：侧栏重画，一次不用重扫
  ui.plugin.settings.noteBold = true;
  ui.plugin.settings.noteStrike = true;
  view.refresh();
  check("打开开关后四种都列出来", await waitUntil(() => rows().length === 4), String(rows().length));
  check("打开开关后不再显示那句提示", !view.contentEl.querySelector(".lsb-marks-hint"));

  check("扫完报出全库处数", await waitUntil(() => status().includes("4 处")), status());
  check("副标题也跟着变", (view.contentEl.querySelector(".lsb-sub")?.textContent ?? "").includes("4 处"), view.contentEl.querySelector(".lsb-sub")?.textContent ?? "");

  check("列出两篇共 4 处", rows().length === 4, String(rows().length));
  check("按书分组", view.contentEl.querySelectorAll(".lsb-mark-book").length === 2);
  check("每行标明格式", kindsOf() === "高亮|加粗|删除线|下划线", kindsOf());

  const input = view.contentEl.querySelector(".lsb-search .lsb-filter-input") as any;
  input.value = "删除丙";
  input.dispatchEvent(new window.Event("input"));
  check("筛选只留命中的那处", rows().length === 1 && (rows()[0].textContent || "").includes("删除丙"), String(rows().length));
  input.value = "";
  input.dispatchEvent(new window.Event("input"));
  check("清空筛选恢复全部", rows().length === 4, String(rows().length));

  const opened: any[] = [];
  ui.plugin.activateReader = (b: any, opts: any) => {
    opened.push({ b, opts });
  };
  rows()
    .find((r) => (r.textContent || "").includes("加粗乙"))
    .click();
  check(
    "点一行带着标记目标打开阅读器",
    opened.length === 1 && String(opened[0]?.opts?.mark ?? "").startsWith("bold") &&
      String(opened[0]?.opts?.mark ?? "").includes("加粗乙"),
    JSON.stringify(opened[0]?.opts ?? null)
  );

  const boxAt = (i: number) => rows()[i].querySelector("input.lsb-mark-pick") as any;
  const footBtn = (label: string) =>
    (Array.from(view.contentEl.querySelectorAll(".lsb-marks-foot button")) as any[]).find((b) =>
      (b.textContent || "").includes(label)
    ) as any;
  boxAt(0).checked = true;
  boxAt(0).dispatchEvent(new window.Event("change"));
  boxAt(2).checked = true;
  boxAt(2).dispatchEvent(new window.Event("change"));
  check(
    "按钮写明是「取消标记」而不是删内容",
    (footBtn("取消标记")?.textContent || "").includes("2"),
    footBtn("取消标记")?.textContent ?? ""
  );
  check(
    "按钮提示说明正文不动",
    /正文文字/.test(footBtn("取消标记")?.title ?? ""),
    footBtn("取消标记")?.title ?? ""
  );

  footBtn("取消标记").click();
  check(
    "两篇文件都写回、只去掉勾选的那两处",
    await waitUntil(() => !disk[p1].includes("==") && !disk[p2].includes("~~")),
    `${disk[p1]} // ${disk[p2]}`
  );
  check(
    "只取消标记、正文文字一个字没少",
    disk[p1].includes("前文 高亮甲 后文") && disk[p2].includes("删除丙 和 <u>下划线丁</u>"),
    `${disk[p1]} // ${disk[p2]}`
  );
  check(
    "没勾的标记原封不动",
    disk[p1].includes("**加粗乙**") && disk[p2].includes("<u>下划线丁</u>"),
    `${disk[p1]} // ${disk[p2]}`
  );
  check("删完列表跟着少两行", await waitUntil(() => rows().length === 2), String(rows().length));
  check("删完通知阅读器重画", ui.plugin.refreshedReaders === true);

  footBtn("全选").click();
  check(
    "全选勾上当前列出的全部",
    (Array.from(view.contentEl.querySelectorAll("input.lsb-mark-pick")) as any[]).every(
      (b: any) => b.checked
    )
  );

  view.contentEl.remove();
}

// ============================================================ 1e. 忽略文件夹
/** 缓存命中：第二次打开标记页不再读盘（NAS 上这一步最慢） */
async function testMarksIndexCache() {
  const mkBook = (path: string, mtime: number, size: number) => ({
    path,
    rel: path,
    cat: "",
    group: "",
    title: path,
    mtime,
    size,
  });
  let books = [mkBook("a.md", 100, 10), mkBook("b.md", 200, 10), mkBook("c.md", 300, 10)];
  const content: Record<string, string> = {
    "a.md": "==甲==\n",
    "b.md": "正文里没有标记\n",
    "c.md": "尾巴 <u>丁</u>\n",
  };
  let reads = 0;
  const cache = new MemoryMarksCache();
  const make = () =>
    new MarksIndex(
      () => books as any,
      async (b: any) => {
        reads++;
        return content[b.path] ?? "";
      },
      () => noteKinds(false, false),
      cache
    );

  const first = make();
  first.start();
  check("首轮扫完", await waitUntil(() => first.status().done));
  check("首轮每篇都真读了", reads === 3, String(reads));
  check("首轮扫出两处标记", first.status().marks === 2, String(first.status().marks));
  check("首轮没有缓存命中", first.status().reused === 0, String(first.status().reused));
  await first.flush();
  check("缓存落盘", Object.keys(cache.data).length === 3, String(Object.keys(cache.data).length));
  check(
    "没标记的篇也记了 mtime / size（下次才知道它扫过）",
    cache.data["b.md"]?.mtime === 200 && cache.data["b.md"]?.spans.length === 0,
    JSON.stringify(cache.data["b.md"] ?? null)
  );

  // 第二轮：什么都没变 → 一次盘都不读
  const second = make();
  second.start();
  check("第二轮扫完", await waitUntil(() => second.status().done));
  check("第二轮一处都没读盘", reads === 3, String(reads));
  check("第二轮全部吃缓存", second.status().reused === 3, String(second.status().reused));
  check("第二轮结果和第一轮一致", second.status().marks === 2, String(second.status().marks));

  // 改一篇：只有它重读
  content["b.md"] = "新加 ==乙==\n";
  books = [mkBook("a.md", 100, 10), mkBook("b.md", 999, 12), mkBook("c.md", 300, 10)];
  const third = make();
  third.start();
  check("第三轮扫完", await waitUntil(() => third.status().done));
  check("只有改过的那篇被重读", reads === 4, String(reads));
  check("改过的篇扫出新标记", third.status().marks === 3, String(third.status().marks));
  check("其余两篇仍然吃缓存", third.status().reused === 2, String(third.status().reused));

  // 单篇重扫也要落到缓存里（侧栏删标记后走这条）
  content["a.md"] = "甲\n";
  await third.rescanPath("a.md");
  await third.flush();
  check("单篇重扫后缓存跟着更新", cache.data["a.md"]?.spans.length === 0, JSON.stringify(cache.data["a.md"] ?? null));

  // 缓存文件坏了不该把整页拖死：解析失败当空表
  check("坏掉的缓存当空表", Object.keys(decodeMarksCache("{{{").entries).length === 0);
  const hu = noteKinds(false, false);
  const roundTrip = decodeMarksCache(encodeMarksCache(cache.data, hu));
  check(
    "缓存编解码能来回",
    roundTrip.entries["c.md"]?.spans[0]?.text === "丁",
    JSON.stringify(roundTrip.entries["c.md"] ?? null)
  );
  check("缓存记得自己存了哪几种格式", roundTrip.kinds?.has("underline") === true && roundTrip.kinds.has("bold") === false);

  // 加粗占全库标记九成以上（标题行、经文引用原生就带 **）：默认不显示就不该写进磁盘
  const bulky: Record<string, any> = {
    "d.md": {
      mtime: 1,
      size: 2,
      spans: [
        { kind: "bold", text: "标题", open: [0, 0], close: [1, 1], line: 0 },
        { kind: "highlight", text: "要点", open: [2, 2], close: [3, 3], line: 1 },
      ],
    },
  };
  const slim = JSON.parse(encodeMarksCache(bulky, hu)) as any;
  check(
    "加粗不进缓存",
    slim.books["d.md"][2].length === 1 && slim.books["d.md"][2][0][0] === "h",
    JSON.stringify(slim.books["d.md"])
  );
  check("缓存顶层记下范围", slim.mk === "hu", String(slim.mk));
  // 旧版（v1）是全量存的：认它，别让升级的人白等一次全库重扫
  const legacy = decodeMarksCache(
    JSON.stringify({
      v: 1,
      books: { "e.md": [1, 2, [["b", "粗体", 0, 0, 1, 1, 0]]] },
    })
  );
  check(
    "v1 旧缓存直接认，标成全量",
    legacy.entries["e.md"]?.spans.length === 1 && legacy.kinds?.has("bold") === true && legacy.kinds.has("highlight")
  );

  // 改设置：关掉不再显示的那几种不必重扫；新勾上「加粗」磁盘上没有这一层，必须重扫
  let showBold = false;
  const flex = new MarksIndex(
    () => books as any,
    async (b: any) => {
      reads++;
      return content[b.path] ?? "";
    },
    () => noteKinds(showBold, false),
    cache
  );
  flex.start();
  check("换索引扫完", await waitUntil(() => flex.status().done));
  const beforeWiden = reads;
  check("范围没扩大：不重扫", flex.kindsChanged() === false && reads === beforeWiden);
  showBold = true;
  check("勾上加粗：要重扫", flex.kindsChanged() === true && reads === beforeWiden);
  check("重扫真的读了盘", await waitUntil(() => flex.status().done) && reads > beforeWiden, String(reads - beforeWiden));
  flex.destroy();

  third.destroy();
}

/** 几千处标记也要能一条不漏地看到：先画一页，滚到底（或点提示）再续 */
async function testMarksPaging() {
  const ui = mkIgnorePlugin(PATHS);
  ui.plugin.openInNewTab = () => {};
  const p1 = PATHS[0];
  const p2 = PATHS[1];
  const many = Array.from({ length: 260 }, (_, i) => `==高亮${i}==`).join("\n\n") + "\n";
  const disk: Record<string, string> = { [p1]: many, [p2]: "没有标记\n" };
  (ui.plugin.library as any).read = async (b: any) => disk[b.path] ?? "";
  const view: any = new LibrarySidebarView({ app: ui.app } as any, ui.plugin);
  ui.attach(view);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();
  (view.contentEl.querySelectorAll(".lsb-tab")[2] as any).click();

  const rows = () => Array.from(view.contentEl.querySelectorAll(".lsb-mark-row")) as any[];
  const more = () => view.contentEl.querySelector(".lsb-marks-more") as any;
  check("标记页报出全部 260 处", await waitUntil(() => (view.contentEl.querySelector(".lsb-marks-status")?.textContent ?? "").includes("260 处")), view.contentEl.querySelector(".lsb-marks-status")?.textContent ?? "");
  check("先画 200 行，不一次全塞进 DOM", await waitUntil(() => rows().length === 200), String(rows().length));
  check(
    "底部说明还有多少没显示",
    (more()?.textContent ?? "").includes("200 / 260"),
    more()?.textContent ?? ""
  );

  // 滚到底自动续页
  (view.contentEl.querySelector(".lsb-marks-list") as any).dispatchEvent(new window.Event("scroll"));
  check("滚动到底自动续一页，260 处全在", rows().length === 260, String(rows().length));
  check("全部画完后不再提示", !more());

  const input = view.contentEl.querySelector(".lsb-search .lsb-filter-input") as any;
  input.value = "高亮1";
  input.dispatchEvent(new window.Event("input"));
  const filtered = rows().length;
  check("换筛选词回到第一页", filtered <= 200 && filtered > 0, String(filtered));

  input.value = "";
  input.dispatchEvent(new window.Event("input"));
  check("清空筛选又只画第一页", rows().length === 200, String(rows().length));
  more()?.click();
  check("点提示也能续页", rows().length === 260, String(rows().length));
  view.contentEl.remove();
}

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
  // 侧栏「标记」页要用的全库标记索引（按需扫描，读的是同一份 library.read）
  plugin.marksIndex = new MarksIndex(
    () => plugin.library.books,
    (b: any) => plugin.library.read(b),
    () => noteKinds(plugin.settings.noteBold, plugin.settings.noteStrike)
  );
  plugin.noteBookEdited = () => {
    plugin.library.build(plugin.settings.dataRoots);
  };
  plugin.refreshReaderFor = () => {
    plugin.refreshedReaders = true;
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
  check("目录行带更多按钮", !!catRow?.querySelector(".lsb-dir-more"));

  const addCalls: string[][] = [];
  ui.plugin.addReadingNow = async (paths: string[]) => {
    addCalls.push(paths);
  };
  catRow.querySelector(".lsb-dir-more").click();
  const catMenu = document.querySelector(".ls-pop");
  check("目录行的更多菜单有整包分享与忽略", !!catMenu &&
    (catMenu.textContent || "").includes("分享整个分类") &&
    (catMenu.textContent || "").includes("忽略此文件夹"), catMenu?.textContent ?? "无菜单");
  check(
    "分类也能一次加入正在阅读",
    (catMenu?.textContent || "").includes("加入「正在阅读」") &&
      (catMenu?.textContent || "").includes("整个文件夹（1 本）"),
    catMenu?.textContent ?? ""
  );
  (Array.from(catMenu.querySelectorAll(".ls-pop-item")).find((i: any) =>
    (i.textContent || "").includes("加入「正在阅读」")
  ) as any).click();
  check(
    "加入正在阅读传的是文件夹路径而不是逐篇文档",
    JSON.stringify(addCalls) === '[["书库/07 书报"]]',
    JSON.stringify(addCalls)
  );
  // 菜单点完会自己关掉，下面要测忽略就重新开一次
  findDir("07 书报").querySelector(".lsb-dir-more").click();
  const catMenu2 = document.querySelector(".ls-pop");
  (
    Array.from(catMenu2.querySelectorAll(".ls-pop-item")).find((i: any) =>
      (i.textContent || "").includes("忽略此文件夹")
    ) as any
  ).click();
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
  const bookMore = targetRow?.querySelector(".lsb-book-more");
  check("书行带更多按钮", !!bookMore);
  check("书行更多按钮用 ⋯ 图标", !!bookMore?.querySelector("svg"));

  bookMore.click();
  const bookMenu = document.querySelector(".ls-pop");
  check(
    "书行更多菜单含加入正在阅读 / 分享 / 忽略",
    ["正在阅读", "分享 md 文档", "忽略这本书"].every((t) =>
      (bookMenu?.textContent || "").includes(t)
    ),
    bookMenu?.textContent ?? "无菜单"
  );
  (
    Array.from(bookMenu.querySelectorAll(".ls-pop-item")).find((i: any) =>
      (i.textContent || "").includes("忽略这本书")
    ) as any
  ).click();
  await waitUntil(() => ui.plugin.settings.ignoreBooks.length === 1);
  check("菜单里的忽略会写进设置", ui.plugin.settings.ignoreBooks[0] === target, ui.plugin.settings.ignoreBooks[0]);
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
  const ui = mkIgnorePlugin(PATHS, {}, ["书库/05 领域/空目录", "书库/05 领域/更深/也空"]);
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
  check("空文件夹带更多按钮", !!emptyRow?.querySelector(".lsb-dir-more"));
  (emptyRow as any).click();
  check("点空文件夹不会展开出内容", !!emptyRow && !emptyRow.classList.contains("is-open"));

  // 空文件夹菜单：定位 / 忽略 / 删除，三样都要有（曾经只剩「忽略」）
  emptyRow.querySelector(".lsb-dir-more").click();
  const emptyMenu = document.querySelector(".ls-pop") as any;
  const emptyLabels = Array.from(emptyMenu.querySelectorAll(".ls-pop-item")).map((i: any) => i.textContent || "");
  check(
    "空文件夹菜单提供定位、重命名、忽略与删除",
    emptyLabels.length === 4 &&
      emptyLabels[0].includes("在文件列表中定位") &&
      emptyLabels[1].includes("重命名文件夹") &&
      emptyLabels[2].includes("忽略此文件夹") &&
      emptyLabels[3].includes("删除文件夹"),
    emptyLabels.join("|")
  );
  check("删除项标注为空文件夹", emptyLabels[3].includes("空文件夹"), emptyLabels[3]);

  // 隐藏空文件夹 → 进忽略清单；恢复后重新出现
  (
    Array.from(emptyMenu.querySelectorAll(".ls-pop-item")).find((i: any) =>
      (i.textContent || "").includes("忽略")
    ) as any
  ).click();
  await waitUntil(() => ui.plugin.settings.ignoreFolders.includes("05 领域/空目录"));
  check("空文件夹可忽略", ui.plugin.settings.ignoreFolders.includes("05 领域/空目录"));
  const goneRow = (Array.from(view.contentEl.querySelectorAll(".lsb-dir")) as any[]).find(
    (r: any) => (r.querySelector(".lsb-dir-name")?.textContent || "") === "空目录"
  );
  check("忽略后空文件夹消失", !goneRow);
  check("忽略后进入「已忽略」", (view.contentEl.textContent || "").includes("已忽略 1 个文件夹"));
  (view.contentEl.querySelector(".lsb-ignored-head") as any).click();
  (view.contentEl.querySelector(".lsb-ignored-restore") as any).click();
  await waitUntil(() => !ui.plugin.settings.ignoreFolders.includes("05 领域/空目录"));
  const backRow = (Array.from(view.contentEl.querySelectorAll(".lsb-dir")) as any[]).find(
    (r: any) => (r.querySelector(".lsb-dir-name")?.textContent || "") === "空目录"
  );
  check("恢复后空文件夹重新出现", !!backRow);

  // 空文件夹也能删除：隐藏在前、删除在最后，确认后移入回收站
  const folderPath = "书库/05 领域/空目录";
  ui.app.vault.getAbstractFileByPath = (p: string) =>
    ui.app.vault.getAllLoadedFiles().find((f: any) => f.path === p) ?? null;
  const trashedDirs: string[] = [];
  ui.app.vault.trash = async (f: any) => {
    trashedDirs.push(f.path);
  };
  const liveRow = (Array.from(view.contentEl.querySelectorAll(".lsb-dir")) as any[]).find(
    (r: any) => (r.querySelector(".lsb-dir-name")?.textContent || "") === "空目录"
  );
  liveRow.querySelector(".lsb-dir-more").click();
  const delMenu = document.querySelector(".ls-pop") as any;
  const delLabels = Array.from(delMenu.querySelectorAll(".ls-pop-item")).map((i: any) => i.textContent || "");
  check(
    "空文件夹菜单提供定位与删除，且删除在最后",
    delLabels.length === 4 &&
      delLabels[0].includes("在文件列表中定位") &&
      delLabels[1].includes("重命名文件夹") &&
      delLabels[2].includes("忽略此文件夹") &&
      delLabels[delLabels.length - 1].includes("删除文件夹"),
    delLabels.join("|")
  );

  // 空文件夹也能跳到文件列表里的文件夹本身
  const revealedFolderEl = document.createElement("div");
  document.body.appendChild(revealedFolderEl);
  ui.app.workspace.getLeavesOfType = (type: string) =>
    type === "file-explorer"
      ? [
          {
            view: {
              fileItems: { [folderPath]: { selfEl: revealedFolderEl, parent: null } },
              containerEl: document.createElement("div"),
            },
          },
        ]
      : [];
  (Array.from(delMenu.querySelectorAll(".ls-pop-item")).find((i: any) =>
    (i.textContent || "").includes("在文件列表中定位")
  ) as any).click();
  check("空文件夹定位到文件夹本身", revealedFolderEl.classList.contains("ls-reveal-flash"));

  liveRow.querySelector(".lsb-dir-more").click();
  const delMenu2 = document.querySelector(".ls-pop") as any;
  (Array.from(delMenu2.querySelectorAll(".ls-pop-item")).find((i: any) =>
    (i.textContent || "").includes("删除文件夹")
  ) as any).click();
  check("删除空文件夹前二次确认", !!document.querySelector(".ls-confirm-title"));
  (document.querySelector(".ls-confirm-btn.mod-warning") as any)?.click();
  await waitUntil(() => trashedDirs.length === 1);
  check("空文件夹进入回收站", trashedDirs[0] === folderPath, trashedDirs.join(","));

  // 回归：只剩空子文件夹的父目录（自身 0 篇，但有 children）以前菜单里只剩「忽略」
  closePopup();
  (view as any).expanded.add("05 领域");
  view.render();
  const parentRow = (Array.from(view.contentEl.querySelectorAll(".lsb-dir")) as any[]).find(
    (r: any) => (r.querySelector(".lsb-dir-name")?.textContent || "") === "05 领域"
  );
  check("只剩空子文件夹的父目录仍在树里", !!parentRow);
  parentRow.querySelector(".lsb-dir-more").click();
  const parentMenu = document.querySelector(".ls-pop") as any;
  const parentLabels = Array.from(parentMenu.querySelectorAll(".ls-pop-item")).map((i: any) => i.textContent || "");
  check(
    "0 篇但有子文件夹的目录也能定位与删除",
    parentLabels.some((l) => l.includes("在文件列表中定位")) &&
      parentLabels.some((l) => l.includes("删除文件夹")),
    parentLabels.join("|")
  );
  check(
    "提示该目录只是没有文档 / 含子文件夹",
    parentLabels.some((l) => l.includes("含子文件夹")),
    parentLabels.join("|")
  );
  closePopup();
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
  const idxStatus: SearchIndexStatus = {
    state: "ready",
    done: 3,
    total: 3,
    docs: 3,
    bytes: 256 * 1024,
    builtAt: new Date(2026, 10, 28, 8, 10).getTime(),
  };
  ui.plugin.searchIndex = {
    subscribe: (fn: (s: SearchIndexStatus) => void) => {
      fn(idxStatus);
      return () => {};
    },
    getStatus: () => idxStatus,
  };
  const idxCalls: string[] = [];
  ui.plugin.updateIndex = async () => {
    idxCalls.push("inc");
  };
  ui.plugin.rebuildIndex = async () => {
    idxCalls.push("full");
  };
  const view: any = new LibrarySidebarView({ app: ui.app } as any, ui.plugin);
  ui.attach(view);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();

  // 别的用例可能留下就地补全列表，这里记个基线只比增量
  const baseSug = document.body.querySelectorAll(".ls-path-ac").length;
  const btn = view.contentEl.querySelector(".lsb-lib-btn") as any;
  check("侧栏头有书库设置按钮", !!btn);
  btn.click();
  check("点开后出现书库管理面板", !!document.querySelector(".lsb-libpanel"));
  const panel = () => document.querySelector(".lsb-libpanel") as any;
  check("面板挂在 body 上（浮窗，不占侧栏高度）", panel()?.parentElement === document.body);
  check("侧栏里不再内联这块面板", !view.contentEl.querySelector(".lsb-libpanel"));
  check("浮窗按齿轮位置 fixed 定位", !!panel()?.style.left && !!panel()?.style.top, `${panel()?.style.left}/${panel()?.style.top}`);
  check("面板列出当前书库", panel().querySelectorAll(".lsb-libpanel-row").length === 1);
  check("面板有完整设置入口", (panel().textContent || "").includes("完整设置"));
  check("面板里有正文索引入口", (panel().textContent || "").includes("正文检索索引"));
  check(
    "面板显示索引已就绪与体积",
    /已就绪：3 篇，约 256 KB/.test(panel().querySelector(".lsb-libpanel-index-state")?.textContent || ""),
    panel().querySelector(".lsb-libpanel-index-state")?.textContent
  );
  const idxButtons = () => Array.from(panel().querySelectorAll(".lsb-libpanel-index-btn")) as any[];
  check(
    "面板提供增量更新与全部重建",
    idxButtons().length === 2 &&
      idxButtons()[0].textContent.includes("增量更新") &&
      idxButtons()[1].textContent.includes("全部重建")
  );
  idxButtons()[0].click();
  await Promise.resolve();
  idxButtons()[1].click();
  await Promise.resolve();
  check("面板里的两种索引操作各自可用", idxCalls.join(",") === "inc,full", idxCalls.join(","));
  check("第一个书库不能上移", panel().querySelector(".lsb-libpanel-btn").disabled === true);

  // 路径补全：聚焦即列出库内目录，输入即过滤，选中填进输入框
  const sugField = panel().querySelector(".lsb-libpanel-add-field") as any;
  const sugInput = sugField.querySelector("input") as any;
  // 侧栏面板会裁切，补全列表浮在 body 上，取最后一个（同一次测试里可能建过多次面板）
  const sugBox = () => (Array.from(document.body.querySelectorAll(".ls-path-ac")) as any[]).pop();
  const sugTexts = () => Array.from(sugBox().querySelectorAll(".ls-path-ac-path")).map((e: any) => e.textContent);
  sugInput.dispatchEvent(new window.Event("focus"));
  check(
    "聚焦路径框就列出库内目录",
    !sugBox().classList.contains("lsr-hidden") &&
      sugBox().classList.contains("is-floating") &&
      sugTexts().includes("书库/07 书报/1000福音类"),
    sugTexts().join("|")
  );
  check(
    "补全项带篇数 / 已添加标记",
    Array.from(sugBox().querySelectorAll(".ls-path-ac-count")).some((e: any) =>
      /篇|已添加/.test(e.textContent || "")
    )
  );
  sugInput.value = "福音";
  sugInput.dispatchEvent(new window.Event("input"));
  check(
    "输入关键字过滤补全项",
    sugTexts().length === 1 && sugTexts()[0] === "书库/07 书报/1000福音类",
    sugTexts().join("|")
  );
  (sugBox().querySelector(".ls-path-ac-item") as any).dispatchEvent(
    new window.Event("mousedown", { bubbles: true, cancelable: true })
  );
  check("点补全项填入路径", sugInput.value === "书库/07 书报/1000福音类", sugInput.value);
  check("选完自动收起补全列表", sugBox().classList.contains("lsr-hidden"));

  // 键盘：↓ 选中、Enter 填入，且不会顺手把书库提交出去
  sugInput.value = "";
  sugInput.dispatchEvent(new window.Event("focus"));
  const sugKey = (k: string) => {
    const e = new window.Event("keydown", { bubbles: true, cancelable: true }) as any;
    e.key = k;
    sugInput.dispatchEvent(e);
  };
  sugKey("ArrowDown");
  sugKey("Enter");
  check("键盘也能选中补全项", sugInput.value.startsWith("书库/"), sugInput.value);
  check("回车只填路径、不误提交", ui.plugin.settings.dataRoots.length === 1);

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
  check("关闭按钮收起面板", !document.querySelector(".lsb-libpanel"));

  check("关闭后书库设置按钮不再高亮", !view.contentEl.querySelector(".lsb-lib-btn.is-active"));

  // 设置入口只要一个齿轮：带 clickable-icon，才不会套上 Obsidian 的按钮方框（iPad 上也被挤掉）
  const libBtn = view.contentEl.querySelector(".lsb-lib-btn") as any;
  check("书库设置按钮是纯图标", !!libBtn && libBtn.classList.contains("clickable-icon"));
  check(
    "书库设置按钮里不显示文字",
    !!libBtn && (!!libBtn.querySelector("svg") || libBtn.textContent === "⚙"),
    libBtn?.textContent
  );

  // 浮窗行为：点外面 / Esc 关闭、点补全列表不算外面、矮窗口撑满
  libBtn.click();
  check("再点齿轮能重新打开面板", !!document.querySelector(".lsb-libpanel"));

  await new Promise((r) => setTimeout(r, 0));
  document.body.dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true }));
  check("点面板以外的区域关闭面板", !document.querySelector(".lsb-libpanel"));

  check(
    "关闭面板时路径补全浮层一起撤掉",
    document.body.querySelectorAll(".ls-path-ac").length === baseSug,
    `${document.body.querySelectorAll(".ls-path-ac").length} / 基线 ${baseSug}`
  );

  libBtn.click();
  await new Promise((r) => setTimeout(r, 0));
  activeDocument.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  check("按 Esc 关闭书库面板", !document.querySelector(".lsb-libpanel"));

  // 补全列表挂在 body 上，但它是面板的一部分：点它不该把面板关掉
  libBtn.click();
  await new Promise((r) => setTimeout(r, 0));
  const addInput = document.querySelector(".lsb-libpanel-add-path") as any;
  addInput.dispatchEvent(new window.Event("focus"));
  const sug = () => (Array.from(document.body.querySelectorAll(".ls-path-ac.is-floating")) as any[]).pop();
  sug().dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true }));
  check("点路径补全列表不会关掉面板", !!document.querySelector(".lsb-libpanel"));

  // 手机横屏：按钮上下都放不下 200px 时改成撑满窗口的浮层
  const vhOwn = Object.getOwnPropertyDescriptor(window, "innerHeight");
  libBtn.getBoundingClientRect = () =>
    ({ top: 160, bottom: 188, left: 200, right: 228, width: 28, height: 28, x: 200, y: 160 }) as any;
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 360 });
  const popup = () => document.querySelector(".lsb-libpanel") as any;
  // 重新按新尺寸贴一次：改窗口大小会触发 reposition
  window.dispatchEvent(new window.Event("resize"));
  check("矮窗口里书库面板改成撑满窗口", popup()?.classList.contains("is-sheet"), popup()?.className);
  check(
    "书库面板高度不超过窗口（上下各留 8px）",
    parseFloat(popup()?.style.maxHeight || "0") === 344,
    popup()?.style.maxHeight
  );
  delete (libBtn as any).getBoundingClientRect;
  if (vhOwn) Object.defineProperty(window, "innerHeight", vhOwn);
  else delete (window as any).innerHeight;
  (popup().querySelector(".lsb-libpanel-close") as any).click();
  check("矮窗口下面板也能正常关掉", !document.querySelector(".lsb-libpanel"));

  // 加入/移出「正在阅读」会整块重绘，不该把书库滚回顶部
  const tree = view.contentEl.querySelector(".lsb-tree") as any;
  tree.scrollTop = 123;
  view.refresh();
  const tree2 = view.contentEl.querySelector(".lsb-tree") as any;
  check("重绘保留书库滚动位置", tree2.scrollTop === 123, String(tree2.scrollTop));

  // 视图关闭：挂在 body 上的浮窗不随 contentEl 清掉，得自己收
  libBtn.click();
  check("关闭前面板还在", !!document.querySelector(".lsb-libpanel"));
  await view.onClose();
  check("视图关闭时收掉书库浮窗", !document.querySelector(".lsb-libpanel"));
}

// ============================================================ 1h. 书报文档说明与更新
function settingByName(tab: any, name: string) {  return (Array.from(tab.containerEl.querySelectorAll(".setting-item")) as any[]).find(
    (s: any) => (s.querySelector(".setting-item-name")?.textContent || "").trim() === name
  );
}

function testDocBannerAndUpdateSettings() {
  const plugin: any = mkIgnorePlugin(PATHS).plugin;
  plugin.manifest = { id: "living-stone", version: "1.1.0" };
  let onboardCalls = 0;
  plugin.showOnboarding = () => {
    onboardCalls++;
  };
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

  // 新手引导入口：设置页自己也得能重新打开
  const onboardRow = settingByName(tab, "新手引导");
  check("设置页顶部有新手引导入口", !!onboardRow);
  const onboardBtn = (Array.from(onboardRow?.querySelectorAll("button") || []) as any[]).find(
    (b: any) => b.textContent === "查看新手引导"
  );
  check("新手引导行带「查看新手引导」按钮", !!onboardBtn);
  onboardBtn?.click();
  check("点按钮能重新打开引导", onboardCalls === 1, String(onboardCalls));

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
  const updBtns = (Array.from(m1?.contentEl?.querySelectorAll("button") || []) as any[]).map(
    (b: any) => b.textContent
  );
  check("更新说明里能直接更新", updBtns.includes("立即更新"), updBtns.join("|"));
  check("更新说明里保留 Release 页面入口", updBtns.includes("打开 Release 页面"), updBtns.join("|"));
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
  // dlog 走 console.debug（审核允许 debug，不允许 log）
  const origDebug = console.debug;
  console.debug = (...a: unknown[]) => {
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
    console.debug = origDebug;
  }
}

// ============================================================ 1e-2. 阅读区双链与媒体嵌入
async function testReaderLinksAndMedia() {
  const library = mkLibrary(PATHS);
  const book = library.books[0];
  const settings = mkSettings();
  (library as any).read = async () => "# 第一章\n\n正文。";
  const plugin: any = {
    settings,
    library,
    rememberRecent: () => {},
    saveSettings: async () => {},
    bumpFont: () => {},
    bumpLineHeight: () => {},
    bumpParagraphGap: () => {},
    toggleIndent: () => {},
    resetTypographyValue: () => {},
  };
  const app: any = mkApp(PATHS);
  const opened: any[] = [];
  app.workspace.openLinkText = (target: string, source: string, newLeaf: boolean) => {
    opened.push([target, source, newLeaf]);
  };
  const hovered: any[] = [];
  app.workspace.trigger = (name: string, payload: any) => {
    if (name === "hover-link") hovered.push(payload);
  };
  const audioFile = { path: "附件/录音.mp3", extension: "mp3" };
  const videoFile = { path: "附件/短片.mp4", extension: "mp4" };
  const imageFile = { path: "附件/图片/封面图.png", extension: "png" };
  const relImagePath = "书库/01 圣经/和合本圣经/和合本圣经新约/images/a.jpg";
  const relImage = { path: relImagePath, extension: "jpg" };
  app.metadataCache.getFirstLinkpathDest = (target: string) => {
    if (target === "录音.mp3") return audioFile;
    if (target === "短片.mp4") return videoFile;
    if (target === "封面图.png") return imageFile;
    return null;
  };
  app.vault.getResourcePath = (file: any) => `app://local/${file.path}`;
  app.vault.getAbstractFileByPath = (p: string) => (p === relImagePath ? relImage : null);

  const view: any = new ReaderView({ app } as any, plugin);
  (document.body as any).appendChild(view.contentEl);
  await view.openBook(book);
  const body: any = view.contentEl.querySelector(".lsr-body");

  // 双链点击：跳转目标 + 源文件路径；Ctrl 点击新标签打开
  const link = document.createElement("a");
  link.className = "internal-link";
  link.setAttribute("data-href", "另一篇笔记");
  link.setAttribute("href", "另一篇笔记");
  link.textContent = "另一篇";
  body.appendChild(link);
  link.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  check(
    "阅读区点击双链打开目标笔记（带当前源文件）",
    opened.length === 1 &&
      opened[0][0] === "另一篇笔记" &&
      opened[0][1] === book.path &&
      opened[0][2] === false,
    JSON.stringify(opened)
  );
  link.dispatchEvent(
    new window.MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true })
  );
  check(
    "Ctrl 点击双链在新标签打开",
    opened.length === 2 && opened[1][2] === true,
    JSON.stringify(opened)
  );

  // 悬停双链：交给 Obsidian 核心的页面预览（hover-link 事件）
  link.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true, relatedTarget: null }));
  check(
    "悬停双链触发页面预览（带目标、源文件与预览宿主）",
    hovered.length === 1 &&
      hovered[0].source === "preview" &&
      hovered[0].linktext === "另一篇笔记" &&
      hovered[0].sourcePath === book.path &&
      hovered[0].hoverParent === view &&
      hovered[0].targetEl === link,
    JSON.stringify({ source: hovered[0]?.source, link: hovered[0]?.linktext })
  );

  // 音频 / 视频嵌入：空壳补成可播放的媒体元素，相对地址解析为 vault 资源
  const audioEmbed = document.createElement("div");
  audioEmbed.className = "internal-embed media-embed audio-embed";
  audioEmbed.setAttribute("src", "录音.mp3");
  body.appendChild(audioEmbed);
  const videoEmbed = document.createElement("div");
  videoEmbed.className = "internal-embed media-embed video-embed";
  videoEmbed.setAttribute("src", "短片.mp4");
  body.appendChild(videoEmbed);
  const rawAudio = document.createElement("audio");
  rawAudio.setAttribute("src", "录音.mp3");
  body.appendChild(rawAudio);
  // 轻量渲染的封面占位块
  const coverEmbed = document.createElement("div");
  coverEmbed.className = "lsr-embed";
  coverEmbed.setAttribute("data-lsr-embed", "封面图.png");
  body.appendChild(coverEmbed);
  // MarkdownRenderer 留下的图片嵌入空壳
  const imageShell = document.createElement("div");
  imageShell.className = "internal-embed media-embed image-embed";
  imageShell.setAttribute("src", "封面图.png");
  body.appendChild(imageShell);
  // 以相对路径写的普通 <img>
  const rawImg = document.createElement("img");
  rawImg.setAttribute("src", "images/a.jpg");
  rawImg.setAttribute("alt", "插图");
  body.appendChild(rawImg);
  // 移动端（iOS Capacitor / Android WebView）已解析好的资源地址：必须原样保留，不能再当相对路径拼
  const mobileSrc = "capacitor://localhost/_capacitor_file_/var/mobile/Documents/vault/images/a.jpg";
  const mobileImg = document.createElement("img");
  mobileImg.setAttribute("src", mobileSrc);
  body.appendChild(mobileImg);
  const androidSrc = "content://com.android.externalstorage.documents/document/primary%3Avault%2Fimages%2Fb.jpg";
  const androidImg = document.createElement("img");
  androidImg.setAttribute("src", androidSrc);
  body.appendChild(androidImg);
  const mobileShell = document.createElement("div");
  mobileShell.className = "internal-embed media-embed image-embed";
  mobileShell.setAttribute("src", mobileSrc);
  body.appendChild(mobileShell);
  (view as any).decorateBody(body);

  const audioEl = audioEmbed.querySelector("audio") as any;
  const videoEl = videoEmbed.querySelector("video") as any;
  check(
    "阅读区音频嵌入补成可播放的 audio（带 controls 与资源地址）",
    !!audioEl &&
      audioEl.hasAttribute("controls") &&
      audioEl.getAttribute("src") === "app://local/附件/录音.mp3",
    audioEl?.outerHTML
  );
  check(
    "阅读区视频嵌入补成可播放的 video（带 controls 与资源地址）",
    !!videoEl &&
      videoEl.hasAttribute("controls") &&
      videoEl.getAttribute("src") === "app://local/附件/短片.mp4",
    videoEl?.outerHTML
  );
  check(
    "直接渲染的音频相对地址也解析成 vault 资源地址并带 controls",
    rawAudio.getAttribute("src") === "app://local/附件/录音.mp3" &&
      rawAudio.hasAttribute("controls"),
    rawAudio.outerHTML
  );
  const coverImg = coverEmbed.querySelector("img") as any;
  check(
    "轻量渲染的封面占位补成真实 img（vault 资源地址）",
    !!coverImg && coverImg.getAttribute("src") === "app://local/附件/图片/封面图.png",
    coverEmbed.outerHTML
  );
  const shellImg = imageShell.querySelector("img") as any;
  check(
    "原生图片嵌入空壳同样补成 img",
    !!shellImg && shellImg.getAttribute("src") === "app://local/附件/图片/封面图.png",
    imageShell.outerHTML
  );
  check(
    "封面别名作 alt、其余图片相对路径也解析成资源地址",
    coverImg?.getAttribute("alt") === "封面图.png" &&
      rawImg.getAttribute("src") === `app://local/${relImagePath}` &&
      rawImg.getAttribute("alt") === "插图",
    rawImg.outerHTML
  );
  check(
    "移动端已解析的图片资源地址（capacitor://）原样保留",
    mobileImg.getAttribute("src") === mobileSrc,
    mobileImg.outerHTML
  );
  check(
    "安卓 content:// 图片资源地址原样保留",
    androidImg.getAttribute("src") === androidSrc,
    androidImg.outerHTML
  );
  const mobileShellImg = mobileShell.querySelector("img") as any;
  check(
    "移动端图片嵌入空壳直接使用资源地址",
    !!mobileShellImg && mobileShellImg.getAttribute("src") === mobileSrc,
    mobileShell.outerHTML
  );

  view.contentEl.remove();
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

  // 一键清空：输入后亮起，点一下把检索词与高亮一起清掉
  const findClear = view.contentEl.querySelector(".lsr-find .ls-input-clear") as any;
  check("本文检索框带清空按钮（默认隐藏）", !!findClear && !findClear.classList.contains("is-shown"));
  findInput.value = "神";
  findInput.dispatchEvent(new window.Event("input"));
  check("输入检索词后清空按钮亮起", findClear.classList.contains("is-shown"));
  check("检索词命中正文", view.contentEl.querySelectorAll("mark.lsr-mark").length > 0);
  findClear.click();
  check("点清空后检索词为空", findInput.value === "", findInput.value);
  check("点清空后按钮隐藏", !findClear.classList.contains("is-shown"));
  check("点清空后高亮被清除", view.contentEl.querySelectorAll("mark.lsr-mark").length === 0);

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

  // 取某条选择器所在的规则块；多个选择器共用一块时（a, b { ... }）也能取到声明
  const ruleOf = (sel: string) => {
    let start = css.indexOf(sel + " {");
    if (start < 0) start = css.indexOf(sel);
    if (start < 0) return "";
    const open = css.indexOf("{", start);
    if (open < 0) return "";
    return css.slice(open, css.indexOf("}", open) + 1);
  };
  const brief = (t: string) => t.slice(0, 110);

  // 宽表格 / 嵌入块不能把阅读区撑出横向滚动条（如含多列表格的主日事项文档）
  const readerScrollRule = ruleOf(".lsr-reader");
  const bodyBoxRule = ruleOf(".lsr .lsr-body");
  const tableRule = ruleOf(".lsr .lsr-body table");
  const elTableRule = ruleOf(".lsr .lsr-body .el-table");
  check(
    "阅读区禁止横向滚动条，宽表格只在表格内部横向滚动",
    readerScrollRule.includes("overflow-x: hidden;") &&
      bodyBoxRule.includes("box-sizing: border-box;") &&
      bodyBoxRule.includes("min-width: 0;") &&
      elTableRule.includes("max-width: 100%;") &&
      elTableRule.includes("overflow-x: auto;") &&
      tableRule.includes("max-width: 100%;") &&
      tableRule.includes("overflow-x: auto;"),
    brief(readerScrollRule) + brief(tableRule)
  );

  // 阅读区正文保持箭头指针，不能变成文本选择的 I 型光标（仍可拖选）
  check(
    "阅读区正文鼠标为箭头而非文本选择光标",
    bodyBoxRule.includes("cursor: default;") &&
      bodyBoxRule.includes("user-select: text;") &&
      !bodyBoxRule.includes("cursor: text;"),
    brief(bodyBoxRule)
  );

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

  // 滑轨纲目：横线长度随指针距离伸缩；纲目卡片仿 gogoga，居中贴在横线左侧
  const railLabel = ruleOf(".lsr-rail-label");
  const railLine = ruleOf(".lsr-rail-line");
  check(
    "横线由指针距离控制，卡片独立定宽并居中贴在横线左侧",
    railLabel.includes("width: min(var(--rail-label-w, 280px), var(--rail-avail-w, 280px));") &&
      railLabel.includes("right: calc(var(--rail-w, 14px) + 8px);") &&
      railLabel.includes("top: 50%;") &&
      railLabel.includes("transform: translateY(-50%);") &&
      railLine.includes("width: var(--rail-w, 12px);") &&
      railLine.includes("transition: width"),
    brief(railLabel) + brief(railLine)
  );
  // 照 gogoga outline：纯横杠、方角，颜色用主题变量（深浅模式自动跟随），粗细 2→3px
  check(
    "横线是主题灰方角纯横杠，粗细随距离渐变，无圆角",
    railLine.includes("height: var(--rail-h, 2px);") &&
      railLine.includes("border-radius: 0;") &&
      railLine.includes("background: color-mix(in srgb, var(--text-faint) 75%, transparent);") &&
      railLine.includes("top: 50%;") &&
      railLine.includes("transform: translateY(-50%);") &&
      railLine.includes("height 90ms ease-out"),
    brief(railLine)
  );
  const railPointRule = ruleOf(".lsr-rail-point");
  check(
    "圆点视觉隐藏只留点击命中区，不显示圆头",
    railPointRule.includes("background: transparent;") &&
      railPointRule.includes("pointer-events: auto;") &&
      !railPointRule.includes("border:") &&
      !css.includes(".lsr-rail-dot.is-active .lsr-rail-point"),
    brief(railPointRule)
  );
  // 命中区用独立变量 --rail-hit-w：正常与线等长，线短于正文间隙时才伸到正文右缘。
  check(
    "命中区宽度独立可调（默认跟随横线，可伸到正文右缘）",
    railPointRule.includes("width: var(--rail-hit-w, 100%);") &&
      railPointRule.includes("right: 2px;") &&
      railPointRule.includes("touch-action: none;"),
    brief(railPointRule)
  );
  // 卡片显隐只认 JS 维护的唯一 is-near：:hover 不能再单独把另一张卡片亮出来，
  // 否则指针停在两条横线之间时（hover 落一条、JS 最近的是另一条）会同时出现两张。
  check(
    "卡片只认唯一的 is-near，不再用 :hover 显示（横线之间不会冒两张卡片）",
    !css.includes(".lsr-rail-dot:hover") &&
      !css.includes(".lsr-rail-dot:focus-within") &&
      !/\.lsr-rail-dot[^{}]*:hover[^{]*\.lsr-rail-label/.test(css) &&
      ruleOf(".lsr-rail-dot.is-near .lsr-rail-label").includes("opacity: 1;"),
    brief(css.slice(css.indexOf("卡片的显隐只由 JS")))
  );
  // 密集横线时滑块按不住：rail 和圆点命中区盖住了最右的滚动条。让 rail 整体左移、命中区右侧不扩。
  check(
    "滑轨整体左移让出滚动条，圆点命中区右侧不扩（滑块可按住拖动）",
      ruleOf(".lsr-rail").includes("right: 12px;") &&
      ruleOf(".lsr-rail-point::before").includes("inset: -2px 0 -2px 0;"),
    brief(ruleOf(".lsr-rail")) + brief(ruleOf(".lsr-rail-point::before"))
  );
  check(
    "最近那条横线用主题正文色、当前章节用强调色，深浅模式都跟随（不硬编码）",
    ruleOf(".lsr-rail-dot.is-near .lsr-rail-line").includes("background: var(--text-normal);") &&
      ruleOf(".lsr-rail-dot.is-active .lsr-rail-line").includes("background: var(--text-accent);") &&
      ruleOf(".lsr-rail-dot.is-active.is-near .lsr-rail-line").includes("background: var(--text-accent);") &&
      !css.includes("#37332f") &&
      !css.includes("#c6c6c6") &&
      !css.includes(".lsr-rail-dot.is-prox .lsr-rail-line"),
    brief(ruleOf(".lsr-rail-dot.is-near .lsr-rail-line"))
  );
  check(
    "最近的纲目在标题下显示正文预览",
    ruleOf(".lsr-rail-label-title").includes("font-weight: 600;") &&
      ruleOf(".lsr-rail-label-excerpt").includes("-webkit-line-clamp: 5;"),
    brief(ruleOf(".lsr-rail-label-excerpt"))
  );
  check(
    "邻近横线不靠透明度变化，只靠长度和粗细区分",
    !railLine.includes("opacity:") &&
      !css.includes(".lsr-rail-dot.is-prox .lsr-rail-line"),
    brief(railLine)
  );
  check(
    "卡片是圆角带描边和阴影的浮层",
    railLabel.includes("border-radius: 10px;") &&
      railLabel.includes("border: 1px solid var(--background-modifier-border);") &&
      railLabel.includes("box-shadow:"),
    brief(railLabel)
  );
  check(
    "顶部/底部的卡片改为朝阅读区内展开",
    ruleOf(".lsr-rail-dot.label-below .lsr-rail-label").includes("top: 8px;") &&
      ruleOf(".lsr-rail-dot.label-above .lsr-rail-label").includes("bottom: 8px;"),
    brief(ruleOf(".lsr-rail-dot.label-above .lsr-rail-label"))
  );
  check(
    "路过的圆点也把纲目显示出来",
    ruleOf(".lsr-rail-dot.is-near .lsr-rail-label").includes("opacity: 1;"),
    brief(ruleOf(".lsr-rail-dot.is-near .lsr-rail-label"))
  );
  check(
    "滑块路过时横线亮着但卡片收起",
    ruleOf(".lsr-rail.lsr-rail-no-card .lsr-rail-label").includes("opacity: 0;"),
    brief(ruleOf(".lsr-rail.lsr-rail-no-card .lsr-rail-label"))
  );
  check(
    "横条卡片字号跟随大纲字号设置",
    railLabel.includes("font-size: var(--ls-outline-font") &&
      ruleOf(".lsr-rail-label-title").includes("var(--ls-outline-font") &&
      ruleOf(".lsr-rail-label-excerpt").includes("var(--ls-outline-font"),
    brief(railLabel)
  );
  const exactRule = (sel: string) => {
    const at = css.indexOf("\n" + sel + " {");
    if (at < 0) return "";
    const open = css.indexOf("{", at);
    return css.slice(open, css.indexOf("}", open) + 1);
  };
  check(
    "全局大纲面板放横条左侧、位置读 CSS 变量并跟随横条滑移，字号与卡片同一变量",
    ruleOf(".lsr-outline").includes("position: fixed;") &&
      ruleOf(".lsr-outline").includes("top: var(--ls-outline-top") &&
      ruleOf(".lsr-outline").includes("right: var(--ls-outline-right") &&
      ruleOf(".lsr-outline").includes("bottom: var(--ls-outline-bottom") &&
      ruleOf(".lsr-outline").includes("transition: right 90ms ease-out;") &&
      exactRule(".lsr-outline.lsr-outline-enter").includes("transition: none;") &&
      ruleOf(".lsr-outline").includes("font-size: var(--ls-outline-font") &&
      exactRule(".lsr-outline-title").includes("var(--ls-outline-font"),
    brief(ruleOf(".lsr-outline"))
  );
  check(
    "大纲设置按钮用双类名，避免被 Obsidian 默认按钮样式压过",
    css.includes(".lsr-outline-gear.lsr-outline-gear"),
    ""
  );
  check(
    "大纲标题默认显示全文，关掉开关才单行省略",
    exactRule(".lsr-outline-title").includes("white-space: normal;") &&
      exactRule(".lsr-outline.lsr-outline-clamp-title .lsr-outline-title").includes(
        "text-overflow: ellipsis;"
      ),
    brief(exactRule(".lsr-outline.lsr-outline-clamp-title .lsr-outline-title"))
  );
  check(
    "大纲标题间有分割线，关掉开关后面板加类去掉横线",
    exactRule(".lsr-outline-row").includes("border-bottom: 1px solid var(--background-modifier-border);") &&
      exactRule(".lsr-outline.lsr-outline-no-divider .lsr-outline-row").includes("border-bottom: 0;"),
    brief(exactRule(".lsr-outline.lsr-outline-no-divider .lsr-outline-row"))
  );
  check(
    "大纲设置浮层复用阅读设置 .lsr-pop 样式（贴齿轮下方，不再沉底）",
    exactRule(".lsr-outline-settings").includes("position: absolute;") &&
      exactRule(".lsr-outline-settings").includes("top: 40px;") &&
      css.includes(".lsr-pop-toggle.is-on") &&
      css.includes(".lsr-pop-reset"),
    brief(exactRule(".lsr-outline-settings"))
  );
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
    opened: null,
    newTab: null,
    currentPath: "",
    activeReaderPath: () => plugin.currentPath,
    activateReader: (b: any) => {
      plugin.opened = b;
    },
    openInNewTab: (b: any) => {
      plugin.newTab = b;
    },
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

  // 边搜边显：还没扫完就先把已有命中画出来，统计行标明进度
  const liveView: any = new SearchPane(plugin);
  const liveHost = document.createElement("div");
  document.body.appendChild(liveHost);
  liveView.mount(liveHost);
  liveView.query = "神";
  liveView.renderPartial(hits.slice(0, 10), 30, 120);
  const liveFixed = liveView.fixedEl as any;
  check(
    "检索中途先显示已有结果",
    liveHost.querySelectorAll(".lss-hit").length === 10,
    `${liveHost.querySelectorAll(".lss-hit").length} 条`
  );
  check("统计行标明还在检索", /检索中 30\/120/.test(liveFixed.textContent || ""), liveFixed.textContent);
  check("检索中不显示分页条", !liveFixed.querySelector(".lss-pager"));
  // 检索中切换排序：不能把已有结果当成「没有结果」清空
  liveFixed.querySelectorAll(".lss-sort-btn")[1].click();
  check(
    "检索中切换排序仍保留已有结果",
    liveHost.querySelectorAll(".lss-hit").length === 10,
    `${liveHost.querySelectorAll(".lss-hit").length} 条`
  );
  // 扫完：清掉「检索中」，恢复分页
  liveView.partialHits = null;
  liveView.partialInfo = null;
  liveView.results = hits;
  liveView.sort = "lib";
  liveView.renderResults();
  check("检索完成后不再显示检索中", !/检索中/.test(liveFixed.textContent || ""), liveFixed.textContent);
  check("检索完成后结果条数为整页", liveHost.querySelectorAll(".lss-hit").length === 50);
  liveView.unmount();
  liveHost.remove();

  // 结果行与书库书行同一套操作：单击 = 切换书籍，长按 / 右键 = 在新标签页另开
  const rowEls = (view.listEl as any).querySelectorAll(".lss-hit");
  const rowA = rowEls[0] as any;
  const rowB = rowEls[1] as any;
  const pointer = (row: any, type: string, x = 12, y = 12) => {
    const ev = new window.Event(type, { bubbles: true, cancelable: true }) as any;
    ev.clientX = x;
    ev.clientY = y;
    ev.button = 0;
    row.dispatchEvent(ev);
  };
  rowA.click();
  check("单击结果立即切换到当前阅读器", plugin.opened?.path === books[0].path, plugin.opened?.path);
  check("单击结果不新开标签页", plugin.newTab === null, plugin.newTab?.path);

  plugin.opened = null;
  pointer(rowB, "pointerdown");
  await new Promise((r) => window.setTimeout(r, 480));
  pointer(rowB, "pointerup");
  rowB.click();
  check("长按结果在新标签页打开", plugin.newTab?.path === books[1].path, plugin.newTab?.path);
  check("长按后不会再触发单击切换", plugin.opened === null, plugin.opened?.path);

  // 当前书标出：切哪本，哪条结果带 is-current
  plugin.newTab = null;
  plugin.currentPath = books[1].path;
  view.renderResults();
  const marked = Array.from((view.listEl as any).querySelectorAll(".lss-hit")) as any[];
  check("结果行标出当前正在阅读的那本", marked[1].classList.contains("is-current"), marked[1].className);
  check("其他结果不带当前书标记", !marked[0].classList.contains("is-current"), marked[0].className);
  check(
    "结果行带 data-path 供切书后同步高亮",
    marked[1].getAttribute("data-path") === books[1].path,
    marked[1].getAttribute("data-path")
  );
  check("结果行提示与书库一致", (marked[0].getAttribute("title") || "").includes("单击切换书籍"), marked[0].getAttribute("title"));
  // 切书后 markCurrent 只挪高亮，不重绘
  view.markCurrent(books[2].path);
  const moved = Array.from((view.listEl as any).querySelectorAll(".lss-hit")) as any[];
  check("切书后高亮立刻挪到新书", moved[2].classList.contains("is-current") && !moved[1].classList.contains("is-current"));
  plugin.currentPath = "";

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

  // 换排序 = 从头看：列表回到顶部（清空再填在同一个任务里，浏览器不会自己归零）
  {
    const box = view.listEl as any;
    const outer = box.parentElement as any;
    box.scrollTop = 900;
    outer.scrollTop = 30;
    const relBtn = (Array.from(fixed.querySelectorAll(".lss-sort-btn")) as any[]).find(
      (b) => b.textContent === "相关度"
    );
    relBtn.click();
    check("换排序后列表回到顶部", box.scrollTop === 0, String(box.scrollTop));
    check("换排序后外层容器也回顶", outer.scrollTop === 0, String(outer.scrollTop));
    libBtn.click();
  }

  // 边搜边显：滚到底要能继续看到新结果（以前「滚动过就停止刷新」，只能干等检索结束）
  {
    view.sort = "lib";
    view.page = 1;
    view.partialHits = null;
    view.partialInfo = null;
    view.query = "神";
    view.results = hits;
    view.renderResults();

    const box = view.listEl as any;
    Object.defineProperty(box, "scrollHeight", { value: 4000, configurable: true });
    Object.defineProperty(box, "clientHeight", { value: 500, configurable: true });

    // 一页装不下的部分也要铺出来，否则滚到底就再没有内容了
    const many = hits.slice(0, 80);
    box.scrollTop = 3500; // 已在底部：4000 - 3500 - 500 = 0
    view.partialAt = 0;
    view.renderPartial(many, 100, 4113);
    check(
      "边搜时超过一页也全铺出来",
      box.querySelectorAll(".lss-hit").length === 80,
      `${box.querySelectorAll(".lss-hit").length} 条`
    );
    check(
      "已经到底时新结果不再自动把列表往下拽",
      box.scrollTop === 3500,
      `${box.scrollTop}/${box.scrollHeight}`
    );

    // 下面还压着结果时，右下角给一个「↓ 还有 N 条」的入口（代替自动跟随）
    const measure = () => {
      Array.from(box.querySelectorAll(".lss-hit")).forEach((el: any, i: number) => {
        Object.defineProperty(el, "offsetTop", { value: i * 40, configurable: true });
        Object.defineProperty(el, "offsetHeight", { value: 40, configurable: true });
      });
    };
    measure();
    box.scrollTop = 1000; // 视口 1000–1500，第 38 条起在下面
    (view as any).syncMorePill();
    const pill = view.moreEl as any;
    check("滚到中间时提示下面还有多少条", !pill.classList.contains("lsr-hidden"), pill.className);
    check(
      "提示条数按实际没看到的算",
      pill.textContent === "↓ 还有 42 条",
      pill.textContent
    );
    pill.click();
    check("点提示条跳到底部", box.scrollTop === box.scrollHeight, `${box.scrollTop}`);
    check("到底后提示自动收起", pill.classList.contains("lsr-hidden"), pill.className);
    box.scrollTop = 0;
    (view as any).syncMorePill();
    check("停在顶部时不提示（长列表本来就这样）", pill.classList.contains("lsr-hidden"), pill.className);

    // 停在中间读的时候：按锚点回位，不把人扯到底部
    let restored: any = null;
    const realRestore = view.restoreAnchor.bind(view);
    view.captureAnchor = () => ({ path: many[25].book.path, index: 25, delta: 0 });
    view.restoreAnchor = (b: any, a: any, f: any) => {
      restored = a;
      realRestore(b, a, f);
    };
    box.scrollTop = 1000; // 4000 - 1000 - 500 = 2500 > 120：不在底部
    view.partialAt = 0;
    view.renderPartial(many, 100, 4113);
    check("停在中间时按锚点回位、不跳到最底", restored?.index === 25, JSON.stringify(restored));
    delete view.captureAnchor;
    delete view.restoreAnchor;

    // 超过上限的部分给一句说明，别让人以为只有这么多
    const huge = Array.from({ length: 420 }, (_, i) => hits[i % hits.length]);
    view.partialAt = 0;
    view.renderPartial(huge, 300, 4113);
    check("边搜的铺开有条数上限", box.querySelectorAll(".lss-hit").length === 400, `${box.querySelectorAll(".lss-hit").length} 条`);
    check(
      "超出上限时提示还有多少条",
      /还有 20 条/.test(box.querySelector(".lss-hint-dim")?.textContent || ""),
      box.querySelector(".lss-hint-dim")?.textContent
    );

    // 收尾：他在第 60 条附近 → 切成按页显示后落到第 2 页，而不是弹回第一页
    view.partialHits = null;
    view.partialInfo = null;
    view.results = many;
    view.captureAnchor = () => ({ path: many[59].book.path, index: 59, delta: 0 });
    view.renderResults(undefined, true);
    delete view.captureAnchor;
    check("收尾时落到正在看的那一页", view.page === 2, String(view.page));
    const page2Rows = Array.from(box.querySelectorAll(".lss-hit")) as any[];
    check(
      "收尾后仍在同一页看到那本书",
      page2Rows.length === 30 && page2Rows.some((r) => r.getAttribute("data-path") === many[59].book.path),
      `${page2Rows.length} 条`
    );

    delete box.scrollHeight;
    delete box.clientHeight;
    box.scrollTop = 0;
    view.results = hits;
    view.page = 1;
  }

  // 检索收尾会整页重画：不能把已经往下翻的人弹回开头
  {
    view.page = 1;
    view.renderResults();
    const geom = (root: any) => {
      Array.from(root.querySelectorAll(".lss-hit")).forEach((el: any, i: number) => {
        Object.defineProperty(el, "offsetTop", { value: i * 40, configurable: true });
        Object.defineProperty(el, "offsetHeight", { value: 40, configurable: true });
      });
    };
    const box = view.listEl as any;
    geom(box);
    box.scrollTop = 0;
    check("本来就在顶部时不记录滚动位置", (view as any).captureAnchor(box) === null);

    box.scrollTop = 200; // 第 6 条正好在视口顶部
    const anchor = (view as any).captureAnchor(box);
    check(
      "记住视口顶部那条结果",
      anchor?.path === view.sortedHits(hits)[5].book.path && anchor?.index === 5 && anchor?.delta === 0,
      JSON.stringify(anchor)
    );

    // 收尾重绘（keepScroll）：新行插完后按锚点放回去
    let captured = false;
    const orig = (view as any).captureAnchor.bind(view);
    (view as any).captureAnchor = (b: any) => {
      captured = true;
      return orig(b);
    };
    view.renderResults(undefined, true);
    check("检索收尾重绘会先记下位置", captured, String(captured));
    geom(view.listEl);
    (view as any).restoreAnchor(view.listEl, anchor);
    check(
      "收尾重绘后停回原来那条",
      Math.abs((view.listEl as any).scrollTop - 200) <= 1,
      String((view.listEl as any).scrollTop)
    );

    captured = false;
    view.renderResults();
    check("换词/翻页这类重绘仍回到顶部（不保留位置）", !captured);
    delete (view as any).captureAnchor;

    // 那本书掉出当前页（比如结果变少）时按序号回退，别滚到莫名其妙的地方
    geom(view.listEl);
    (view as any).restoreAnchor(view.listEl, { path: "不存在的书.md", index: 2, delta: 10 });
    check(
      "目标不在当前页时按序号回退",
      Math.abs((view.listEl as any).scrollTop - 70) <= 1,
      String((view.listEl as any).scrollTop)
    );
  }

  // 重新搜索：列表必须回到顶部，不能停在上一次搜索的位置
  {
    view.page = 1;
    view.results = hits;
    view.query = "神";
    view.renderResults();
    const box = view.listEl as any;
    const outer = box.parentElement as any;
    const grand = outer.parentElement as any;
    box.scrollTop = 1200;
    outer.scrollTop = 40;
    grand.scrollTop = 55;
    view.onQueryChange("恩典");
    check("重新搜索时结果列表回到顶部", box.scrollTop === 0, String(box.scrollTop));
    check("重新搜索时外层滚动容器也回顶", outer.scrollTop === 0, String(outer.scrollTop));
    check("重新搜索时更外层（如 view-content）也回顶", grand.scrollTop === 0, String(grand.scrollTop));
    window.clearTimeout((view as any).runTimer);
    // 刚换词、列表里只有「正在检索」提示时，第一批量不能被当成「已经滚到底」
    view.partialAt = 0;
    view.partialHits = null;
    view.partialInfo = null;
    Object.defineProperty(box, "scrollHeight", { value: 40, configurable: true });
    Object.defineProperty(box, "clientHeight", { value: 500, configurable: true });
    box.scrollTop = 0;
    view.renderPartial(hits.slice(0, 20), 20, 4113);
    check("刚换关键词时不会被拽到底部", box.scrollTop === 0, String(box.scrollTop));
    delete box.scrollHeight;
    delete box.clientHeight;

    // 结果还没铺满一屏时不跟随：没有可滚的内容，去「贴底」只会把列表定位到底部
    view.renderResults();
    Object.defineProperty(box, "scrollHeight", { value: 600, configurable: true });
    Object.defineProperty(box, "clientHeight", { value: 700, configurable: true });
    box.scrollTop = 0;
    view.partialAt = 0;
    view.renderPartial(hits.slice(0, 5), 5, 4113);
    check("内容不足一屏时不自动贴底", box.scrollTop === 0, String(box.scrollTop));
    (view as any).scrollToBottom();
    check("内容不足一屏时贴底也不动列表", box.scrollTop === 0, String(box.scrollTop));
    delete box.scrollHeight;
    delete box.clientHeight;
    // 回车重搜（runNow）同样回顶部
    box.scrollTop = 800;
    view.runNow("祷告");
    check("回车重搜也回到顶部", box.scrollTop === 0, String(box.scrollTop));
    // 这轮检索是异步的，直接作废，别写进后面的用例
    view.token++;
    view.query = "神";
    view.results = hits;
    view.page = 1;
  }
}


// ============================================================ 2a-2. 检索结果的文件名也高亮
function testSearchTitleHighlight() {
  const library = mkLibrary(["书库/分类/神爱篇.md", "书库/分类/其他.md"]);
  const plugin: any = {
    settings: mkSettings(),
    library,
    saveSettings: async () => {},
    openInNewTab: () => {},
  };
  const view: any = new SearchPane(plugin);
  const host = document.createElement("div");
  document.body.appendChild(host);
  view.mount(host);

  view.query = "神爱";
  view.results = [
    {
      book: library.books.find((b: any) => b.title === "神爱篇"),
      snippet: "",
      ranges: [],
      count: 1,
      offset: 0,
      matchStart: 0,
      matchLength: 2,
    },
  ];
  view.renderResults();
  const title = view.listEl.querySelector(".lss-hit-title") as any;
  const marks = Array.from(title.querySelectorAll("mark.ls-hit")).map((m: any) => m.textContent);
  check("检索结果标题按关键词高亮文件名", marks.join("|") === "神爱", marks.join("|"));
  check("高亮后文件名文字完整", title.textContent === "神爱篇", title.textContent);
  host.remove();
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

  // 「检索了多少就先显示多少」：命中后立刻推快照，不等全库扫完
  const many = Array.from({ length: 40 }, (_, i) => ({
    path: `书库/多/${i}.md`,
    rel: `多/${i}.md`,
    cat: "多",
    group: "",
    title: `第${i + 1}篇`,
    size: 10,
    mtime: 1,
    seq: i,
  }));
  const manyRead = async (b: any) => (b.seq < 3 ? "神就是爱，神爱世人。" : "别的字。");
  let firstDone = 0;
  let snapshots = 0;
  let lastDone = 0;
  let lastCount = 0;
  const streamed = await fullTextSearch("神", many as any, manyRead, {
    concurrency: 1,
    onHits: (partial, done) => {
      snapshots++;
      if (!firstDone) firstDone = done;
      lastDone = done;
      lastCount = partial.length;
    },
  });
  check("边搜边出：第一篇命中就推送快照", firstDone === 1, String(firstDone));
  check("边搜边出：快照会持续推送", snapshots >= 3, String(snapshots));
  check("边搜边出：最后一份快照覆盖整个候选集", lastDone === 40 && lastCount === 3, `${lastDone}/${lastCount}`);
  check("边搜边出：最终结果与快照一致", streamed.length === 3);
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

// ============================================================ 2c-2. 设置页显示索引进度
async function testSettingsIndexStatus() {
  const plugin: any = mkIgnorePlugin(PATHS).plugin;
  const status: SearchIndexStatus = {
    state: "ready",
    done: 3,
    total: 3,
    docs: 3,
    bytes: 2 * 1024 * 1024,
    builtAt: new Date(2026, 10, 28, 7, 30).getTime(),
  };
  plugin.searchIndex = {
    subscribe: (fn: (s: SearchIndexStatus) => void) => {
      fn(status);
      return () => {};
    },
    getStatus: () => status,
  };
  const tab: any = new LibrarySettingTab(
    { workspace: { getLeavesOfType: () => [] } } as any,
    plugin
  );
  tab.display();
  const el = tab.containerEl.querySelector(".ls-search-index-state");
  check("设置页显示索引状态", !!el);
  check("设置页显示篇数", (el?.textContent || "").includes("3 篇"), el?.textContent);
  check(
    "设置页显示体积和更新时间",
    /约 2\.0 MB，更新于 11-28 07:30/.test(el?.textContent || ""),
    el?.textContent
  );
  check(
    "设置页提供增量更新按钮",
    (tab.containerEl.querySelector(".ls-index-update")?.textContent || "").includes("增量更新")
  );
  check(
    "设置页提供全部重建按钮",
    (tab.containerEl.querySelector(".ls-index-rebuild")?.textContent || "").includes("全部重建")
  );

  const calls: string[] = [];
  plugin.updateIndex = async () => {
    calls.push("inc");
  };
  plugin.rebuildIndex = async () => {
    calls.push("full");
  };
  (tab.containerEl.querySelector(".ls-index-update") as any).click();
  await Promise.resolve();
  (tab.containerEl.querySelector(".ls-index-rebuild") as any).click();
  await Promise.resolve();
  check("两种索引更新模式各自可用", calls.join(",") === "inc,full", calls.join(","));
}

// ============================================================ 2d. 正文签名索引（整句检索）
async function testSearchIndex() {
  const docs: Record<string, string> = {
    "书库/a.md": "神爱世人，甚至将他的独生子赐给他们。",
    "书库/b.md": "平安喜乐，恩典满满。",
    "书库/c.md": "神爱世人和平安都在这里，阿们。",
  };
  const books = Object.keys(docs).map((path, i) => ({
    path,
    mtime: 1,
    size: 100,
    title: path,
    seq: i,
  }));
  const store = new MemorySearchIndexStore();
  const idx = new SearchIndex(store, async (b: any) => docs[b.path]);

  check("索引没建好时返回 null（调用方扫全库）", idx.candidates("神爱", books as any) === null);
  await idx.ensure([], "fp-1");
  check("书目还没扫完时不建空索引", idx.candidates("神爱", books as any) === null);
  await idx.ensure(books as any, "fp-1");
  check("索引建好后可用", idx.ready);
  const metaState = idx.getStatus();
  check(
    "索引状态带体积与建立时间",
    metaState.bytes > 0 && metaState.builtAt > 0,
    `bytes=${metaState.bytes} builtAt=${metaState.builtAt}`
  );

  const whole = idx.candidates("神爱世人，甚至将他的独生子赐给他们", books as any)!;
  check("整句检索命中唯一一篇", whole.size === 1 && whole.has("书库/a.md"), [...whole].join(","));
  const one = idx.candidates("神爱", books as any)!;
  check("单个词的候选含所有命中书", one.size === 2 && one.has("书库/a.md") && one.has("书库/c.md"), [...one].join(","));
  const words = idx.candidates("神爱 平安", books as any)!;
  check(
    "多关键词各取片段，不跨空格拼接",
    words.size === 1 && words.has("书库/c.md"),
    [...words].join(",")
  );
  check("单字没有片段，退回全库", idx.candidates("神", books as any) === null);
  check("不存在的句子候选为空", idx.candidates("完全不相干的句子", books as any)!.size === 0);

  // 指纹相同、文件没动 → 不再读盘
  let reads = 0;
  const idx2 = new SearchIndex(store, async (b: any) => {
    reads++;
    return docs[b.path];
  });
  await idx2.ensure(books as any, "fp-1");
  check("同一份索引不重复建", reads === 0, `reads=${reads}`);

  // 文件改了但还没重建 → 保守进候选，宁可多读也不能漏
  const changed = books.map((b) => (b.path === "书库/b.md" ? { ...b, mtime: 2 } : b));
  const pending = idx2.candidates("神爱", changed as any)!;
  check("改动过的书仍进候选", pending.has("书库/b.md"), [...pending].join(","));

  docs["书库/b.md"] = "神爱世人也出现在这篇里。";
  reads = 0;
  const idx3 = new SearchIndex(store, async (b: any) => {
    reads++;
    return docs[b.path];
  });
  await idx3.ensure(changed as any, "fp-1");
  check("只重建改动的一篇", reads === 1, `reads=${reads}`);
  const updated = idx3.candidates("神爱", changed as any)!;
  check("新正文进入候选", updated.has("书库/b.md"), [...updated].join(","));

  // 只删书、没有新增/修改时，也要把删掉的签名从持久层移除
  const afterDelete = changed.filter((b) => b.path !== "书库/a.md");
  const idxDel = new SearchIndex(store, async (b: any) => docs[b.path]);
  await idxDel.ensure(afterDelete as any, "fp-1");
  const leftPaths = (await store.load()).docs.map((d) => d.path);
  check("删书后持久层也移除签名", !leftPaths.includes("书库/a.md"), leftPaths.join(","));

  // 「重建索引」要真的全量重建：清掉持久签名后重新读每一篇
  let allReads = 0;
  const rebuilt = new SearchIndex(store, async (b: any) => {
    allReads++;
    return docs[b.path];
  });
  await rebuilt.clear();
  check("重建前持久层被清空", (await store.load()).docs.length === 0);
  await rebuilt.ensure(afterDelete as any, "fp-1");
  check("重建会重新读所有书", allReads === afterDelete.length, `reads=${allReads}`);

  // 状态可选订阅：建的时候是 building，建完变 ready，界面据此显示进度
  const watched = new SearchIndex(store, async (b: any) => docs[b.path]);
  const seen: SearchIndexStatus[] = [];
  const off = watched.subscribe((s) => seen.push(s));
  check("订阅时立刻拿到当前状态", seen.length === 1 && seen[0].state === "idle");
  const building = watched.ensure(books as any, "fp-2");
  check("建索引过程中状态为 building", watched.getStatus().state === "building");
  await building;
  check("建好后状态变成 ready", watched.getStatus().state === "ready");
  check("订阅收到完整状态序列", seen.some((s) => s.state === "building") && seen[seen.length - 1].state === "ready");
  off();

  // 接到搜索面板：只读候选那几篇，整句仍走原来的高亮 / 小节定位
  const library = mkLibrary(Object.keys(docs));
  let paneReads = 0;
  (library as any).read = async (b: any) => {
    paneReads++;
    return docs[b.path];
  };
  const plugin: any = {
    settings: mkSettings(),
    library,
    searchIndex: idx3,
    saveSettings: async () => {},
    openInNewTab: () => {},
  };
  const view: any = new SearchPane(plugin);
  const host = document.createElement("div");
  document.body.appendChild(host);
  view.mount(host);
  const statusEl = host.querySelector(".lss-index-status");
  check("搜索页显示索引状态条", !!statusEl);
  check("状态条显示已就绪", (statusEl?.textContent || "").includes("已就绪"), statusEl?.textContent);
  check(
    "状态条只显示已就绪与篇数，不堆大小和时间",
    /索引已就绪（\d+ 篇）/.test(statusEl?.textContent || "") &&
      !/约 \d+(\.\d+)? (KB|MB)|更新于/.test(statusEl?.textContent || ""),
    statusEl?.textContent
  );
  view.query = "神爱世人也出现在这篇里";
  await view.run();
  check("整句检索只读候选文件", paneReads === 1, `reads=${paneReads}`);
  check(
    "整句检索结果正确",
    view.results?.length === 1 && view.results[0].book.path === "书库/b.md",
    `${view.results?.length}`
  );
  host.remove();
}

// ============================================================ 2d-2. 增量更新不清空索引
async function testIncrementalIndexUpdate() {
  const plugin: any = Object.create(LivingStonePlugin.prototype);
  plugin.settings = mkSettings();
  plugin.library = mkLibrary(["书库/a.md", "书库/b.md"]);
  plugin.saveNow = async () => {};
  let ensures = 0;
  let clears = 0;
  plugin.searchIndex = {
    ensure: async () => {
      ensures++;
    },
    clear: async () => {
      clears++;
    },
  };
  await LivingStonePlugin.prototype.updateIndex.call(plugin);
  check("增量更新调用 ensure 且不清空索引", ensures === 1 && clears === 0, `ensure=${ensures} clear=${clears}`);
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
  const kidsOfTop = () => Array.from(root.querySelectorAll(".lsb-vrow.is-open")) as any[];
  check("初始已展开（有未隐藏的子树）", kidsOfTop().length > 0);

  const btn = Array.from(root.querySelectorAll(".lsb-icon-btn")) as any[];
  const collapseBtn = btn.find((b) => (b.getAttribute("aria-label") || "").includes("折叠"));
  check("找到全部折叠按钮", !!collapseBtn, btn.map((b) => b.getAttribute("aria-label")).join("|"));

  collapseBtn.click();
  check("全部折叠后无展开子树", kidsOfTop().length === 0);
  check("expanded 已清空", view.expanded.size === 0, String(view.expanded.size));
  check("按钮变为全部展开", !!Array.from(root.querySelectorAll(".lsb-icon-btn")).find((b: any) => (b.getAttribute("aria-label") || "").includes("展开")));

  // 再点一次应重新展开一级分类
  (Array.from(root.querySelectorAll(".lsb-icon-btn")) as any[])
    .find((b) => (b.getAttribute("aria-label") || "").includes("展开"))
    .click();
  check("再点可恢复展开", kidsOfTop().length > 0);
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
    recentCalls: [] as Array<{ path: string; opts: any }>,
    rememberRecent(path: string, opts: any = {}) {
      this.recentCalls.push({ path, opts });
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
    bumpOutlineFontSize(delta: number) {
      this.settings.outlineFontSize = Math.min(20, Math.max(10, this.settings.outlineFontSize + delta));
    },
    toggleOutlineKeepOpen() {
      this.settings.outlineKeepOpen = !this.settings.outlineKeepOpen;
    },
    toggleOutlineFullTitle() {
      this.settings.outlineFullTitle = !this.settings.outlineFullTitle;
    },
    toggleOutlineDivider() {
      this.settings.outlineDivider = !this.settings.outlineDivider;
    },
    toggleStatusField(field: string) {
      this.settings[field] = !this.settings[field];
    },
    activateReader(b: any, opts?: any) {
      this.opened = b;
      this.openedOpts = opts;
    },
    openInNewTab(b: any, opts?: any) {
      this.newTabOpened = b;
      this.newTabOpts = opts;
    },
    revealedCurrent: 0,
    revealCurrentInLibrary() {
      this.revealedCurrent++;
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
  check(
    "从书库等入口打开走默认路径（会更新历史顺序）",
    plugin.recentCalls.length === 1 && plugin.recentCalls[0].opts.keepOrder === false,
    JSON.stringify(plugin.recentCalls)
  );

  const btnByLabel = (label: string) =>
    (Array.from(view.contentEl.querySelectorAll(".lsr-btn")) as any[]).find(
      (b: any) => b.getAttribute("aria-label") === label
    );
  check("工具栏有阅读历史入口", !!btnByLabel("阅读历史"));
  check("工具栏有『在书库中显示当前文件』按钮", !!btnByLabel("在书库中显示当前文件"));
  (btnByLabel("在书库中显示当前文件") as any)?.click();
  check("点按钮会请求书库定位当前文件", plugin.revealedCurrent === 1, String(plugin.revealedCurrent));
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
    const p: any = document.createElement("p");
    p.textContent =
      idx === 0
        ? "正文甲：神的佳偶在神圣生命的成熟里，成了书拉密女。"
        : "正文乙：在雅歌里我们看见，基督得胜的佳偶美丽如得撒。";
    body.appendChild(p);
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
  const railTitleId = dots[1]?.getAttribute("aria-labelledby") || "";
  check(
    "横线只显示纲目卡片，不再由 aria-label 弹出额外黑色标题气泡",
    !dots[1]?.hasAttribute("aria-label") &&
      !dots[1]?.hasAttribute("title") &&
      !!railTitleId &&
      view.contentEl.querySelector(`#${railTitleId}`)?.textContent === tocItems[1]?.textContent,
    `aria-labelledby=${railTitleId} / aria-label=${dots[1]?.getAttribute("aria-label")}`
  );
  check(
    "悬停标签的标题就是纲目文字，正文预览单独一层",
    dots[1]?.querySelector(".lsr-rail-label-title")?.textContent === tocItems[1]?.textContent &&
      !!dots[1]?.querySelector(".lsr-rail-label-excerpt"),
    dots[1]?.querySelector(".lsr-rail-label")?.textContent
  );
  check(
    "圆点/横线/标题分三层，悬停不圆点尺寸不变",
    !!dots[1]?.querySelector(".lsr-rail-point") && !!dots[1]?.querySelector(".lsr-rail-line"),
    dots[1]?.innerHTML.slice(0, 80)
  );
  check(
    "横线初始长度统一，底板宽度仍按标题字数",
    Number.parseFloat(dots[1]?.style.getPropertyValue("--rail-w") || "0") ===
      Number.parseFloat(dots[0]?.style.getPropertyValue("--rail-w") || "0") &&
      Number.parseFloat(dots[1]?.style.getPropertyValue("--rail-label-w") || "0") >
        Number.parseFloat(dots[0]?.style.getPropertyValue("--rail-label-w") || "0"),
    `${dots[0]?.style.getPropertyValue("--rail-w")} / ${dots[1]?.style.getPropertyValue("--rail-w")}`
  );

  const dotTop = (d: any) => Number.parseFloat(d.style.top);
  check("靠前标题的圆点在滑轨顶部", dotTop(dots[0]) < 1, dots[0]?.style.top);
  check("靠后标题的圆点按正文位置下移", dotTop(dots[1]) > 45 && dotTop(dots[1]) < 55, dots[1]?.style.top);

  // 指针沿滑轨扫过：路过哪个圆点就显示哪个圆点的纲目，不必正好压在 8px 的小圆点上
  const railMain: any = view.contentEl.querySelector(".lsr-main");
  const railTrack: any = view.contentEl.querySelector(".lsr-rail");
  railMain.getBoundingClientRect = () => ({ top: 0, bottom: 1000, left: 0, right: 600, width: 600, height: 1000 });
  // 滑轨为让出滚动条整体左移 12px：右缘到 588，滚动条带在 588~600。
  // 下面的 moveTo(592, ...) 故意落在滚动条带上，验证按滑块仍能触发渐长/卡片。
  railTrack.getBoundingClientRect = () => ({ top: 0, bottom: 1000, left: 576, right: 588, width: 12, height: 1000 });
  const moveTo = (x: number, y: number) =>
    railMain.dispatchEvent(new (window as any).MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }));
  const railW = (d: any) => Number.parseFloat(d.style.getPropertyValue("--rail-w") || "0");
  const railH = (d: any) => Number.parseFloat(d.style.getPropertyValue("--rail-h") || "0");
  const railHitW = (d: any) => Number.parseFloat(d.style.getPropertyValue("--rail-hit-w") || "0");
  moveTo(592, 495);
  check(
    "指针落在滚动条带上（x=592，滑轨右缘 588）仍能触发，滑块可按住拖动",
    dots[1].classList.contains("is-near") && !dots[0].classList.contains("is-near"),
    dots.map((d: any) => d.className).join(" | ")
  );
  check(
    "越靠近指针横线越长，最长 46px、平时 12px",
    railW(dots[1]) > railW(dots[0]) && railW(dots[1]) > 40 && railW(dots[0]) === 12,
    `${railW(dots[0])} → ${railW(dots[1])}`
  );
  check(
    "越靠近指针横线也越粗，最粗 3px",
    railH(dots[1]) === 3 && railH(dots[0]) === 2,
    `${railH(dots[0])} → ${railH(dots[1])}`
  );
  check(
    "最近的纲目在标题下带出正文预览",
    (dots[1].querySelector(".lsr-rail-label-excerpt")?.textContent || "").includes("正文乙"),
    dots[1].querySelector(".lsr-rail-label-excerpt")?.textContent
  );
  check(
    "卡片宽度按阅读区可用宽度收窄，窄窗口不被裁",
    Number.parseFloat(railTrack.style.getPropertyValue("--rail-avail-w") || "0") > 0,
    railTrack.style.getPropertyValue("--rail-avail-w")
  );
  moveTo(592, 5);
  check(
    "挪到另一个圆点，显示跟着换",
    dots[0].classList.contains("is-near") && !dots[1].classList.contains("is-near") &&
      railW(dots[0]) > railW(dots[1]),
    `${railW(dots[0])} ← ${railW(dots[1])}`
  );
  check(
    "预览也跟着换成这一节的内容",
    (dots[0].querySelector(".lsr-rail-label-excerpt")?.textContent || "").includes("正文甲")
  );
  moveTo(592, 450);
  check(
    "停在两个圆点之间也显示最近的一节，横线按距离渐长",
    dots[1].classList.contains("is-near") &&
      !dots[0].classList.contains("is-near") &&
      dots.filter((d: any) => d.classList.contains("is-near")).length === 1 &&
      railW(dots[1]) > railW(dots[0]) &&
      railW(dots[1]) < 46,
    `${dots.map((d: any) => d.className).join(" | ")} / ${railW(dots[0])} → ${railW(dots[1])}`
  );
  // 高斯衰减（不是线性）：离焦点约 50px 时已快速缩到接近基础长度，
  // 若退化成线性（1-50/130）这里会是 ~35px，明显偏长
  check(
    "距离拉远时横线快速缩回基础长度（高斯而非线性）",
    railW(dots[1]) < 22,
    `dist≈50 → ${railW(dots[1])}px（线性会是 ~35px）`
  );
  moveTo(200, 500);
  check(
    "指针离开滑轨这一条就收起，横线恢复原始长度",
    dots.every((d: any) => !d.classList.contains("is-near") && !d.classList.contains("is-prox")) &&
      dots.every((d: any) => railW(d) === 12 && railH(d) === 2),
    dots.map((d: any) => d.className + ":" + railW(d) + "/" + railH(d)).join(" | ")
  );

  // 触屏在滑轨附近滑动：抬手前跟着触点走，抬手后收起。记录 stopPropagation 是否被调用
  // （触屏手势冒泡到 Obsidian 会被识别成命令面板，必须吃掉）。
  const touchAt = (type: string, x: number, y: number, target: any = railMain) => {
    const ev: any = new (window as any).Event(type, { bubbles: true, cancelable: true });
    const touch = { clientX: x, clientY: y };
    ev.touches = [touch];
    ev.changedTouches = [touch];
    let stopped = false;
    const origStop = ev.stopPropagation.bind(ev);
    ev.stopPropagation = () => {
      stopped = true;
      origStop();
    };
    ev.wasStopped = () => stopped;
    target.dispatchEvent(ev);
    return ev;
  };
  // 线短（静止 12px）时判定带窄：远处触点 x=545（离滑轨右缘 43px）在带外，不触发
  const touchFar = touchAt("touchstart", 545, 495);
  check(
    "线短时触屏判定带窄，远处触点不触发、不拦滚动",
    !dots[1].classList.contains("is-near") && touchFar.defaultPrevented === false
  );
  // 触点落在静止横线（x=578，判定带左缘约 574）才接管，线随之变长
  const touchBand = touchAt("touchmove", 578, 495);
  check(
    "触屏靠近滑轨触发、线变长",
    dots[1].classList.contains("is-near") && railW(dots[1]) > railW(dots[0]),
    `${railW(dots[0])} → ${railW(dots[1])}`
  );
  check(
    "带内 touchmove 阻止滚屏（只切纲目，不出滑块卡片）",
    touchBand.defaultPrevented === true
  );
  check(
    "带内 touchmove 阻止冒泡（不误触发 Obsidian 命令面板）",
    touchBand.wasStopped() === true
  );
  // 手势一旦接管，后续即使滑到横线左段（x=545）也持续跟随，不再重判判定带
  touchAt("touchmove", 545, 495);
  check(
    "接管后滑到横线左段仍持续跟随（手势锁）",
    dots[1].classList.contains("is-near")
  );
  const touchOutside = touchAt("touchmove", 200, 495);
  check(
    "接管后滑出带也不拦都不放（手势锁持续），避免中途漏一次触发命令面板",
    touchOutside.defaultPrevented === true && touchOutside.wasStopped() === true
  );
  touchAt("touchmove", 592, 495);
  const touchEnd = touchAt("touchend", 592, 495);
  check("抬手后收起预览", dots.every((d: any) => !d.classList.contains("is-near")));
  check(
    "抬手 touchend 阻止冒泡（不误触发 Obsidian 命令面板）",
    touchEnd.wasStopped() === true
  );

  // 触屏以抬手落点决定是否跳转：touchstart/touchend 不 cancel 默认行为，
  // 但跳转已在 touchend 里按抬手坐标完成，浏览器补发的 click 必须挡掉。
  const tapPoint: any = dots[1].querySelector(".lsr-rail-point");
  const scrollTos: number[] = [];
  const origScrollTo = reader.scrollTo;
  reader.scrollTo = (opts: any) => scrollTos.push(Number(opts?.top ?? 0));
  const tapStart = touchAt("touchstart", 578, 495, tapPoint);
  const tapEnd = touchAt("touchend", 578, 495, tapPoint);
  check(
    "轻点横线不拦 touchstart/touchend",
    tapStart.defaultPrevented === false &&
      tapEnd.defaultPrevented === false &&
      tapEnd.wasStopped() === true
  );
  check(
    "移动端轻点横线在抬手时跳转到对应标题",
    view.activeTocId === ids[1] && scrollTos.length === 1 && scrollTos[0] > 0,
    `active=${view.activeTocId} / scrollTo=${scrollTos.join(",")}`
  );
  dots[1].click();
  check("补发的 click 不再跳第二次", scrollTos.length === 1, `scrollTo=${scrollTos.join(",")}`);
  view.activeTocId = ids[0];
  view.renderTocActive();

  // 滑动后抬手：落点仍在横条上（x=545，横线左端约 541）→ 跳到那条标题
  scrollTos.length = 0;
  touchAt("touchstart", 578, 495, tapPoint);
  touchAt("touchmove", 545, 495, railMain);
  const swipeEndOn = touchAt("touchend", 545, 495, railMain);
  check(
    "滑动后手指在横条上离开，跳到对应标题",
    view.activeTocId === ids[1] &&
      scrollTos.length === 1 &&
      swipeEndOn.wasStopped() === true,
    `active=${view.activeTocId} / scrollTo=${scrollTos.join(",")}`
  );
  view.activeTocId = ids[0];
  view.renderTocActive();

  // 滑动后抬手：落点在横条外（x=530，横线左端约 541）→ 不跳
  scrollTos.length = 0;
  touchAt("touchstart", 578, 495, tapPoint);
  touchAt("touchmove", 545, 495, railMain);
  const swipeEndOff = touchAt("touchend", 530, 495, railMain);
  check(
    "滑动后手指在横条外离开，不跳转",
    view.activeTocId === ids[0] &&
      scrollTos.length === 0 &&
      swipeEndOff.wasStopped() === true,
    `active=${view.activeTocId} / scrollTo=${scrollTos.join(",")}`
  );

  // 抬手点落在两条横线之间的空白、但仍在拉长横条形成的钟形曲线内：跳到卡片显示的标题
  scrollTos.length = 0;
  touchAt("touchstart", 578, 495, tapPoint);
  touchAt("touchmove", 578, 486, railMain);
  const curveEndIn = touchAt("touchend", 560, 486, railMain);
  check(
    "抬手落在横线间但曲线范围内，跳到所显示的标题",
    view.activeTocId === ids[1] &&
      scrollTos.length === 1 &&
      curveEndIn.wasStopped() === true,
    `active=${view.activeTocId} / scrollTo=${scrollTos.join(",")}`
  );
  view.activeTocId = ids[0];
  view.renderTocActive();
  // 同一个焦点高度，抬手落到远离焦点的窄处（曲线外）就不跳
  scrollTos.length = 0;
  touchAt("touchstart", 578, 495, tapPoint);
  touchAt("touchmove", 578, 486, railMain);
  const curveEndOut = touchAt("touchend", 560, 540, railMain);
  check(
    "抬手落在曲线外的窄处不跳转",
    view.activeTocId === ids[0] &&
      scrollTos.length === 0 &&
      curveEndOut.wasStopped() === true,
    `active=${view.activeTocId} / scrollTo=${scrollTos.join(",")}`
  );
  reader.scrollTo = origScrollTo;

  // 滑块路过（指针不在滑轨上）：只拉长横线，不弹标题卡片
  moveTo(200, 500);
  reader.scrollTop = 1500;
  reader.dispatchEvent(new (window as any).Event("scroll", { bubbles: true }));
  check(
    "滑块路过只拉长横线、不显示卡片",
    dots[1].classList.contains("is-near") &&
      railTrack.classList.contains("lsr-rail-no-card") &&
      railW(dots[1]) > railW(dots[0]),
    `${railW(dots[0])} → ${railW(dots[1])}`
  );

  // 按住滑块拖动（指针停在滑轨带上）：卡片跟着滑块显示，焦点也不能卡在起点
  moveTo(592, 5);
  reader.scrollTop = 1500;
  reader.dispatchEvent(new (window as any).Event("scroll", { bubbles: true }));
  check(
    "按住滑块拖动时才显示卡片，且焦点贴着滑块附近的圆点",
    dots[1].classList.contains("is-near") &&
      !railTrack.classList.contains("lsr-rail-no-card") &&
      railW(dots[1]) > railW(dots[0]),
    `${railW(dots[0])} → ${railW(dots[1])}`
  );
  reader.scrollTop = 0;
  reader.dispatchEvent(new (window as any).Event("scroll", { bubbles: true }));

  // 正文贴近滑轨时命中区跟着线长走：线画到文字上方，那一段也应能命中。
  // body 内容右缘设到 560，横线仍按高斯到 46px，命中区不再钳到 20px。
  const bodyRectOrig = body.getBoundingClientRect;
  body.getBoundingClientRect = () => ({
    top: 0, bottom: 1000, left: 0, right: 560, width: 560, height: 1000,
  });
  moveTo(592, 495);
  check(
    "正文贴近滑轨时线长仍到 46px（视觉不变）",
    railW(dots[1]) > 40 && railW(dots[1]) <= 46,
    `文字右缘 560 / 滑轨右缘 588 → 线长 ${railW(dots[1])}px`
  );
  check(
    "正文贴近滑轨时命中区与线等长，不再钳在文字右缘",
    railHitW(dots[1]) === railW(dots[1]) && railHitW(dots[1]) > 40,
    `线长 ${railW(dots[1])}px / 命中区 ${railHitW(dots[1])}px`
  );
  moveTo(550, 495);
  check(
    "线覆盖到文字上方时，那段也能命中滑轨",
    dots[1].classList.contains("is-near"),
    dots.map((d: any) => d.className).join(" | ")
  );
  const textTouch = touchAt("touchmove", 550, 495);
  check(
    "触点落在线覆盖区（文字上方）也触发并接管手势",
    textTouch.defaultPrevented === true && dots[1].classList.contains("is-near"),
    `prevented=${textTouch.defaultPrevented}`
  );
  touchAt("touchend", 550, 495);
  moveTo(200, 500);

  // 反过来：线短于「滑轨到正文右缘」的距离时，命中区要至少伸到正文右缘。
  // body 内容右缘 530，右锚点 586 → 正文间隙 56px，大于最长线 46px。
  body.getBoundingClientRect = () => ({
    top: 0, bottom: 1000, left: 0, right: 530, width: 530, height: 1000,
  });
  moveTo(592, 495);
  check(
    "线短于正文间隙时命中区延伸到正文右缘（56px）",
    railHitW(dots[1]) === 56 && railHitW(dots[1]) > railW(dots[1]),
    `线长 ${railW(dots[1])}px / 命中区 ${railHitW(dots[1])}px`
  );
  moveTo(534, 495);
  check(
    "线左端与正文右缘之间的空白也能触发",
    dots[1].classList.contains("is-near"),
    dots.map((d: any) => d.className).join(" | ")
  );
  moveTo(528, 495);
  check(
    "进入正文显示区后仍不触发",
    dots.every((d: any) => !d.classList.contains("is-near") && !d.classList.contains("is-prox")),
    dots.map((d: any) => d.className).join(" | ")
  );
  const gapTouch = touchAt("touchmove", 534, 495);
  check(
    "线短时触屏距离至少到正文右缘，正文区内仍不接管",
    gapTouch.defaultPrevented === true && dots[1].classList.contains("is-near"),
    `prevented=${gapTouch.defaultPrevented}`
  );
  touchAt("touchend", 534, 495);
  body.getBoundingClientRect = bodyRectOrig;
  moveTo(200, 500);

  // 圆点会接住指针，但滑轨不在滚动容器里：滚轮落在圆点上得替它滚正文
  const WheelCtor: any = (window as any).WheelEvent ?? (window as any).MouseEvent;
  const beforeWheel = reader.scrollTop;
  dots[1].querySelector(".lsr-rail-point").dispatchEvent(
    new WheelCtor("wheel", { deltaY: 120, bubbles: true, cancelable: true })
  );
  check(
    "滚轮落在圆点上也能滚动正文",
    reader.scrollTop === beforeWheel + 120,
    `${beforeWheel} → ${reader.scrollTop}`
  );
  reader.scrollTop = 0;

  dots[1].click();
  check("点圆点跳转到对应标题", dots[1].classList.contains("is-active"));
  check("圆点与目录高亮同步", tocItems[1].classList.contains("is-active"));

  // 标题密集处相邻横线的命中区会重叠：点到的 DOM 圆点可能是下一条，
  // 但卡片显示的是离指针最近的上一条。跳转必须认卡片显示的那条。
  view.activeTocId = ids[0];
  view.renderTocActive();
  moveTo(578, 495);
  check(
    "重叠处的卡片显示离指针最近的横条",
    dots[1].classList.contains("is-near") && !dots[0].classList.contains("is-near"),
    dots.map((d: any) => d.className).join(" | ")
  );
  view.railTouchClickGuardUntil = 0;
  dots[0].dispatchEvent(
    new (window as any).MouseEvent("click", {
      clientX: 578,
      clientY: 495,
      bubbles: true,
      cancelable: true,
    })
  );
  check(
    "横条重叠时点击跳卡片显示的那条，不跳到盖在上面的相邻横条",
    view.activeTocId === ids[1] &&
      dots[1].classList.contains("is-active") &&
      !dots[0].classList.contains("is-active"),
    `active=${view.activeTocId} / ${dots.map((d: any) => d.className).join(" | ")}`
  );

  // 跳到没有正文的标题时，紧邻的下一条标题也会落进视口顶部 80px 判定带：
  // 点横条跳转同样要锁住高亮，蓝色横条留在点的那条上，手动滚动后再恢复跟随。
  const denseRailH0: any = body.querySelector("#" + ids[0]);
  const denseRailH1: any = body.querySelector("#" + ids[1]);
  const origDenseRail0 = denseRailH0.getBoundingClientRect;
  const origDenseRail1 = denseRailH1.getBoundingClientRect;
  denseRailH0.getBoundingClientRect = () => ({
    top: 1000 - reader.scrollTop,
    bottom: 1060 - reader.scrollTop,
    left: 0,
    right: 600,
    width: 600,
    height: 60,
  });
  denseRailH1.getBoundingClientRect = () => ({
    top: 1060 - reader.scrollTop,
    bottom: 1120 - reader.scrollTop,
    left: 0,
    right: 600,
    width: 600,
    height: 60,
  });
  reader.scrollTop = 0;
  view.layoutRail();
  view.activeTocId = ids[0];
  view.renderTocActive();
  view.railTouchClickGuardUntil = 0;
  dots[0].dispatchEvent(
    new (window as any).MouseEvent("click", {
      clientX: 592,
      clientY: 5,
      bubbles: true,
      cancelable: true,
    })
  );
  reader.scrollTop = 988; // 1000 - 12：落点，下级标题此时在 +72px 处
  reader.dispatchEvent(new (window as any).Event("scroll", { bubbles: true }));
  check(
    "点横条跳到无正文的标题后，滚动不会把蓝色高亮抢到紧邻的下一节",
    view.activeTocId === ids[0] &&
      dots[0].classList.contains("is-active") &&
      !dots[1].classList.contains("is-active"),
    `active=${view.activeTocId} / ${dots.map((d: any) => d.className).join(" | ")}`
  );
  denseRailH0.getBoundingClientRect = origDenseRail0;
  denseRailH1.getBoundingClientRect = origDenseRail1;
  reader.scrollTop = 0;
  view.clearTocJumpPin();
  view.layoutRail();
  view.activeTocId = ids[0];
  view.renderTocActive();
  moveTo(200, 500);

  // 指针/手指压在横线上时发生滚动（滚轮或滑块）：保留指针/手指触发的卡片，
  // 不让滑块焦点把 is-near 挪走，否则 hover 卡片 + 滑块卡片会同时出现两张。
  moveTo(578, 495);
  reader.scrollTop = 0;
  reader.dispatchEvent(new (window as any).Event("scroll", { bubbles: true }));
  check(
    "指针压在横线上滚动时保留指针卡片，不给滑块叠第二张",
    dots[1].classList.contains("is-near") &&
      !dots[0].classList.contains("is-near") &&
      !railTrack.classList.contains("lsr-rail-no-card"),
    dots.map((d: any) => d.className).join(" | ")
  );
  touchAt("touchstart", 578, 495, railMain);
  reader.scrollTop = 0;
  reader.dispatchEvent(new (window as any).Event("scroll", { bubbles: true }));
  check(
    "触屏按在横线上滚动时保留手指卡片，不给滑块叠第二张",
    dots[1].classList.contains("is-near") && !dots[0].classList.contains("is-near"),
    dots.map((d: any) => d.className).join(" | ")
  );
  touchAt("touchcancel", 578, 495, railMain);
  view.activeTocId = ids[0];
  view.renderTocActive();
  moveTo(200, 500);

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

  // ------------------------------------------------------------ 全局大纲面板
  const outlineEl = () => document.body.querySelector(".lsr-outline") as any;
  const mouseAt = (type: string, x: number, y: number, target: any = railMain, button = 0) => {
    const ev: any = new (window as any).MouseEvent(type, {
      clientX: x,
      clientY: y,
      button,
      buttons: button === 0 ? 1 : button === 2 ? 2 : 0,
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(ev);
    return ev;
  };
  const hold = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

  // 按住右侧滑动条滑块：卡片按滑块当前位置显示（鼠标 / 触屏），拖动时跟着滑块走，松开收起
  // 注意前面 applyRailSetting() 已重绘滑轨，这里用实时查询到的新节点
  const liveDots = () => Array.from(view.contentEl.querySelectorAll(".lsr-rail-dot")) as any[];
  const cardDot = () => liveDots().find((d: any) => d.classList.contains("is-near"));
  const scrollBy = (top: number) => {
    reader.scrollTop = top;
    reader.dispatchEvent(new (window as any).Event("scroll", { bubbles: true }));
  };
  reader.scrollTop = 0;
  view.activeTocId = ids[0];
  view.renderTocActive();
  moveTo(200, 500);
  // 当前视口还在第一节里（下一节标题离滑块更近、但尚未到视口顶部）：
  // 按住滑块时卡片必须仍显示第一节，不能提前报成下一节
  const labelTitle = (d: any) => d?.querySelector(".lsr-rail-label-title")?.textContent;
  const labelExcerpt = (d: any) => d?.querySelector(".lsr-rail-label-excerpt")?.textContent || "";
  scrollBy(1000);
  mouseAt("mousedown", 592, 700);
  check(
    "按住滑块时卡片显示当前章节，不提前跳到下一节标题",
    cardDot() === liveDots()[1] &&
      labelTitle(cardDot()) === tocItems[0]?.textContent &&
      labelExcerpt(cardDot()).includes("正文甲"),
    `dot=${liveDots().indexOf(cardDot())} title=${labelTitle(cardDot())} excerpt=${labelExcerpt(cardDot())}`
  );
  mouseAt("mouseup", 592, 700);
  check(
    "松开滑块后标签恢复那条横线自己的标题",
    labelTitle(liveDots()[1]) === tocItems[1]?.textContent,
    labelTitle(liveDots()[1])
  );
  scrollBy(1500);
  mouseAt("mousedown", 592, 700);
  check(
    "鼠标按住滑块立刻显示滑块对应的标题卡片",
    cardDot() === liveDots()[1] && !railTrack.classList.contains("lsr-rail-no-card"),
    `near=${liveDots().indexOf(cardDot())} noCard=${railTrack.classList.contains("lsr-rail-no-card")}`
  );
  scrollBy(0);
  check(
    "鼠标拖动滑块时卡片跟着滑块换到对应标题",
    cardDot() === liveDots()[0] && !railTrack.classList.contains("lsr-rail-no-card"),
    `near=${liveDots().indexOf(cardDot())}`
  );
  mouseAt("mouseup", 592, 700);
  check(
    "松开滑块后收起滑块卡片",
    !cardDot() && !railTrack.classList.contains("lsr-rail-no-card") && railW(liveDots()[1]) === 12,
    `near=${liveDots().indexOf(cardDot())} w=${railW(liveDots()[1])}`
  );

  reader.scrollTop = 1500;
  view.activeTocId = ids[0];
  view.renderTocActive();
  touchAt("touchstart", 592, 700, railMain);
  check(
    "触屏按住滑块立刻显示滑块对应的标题卡片",
    cardDot() === liveDots()[1] && !railTrack.classList.contains("lsr-rail-no-card"),
    `near=${liveDots().indexOf(cardDot())} noCard=${railTrack.classList.contains("lsr-rail-no-card")}`
  );
  touchAt("touchmove", 592, 700, railMain);
  scrollBy(0);
  check(
    "触屏拖动滑块时卡片跟着滑块换到对应标题",
    cardDot() === liveDots()[0] && !railTrack.classList.contains("lsr-rail-no-card"),
    `near=${liveDots().indexOf(cardDot())}`
  );
  touchAt("touchend", 592, 700, railMain);
  check(
    "触屏松开滑块后收起卡片且不误跳标题",
    !cardDot() && view.activeTocId === ids[0],
    `near=${liveDots().indexOf(cardDot())} active=${view.activeTocId}`
  );
  moveTo(200, 500);
  reader.scrollTop = 0;
  view.activeTocId = ids[0];
  view.renderTocActive();

  // 鼠标长按横条（dot[1] 在 y=500）弹面板，滑动不弹
  mouseAt("mousedown", 578, 500);
  await hold(480);
  check("鼠标长按横条区弹出全局大纲", !!outlineEl(), outlineEl()?.className);
  const vw = activeDocument.documentElement.clientWidth || window.innerWidth;
  const outlineRightVar = () => Number.parseFloat(outlineEl()?.style.getPropertyValue("--ls-outline-right") || "0");
  const outlineRightX = () => vw - outlineRightVar();
  const maxRailW = () => Math.max(...liveDots().map((d: any) => railW(d)));
  check(
    "大纲面板贴在横条左侧：右缘让开最长横条，不压住滑轨",
    !!outlineEl()?.style.getPropertyValue("--ls-outline-right") &&
      !!outlineEl()?.style.getPropertyValue("--ls-outline-top") &&
      !!outlineEl()?.style.getPropertyValue("--ls-outline-bottom") &&
      outlineRightX() <= 588 - 2 - maxRailW() - 11,
    `right=${outlineEl()?.style.getPropertyValue("--ls-outline-right")} top=${
      outlineEl()?.style.getPropertyValue("--ls-outline-top")
    } rightX=${outlineRightX()} maxW=${maxRailW()}`
  );
  check(
    "打开全局大纲时收起标题和内容卡片，只保留横条伸缩",
    railTrack.classList.contains("lsr-rail-no-card") &&
      liveDots()[1]?.classList.contains("is-near"),
    `noCard=${railTrack.classList.contains("lsr-rail-no-card")}`
  );
  check(
    "长按打开大纲时高亮并滚到对应横条的纲目",
    outlineEl()?.querySelector(".lsr-outline-row.is-active")?.getAttribute("data-id") === ids[1],
    outlineEl()?.querySelector(".lsr-outline-row.is-active")?.textContent
  );
  // 面板开着时在横条/滑块上按下不算点外面，大纲不能关
  await hold(0);
  railMain.dispatchEvent(
    new (window as any).MouseEvent("pointerdown", { clientX: 578, clientY: 500, bubbles: true })
  );
  check("面板开着时在横条上按下不关闭大纲", !!outlineEl());
  mouseAt("mouseup", 578, 500);
  check(
    "大纲面板有搜索框、设置齿轮与层级纲目",
    !!outlineEl()?.querySelector(".lsr-outline-search") &&
      !!outlineEl()?.querySelector(".lsr-outline-gear") &&
      outlineEl()?.querySelectorAll(".lsr-outline-row").length === tocItems.length,
    `rows=${outlineEl()?.querySelectorAll(".lsr-outline-row").length}`
  );
  check(
    "大纲每条只显示标题（无正文预览，与 gogoga 一致）",
    (outlineEl()?.querySelector(".lsr-outline-title")?.textContent || "") === tocItems[0]?.textContent &&
      !outlineEl()?.querySelector(".lsr-outline-excerpt"),
    outlineEl()?.querySelector(".lsr-outline-row")?.textContent
  );
  // 指针沿横条滑动：纲目高亮跟着换、列表跟着滚到对应条目；横条伸缩时面板左右让位
  const outlineRows = () =>
    Array.from(outlineEl()?.querySelectorAll(".lsr-outline-row") || []) as any[];
  const activeOutlineId = () =>
    outlineRows().find((r) => r.classList.contains("is-active"))?.dataset.id || "";
  const outList: any = outlineEl()?.querySelector(".lsr-outline-list");
  if (outList) {
    Object.defineProperty(outList, "clientHeight", { value: 100, configurable: true });
    Object.defineProperty(outList, "scrollHeight", { value: 300, configurable: true });
    outList.getBoundingClientRect = () => ({
      top: 0,
      bottom: 100,
      left: 0,
      right: 240,
      width: 240,
      height: 100,
    });
    outlineRows().forEach((r: any, i: number) => {
      r.getBoundingClientRect = () => ({
        top: i * 120 - outList.scrollTop,
        bottom: i * 120 + 40 - outList.scrollTop,
        left: 0,
        right: 240,
        width: 240,
        height: 40,
      });
    });
  }
  const focusedPanelX = outlineRightX();
  moveTo(578, 6);
  check(
    "指针滑到另一条横条时，大纲纲目跟着高亮并滚到对应位置",
    activeOutlineId() === ids[0] &&
      outList?.scrollTop === 0 &&
      railTrack.classList.contains("lsr-rail-no-card"),
    `active=${activeOutlineId()} scrollTop=${outList?.scrollTop}`
  );
  moveTo(578, 500);
  check(
    "指针继续滑回下方横条，纲目跟着换回并按最小距离滚进可视区",
    activeOutlineId() === ids[1] &&
      outList?.scrollTop === 68 &&
      !liveDots()[0]?.classList.contains("is-near") &&
      liveDots()[1]?.classList.contains("is-near"),
    `active=${activeOutlineId()} scrollTop=${outList?.scrollTop}`
  );
  check(
    "面板开着时滑动横条仍不显示标题与内容卡片",
    railTrack.classList.contains("lsr-rail-no-card"),
    `noCard=${railTrack.classList.contains("lsr-rail-no-card")}`
  );
  // 相邻纲目都在可视区里时，切换高亮不滚动列表（以前每次都居中，整列纲目跟着上下挪）
  if (outList) {
    Object.defineProperty(outList, "clientHeight", { value: 300, configurable: true });
    Object.defineProperty(outList, "scrollHeight", { value: 600, configurable: true });
    outList.getBoundingClientRect = () => ({
      top: 0,
      bottom: 300,
      left: 0,
      right: 240,
      width: 240,
      height: 300,
    });
    outList.scrollTop = 0;
    moveTo(578, 6);
    const afterFirstVisible = outList.scrollTop;
    moveTo(578, 500);
    check(
      "相邻纲目都在可视区内时切换高亮不滚动列表，面板不闪",
      afterFirstVisible === 0 &&
        outList.scrollTop === 0 &&
        activeOutlineId() === ids[1],
      `scrollTop=${outList.scrollTop} active=${activeOutlineId()}`
    );
    Object.defineProperty(outList, "clientHeight", { value: 100, configurable: true });
    Object.defineProperty(outList, "scrollHeight", { value: 300, configurable: true });
    outList.getBoundingClientRect = () => ({
      top: 0,
      bottom: 100,
      left: 0,
      right: 240,
      width: 240,
      height: 100,
    });
  }
  moveTo(578, 300);
  const shortRailPanelX = outlineRightX();
  check(
    "横条缩回时全局大纲跟着右移回原位",
    shortRailPanelX > focusedPanelX + 20,
    `focused=${focusedPanelX} short=${shortRailPanelX}`
  );
  moveTo(578, 500);
  check(
    "横条拉长时全局大纲跟着左移让位，始终停在横条左侧",
    outlineRightX() < shortRailPanelX - 20 &&
      outlineRightX() <= 588 - 2 - maxRailW() - 11,
    `short=${shortRailPanelX} focused=${outlineRightX()} maxW=${maxRailW()}`
  );
  // 点标题跳转，默认收起面板
  const outlineScrolls: number[] = [];
  const origScrollTo2 = reader.scrollTo;
  reader.scrollTo = (opts: any) => outlineScrolls.push(Number(opts?.top ?? 0));
  (outlineEl().querySelectorAll(".lsr-outline-main")[1] as any).click();
  check(
    "点全局大纲标题跳转到对应位置并默认收起面板",
    view.activeTocId === ids[1] && outlineScrolls.length === 1 && !outlineEl(),
    `active=${view.activeTocId} / scrollTo=${outlineScrolls.join(",")}`
  );
  reader.scrollTo = origScrollTo2;
  view.activeTocId = ids[0];
  view.renderTocActive();

  // 滑动超过容差取消长按；抬手早于门槛也不弹
  mouseAt("mousedown", 578, 500);
  mouseAt("mousemove", 578, 520, railMain);
  await hold(480);
  check("长按中滑动超过容差不弹大纲", !outlineEl());
  mouseAt("mouseup", 578, 520);
  mouseAt("mousedown", 578, 500);
  await hold(120);
  mouseAt("mouseup", 578, 500);
  await hold(380);
  check("按得太短抬手不弹大纲", !outlineEl());

  // 滑轨空白处（行间）长按不弹：只认横线命中区，不认整条滑轨
  mouseAt("mousedown", 578, 300);
  await hold(480);
  check("长按滑轨空白处（非横线）不弹全局大纲", !outlineEl());
  mouseAt("mouseup", 578, 300);

  // 滚动条滑块在滑轨右缘之外（x=592 > 滑轨右缘 588）：长按滑块不弹
  mouseAt("mousedown", 592, 500);
  await hold(480);
  check("长按滚动条滑块不弹全局大纲", !outlineEl());
  mouseAt("mouseup", 592, 500);

  // 按住横线后页面发生滚动（拖滑块 / 滚轮）：取消长按不弹
  mouseAt("mousedown", 578, 500);
  reader.dispatchEvent(new (window as any).Event("scroll", { bubbles: true }));
  await hold(480);
  check("按住横线后滚动（拖滑块）取消长按不弹全局大纲", !outlineEl());
  mouseAt("mouseup", 578, 500);
  view.activeTocId = ids[0];
  view.renderTocActive();

  // 右键长按横线不弹
  mouseAt("mousedown", 578, 500, railMain, 2);
  await hold(480);
  check("右键长按横线不弹全局大纲", !outlineEl());
  mouseAt("mouseup", 578, 500);

  // 触屏长按同样弹面板，抬手时不跳标题
  scrollTos.length = 0;
  reader.scrollTo = (opts: any) => scrollTos.push(Number(opts?.top ?? 0));
  touchAt("touchstart", 578, 500, railMain);
  await hold(480);
  check("触屏长按横条区弹出全局大纲", !!outlineEl());
  touchAt("touchend", 578, 500, railMain);
  check(
    "长按抬手不跳标题（长按只用来弹面板）",
    scrollTos.length === 0 && !!outlineEl(),
    `scrollTo=${scrollTos.join(",")}`
  );
  reader.scrollTo = origScrollTo;

  // 点面板外（正文区，不是横条/滑块）关闭
  railMain.dispatchEvent(
    new (window as any).MouseEvent("pointerdown", { clientX: 200, clientY: 500, bubbles: true })
  );
  check("点面板外（正文区）关闭全局大纲", !outlineEl());

  // 触屏长按滑轨空白处 / 滚动条滑块同样不弹
  touchAt("touchstart", 578, 300, railMain);
  await hold(480);
  check("触屏长按滑轨空白处不弹全局大纲", !outlineEl());
  touchAt("touchend", 578, 300, railMain);
  touchAt("touchstart", 592, 500, railMain);
  await hold(480);
  check("触屏长按滚动条滑块不弹全局大纲", !outlineEl());
  touchAt("touchend", 592, 500, railMain);
  view.openGlobalOutline();
  check(
    "大纲打开瞬间禁用过渡，直接出现在最终位置（不从最右边滑过来）",
    outlineEl()?.classList.contains("lsr-outline-enter")
  );
  await hold(0);
  check("直接打开大纲用于设置测试", !!outlineEl());
  // 触屏在横条上滑动（不按滑块）：面板保持打开，纲目跟着手指滑到对应条目，卡片不弹出
  railMain.dispatchEvent(
    new (window as any).MouseEvent("pointerdown", { clientX: 578, clientY: 500, bubbles: true })
  );
  touchAt("touchstart", 578, 500, railMain);
  touchAt("touchmove", 578, 6, railMain);
  check(
    "触屏沿横条滑动时大纲纲目跟着滑到对应位置且不收起",
    !!outlineEl() &&
      activeOutlineId() === ids[0] &&
      railTrack.classList.contains("lsr-rail-no-card"),
    `active=${activeOutlineId()} noCard=${railTrack.classList.contains("lsr-rail-no-card")}`
  );
  touchAt("touchcancel", 578, 6, railMain);
  check("触屏滑动结束后面板保持打开", !!outlineEl());
  // 搜索按标题筛，折叠箭头收起下级（当前两个标题同为一级，用 id 直接验证折叠集合）
  const search: any = outlineEl().querySelector(".lsr-outline-search");
  search.value = String(tocItems[1].textContent).slice(0, 3);
  search.dispatchEvent(new window.Event("input", { bubbles: true }));
  check(
    "大纲搜索框按标题过滤",
    outlineEl().querySelectorAll(".lsr-outline-row").length === 1 &&
      outlineEl().querySelector(".lsr-outline-title").textContent === tocItems[1].textContent,
    outlineEl().querySelector(".lsr-outline-list").textContent
  );
  search.value = "";
  search.dispatchEvent(new window.Event("input", { bubbles: true }));
  activeDocument.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  check("Esc 关闭全局大纲", !outlineEl());

  // 设置按钮：与阅读设置同款 .lsr-pop 浮层，字号 −/+/↺，开/关按钮
  view.openGlobalOutline();
  const gear: any = outlineEl().querySelector(".lsr-outline-gear");
  gear.click();
  const settings: any = outlineEl().querySelector(".lsr-outline-settings");
  check(
    "设置浮层复用阅读设置 .lsr-pop：字号行 + 三个开关（显示完整标题无说明、保持纲目打开、显示分割线）",
    !!settings &&
      settings.classList.contains("lsr-pop") &&
      settings.textContent.includes("字号") &&
      settings.textContent.includes("显示完整标题") &&
      settings.textContent.includes("保持纲目打开") &&
      settings.textContent.includes("显示分割线") &&
      !settings.textContent.includes("太长的标题换行") &&
      !settings.textContent.includes("点击标题后保持大纲打开") &&
      settings.querySelectorAll(".lsr-pop-row").length === 4 &&
      settings.querySelector(".lsr-pop-reset"),
    settings?.textContent
  );
  const beforeFont = plugin.settings.outlineFontSize;
  const stepBtns: any[] = Array.from(settings.querySelectorAll(".lsr-pop-btn:not(.lsr-pop-reset)"));
  check("字号行有 − + ↺ 三个按钮", stepBtns.length === 2 && !!settings.querySelector(".lsr-pop-reset"));
  stepBtns[1].click();
  check(
    "字号 + 同时作用于大纲与横条卡片",
    plugin.settings.outlineFontSize === beforeFont + 1 &&
      view.contentEl.style.getPropertyValue("--ls-outline-font") === plugin.settings.outlineFontSize + "px" &&
      outlineEl().style.getPropertyValue("--ls-outline-font") === plugin.settings.outlineFontSize + "px",
    `before=${beforeFont} / after=${plugin.settings.outlineFontSize}`
  );
  (settings.querySelector(".lsr-pop-reset") as any).click();
  check("字号 ↺ 恢复默认 12 px", plugin.settings.outlineFontSize === DEFAULT_SETTINGS.outlineFontSize);

  const switches: any[] = Array.from(settings.querySelectorAll(".lsr-pop-toggle"));
  check(
    "三个开关用阅读设置同款开/关按钮",
    switches.length === 3 && switches.every((s) => /^(开|关)$/.test(s.textContent)),
    switches.map((s) => s.textContent).join(" | ")
  );
  const fullToggle = switches[0];
  check(
    "「显示完整标题」默认开，面板不加省略类",
    plugin.settings.outlineFullTitle === true &&
      fullToggle.classList.contains("is-on") &&
      fullToggle.textContent === "开" &&
      !outlineEl().classList.contains("lsr-outline-clamp-title")
  );
  fullToggle.click();
  check(
    "关掉「显示完整标题」后标题单行省略、开关状态同步",
    plugin.settings.outlineFullTitle === false &&
      outlineEl().classList.contains("lsr-outline-clamp-title") &&
      !fullToggle.classList.contains("is-on") &&
      fullToggle.textContent === "关"
  );
  fullToggle.click();
  check("再次打开「显示完整标题」恢复全文", plugin.settings.outlineFullTitle === true && !outlineEl().classList.contains("lsr-outline-clamp-title"));

  const keepToggle = switches[1];
  keepToggle.click();
  check(
    "设置里可开关「保持纲目打开」",
    plugin.settings.outlineKeepOpen === true &&
      keepToggle.classList.contains("is-on") &&
      keepToggle.textContent === "开"
  );

  const dividerToggle = switches[2];
  check(
    "「显示分割线」默认开，面板不加无分割线类",
    plugin.settings.outlineDivider === true &&
      dividerToggle.classList.contains("is-on") &&
      dividerToggle.textContent === "开" &&
      !outlineEl().classList.contains("lsr-outline-no-divider")
  );
  dividerToggle.click();
  check(
    "关掉「显示分割线」后行间横线消失、开关状态同步",
    plugin.settings.outlineDivider === false &&
      outlineEl().classList.contains("lsr-outline-no-divider") &&
      !dividerToggle.classList.contains("is-on") &&
      dividerToggle.textContent === "关"
  );
  dividerToggle.click();
  check(
    "再次打开「显示分割线」恢复横线",
    plugin.settings.outlineDivider === true && !outlineEl().classList.contains("lsr-outline-no-divider")
  );

  // 点设置弹窗以外（面板内）：只收设置弹窗，大纲保持打开
  await hold(0);
  check("设置弹窗仍开着供外部点击测试", !!outlineEl().querySelector(".lsr-outline-settings"));
  const listEl: any = outlineEl().querySelector(".lsr-outline-list");
  listEl.dispatchEvent(new (window as any).MouseEvent("pointerdown", { bubbles: true }));
  check(
    "点设置弹窗以外只收设置弹窗，大纲保持打开",
    !outlineEl().querySelector(".lsr-outline-settings") && !!outlineEl()
  );

  outlineScrolls.length = 0;
  reader.scrollTo = (opts: any) => outlineScrolls.push(Number(opts?.top ?? 0));
  (outlineEl().querySelectorAll(".lsr-outline-main")[1] as any).click();
  check(
    "保持打开时点标题仍跳转，但面板不收起",
    outlineScrolls.length === 1 && !!outlineEl(),
    `scrollTo=${outlineScrolls.join(",")}`
  );

  // 点大纲里的大标题，跳转落点把它放在视口顶部 +12px，紧随其后的下级标题也在
  // 80px 判定带内：平滑滚动不能把高亮抢到下级标题；手动滚动后才恢复跟随。
  moveTo(200, 500);
  const denseH0: any = body.querySelector("#" + ids[0]);
  const denseH1: any = body.querySelector("#" + ids[1]);
  const origDense0 = denseH0.getBoundingClientRect;
  const origDense1 = denseH1.getBoundingClientRect;
  denseH0.getBoundingClientRect = () => ({
    top: 1000 - reader.scrollTop,
    bottom: 1060 - reader.scrollTop,
    left: 0,
    right: 600,
    width: 600,
    height: 60,
  });
  denseH1.getBoundingClientRect = () => ({
    top: 1060 - reader.scrollTop,
    bottom: 1120 - reader.scrollTop,
    left: 0,
    right: 600,
    width: 600,
    height: 60,
  });
  reader.scrollTop = 0;
  view.layoutRail();
  outlineScrolls.length = 0;
  (outlineEl().querySelectorAll(".lsr-outline-main")[0] as any).click();
  reader.scrollTop = 988; // 1000 - 12：跳转落点，下级标题此时在 +72px 处
  reader.dispatchEvent(new (window as any).Event("scroll", { bubbles: true }));
  check(
    "点大纲标题跳转后，平滑滚动不会把高亮抢到紧邻的下级标题",
    activeOutlineId() === ids[0] && view.activeTocId === ids[0],
    `outline=${activeOutlineId()} active=${view.activeTocId}`,
  );
  await hold(300);
  reader.scrollTop = 1100;
  reader.dispatchEvent(new (window as any).Event("scroll", { bubbles: true }));
  check(
    "跳转停稳后的手动滚动恢复按当前章节高亮",
    activeOutlineId() === ids[1],
    `outline=${activeOutlineId()} active=${view.activeTocId}`
  );
  denseH0.getBoundingClientRect = origDense0;
  denseH1.getBoundingClientRect = origDense1;
  reader.scrollTop = 0;
  view.layoutRail();
  view.activeTocId = ids[0];
  view.renderTocActive();
  reader.scrollTo = origScrollTo2;
  plugin.settings.outlineKeepOpen = false;
  plugin.settings.outlineFontSize = beforeFont;
  view.closeGlobalOutline();
  check("关闭后大纲浮层移除", !outlineEl());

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
  check(
    "历史里只标出当前在读的那本",
    items.filter((i) => i.classList.contains("is-current")).length === 1 &&
      items[0].classList.contains("is-current"),
    items.map((i) => i.className).join(" | ")
  );
  items[1].click();
  check("点历史条目会打开对应书", plugin.opened?.path === other.path);
  check(
    "从历史点开标记了 fromHistory（不改历史顺序与时间）",
    plugin.openedOpts?.fromHistory === true,
    JSON.stringify(plugin.openedOpts)
  );

  // 右键历史条目 = 行末「更多」，长按仍是另开标签页
  plugin.newTabOpened = null;
  items[1].dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  const histRightPop = document.querySelector(".ls-pop") as any;
  check(
    "右键历史条目弹出更多菜单",
    !!histRightPop &&
      (histRightPop.textContent || "").includes("从历史中移除") &&
      plugin.newTabOpened === null,
    histRightPop?.textContent ?? "无菜单"
  );
  closePopup();

  view.showHistory();
  (view.contentEl.querySelector(".lsr-hist-clear") as any).click();
  check("清空历史生效", plugin.history.length === 0);

  // 历史条目行末的「更多」：和书库书行用的是同一套操作
  plugin.history = [
    { path: book.path, at: Date.now(), scroll: 0, maxScroll: 10, heading: "", headingDy: 0 },
    { path: other.path, at: Date.now(), scroll: 0, maxScroll: 10, heading: "", headingDy: 0 },
  ];
  view.showHistory();
  const histPop: any = view.contentEl.querySelector(".lsr-hist");
  const histItems = Array.from(histPop.querySelectorAll(".lsr-hist-item")) as any[];
  check(
    "历史每条都有更多按钮",
    histItems.length === 2 && histItems.every((i) => !!i.querySelector(".lsr-hist-more")),
    String(histItems.length)
  );
  check(
    "更多按钮没有把书名和进度挤掉",
    !!histItems[0].querySelector(".lsr-hist-title") && !!histItems[0].querySelector(".lsr-hist-meta")
  );
  plugin.forgetHistory = (p: string) => {
    plugin.history = plugin.history.filter((r: any) => r.path !== p);
  };
  (histItems[1].querySelector(".lsr-hist-more") as any).click();
  const histMenu: any = document.querySelector(".ls-pop");
  check("历史更多菜单可以分享", (histMenu?.textContent || "").includes("分享 md 文档"), histMenu?.textContent);
  check(
    "历史更多菜单有「从历史中移除」",
    (histMenu?.textContent || "").includes("从历史中移除"),
    histMenu?.textContent
  );
  const forgetItem = (Array.from(histMenu.querySelectorAll(".ls-pop-item")) as any[]).find((i: any) =>
    (i.textContent || "").includes("从历史中移除")
  ) as any;
  forgetItem.click();
  check("移除后历史记录少一条", plugin.history.length === 1 && plugin.history[0].path === book.path);
  check("移除后列表里也删掉这一行", histPop.querySelectorAll(".lsr-hist-item").length === 1);
  histPop.remove();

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
  p.rememberReading("z.md", {});
  const beforeAt = p.getReading("x.md").at;
  p.rememberRecent("x.md", { keepOrder: true });
  check(
    "从历史点开旧书不会把条目顶到第一",
    p.history.map((r: any) => r.path).join(",") === "z.md,y.md,x.md",
    p.history.map((r: any) => r.path).join(",")
  );
  check("从历史点开旧书不改它的「上次阅读」时间", p.getReading("x.md").at === beforeAt);
  p.rememberReading("z.md", { scroll: 400, at: Date.now() }, { keepOrder: true });
  check(
    "滚动保存进度不会重排阅读历史",
    p.history.map((r: any) => r.path).join(",") === "z.md,y.md,x.md",
    p.history.map((r: any) => r.path).join(",")
  );
  const zAt = p.getReading("z.md").at;
  p.rememberReading("z.md", { scroll: 500, at: Date.now() }, { keepOrder: true });
  check("滚动保存进度不改「上次阅读」时间", p.getReading("z.md").at === zAt);
  check("滚动保存进度仍然更新位置", p.getReading("z.md").scroll === 500);
  // 从书库 / 其它入口打开一本已经在历史里的书：要顶到第一条并刷新时间
  p.getReading("x.md").at = 1000;
  p.rememberRecent("x.md");
  check(
    "从书库等入口打开历史里已有的书会顶到第一",
    p.history.map((r: any) => r.path).join(",") === "x.md,z.md,y.md",
    p.history.map((r: any) => r.path).join(",")
  );
  check("从书库等入口打开会刷新「上次阅读」时间", p.getReading("x.md").at > 1000);
  // 已经是第一条的书再点一次：顺序不变，但时间仍更新
  p.getReading("x.md").at = 2000;
  p.rememberRecent("x.md");
  check(
    "点开本来就在第一的历史记录仍会刷新时间且不重复",
    p.history.map((r: any) => r.path).join(",") === "x.md,z.md,y.md" &&
      p.getReading("x.md").at > 2000 &&
      p.history.length === 3
  );
  p.clearHistory();
  check("插件可清空历史", p.history.length === 0);

  // 整夹算一本：加入文件夹时把之前零散加入的章节移除，只留文件夹一个条目
  p.saveNow = async () => {};
  p.refreshViews = () => {};
  p.settings.readingNow = ["书库/大部头/01.md", "书库/大部头/02.md", "书库/其他.md"];
  await p.addReadingNow(["书库/大部头"]);
  check(
    "把文件夹加入正在阅读只留一个条目",
    JSON.stringify(p.settings.readingNow) === '["书库/其他.md","书库/大部头"]',
    JSON.stringify(p.settings.readingNow)
  );

  const css = fs.readFileSync("styles.css", "utf8");
  check(
    "样式里圆点与历史浮层都在",
      css.includes(".lsr-rail-dot") &&
      css.includes(".lsr-rail-dot.is-active") &&
      css.includes(".lsr-rail-dot.is-near") &&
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


// ============================================================ 4b. 书库里的「当前这本」
async function testCurrentBookMark() {
  const ui = mkIgnorePlugin(PATHS);
  const view: any = new LibrarySidebarView({ app: ui.app } as any, ui.plugin);
  ui.attach(view);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();

  // 用「筛选书名」的平铺列表，一次拿到多行，不用逐层展开目录
  view.libFilter = "0";
  view.render();

  const rows = Array.from(view.contentEl.querySelectorAll(".lsb-book[data-path]")) as any[];
  check("书行带 data-path", rows.length >= 2, String(rows.length));
  const first = rows[0].getAttribute("data-path");
  const second = rows[1].getAttribute("data-path");

  ui.plugin.activeReaderPath = () => first;
  view.syncCurrent();
  check(
    "当前这本在书库里高亮",
    rows[0].classList.contains("is-current") && !rows[1].classList.contains("is-current")
  );
  check("高亮行标了 aria-current", rows[0].getAttribute("aria-current") === "true");

  ui.plugin.activeReaderPath = () => second;
  view.syncCurrent();
  check(
    "切书后高亮跟着走",
    !rows[0].classList.contains("is-current") && rows[1].classList.contains("is-current")
  );
  check(
    "只切 class，没有重绘整棵树",
    view.contentEl.querySelectorAll(".lsb-book[data-path]")[0] === rows[0]
  );

  ui.plugin.activeReaderPath = () => "";
  view.syncCurrent();
  check(
    "没有在读的书时谁都不要高亮",
    rows.every((r: any) => !r.classList.contains("is-current") && !r.getAttribute("aria-current"))
  );

  // 检索结果也挂在同一侧栏里：切书后它的「当前这本」要跟着走
  const hitRow = view.contentEl.createDiv({ cls: "lss-hit" });
  hitRow.setAttribute("data-path", second);
  ui.plugin.activeReaderPath = () => second;
  view.syncCurrent();
  check("检索结果行也跟着标出当前书", hitRow.classList.contains("is-current"), hitRow.className);
  ui.plugin.activeReaderPath = () => "";
  view.syncCurrent();
  check("没有在读的书时检索结果也不高亮", !hitRow.classList.contains("is-current"), hitRow.className);

  const css = fs.readFileSync("styles.css", "utf8");
  check(
    "当前书目与历史高亮都有样式",
    css.includes(".lsb-book.is-current") && css.includes(".lsr-hist-item.is-current")
  );
  check("检索结果的当前书标记也有样式", css.includes(".lss-hit.is-current"));
  check(
    "「↓ 还有 N 条」是浮条、不占列表高度",
    /\.lss-more\s*\{[^}]*position:\s*absolute/.test(css) && /\.lss\s*\{[^}]*position:\s*relative/.test(css)
  );
  check("插件角标与统计信息改上下两行", /\.lsb-title\s*\{[^}]*flex-direction:\s*column/.test(css));
}


// ============================================================ 4c. 正在阅读书架 + 更多菜单
async function testReadingNowShelf() {
  const ui = mkIgnorePlugin(PATHS);
  const [book, other] = ui.plugin.library.books;
  ui.plugin.settings.readingNow = [book.path, other.path];
  ui.plugin.settings.coverSize = "m";

  const touched: string[] = [];
  ui.plugin.toggleReadingNow = async (path: string) => {
    touched.push(path);
    return false;
  };
  // 一本给正文预览、一本给封面图
  ui.plugin.library.read = async (b: any) =>
    b.path === other.path ? "![[封面图.png]]\n\n正文。" : "# 第一章\n\n这是正文的开头一段话，用来当封面。";
  (ui.app as any).metadataCache.getFirstLinkpathDest = () => ({ path: "封面图.png" });
  (ui.app.vault as any).adapter = { getResourcePath: (p: string) => "app://local/" + p };

  const view: any = new LibrarySidebarView({ app: ui.app } as any, ui.plugin);
  ui.attach(view);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();

  const shelf = () => view.contentEl.querySelector(".lsb-now") as any;
  const cards = () => Array.from(view.contentEl.querySelectorAll(".lsb-now-card")) as any[];
  check("书库上方有「正在阅读」书架", !!shelf());
  check("默认展开", !!shelf() && !shelf().classList.contains("is-collapsed"));
  check("书架按加入顺序排列", cards().length === 2 && cards()[0].getAttribute("data-path") === book.path);
  check(
    "书架显示书名",
    (cards()[0].querySelector(".lsb-now-name")?.textContent || "") === book.title,
    cards()[0].querySelector(".lsb-now-name")?.textContent
  );
  check("封面尺寸默认中号", shelf()?.classList.contains("lsb-now-m"));

  await waitUntil(() => !!cards()[0].querySelector(".lsb-now-cover-text"));
  check(
    "没有封面图时用正文开头当封面",
    (cards()[0].querySelector(".lsb-now-cover-text")?.textContent || "").includes("这是正文的开头一段话"),
    cards()[0].querySelector(".lsb-now-cover-text")?.textContent
  );
  await waitUntil(() => !!cards()[1].querySelector("img"));
  check(
    "书里有图就用图当封面",
    cards()[1].querySelector("img")?.getAttribute("src") === "app://local/封面图.png",
    cards()[1].querySelector("img")?.getAttribute("src")
  );

  // 收起 / 展开
  (shelf().querySelector(".lsb-now-head") as any).click();
  check("点标题可收起书架", shelf().classList.contains("is-collapsed"));
  (shelf().querySelector(".lsb-now-head") as any).click();
  check("再点一次展开", !shelf().classList.contains("is-collapsed"));

  // 筛选书名时结果要紧跟搜索框，不能让书架压在上面；清空后书架回来
  const filterInput = view.contentEl.querySelector(".lsb-filter-input") as any;
  filterInput.value = "罗马书";
  filterInput.dispatchEvent(new window.Event("input"));
  check("输入筛选词立刻收起正在阅读", !!shelf() && shelf().classList.contains("lsr-hidden"));
  check("筛选结果出现在书库区", !!view.contentEl.querySelector(".lsb-filter-root"));
  filterInput.value = "";
  filterInput.dispatchEvent(new window.Event("input"));
  check("清空筛选词后书架恢复", !!shelf() && !shelf().classList.contains("lsr-hidden"));

  // 单击切换、右键（长按）另开
  (cards()[0] as any).click();
  check("点封面在当前标签页打开", ui.plugin.opened?.path === book.path);
  await new Promise((r) => setTimeout(r, 10));
  cards()[1].dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  check("长按封面在新标签页打开", ui.plugin.newTabOpened?.path === other.path);

  // 移出书架
  (cards()[0].querySelector(".lsb-now-x") as any).click();
  check("封面上的 × 把书移出书架", touched.includes(book.path), touched.join("|"));

  // 尺寸三档
  ui.plugin.settings.coverSize = "l";
  view.render();
  check("封面可切成大号", shelf()?.classList.contains("lsb-now-l"));
  ui.plugin.settings.coverSize = "s";
  view.render();
  check("封面可切成小号", shelf()?.classList.contains("lsb-now-s"));

  // 书被删掉/忽略后不再挂在书架上
  ui.plugin.settings.readingNow = [book.path, "书库/已删除.md"];
  view.render();
  check(
    "书架自动清掉失效的书",
    ui.plugin.settings.readingNow.length === 1 && ui.plugin.settings.readingNow[0] === book.path,
    JSON.stringify(ui.plugin.settings.readingNow)
  );

  // 书行的「更多」菜单：加入正在阅读
  const rowOf = (title: string) =>
    (Array.from(view.contentEl.querySelectorAll(".lsb-book")) as any[]).find(
      (r: any) => (r.querySelector(".lsb-book-title")?.textContent || "") === title
    );
  view.libFilter = "到底";
  view.render();
  const row = rowOf("1001 到底有没有神");
  check("筛选后能拿到书行", !!row, rowOf("")?.textContent ?? "");
  (row.querySelector(".lsb-book-more") as any).click();
  const menu = document.querySelector(".ls-pop");
  check("更多菜单已弹出", !!menu);
  check(
    "菜单里是「加入正在阅读」",
    (menu?.textContent || "").includes("加入「正在阅读」"),
    menu?.textContent
  );
  (
    Array.from(menu.querySelectorAll(".ls-pop-item")).find((i: any) =>
      (i.textContent || "").includes("加入「正在阅读」")
    ) as any
  ).click();
  check("点菜单项会调用加入书架", touched.includes(book.path));

  // 点外面关掉菜单
  (row.querySelector(".lsb-book-more") as any).click();
  await new Promise((r) => setTimeout(r, 10));
  document.body.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true }));
  check("点外面关掉菜单", !document.querySelector(".ls-pop"));
}

// ============================================================ 4c-2. 文件夹整夹算一本 + 书库内定位
async function testFolderAsBookInShelf() {
  // 放够多的章节，目标才会落在首屏之外，验证真的滚动了
  const paths = Array.from({ length: 10 }, (_, i) => `书库/大部头/${String(i + 1).padStart(2, "0")}.md`)
    // 第二个分类留着当展开/折叠的锚点：折了它，列表仍有足够长的行
    .concat(Array.from({ length: 10 }, (_, i) => `书库/小部头/${String(i + 1).padStart(2, "0")}.md`))
    // 再放一个未展开的子文件夹：视口第一行是它时，吸顶条仍应是外层「小部头」
    .concat(["书库/小部头/子目录/01.md"])
    .concat(["书库/其他.md"]);
  const folderPath = "书库/大部头";
  const ui = mkIgnorePlugin(paths, {}, [folderPath]);
  ui.app.vault.getAbstractFileByPath = (p: string) =>
    p === folderPath
      ? { path: p, children: [{}, {}] }
      : p.endsWith(".md")
        ? { path: p }
        : null;
  ui.plugin.settings.readingNow = [folderPath];
  const revealed: string[][] = [];
  const toggled: string[] = [];
  ui.plugin.revealInLibrary = (path: string, folder?: boolean) => {
    revealed.push([path, folder ? "1" : "0"]);
  };
  ui.plugin.toggleReadingNow = async (path: string) => {
    toggled.push(path);
    return false;
  };

  const view: any = new LibrarySidebarView({ app: ui.app } as any, ui.plugin);
  ui.attach(view);
  document.body.appendChild(view.contentEl);
  await view.onOpen();

  const card = view.contentEl.querySelector(".lsb-now-card") as any;
  check("文件夹作为一本书出现在正在阅读", !!card && card.classList.contains("is-folder"));
  check("文件夹卡片显示文件夹名", card?.querySelector(".lsb-now-name")?.textContent === "大部头");
  check("文件夹卡片用文件夹图标而不是正文封面", !!card?.querySelector(".lsb-now-folder-icon"));
  (card as any).click();
  check(
    "点文件夹卡片回书库定位文件夹，不打开正文",
    JSON.stringify(revealed) === JSON.stringify([[folderPath, "1"]]) &&
      ui.plugin.opened === null,
    JSON.stringify(revealed)
  );
  (card.querySelector(".lsb-now-x") as any).click();
  check("文件夹卡片可以把整夹移出正在阅读", toggled.includes(folderPath), toggled.join("|"));

  // 真实定位逻辑：展开到书 / 文件夹，滚动到目标行并闪一下
  const tree = view.contentEl.querySelector(".lsb-tree") as any;
  Object.defineProperty(tree, "clientHeight", { value: 300, configurable: true });
  view.revealInLibrary("书库/大部头/10.md");
  const bookRow = view.contentEl.querySelector('.lsb-book[data-path="书库/大部头/10.md"]') as any;
  check("显示当前文件会把对应书行渲染出来并标亮", !!bookRow && bookRow.classList.contains("ls-reveal-flash"));
  check("书库列表滚到目标附近", tree.scrollTop > 0, String(tree.scrollTop));

  view.revealInLibrary(folderPath, true);
  const dirRow = view.contentEl.querySelector('.lsb-dir[data-rel="大部头"]') as any;
  check("定位文件夹时标亮文件夹行", !!dirRow && dirRow.classList.contains("ls-reveal-flash"));

  // 真正的浏览器里设置 scrollTop 会补一个 scroll 事件：虚拟窗口整块重画、行元素被替换，
  // 只在定位那一刻加类的话，「目标本来不在视口里」这种情况下方框就闪不出来
  tree.dispatchEvent(new window.Event("scroll"));
  // 重画排在下一帧（rAF）里，固定 sleep 会卡在「还没重画」上，等到行元素真换了再看
  const swapped = await waitUntil(() => {
    const now = view.contentEl.querySelector('.lsb-dir[data-rel="大部头"]');
    return !!now && now !== dirRow;
  });
  const dirRow2 = view.contentEl.querySelector('.lsb-dir[data-rel="大部头"]') as any;
  check(
    "滚动重画换了行元素之后依然标亮目标行",
    swapped && !!dirRow2 && dirRow2.classList.contains("ls-reveal-flash"),
    dirRow2 ? dirRow2.className : "目标行没渲染出来"
  );

  // 展开/折叠不该让列表弹回顶部：撑出总高度的占位层要跟着行数走，被点的那一行钉在原处
  view.expandAll();
  view.render();
  const tree3 = view.contentEl.querySelector(".lsb-tree") as any;
  const spacer3 = () => view.contentEl.querySelector(".lsb-virtual-spacer") as any;
  const totalRows = () => Number(spacer3()?.getAttribute("data-total-rows"));
  const heightOf = () => parseFloat(spacer3()?.style.height || "0");
  const rowsExpanded = totalRows();
  const beforeHeight = heightOf();
  tree3.scrollTop = 400;
  const dirRowByName = (name: string) =>
    (Array.from(view.contentEl.querySelectorAll('.lsb-dir[data-row="dir"]')) as any[]).find(
      (r) => (r.querySelector(".lsb-dir-name")?.textContent || "") === name
    );

  const folderRow = dirRowByName("小部头");
  folderRow.click();
  check(
    "折叠文件夹时列表不弹回顶部（被点的行停在原处）",
    tree3.scrollTop === 400,
    `${tree3.scrollTop} / 行 ${folderRow.getAttribute("data-row-index")}`
  );
  check(
    "折叠后占位层高度跟着行数收短",
    totalRows() < rowsExpanded && heightOf() === totalRows() * 38 && heightOf() < beforeHeight,
    `${totalRows()} 行 / ${heightOf()}px（原来 ${rowsExpanded} 行 / ${beforeHeight}px）`
  );

  dirRowByName("小部头").click();
  check("展开文件夹时列表也不弹回顶部", tree3.scrollTop === 400, String(tree3.scrollTop));
  check(
    "展开后占位层高度长回来",
    totalRows() === rowsExpanded && heightOf() === totalRows() * 38,
    `${totalRows()} 行 / ${heightOf()}px`
  );

  // 吸顶文件夹条：滚进某个文件夹的书中间时把所属文件夹钉在树顶，点一下折叠它
  const pinSlot = () => view.contentEl.querySelector(".lsb-pin-slot") as any;
  const pinBtn = () => view.contentEl.querySelector(".lsb-pin") as any;
  const rowsNow = () => view.flatRows as any[];
  const idxOf = (pred: (r: any) => boolean) => rowsNow().findIndex(pred);
  const smallDirIdx = idxOf((r) => r.kind === "dir" && r.node.name === "小部头");
  const smallBookIdx = idxOf((r) => r.kind === "book" && r.book.path.includes("/小部头/"));

  tree3.scrollTop = 0;
  view.renderTreeWindow();
  check(
    "列表在最上面时不显示吸顶条",
    !!pinSlot() && !pinSlot().classList.contains("is-shown")
  );

  tree3.scrollTop = smallDirIdx * 38;
  view.renderTreeWindow();
  check(
    "顶部是书库下的文件夹行时，吸顶条显示所属书库",
    pinSlot().classList.contains("is-shown") && (pinBtn()?.textContent || "").includes("书库"),
    pinBtn()?.textContent
  );

  tree3.scrollTop = smallBookIdx * 38;
  view.renderTreeWindow();
  check(
    "滚进文件夹的书中间时所属文件夹吸顶",
    pinSlot().classList.contains("is-shown") &&
      (pinBtn()?.textContent || "").includes("小部头") &&
      (pinBtn()?.getAttribute("title") || "").includes("点击折叠"),
    `${pinBtn()?.textContent} / ${pinBtn()?.getAttribute("title")}`
  );

  const childDirIdx = idxOf((r) => r.kind === "dir" && r.node.rel === "小部头/子目录");
  tree3.scrollTop = childDirIdx * 38;
  view.renderTreeWindow();
  check(
    "顶部是没收起的子文件夹行时，吸顶条仍显示外层文件夹",
    pinSlot().classList.contains("is-shown") && (pinBtn()?.textContent || "").includes("小部头"),
    `${pinBtn()?.textContent} / child=${childDirIdx}`
  );

  const otherBookIdx = idxOf((r) => r.kind === "book" && r.book.path === "书库/其他.md");
  tree3.scrollTop = otherBookIdx * 38;
  view.renderTreeWindow();
  check(
    "滚到书库直属的书时吸顶条换成书库",
    pinSlot().classList.contains("is-shown") &&
      (pinBtn()?.textContent || "").includes("书库") &&
      !(pinBtn()?.textContent || "").includes("小部头"),
    pinBtn()?.textContent
  );

  tree3.scrollTop = smallBookIdx * 38;
  view.renderTreeWindow();
  pinBtn().click();
  check(
    "点吸顶条折叠该文件夹并把文件夹行滚到顶部",
    !pinSlot().classList.contains("is-shown") &&
      !rowsNow().some((r) => r.kind === "book" && r.book.path.includes("/小部头/")) &&
      tree3.scrollTop === smallDirIdx * 38,
    `${tree3.scrollTop} / ${smallDirIdx * 38}`
  );
  check("点吸顶条折叠的是它指向的文件夹", !view.expanded.has("小部头"), [...view.expanded].join("|"));

  tree3.scrollTop = smallDirIdx * 38 + 1;
  view.renderTreeWindow();
  check(
    "滚进书库内部时书库行也能吸顶",
    pinSlot().classList.contains("is-shown") && (pinBtn()?.textContent || "").includes("书库"),
    pinBtn()?.textContent
  );
  pinBtn().click();
  check(
    "点书库吸顶条折叠整个书库",
    !pinSlot().classList.contains("is-shown") &&
      !view.expanded.has("@root:0") &&
      rowsNow().length === 1,
    `${rowsNow().length} / ${[...view.expanded].join("|")}`
  );

  const pinRule =
    fs.readFileSync("styles.css", "utf8").match(/\.lsb-pin\.lsb-pin\s*\{[^}]*\}/)?.[0] ?? "";
  check(
    "吸顶条高度随文件夹名自适应（不再写死固定高度）",
    pinRule.includes("height: auto") &&
      pinRule.includes("min-height: 28px") &&
      !pinRule.split("min-height: 28px").join("").includes("height: 28px"),
    pinRule.slice(0, 120)
  );

  view.contentEl.remove();
}


// ============================================================ 4c-3. 划词：复制 / 高亮 / 删除线 / 加粗
async function testSelectionTools() {
  const raw = "# 第一章\n\n神就是**爱**，住在我们里面。\n\n神就是爱。\n";

  const hl = wrapSelection(raw, "住在我们里面", "highlight");
  check(
    "划词高亮：行内已有加粗也能对上原文",
    hl.ok && hl.text === "# 第一章\n\n神就是**爱**，==住在我们里面==。\n\n神就是爱。\n",
    hl.text ?? hl.reason
  );

  const cross = wrapSelection(raw, "神就是爱", "highlight");
  check(
    "选到半截加粗时把标记一起圈进来，不切碎原文",
    cross.ok && cross.text === "# 第一章\n\n==神就是**爱**==，住在我们里面。\n\n神就是爱。\n",
    cross.text ?? cross.reason
  );

  const boldSame = wrapSelection(raw, "神就是爱", "bold");
  check(
    "同类标记先清掉再加，不产生嵌套",
    boldSame.ok && boldSame.text === "# 第一章\n\n**神就是爱**，住在我们里面。\n\n神就是爱。\n",
    boldSame.text ?? boldSame.reason
  );

  const twice = wrapSelection(raw, "神就是爱", "strike", 1);
  check(
    "同一句出现两次时按阅读位置取最近的一处",
    twice.ok && twice.matches === 2 && !!twice.text?.endsWith("~~神就是爱~~。\n"),
    `${twice.matches}|${twice.text ?? twice.reason}`
  );

  // 同一词在长文里出现十几次：按相对高度猜会标错，必须按 DOM 里的第几处定位
  const repeatedRaw = "晨星在第一处。\n\n晨星在第二处。\n\n晨星在第三处。\n";
  const byOrdinal = wrapSelection(repeatedRaw, "晨星", "highlight", {
    ratio: 0.95,
    ordinal: 1,
    renderedMatches: 3,
  });
  check(
    "重复文字按正文里第几处精确标记，不被相对高度带偏",
    byOrdinal.ok &&
      byOrdinal.text === "晨星在第一处。\n\n==晨星==在第二处。\n\n晨星在第三处。\n",
    byOrdinal.text ?? byOrdinal.reason
  );
  const byRatioFallback = wrapSelection(repeatedRaw, "晨星", "highlight", {
    ratio: 0.95,
    ordinal: 0,
    renderedMatches: 2,
  });
  check(
    "DOM 次数和原文对不上时退回按位置取，不硬套序号",
    byRatioFallback.ok && !!byRatioFallback.text?.endsWith("==晨星==在第三处。\n"),
    byRatioFallback.text ?? byRatioFallback.reason
  );

  const undo = wrapSelection("前文 ==高亮文字== 后文", "高亮文字", "highlight");
  check(
    "再执行一次同样的格式等于取消",
    undo.ok && undo.removed === true && undo.text === "前文 高亮文字 后文",
    `${undo.removed}|${undo.text ?? undo.reason}`
  );

  // 先高亮再加粗：`**==甲==**` 里「甲」两侧紧贴的是 ==，
  // 第三次点加粗必须拆掉最外层 **，不能变成 ****==甲==****
  const nestedBold = wrapSelection("前文 **==甲==** 后文", "甲", "bold");
  check(
    "高亮里再点加粗：重复点击取消外层加粗，不叠加星号",
    nestedBold.ok && nestedBold.removed === true && nestedBold.text === "前文 ==甲== 后文",
    `${nestedBold.removed}|${nestedBold.text ?? nestedBold.reason}`
  );
  const nestedHl = wrapSelection("前文 ==**甲**== 后文", "甲", "highlight");
  check(
    "加粗里再点高亮：重复点击取消外层高亮，不叠加等号",
    nestedHl.ok && nestedHl.removed === true && nestedHl.text === "前文 **甲** 后文",
    `${nestedHl.removed}|${nestedHl.text ?? nestedHl.reason}`
  );

  // 选区横跨已有标记的边界：整对圈进来，不能写出 ==12**34==56** 这种交叉结构
  const firstMark = wrapSelection("12345678", "1234", "highlight");
  const overlap = wrapSelection(firstMark.text ?? "", "3456", "bold");
  check(
    "跨高亮边界加粗：拒绝写盘并提示交叉",
    !overlap.ok && overlap.text === undefined && !!overlap.reason?.includes("高亮"),
    overlap.reason ?? JSON.stringify(overlap.text)
  );
  const overlapOther = wrapSelection("==1234==5678", "3456", "underline");
  check(
    "反向交叉（下划线）同样拒绝",
    !overlapOther.ok && !!overlapOther.reason?.includes("高亮"),
    overlapOther.reason ?? JSON.stringify(overlapOther.text)
  );
  const sameKindPart = wrapSelection("==1234==5678", "23", "highlight");
  check(
    "选到同型标记的一部分：取消整对高亮而不是套出坏结构",
    sameKindPart.ok && sameKindPart.removed === true && sameKindPart.text === "12345678",
    `${sameKindPart.removed}|${sameKindPart.text ?? sameKindPart.reason}`
  );

  const multi = wrapSelection(
    "甲段第一行\n甲段第二行\n\n乙段",
    "甲段第一行\n甲段第二行\n\n乙段",
    "bold"
  );
  check(
    "跨段选择逐段加标记（强调不跨空行）",
    multi.ok && multi.text === "**甲段第一行\n甲段第二行**\n\n**乙段**",
    multi.text ?? multi.reason
  );

  const list = wrapSelection("- 第一条\n- 第二条", "第一条 第二条", "bold");
  check(
    "列表逐行加粗，列表符号留在标记外",
    list.ok && list.text === "- **第一条**\n- **第二条**",
    list.text ?? list.reason
  );

  const miss = wrapSelection(raw, "原文里没有这句", "bold");
  check("对不上原文时给出原因而不是乱改", !miss.ok && !!miss.reason, miss.reason ?? "");

  const underline = wrapSelection("前文 画线文字 后文", "画线文字", "underline");
  check(
    "下划线写成 <u>…</u>（Markdown 没有同型标记）",
    underline.ok && underline.text === "前文 <u>画线文字</u> 后文",
    underline.text ?? underline.reason
  );
  const unUnderline = wrapSelection("前文 <u>画线文字</u> 后文", "画线文字", "underline");
  check(
    "对已有下划线再执行一次等于取消",
    unUnderline.ok && unUnderline.removed === true && unUnderline.text === "前文 画线文字 后文",
    `${unUnderline.removed}|${unUnderline.text ?? unUnderline.reason}`
  );
  const underlineCross = wrapSelection("前文 <u>画线文字</u> 后文", "画线", "bold");
  check(
    "下划线里的文字加粗，仍落在 <u> 里面",
    underlineCross.ok && underlineCross.text === "前文 <u>**画线**文字</u> 后文",
    underlineCross.text ?? underlineCross.reason
  );

  // 相邻两句先后加不同格式：选区起点前正好是一段高亮的**结尾**，
  // 这时往左圈会把 <u> 插到 == 前面，得到 `==甲<u>==，乙</u>` 这种两头都不成立的结构
  const afterHighlight = wrapSelection("==甲==，乙", "，乙", "underline");
  check(
    "上句高亮、下句下划线：<u> 落在 == 之后",
    afterHighlight.ok && afterHighlight.text === "==甲==<u>，乙</u>",
    afterHighlight.text ?? afterHighlight.reason
  );
  const tailThenNext = wrapSelection(
    "==用某种工作来代替神的教会，但是==，我们知道，神的目的。",
    "，我们知道，神的目的。",
    "underline"
  );
  check(
    "真实句子：闭合 == 不被圈进 <u>",
    tailThenNext.ok && tailThenNext.text === "==用某种工作来代替神的教会，但是==<u>，我们知道，神的目的。</u>",
    tailThenNext.text ?? tailThenNext.reason
  );
  // 反过来：选区起点前是别人的「开」标记，就该整对圈进来，别切在标记中间
  const openBefore = wrapSelection("==甲==乙", "甲乙", "underline");
  check(
    "选区横跨高亮开头：整对圈进来",
    openBefore.ok && openBefore.text === "<u>==甲==乙</u>",
    openBefore.text ?? openBefore.reason
  );

  // ---- 阅读器里的工具条：选中正文 → 浮出 → 复制 / 加粗写回原文
  const library = mkLibrary(PATHS);
  const book = library.books[0];
  const rawText = "# 第一章\n\n神就是**爱**，住在我们里面。\n";
  (library as any).read = async () => rawText;
  const app: any = mkApp(PATHS);
  const file = new TFile(book.path) as any;
  let disk = rawText;
  let edits = 0;
  app.vault = {
    ...app.vault,
    getAbstractFileByPath: (p: string) => (p === book.path ? file : null),
    read: async () => disk,
    modify: async (_f: any, text: string) => {
      disk = text;
    },
  };
  let copied = "";
  try {
    // 走全局 navigator（Node 自带一个，和 jsdom 的 window.navigator 不是一个对象）
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (t: string) => void (copied = t) },
      configurable: true,
    });
  } catch {
    /* 复制走兜底分支，这里不阻塞其它断言 */
  }
  const plugin: any = {
    settings: mkSettings(),
    library,
    rememberRecent: () => {},
    rememberReading: () => {},
    getReading: () => null,
    markCurrentBook: () => {},
    saveSettings: async () => {},
    bumpFont: () => {},
    bumpLineHeight: () => {},
    bumpParagraphGap: () => {},
    toggleIndent: () => {},
    noteBookEdited: () => {
      edits++;
    },
  };
  const view: any = new ReaderView({ app } as any, plugin);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();
  await view.openBook(book);
  check("划词前提：正文已渲染", await waitUntil(() => !!view.contentEl.querySelector(".lsr-body")));

  const body = view.contentEl.querySelector(".lsr-body") as any;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let target: any = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if ((n.textContent || "").includes("住在我们里面")) {
      target = n;
      break;
    }
  }
  check("找到要划词的正文文本节点", !!target);
  const needle = "住在我们里面";
  const at = (target.textContent as string).indexOf(needle);
  const range = document.createRange();
  range.setStart(target, at);
  range.setEnd(target, at + needle.length);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  document.dispatchEvent(new window.Event("selectionchange"));
  check("选中正文后浮出划词工具条", await waitUntil(() => !!document.querySelector(".lsr-sel-bar:not(.lsr-hidden)")));

  const bar = document.querySelector(".lsr-sel-bar") as any;
  const labels = Array.from(bar.querySelectorAll(".lsr-sel-label")).map((el: any) => el.textContent);
  check(
    "工具条有复制 / 高亮 / 删除线 / 下划线 / 加粗",
    JSON.stringify(labels) === JSON.stringify(["复制", "高亮", "删除线", "下划线", "加粗"]),
    labels.join("|")
  );

  const btn = (label: string) =>
    (Array.from(bar.querySelectorAll("button")) as any[]).find(
      (b: any) => b.getAttribute("aria-label") === label
    );
  btn("复制").click();
  await waitUntil(() => !!copied);
  check("复制拿到的是干净纯文本", copied === needle, copied);
  check("点复制后工具条也收起", bar.classList.contains("lsr-hidden"));

  btn("加粗").click();
  check(
    "加粗写回原 md 文件",
    await waitUntil(() => disk.includes(`**${needle}**`)),
    disk
  );
  check("写回后按新内容重画", await waitUntil(() => {
    const b = view.contentEl.querySelector(".lsr-body") as any;
    return !!b && (b.textContent || "").includes(`**${needle}**`);
  }));
  check("写回后通知插件更新索引", edits === 1, String(edits));
  check("写完把工具条收起来", bar.classList.contains("lsr-hidden"));

  // ---- 阅读区按 DOM 顺序数出「第几处相同文字」，长文里重复词才不会标错
  const anchorBody = view.contentEl.querySelector(".lsr-body") as any;
  const anchorP = document.createElement("p");
  anchorP.textContent = "晨星甲 晨星乙 晨星丙";
  anchorBody.appendChild(anchorP);
  const anchorNode = anchorP.firstChild as any;
  const anchorText = anchorNode.textContent as string;
  const at2 = anchorText.indexOf("晨星", anchorText.indexOf("晨星") + 1);
  const r2 = document.createRange();
  r2.setStart(anchorNode, at2);
  r2.setEnd(anchorNode, at2 + 2);
  const anchor = (view as any).selectionAnchor(r2, "晨星");
  check(
    "选中第二处晨星时锚点记成第 2 次出现",
    anchor.ordinal === 1 && anchor.renderedMatches === 3,
    JSON.stringify(anchor)
  );
  anchorP.remove();

  // ---- iOS 回归：重画正文时不能带着旧选区，也不能被平滑滚动带回顶部
  const readerEl = (view as any).readerEl as any;
  const editsBefore = edits;
  const shOwn = Object.getOwnPropertyDescriptor(readerEl, "scrollHeight");
  const chOwn = Object.getOwnPropertyDescriptor(readerEl, "clientHeight");
  Object.defineProperty(readerEl, "scrollHeight", { configurable: true, value: 3000 });
  Object.defineProperty(readerEl, "clientHeight", { configurable: true, value: 1000 });
  readerEl.scrollTop = 1200;
  const rerenderNode = (view.contentEl.querySelector(".lsr-body") as any);
  const rw = document.createTreeWalker(rerenderNode, NodeFilter.SHOW_TEXT);
  let rr: any = null;
  for (let n = rw.nextNode(); n; n = rw.nextNode()) {
    if ((n.textContent as string).includes(needle)) { rr = n; break; }
  }
  const rrAt = (rr.textContent as string).indexOf(needle);
  const rrRange = document.createRange();
  rrRange.setStart(rr, rrAt);
  rrRange.setEnd(rr, rrAt + needle.length);
  sel.removeAllRanges();
  sel.addRange(rrRange);
  await (view as any).repaintBody(disk);
  check("重画前收掉旧选区（iOS 不会跳回顶部）", sel.isCollapsed);
  check("重画后滚动位置保持", readerEl.scrollTop === 1200, String(readerEl.scrollTop));
  if (shOwn) Object.defineProperty(readerEl, "scrollHeight", shOwn);
  else delete readerEl.scrollHeight;
  if (chOwn) Object.defineProperty(readerEl, "clientHeight", chOwn);
  else delete readerEl.clientHeight;
  edits = editsBefore; // 这次额外重画只为断言，别污染后面的计数用例

  // ---- 全平台统一：原生选区全程不动，工具条等选区停稳才浮出
  const mmOwn = Object.getOwnPropertyDescriptor(window, "matchMedia");
  const currentBody = view.contentEl.querySelector(".lsr-body") as any;
  const walker2 = document.createTreeWalker(currentBody, NodeFilter.SHOW_TEXT);
  let touchNode: any = null;
  let touchAt = -1;
  for (let n = walker2.nextNode(); n; n = walker2.nextNode()) {
    const at = (n.textContent as string).indexOf(needle);
    if (at >= 0) {
      touchNode = n;
      touchAt = at;
      break;
    }
  }
  check("定位前提：找到写完后的文本节点", !!touchNode);
  const settle = () => new Promise((r) => window.setTimeout(r, 300));
  const clearSel = async () => {
    sel.removeAllRanges();
    document.dispatchEvent(new window.Event("selectionchange"));
    await settle();
  };
  const selectText = (text: string, top: number, bottom: number) => {
    const at = (touchNode.textContent as string).indexOf(text);
    const r = document.createRange();
    r.setStart(touchNode, at);
    r.setEnd(touchNode, at + text.length);
    (r as any).getClientRects = () => [
      { top, bottom, left: 100, right: 160, width: 60, height: bottom - top },
    ];
    sel.removeAllRanges();
    sel.addRange(r);
    return r;
  };
  const setTouch = (touch: boolean) =>
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: () => ({ matches: touch }),
    });

  // 桌面：贴选区上方，且全程不碰原生选区
  setTouch(false);
  await clearSel();
  selectText(needle, 400, 430);
  document.dispatchEvent(new window.Event("selectionchange"));
  check("桌面拖选期间工具条不浮出（不闪）", bar.classList.contains("lsr-hidden"));
  await settle();
  check("桌面选区停稳后浮出工具条", !bar.classList.contains("lsr-hidden"));
  check("桌面工具条贴在选区上方", parseFloat(bar.style.top) < 400, bar.style.top);
  check("桌面全程保留原生选区", !sel.isCollapsed);

  // 触屏：钉在屏幕底部，系统菜单在选区附近弹，两边不抢位置
  setTouch(true);
  await clearSel();
  selectText(needle, 400, 430);
  document.dispatchEvent(new window.Event("selectionchange"));
  check("触屏拖选期间工具条不浮出（不闪）", bar.classList.contains("lsr-hidden"));
  await settle();
  check("触屏选区停稳后浮出工具条", !bar.classList.contains("lsr-hidden"));
  check("触屏工具条固定在底部（top 不再跳）", bar.classList.contains("lsr-sel-bar-fixed") && !bar.style.top, bar.style.top);
  check("触屏工具条用底部安全区定位", !bar.style.bottom, bar.style.bottom);
  check("触屏全程保留原生选区（能拖选多个字）", !sel.isCollapsed);
  check("触屏工具条拿着完整文字", (view as any).currentSelection()?.text === needle);

  // 拖手柄扩展选区：文字更新，但位置不动，杜绝上下闪
  const leftBefore = bar.style.left;
  const bottomBefore = bar.style.bottom;
  const tail = (touchNode.textContent as string).slice(touchAt + needle.length, touchAt + needle.length + 2);
  const longer = needle + tail;
  selectText(longer, 30, 60);
  document.dispatchEvent(new window.Event("selectionchange"));
  await settle();
  check("扩展选区后工具条位置不跳动", bar.style.left === leftBefore && bar.style.bottom === bottomBefore, `${leftBefore} / ${bar.style.left}`);
  check("扩展选区后文字跟着更新", (view as any).currentSelection()?.text === longer);

  // ---- 滚动与复制：触屏工具条钉在底部，滚动不收、复制拿完整文字
  ((view as any).readerEl ?? currentBody).dispatchEvent(new window.Event("scroll"));
  check("滚动时触屏工具条不消失", !bar.classList.contains("lsr-hidden") && bar.classList.contains("lsr-sel-bar-fixed"));
  copied = "";
  btn("复制").click();
  await waitUntil(() => !!copied);
  check("复制拿到扩展后的完整文字", copied === longer, copied);

  // ---- 安卓与 iPhone 走同一条路径：不再有平台特判，也不再收原生选区
  (Platform as any).isAndroidApp = true;
  await clearSel();
  selectText(needle, 320, 350);
  document.dispatchEvent(new window.Event("selectionchange"));
  await settle();
  check("安卓同样保留原生选区", !sel.isCollapsed);
  check("安卓工具条贴着选区（不钉底部）", !bar.classList.contains("lsr-sel-bar-fixed") && parseFloat(bar.style.top) < 320, bar.style.top);
  copied = "";
  btn("复制").click();
  await waitUntil(() => !!copied);
  check("安卓复制拿完整文字", copied === needle, copied);
  (Platform as any).isAndroidApp = false;

  // 触屏笔记本 maxTouchPoints>0 但鼠标为主，不能当手机处理
  const navOwn = Object.getOwnPropertyDescriptor(window.navigator, "maxTouchPoints");
  Object.defineProperty(window.navigator, "maxTouchPoints", { configurable: true, value: 5 });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false }),
  });
  check("触屏笔记本不被误判为手机", !(view as any).isTouchLayout());
  if (navOwn) Object.defineProperty(window.navigator, "maxTouchPoints", navOwn);
  else delete (window.navigator as any).maxTouchPoints;

  if (mmOwn) Object.defineProperty(window, "matchMedia", mmOwn);
  else delete (window as any).matchMedia;
  sel.removeAllRanges();
  bar.style.top = "";

  // ---- 点已有格式的文字：直接弹「取消…」，不用先选中
  sel.removeAllRanges();
  const bodyNow = view.contentEl.querySelector(".lsr-body") as any;
  const strongEl = bodyNow.createEl("strong");
  strongEl.setText(needle);
  strongEl.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  check(
    "点加粗的文字弹出「取消加粗」",
    await waitUntil(() => !!document.querySelector(".lsr-fmt-bar:not(.lsr-hidden)")),
    document.body.textContent?.slice(-40) ?? ""
  );
  const fmtBar = document.querySelector(".lsr-fmt-bar") as any;
  check("小条写明要取消哪种格式", (fmtBar.textContent || "").includes("取消加粗"), fmtBar.textContent || "");
  const fmtLabels = Array.from(fmtBar.querySelectorAll(".lsr-sel-label")).map((el: any) => el.textContent);
  check(
    "格式小条和划词工具条同款：复制 + 高亮/删除线/下划线/加粗，已有的显示取消",
    JSON.stringify(fmtLabels) === JSON.stringify(["复制", "高亮", "删除线", "下划线", "取消加粗"]),
    fmtLabels.join("|")
  );
  copied = "";
  (Array.from(fmtBar.querySelectorAll("button")) as any[])
    .find((b) => b.getAttribute("aria-label") === "复制")
    .click();
  await waitUntil(() => !!copied);
  check("点复制一键拿到这段文字", copied === needle, copied);
  check("复制后小条也收起", fmtBar.classList.contains("lsr-hidden"));
  // 再点一次这段文字，继续原来的「取消」用例
  strongEl.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await waitUntil(() => !fmtBar.classList.contains("lsr-hidden"));
  (Array.from(fmtBar.querySelectorAll("button")) as any[])
    .find((b) => b.getAttribute("aria-label") === "取消加粗")
    .click();
  check(
    "点取消后标记从原文去掉",
    await waitUntil(() => !disk.includes(`**${needle}**`)),
    disk
  );
  check("取消完小条立即收起", fmtBar.classList.contains("lsr-hidden"));
  check("取消格式后同样重画并通知索引", edits === 2, String(edits));

  // ---- 外部编辑器改了原文：阅读区按新正文刷新；自己写回的不重复重画
  const bodyBeforeReload = view.contentEl.querySelector(".lsr-body") as any;
  await view.reloadFromDisk();
  check("磁盘正文没变时不空转重画", view.contentEl.querySelector(".lsr-body") === bodyBeforeReload);
  disk = "# 第一章\n\n神就是**爱**，住在你们里面。\n";
  await view.reloadFromDisk();
  check(
    "外部改了原文，阅读区跟着刷新",
    await waitUntil(() => !!view.contentEl.querySelector(".lsr-body")?.textContent?.includes("住在你们里面")),
    disk
  );

  // ---- 格式小条：没带的格式点一下就加；多层格式同时显示多个「取消」
  disk = rawText;
  await view.reloadFromDisk();
  const freshBody = view.contentEl.querySelector(".lsr-body") as any;
  const freshStrong = freshBody.createEl("strong");
  freshStrong.setText(needle);
  freshStrong.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await waitUntil(() => !fmtBar.classList.contains("lsr-hidden"));
  (Array.from(fmtBar.querySelectorAll("button")) as any[])
    .find((b) => b.getAttribute("aria-label") === "高亮")
    .click();
  check(
    "格式小条里没带的格式点一下就加上",
    await waitUntil(() => disk.includes(`==${needle}==`)),
    disk
  );

  const nestStrong = document.createElement("strong");
  const nestMark = document.createElement("mark");
  nestMark.textContent = "甲乙";
  nestStrong.appendChild(nestMark);
  (view.contentEl.querySelector(".lsr-body") as any).appendChild(nestStrong);
  const nestedHit = (view as any).findFormatted(nestMark);
  check(
    "一截文字带多层格式时全部认出来",
    !!nestedHit && nestedHit.kinds.has("bold") && nestedHit.kinds.has("highlight"),
    JSON.stringify(Array.from(nestedHit?.kinds ?? []))
  );
  (view as any).showFmtBar(nestedHit, new window.MouseEvent("click", { clientX: 100, clientY: 100 }));
  const nestedLabels = Array.from(fmtBar.querySelectorAll(".lsr-sel-label")).map((el: any) => el.textContent);
  check(
    "多层格式同时显示多个「取消」",
    nestedLabels.includes("取消加粗") && nestedLabels.includes("取消高亮"),
    nestedLabels.join("|")
  );
  nestStrong.remove();
  view.hideFmtBar();

  sel.removeAllRanges();
  document.body.dispatchEvent(new window.Event("selectionchange"));
  bar.remove();
  view.contentEl.remove();
}

// ============================================================ 4c-4. 目录 · 标记管理子页面
async function testNoteManager() {
  // ---- 纯函数：按渲染出来的那截文字反查原文，只删掉那一对标记
  const plain = removeFormatAt("前文 ==高亮文字== 后文", "highlight", "高亮文字");
  check(
    "取消高亮只删 == 本身，正文一字不动",
    !!plain && plain.text === "前文 高亮文字 后文",
    plain?.text ?? "null"
  );

  const nestedBold = removeFormatAt("**==甲==**", "bold", "甲");
  check(
    "嵌套里取消外层加粗，内层高亮留着",
    !!nestedBold && nestedBold.text === "==甲==",
    nestedBold?.text ?? "null"
  );

  const nestedHl = removeFormatAt("**==甲==**", "highlight", "甲");
  check(
    "嵌套里取消内层高亮，外层加粗留着",
    !!nestedHl && nestedHl.text === "**甲**",
    nestedHl?.text ?? "null"
  );

  const under = removeFormatAt("前文 <u>画线</u> 后文", "underline", "画线");
  check("取消下划线认 <u>…</u>", !!under && under.text === "前文 画线 后文", under?.text ?? "null");

  check(
    "原文里没有这一层标记时返回 null（不乱删）",
    removeFormatAt("前文 文字 后文", "highlight", "文字") === null
  );

  const apart = removeFormatAt("甲处 **同文**\n\n乙处 同文", "bold", "同文", 1);
  check(
    "同一段文字出现多次时，挑真正带标记的那一处",
    !!apart && apart.text === "甲处 同文\n\n乙处 同文",
    apart?.text ?? "null"
  );

  // ---- 阅读器里的「标记」子页面
  const library = mkLibrary(PATHS);
  const book = library.books[0];
  const doc = "# 第一章\n\n前文 ==高亮甲== 中间 **加粗乙**。\n\n~~删除丙~~ 与 <u>下划线丁</u>。\n";
  (library as any).read = async () => doc;
  const app: any = mkApp(PATHS);
  const file = new TFile(book.path) as any;
  let disk = doc;
  app.vault = {
    ...app.vault,
    getAbstractFileByPath: (p: string) => (p === book.path ? file : null),
    read: async () => disk,
    modify: async (_f: any, text: string) => {
      disk = text;
    },
  };
  const plugin: any = {
    settings: mkSettings(),
    library,
    rememberRecent: () => {},
    rememberReading: () => {},
    getReading: () => null,
    markCurrentBook: () => {},
    saveSettings: async () => {},
    bumpFont: () => {},
    bumpLineHeight: () => {},
    bumpParagraphGap: () => {},
    toggleIndent: () => {},
    noteBookEdited: () => {},
  };
  const view: any = new ReaderView({ app } as any, plugin);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();
  await view.openBook(book);
  check("标记页前提：正文已渲染", await waitUntil(() => !!view.contentEl.querySelector(".lsr-body")));

  /** 测试桩里的渲染器只把原文塞进容器，不生成标签：这里照着 md 摆出「渲染后」的正文 */
  const paintBody = (source: string) => {
    const body = view.contentEl.querySelector(".lsr-body") as any;
    body.empty();
    const p1 = body.createEl("p");
    p1.appendText("前文 ");
    if (source.includes("==高亮甲==")) p1.createEl("mark").setText("高亮甲");
    p1.appendText(" 中间 ");
    if (source.includes("**加粗乙**")) p1.createEl("strong").setText("加粗乙");
    const p2 = body.createEl("p");
    if (source.includes("~~删除丙~~")) p2.createEl("del").setText("删除丙");
    p2.appendText(" 与 ");
    if (source.includes("<u>下划线丁</u>")) p2.createEl("u").setText("下划线丁");
    // 本文检索的黄色高亮不是文档里的标记，不该混进列表
    p2.createEl("mark", { cls: "lsr-mark" }).setText("检索命中");
    view.renderToc(view.tocEl);
  };
  paintBody(doc);

  const tabs = () => Array.from(view.contentEl.querySelectorAll(".lsr-toc-tab")) as any[];
  const tabNotes = () => tabs().find((t) => (t.textContent || "").includes("标记"));
  const rows = () => Array.from(view.contentEl.querySelectorAll(".lsr-note-item")) as any[];
  const kinds = () =>
    rows()
      .map((r) => r.querySelector(".lsr-note-kind")?.textContent)
      .join("|");

  check("目录头部有「目录 / 标记」两个页签", tabs().length === 2, String(tabs().length));
  check("标记页签上方写着本篇标记条数", (tabNotes()?.textContent || "").includes("2"), tabNotes()?.textContent ?? "");

  tabNotes()?.click();
  // 默认只认高亮与下划线：加粗、删除线要设置里打开
  check("默认只列出高亮与下划线", rows().length === 2, String(rows().length));
  check("默认的格式只有高亮与下划线", kinds() === "高亮|下划线", kinds());
  check("检索命中的黄色高亮不进列表", !rows().some((r) => (r.textContent || "").includes("检索命中")));
  check(
    "底部说明加粗 / 删除线可在设置里打开",
    (view.contentEl.querySelector(".lsr-note-kind-hint")?.textContent ?? "").includes("设置"),
    view.contentEl.querySelector(".lsr-note-kind-hint")?.textContent ?? ""
  );
  check("标记页底部有全选与删除按钮", view.contentEl.querySelectorAll(".lsr-note-foot button").length === 2);

  // 设置页打开两个开关 → applyMarkKinds() 重排目录面板，不用重读正文
  plugin.settings.noteBold = true;
  plugin.settings.noteStrike = true;
  view.applyMarkKinds();
  check("打开开关后页签计数变成 4", (tabNotes()?.textContent || "").includes("4"), tabNotes()?.textContent ?? "");
  check("打开开关后列出 4 处标记", rows().length === 4, String(rows().length));
  check("列表逐条写明是哪种格式", kinds() === "高亮|加粗|删除线|下划线", kinds());
  check("打开开关后不再显示那句提示", !view.contentEl.querySelector(".lsr-note-kind-hint"));
  check("检索命中的黄色高亮依然不进列表", !rows().some((r) => (r.textContent || "").includes("检索命中")));

  // 勾选两条：勾选框不该顺带跳转
  const boxAt = (i: number) => rows()[i].querySelector("input.lsr-note-pick") as any;
  boxAt(0).checked = true;
  boxAt(0).dispatchEvent(new window.Event("change"));
  boxAt(2).checked = true;
  boxAt(2).dispatchEvent(new window.Event("change"));
  const footBtn = (label: string) =>
    (Array.from(view.contentEl.querySelectorAll(".lsr-note-foot button")) as any[]).find((b) =>
      (b.textContent || "").includes(label)
    ) as any;
  check(
    "勾选后按钮写明取消几条",
    (footBtn("取消标记")?.textContent || "").includes("2"),
    footBtn("取消标记")?.textContent ?? ""
  );
  const bodyEl = () => view.contentEl.querySelector(".lsr-body") as any;
  check(
    "勾选不会把正文滚走（没加闪烁标记）",
    !bodyEl().querySelector("mark")?.classList.contains("lsr-note-flash")
  );

  // 点条目本体：跳到那一处并闪一下
  rows()[1].click();
  check(
    "点标记条目会闪出提示，方便一眼看到原处",
    !!bodyEl().querySelector("strong")?.classList.contains("lsr-note-flash"),
    String(!!bodyEl().querySelector("strong"))
  );

  footBtn("取消标记").click();
  check(
    "取消高亮与删除线的标记写回原文件",
    await waitUntil(() => !disk.includes("==") && !disk.includes("~~")),
    disk
  );
  check(
    "只取消标记、正文文字一个字没少",
    disk.includes("前文 高亮甲 中间 **加粗乙**") && disk.includes("删除丙 与 <u>下划线丁</u>"),
    disk
  );
  check(
    "没勾选的加粗与下划线原封不动",
    disk.includes("**加粗乙**") && disk.includes("<u>下划线丁</u>"),
    disk
  );
  check(
    "删除后正文按新内容重画",
    await waitUntil(() => (view.prepared?.text ?? "").trim() === disk.trim()),
    view.prepared?.text ?? ""
  );

  // 重画后列表要按新正文重新收集（测试桩不解析 md，这里再摆一次渲染结果）
  paintBody(disk);
  tabNotes()?.click();
  check("删完再收集只剩没勾的两条", rows().length === 2, String(rows().length));
  check("剩下的两条是加粗与下划线", kinds() === "加粗|下划线", kinds());

  footBtn("全选")?.click();
  check(
    "全选把剩下的都勾上",
    rows().every((_, i) => rows()[i].querySelector("input.lsr-note-pick")?.checked),
    String(view.notePicked?.size ?? -1)
  );
  footBtn("取消全选")?.click();
  check(
    "再点一次取消全选",
    rows().every((_, i) => !rows()[i].querySelector("input.lsr-note-pick")?.checked),
    String(view.notePicked?.size ?? -1)
  );

  view.contentEl.remove();
}

// ============================================================ 4c-5. 改完标记不闪屏（只换正文）
async function testQuietRepaint() {
  const library = mkLibrary(PATHS);
  const book = library.books[0];
  const doc = "# 第一章\n\n前文 ==高亮甲== 后文\n";
  (library as any).read = async () => doc;
  const app: any = mkApp(PATHS);
  const file = new TFile(book.path) as any;
  app.vault = {
    ...app.vault,
    getAbstractFileByPath: (p: string) => (p === book.path ? file : null),
    read: async () => doc,
    modify: async () => {},
  };
  let edits = 0;
  const plugin: any = {
    settings: mkSettings(),
    library,
    rememberRecent: () => {},
    rememberReading: () => {},
    getReading: () => null,
    markCurrentBook: () => {},
    saveSettings: async () => {},
    bumpFont: () => {},
    bumpLineHeight: () => {},
    bumpParagraphGap: () => {},
    toggleIndent: () => {},
    noteBookEdited: () => {
      edits++;
    },
  };
  const view: any = new ReaderView({ app } as any, plugin);
  (document.body as any).appendChild(view.contentEl);
  await view.onOpen();
  await view.openBook(book);
  check("不闪屏前提：正文已渲染", await waitUntil(() => !!view.contentEl.querySelector(".lsr-body")));

  // 桩渲染器不解析 md：手动摆一处高亮，让「标记」页有内容
  const first = view.contentEl.querySelector(".lsr-body") as any;
  first.createEl("mark").setText("高亮甲");
  view.renderToc(view.tocEl);
  check(
    "改之前标记页就 1 条",
    (view.contentEl.querySelectorAll(".lsr-toc-tab")[1]?.textContent || "").includes("1")
  );

  // 记下外壳与正文，稍后确认「只换了正文那一块」
  const shell = {
    main: view.contentEl.querySelector(".lsr-main"),
    article: view.contentEl.querySelector(".lsr-article"),
    toc: view.tocEl,
    reader: view.readerEl,
    body: view.bodyEl,
  };
  view.readerEl.scrollTop = 260;

  await view.repaintBody("# 第一章\n\n前文 ==高亮甲== 后文 **加粗乙**\n");

  check(
    "换正文时外壳（main / 文章 / 目录 / 滚动容器）一个都没换",
    view.contentEl.querySelector(".lsr-main") === shell.main &&
      view.contentEl.querySelector(".lsr-article") === shell.article &&
      view.tocEl === shell.toc &&
      view.readerEl === shell.reader
  );
  check("只有正文块换了新的，且已挂进页面", view.bodyEl !== shell.body && view.bodyEl.isConnected);
  check("旧正文已经从文档里摘掉", !shell.body.isConnected);
  check(
    "新正文立刻可见",
    (view.bodyEl.textContent || "").includes("**加粗乙**"),
    view.bodyEl.textContent ?? ""
  );
  check("滚动位置原样保留（不用事后找补）", view.readerEl.scrollTop === 260, String(view.readerEl.scrollTop));
  check("标记页计数跟着新正文", (view.prepared?.text ?? "").includes("加粗乙") && edits === 1, `edits=${edits}`);

  // 换过正文之后，点正文里的格式仍要能弹「取消…」（委托要重挂）
  const mark = view.bodyEl.createEl("mark");
  mark.setText("高亮甲");
  mark.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  check(
    "换过正文后点已有格式仍能弹取消",
    await waitUntil(() => !!document.querySelector(".lsr-fmt-bar:not(.lsr-hidden)"))
  );
  view.hideFmtBar(true);

  // ---- 侧栏「标记」页点过来：同一种格式、同一段文字出现多次时按第几处落位
  const encoded = encodeMarkTarget({ kind: "underline", text: "甲", nth: 2 });
  check(
    "标记目标能原样编解码",
    JSON.stringify(decodeMarkTarget(encoded)) ===
      JSON.stringify({ kind: "underline", text: "甲", nth: 2 }),
    encoded
  );
  check("空的目标串解出来是 null", decodeMarkTarget("") === null);

  const b2 = view.bodyEl;
  b2.empty();
  const markA = b2.createEl("mark");
  markA.setText("同文");
  b2.appendText(" 中间 ");
  const markB = b2.createEl("mark");
  markB.setText("同文");
  view.renderToc(view.tocEl);
  view.jumpMark = { kind: "highlight", text: "同文", nth: 1 };
  check(
    "跳到侧栏点名的那一处（按出现顺序取第 2 个）",
    view.jumpToMarkTarget() === true &&
      markB.classList.contains("lsr-note-flash") &&
      !markA.classList.contains("lsr-note-flash")
  );
  view.jumpMark = { kind: "highlight", text: "这篇里没有", nth: 0 };
  check("找不到就安静地不跳，不报错", view.jumpToMarkTarget() === false);

  view.contentEl.remove();
}

// ============================================================ 4d. 封面提取 / 打包 / 分享
async function testShareAndZip() {
  check("frontmatter 里的封面优先", coverLink("---\ncover: 图/封面.png\n---\n正文") === "图/封面.png");
  check("frontmatter 支持 wikilink", coverLink("---\n封面: \"[[甲.png]]\"\n---\n") === "甲.png");
  check("没有 frontmatter 时取正文第一张图", coverLink("# 一\n\n![x](img/a.jpg)\n") === "img/a.jpg");
  check("wikilink 形式的图也认", coverLink("![[图/乙.png|200]]") === "图/乙.png");
  check("非图片的嵌入不算封面", coverLink("![[另一篇笔记]]") === null);

  const preview = plainPreview("---\ntitle: x\n---\n# 第一章\n\n**加粗**的正文，带 [链接](http://a.com)。\n", 40);
  check("正文预览去掉 markdown 记号", !preview.includes("#") && !preview.includes("**") && preview.includes("加粗"), preview);
  check("预览会截断到指定长度", preview.length <= 40, String(preview.length));

  // ---- zip：只存储，不压缩
  check("crc32 对得上标准值", crc32(new TextEncoder().encode("123456789")) === 0xcbf43926);
  const single = zipStore([{ name: "a.md", data: new TextEncoder().encode("# 甲\n") }]);
  check("zip 以本地文件头开头", single[0] === 0x50 && single[1] === 0x4b && single[2] === 0x03 && single[3] === 0x04);
  const tail = single.slice(single.length - 22);
  check(
    "zip 以中央目录结束记录收尾",
    tail[0] === 0x50 && tail[1] === 0x4b && tail[2] === 0x05 && tail[3] === 0x06
  );
  const count = new DataView(tail.buffer, tail.byteOffset).getUint16(10, true);
  check("zip 记录了条目数", count === 1, String(count));
  const nameLen = new DataView(single.buffer, single.byteOffset).getUint16(26, true);
  const name = new TextDecoder().decode(single.slice(30, 30 + nameLen));
  check("zip 里保留文件名", name === "a.md", name);

  const packed = packZip(
    [
      { name: "甲.md", data: "# 甲", mime: "text/markdown" },
      { name: "乙.md", data: "# 乙", mime: "text/markdown" },
    ],
    "书报打包.zip"
  );
  const packedCount = new DataView(
    (packed.data as Uint8Array).buffer,
    (packed.data as Uint8Array).byteOffset
  );
  check("整类打包成一个 zip", packed.name === "书报打包.zip" && packed.mime === "application/zip");
  check(
    "zip 里有两条记录",
    packedCount.getUint16((packed.data as Uint8Array).length - 12, true) === 2
  );

  // ---- 文件名清洗
  check("文件名去掉非法字符", safeName('a/b:c*?"d|e.md') === "abcde.md", safeName('a/b:c*?"d|e.md'));
  check("文件名过长会截断", safeName("x".repeat(200)).length === 80);
  check("空文件名有兜底", safeName("///") === "未命名");

  // ---- 分享：没有系统分享、也没有 Node 时退回复制正文
  let copied = "";
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => void (copied = text) },
  });
  const res = await deliverFiles([{ name: "a.md", data: "# 正文", mime: "text/markdown" }], "a");
  check("退回复制正文", res === "clipboard-text" && copied === "# 正文", `${res}|${copied}`);
  const res2 = await deliverFiles([{ name: "包.zip", data: new Uint8Array([1, 2, 3]), mime: "application/zip" }], "包");
  check("zip 没法复制正文时明确失败", res2 === "failed", res2);

  // ---- 手机端：WebView 里基本没有 navigator.share，要能退回到「复制正文 / 存进库里」
  (Platform as any).isMobile = true;
  (Platform as any).isDesktop = false;
  copied = "";
  const res4 = await deliverFiles([{ name: "a.md", data: "# 移动", mime: "text/markdown" }], "a");
  check("手机端单本退回复制正文", res4 === "clipboard-text" && copied === "# 移动", `${res4}|${copied}`);
  let saved: string | null = null;
  const res3 = await deliverFiles(
    [{ name: "包.zip", data: new Uint8Array([1, 2, 3]), mime: "application/zip" }],
    "包",
    {
      saveToVault: async (f) => {
        saved = f.name;
        return "Living Stone 分享/包.zip";
      },
    }
  );
  check("手机端整包退回存进库里", res3 === "saved-to-vault" && saved === "包.zip", `${res3}|${saved}`);
  const res5 = await deliverFiles(
    [{ name: "包.zip", data: new Uint8Array([1, 2, 3]), mime: "application/zip" }],
    "包"
  );
  check("手机端存不进库时明确失败", res5 === "failed", res5);
  (Platform as any).isMobile = false;
  (Platform as any).isDesktop = true;
}


// ============================================================ 5. 目录标题反转义
/** 清洗不能吞掉正文：原生视图里有的行，阅读区也得有 */
function testPrepareFidelity() {
  const p = prepare("# 第3天\n\n回目录\n\n经节与注解\n\n正文。\n", { exists: () => false });
  check(
    "孤立一行「回目录」不再被当成导航行删掉",
    p.text.includes("回目录") && p.text.includes("经节与注解"),
    JSON.stringify(p.text)
  );

  const nav = prepare("正文一。\n\n上一篇 回目录 下一篇\n\n正文二。\n", { exists: () => false });
  check(
    "真正的「上一篇 回目录 下一篇」导航行仍然去掉",
    !nav.text.includes("回目录") && nav.text.includes("正文一") && nav.text.includes("正文二"),
    JSON.stringify(nav.text)
  );

  const bookName = prepare("书名：聚会的生活　教会祷告的职事\n\n正文。\n", { exists: () => false });
  check(
    "整行只有书名时保留（那是版权页正文）",
    bookName.text.includes("书名：聚会的生活"),
    JSON.stringify(bookName.text)
  );

  const intro = prepare("### 序\n\n序书名：聚会的生活　教会祷告的职事\n\n引言书名：聚会的生活\n", {
    exists: () => false,
  });
  check(
    "「序书名：…」这类不是章节标题的行原样保留",
    intro.text.includes("序书名：聚会的生活") && intro.text.includes("引言书名：聚会的生活"),
    JSON.stringify(intro.text)
  );

  const tail = prepare("第一章 灵与魂与身子书名：属灵人（上册）\n\n正文。\n", { exists: () => false });
  check(
    "标题后尾随的书名噪声仍然去掉",
    tail.text.includes("第一章 灵与魂与身子") && !tail.text.includes("书名："),
    JSON.stringify(tail.text)
  );
  check(
    "带书名尾注的行只剩标题本身",
    tail.text.includes("第一章 灵与魂与身子\n") && !tail.text.includes("书名："),
    JSON.stringify(tail.text)
  );
}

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

  // 电子书站夹带的广告块：不是书的内容，还会用 [文字](url) 把大书挤去慢速原生渲染
  const ad = prepare(
    "正文一。\n\n# 读累了记得休息一会哦~\n\n**公众号：古德猫宁李**\n\n+ 电子书搜索下载\n\n**网站：**[沉金书屋 https://www.chenjin5.com](https://www.chenjin5.com)\n\n### \u00a0 \u00a0 本书由布克书屋整理，**[www.bukebook.cn](https://www.bukebook.cn)** \u00a0提供最新最全的优质电子书下载\n\n正文二。\n",
    { exists: () => false }
  );
  check(
    "电子书站广告行不进正文",
    ad.text === "正文一。\n\n正文二。\n",
    JSON.stringify(ad.text)
  );
  check("去掉广告后链接不再阻断轻量渲染", canRenderPlain(ad.text));
}


function testPlainRenderEligibility() {
  // OCR / 转写残留不该让整本书退回原生解析
  check("转义反引号视为文字，可轻量渲染", canRenderPlain("神的居所\\`都出于享受。"));
  check("多个转义反引号也可轻量渲染", canRenderPlain("\\`Ara\\`ir\\` 在此。"));
  check("填空线（连续下划线）可轻量渲染", canRenderPlain("签名：______________"));
  check("短填空线（三个下划线）可轻量渲染", canRenderPlain("___"));
  check("坏掉的斜体可轻量渲染", canRenderPlain("_A__l__p__h__a_ _B__l__a__s__t__e__r_"));
  check("独立封面嵌入行不影响判定", canRenderPlain("![[封面.jpg]]\n\n正文一段。"));
  check("孤立反引号视为文字，可轻量渲染", canRenderPlain("谁就是用圣灵施洗`的，我看见了。"));
  check("行首孤立反引号视为文字", canRenderPlain("\n`1、人的宗教是人的发明。"));

  // 真正的复杂语法仍要交回 Obsidian 原生渲染，避免丢功能
  check("真行内代码回退原生", !canRenderPlain("用 `code` 表示。"));
  check("真代码块回退原生", !canRenderPlain("```js\nlet a = 1;\n```"));
  check("成对加粗保留原生", !canRenderPlain("这是__重要__的。"));
  check("wiki 链接回退原生", !canRenderPlain("见 [[另一篇]]。"));
  check("md 链接回退原生", !canRenderPlain("[点这里](http://x.com)"));
  check("脚注回退原生", !canRenderPlain("脚注[^1]"));

  // 渲染时转义反引号要还原成字面反引号，别把反斜杠画出来
  const host = document.createElement("div");
  renderPlain("神的居所\\`都出于享受。", host);
  check("转义反引号显示为字面反引号", host.textContent === "神的居所`都出于享受。", host.textContent ?? "");

  // 圣经背景注释类书籍里 `\*词` 是转写的词条星号：要显示成字面 *，别留反斜杠，更别当强调
  const escHost = document.createElement("div");
  renderPlain("（\\*努斯〔Nuzi〕、\\*马里〔Mari〕）\n\n**粗体里的 \\*\\* 星号**", escHost);
  const escPs = Array.from(escHost.querySelectorAll("p")) as any[];
  check(
    "转义星号显示为字面星号、不被当强调",
    escPs[0]?.textContent === "（*努斯〔Nuzi〕、*马里〔Mari〕）" &&
      escPs[1]?.innerHTML === "<strong>粗体里的 ** 星号</strong>",
    escPs.map((p) => p.outerHTML).join(" | ")
  );

  // 独占一行的图片 / 媒体嵌入：轻量渲染不能再整行丢掉（封面、插图、音频）
  const mediaHost = document.createElement("div");
  renderPlain("![[封面图.png]]\n\n正文一段。\n\n![插图](images/a.jpg)\n\n![[0101.mp3]]", mediaHost);
  const embeds = Array.from(mediaHost.querySelectorAll(".lsr-embed")) as any[];
  check(
    "轻量渲染保留封面 / 插图 / 音频嵌入占位",
    embeds.length === 3 &&
      embeds[0].getAttribute("data-lsr-embed") === "封面图.png" &&
      embeds[1].getAttribute("data-lsr-embed") === "images/a.jpg" &&
      embeds[1].getAttribute("data-lsr-embed-alias") === "插图" &&
      embeds[2].getAttribute("data-lsr-embed") === "0101.mp3",
    embeds.map((e) => e.outerHTML).join(" | ")
  );
  check("占位块不占正文文字", mediaHost.textContent === "正文一段。", mediaHost.textContent ?? "");
}

async function testRenderCache() {
  const cache = new MemoryRenderCache();
  const raw = "第一章 起始\n\n正文一段。";
  const fp = fingerprintOf(1000, 1234, raw);

  check("冷缓存未命中", (await cache.get("a.md", fp)) === null);
  await cache.put("a.md", fp, "<h1>第一章</h1><p>正文一段。</p>", raw.length);
  check("存入后命中", (await cache.get("a.md", fp)) === "<h1>第一章</h1><p>正文一段。</p>");
  check("指纹变了就失效", (await cache.get("a.md", fingerprintOf(1001, 1234, raw))) === null);
  check("内容变了指纹也变", fingerprintOf(1000, 1234, raw + "改") !== fp);
  check("相同内容相同指纹", fingerprintOf(1000, 1234, raw) === fingerprintOf(1000, 1234, raw));
  check("路径不同互不串", (await cache.get("b.md", fp)) === null);

  await cache.put("b.md", fp, "<p>b</p>", raw.length);
  check("缓存两条", (await cache.count()) === 2);
  await cache.drop("a.md");
  check("删掉一条后另一条仍在", (await cache.get("b.md", fp)) === "<p>b</p>");
  check("删掉的不再命中", (await cache.get("a.md", fp)) === null);

  // LRU：只留最近 2 条
  await cache.clear();
  await cache.put("p1", "f", "1", 1);
  await new Promise((r) => setTimeout(r, 2));
  await cache.put("p2", "f", "2", 2);
  await new Promise((r) => setTimeout(r, 2));
  await cache.put("p3", "f", "3", 3);
  await cache.trim(2);
  check("LRU 淘汰最旧的一条", (await cache.get("p1", "f")) === null);
  check("LRU 保留最近两条", (await cache.get("p2", "f")) === "2" && (await cache.get("p3", "f")) === "3");
  check("缓存版本号已升到 2（旧版引用 span 无点击回调）", RENDER_CACHE_VERSION === 2);

  // 回放：DOMParser + importNode 必须保留内部链接与脚注的 data 属性。
  // 曾经踩过 while(firstChild) 的坑：importNode 不摘原节点，会无限追加撑爆内存。
  const html =
    '<p>正文 <a class="internal-link" data-href="另一篇" href="另一篇">链接</a></p>' +
    '<p><sup class="footnote-reference" data-footnote-id="fn1"><a href="#fn1">1</a></sup></p>' +
    '<section class="footnotes"><p id="fn1">注一</p></section>';
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const frag = document.createDocumentFragment();
  for (const node of Array.from(parsed.body.childNodes)) {
    frag.appendChild(document.importNode(node, true));
  }
  const host = document.createElement("div");
  host.appendChild(frag);
  check("回放保留内部链接 data-href", host.querySelector("a.internal-link")?.getAttribute("data-href") === "另一篇");
  check("回放保留脚注引用 id", host.querySelector("sup.footnote-reference")?.getAttribute("data-footnote-id") === "fn1");
  check("回放保留脚注锚点", host.querySelector("#fn1")?.textContent === "注一");
  check("回放 HTML 完整无损", host.innerHTML === html);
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

// ============================================================ 1b-4. 声明式设置（Obsidian 1.13+）
async function testSettingDefinitions() {
  const { plugin } = mkIgnorePlugin(["书库/01 圣经/创世记.md"], { dataRoots: ["书库"] });
  const tab: any = new LibrarySettingTab({ workspace: { getLeavesOfType: () => [] } } as any, plugin);
  const defs: any[] = tab.getSettingDefinitions();
  check("声明式设置返回非空定义", Array.isArray(defs) && defs.length > 0, String(defs?.length));

  const flat: any[] = [];
  const walk = (items: any[]) => {
    for (const d of items) {
      flat.push(d);
      if (d.items) walk(d.items);
    }
  };
  walk(defs);
  check(
    "每个定义都有名称（设置搜索按名称/说明索引）",
    flat.filter((d) => d.type !== "group").every((d) => typeof d.name === "string" && d.name.length > 0)
  );
  const groups = flat.filter((d) => d.type === "group").map((g) => g.heading);
  check(
    "分组标题齐全",
    groups.join("|") === "书库|忽略的文件夹与书|搜索|排版|阅读|标记|更新",
    groups.join("|")
  );

  const rows = flat.filter((d) => typeof d.render === "function");
  check("设置行都通过 render 建控件", rows.length >= 11, String(rows.length));

  // 真拿一条定义渲染一遍，确认控件确实建出来了（字号 → 滑块 + ↺）
  const host = document.createElement("div");
  document.body.appendChild(host);
  const fontDef = rows.find((d) => d.name === "正文字号");
  const setting: any = new Setting(host);
  fontDef.render(setting, null);
  check("「正文字号」渲染出滑块", !!setting.controlEl.querySelector("input"));
  check("「正文字号」带恢复默认按钮", setting.controlEl.querySelectorAll("button").length === 1);

  // 书库卡片：整行转成块级容器，卡片塞进去
  const cardDef = rows.find((d) => d.name === "书库位置");
  const cardHost = document.createElement("div");
  document.body.appendChild(cardHost);
  const cardSetting: any = new Setting(cardHost);
  cardDef.render(cardSetting, null);
  check("「书库位置」渲染出书库卡片", !!cardSetting.settingEl.querySelector(".ls-roots"));
  check("书库行带块级类名", cardSetting.settingEl.classList.contains("ls-def-card"));

  // 标记列表的两个开关：默认关，打开后写回设置并让侧栏重画（不用重扫全库）
  const boldDef = rows.find((d) => d.name === "标记里也列出加粗");
  check("设置里有「标记里也列出加粗」一行", !!boldDef, String(!!boldDef));
  let refreshed = 0;
  plugin.refreshViews = () => refreshed++;
  const boldHost = document.createElement("div");
  document.body.appendChild(boldHost);
  const boldSetting: any = new Setting(boldHost);
  boldDef.render(boldSetting, null);
  const box = boldSetting.controlEl.querySelector("input[type=checkbox]") as any;
  check("开关默认是关的", !!box && box.checked === false, String(box?.checked));
  box.checked = true;
  box.dispatchEvent(new window.Event("change"));
  check(
    "打开后写回设置",
    await waitUntil(() => plugin.settings.noteBold === true),
    String(plugin.settings.noteBold)
  );
  check("打开后让侧栏重画一版", await waitUntil(() => refreshed === 1), String(refreshed));
  check("删除线开关默认仍然关着", plugin.settings.noteStrike === false, String(plugin.settings.noteStrike));
}

// ============================================================ 1m. 新手引导
async function testOnboarding() {
  // ---- 是否「需要引导」：老用户升级不该被拦
  check("全新安装需要引导", !onboardingSeenBefore({}));
  check("有索引就算看过", onboardingSeenBefore({ index: { books: [{ path: "a.md" }] } }));
  check("有版本记录就算看过", onboardingSeenBefore({ settings: { lastVersion: "1.0.0" } }));
  check("有阅读历史就算看过", onboardingSeenBefore({ reading: [{ path: "a.md" }] }));
  check("有 recent 就算看过", onboardingSeenBefore({ recent: ["a.md"] }));

  const dirs = [
    { path: "书库/07 书报", count: 2 },
    { path: "书库/01 圣经", count: 3 },
  ];
  const applied: string[] = [];
  let done = 0;
  let started = 0;
  const modal: any = new OnboardingModal({} as any, {
    firstRun: true,
    dirs: () => dirs,
    roots: () => ["书库"],
    bookCount: () => 5,
    applyRoot: async (p: string) => {
      applied.push(p);
      return true;
    },
    onDone: () => done++,
    onStart: () => started++,
  });
  (global as any).__modals = [];
  modal.open();
  const root = modal.contentEl as any;
  const footBtns = () => Array.from(root.querySelectorAll(".ls-onb-foot-right button")) as any[];
  const next = () => footBtns()[footBtns().length - 1];

  check("引导分四步", root.querySelectorAll(".ls-onb-step-chip").length === 4);
  check("首次安装的文案", (root.textContent || "").includes("第一次使用"));
  check("第一步有左右两块示意", !!root.querySelector(".ls-onb-mock-side") && !!root.querySelector(".ls-onb-mock-main"));
  check("第一步默认高亮侧栏", root.querySelector(".ls-onb-mock-side")?.classList.contains("is-lit"));

  (root.querySelector(".ls-onb-mock-main") as any).click();
  check("点阅读区后高亮换边", root.querySelector(".ls-onb-mock-main")?.classList.contains("is-lit"));
  check(
    "说明条跟着换成阅读器的说明",
    (root.querySelector(".ls-onb-note")?.textContent || "").includes("阅读器标签页"),
    root.querySelector(".ls-onb-note")?.textContent || ""
  );

  // ---- 第二步：添加书库（真的调 applyRoot）
  next().click();
  check("第二步讲「一个 .md 文件就是一本书」", (root.textContent || "").includes("一个 .md 文件，就是一本书"));
  const pathInput = root.querySelector(".ls-onb-input") as any;
  check("输入框预填现有书库", pathInput?.value === "书库", pathInput?.value);
  const chips = Array.from(root.querySelectorAll(".ls-onb-chip")) as any[];
  check("列出检测到的目录", chips.length === 2, String(chips.length));
  check("候选条目带篇数", /· 3 篇/.test(chips[0]?.textContent || ""), chips[0]?.textContent || "");
  check("候选按篇数从多到少", /01 圣经/.test(chips[0]?.textContent || ""), chips[0]?.textContent || "");
  const pick = chips[0]?.textContent?.split(" · ")[0] || "";
  chips[0].click();
  check("点候选即填进输入框", pathInput.value === pick, pathInput.value);
  (root.querySelector(".ls-onb-add") as any).click();
  await new Promise((r) => setTimeout(r, 0));
  check("点「添加书库」写进设置", applied.length === 1 && applied[0] === pick, applied.join("|"));
  check(
    "添加成功报出篇数",
    (root.querySelector(".ls-onb-note")?.textContent || "").includes("共 5 篇"),
    root.querySelector(".ls-onb-note")?.textContent || ""
  );
  check(
    "添加过的候选从列表里去掉",
    (root.querySelectorAll(".ls-onb-chip") as any[]).length === chips.length - 1,
    String((root.querySelectorAll(".ls-onb-chip") as any[]).length)
  );
  (root.querySelector(".ls-onb-add") as any).click();
  await new Promise((r) => setTimeout(r, 0));
  check("重复添加不再写第二次", applied.length === 1, String(applied.length));

  // ---- 第三步：浏览与检索
  next().click();
  check("第三步有书库/搜索两个子页", root.querySelectorAll(".ls-onb-browse-tab").length === 2);
  const tabs = Array.from(root.querySelectorAll(".ls-onb-browse-tab")) as any[];
  tabs[1].click();
  check("切到搜索子页", tabs[1].classList.contains("is-active"));
  const find = root.querySelector(".ls-onb-pane:not(.is-hidden) .ls-onb-input") as any;
  check("搜索子页有输入框", !!find);
  find.value = "神";
  find.dispatchEvent(new window.Event("input", { bubbles: true }));
  check("检索命中并高亮关键词", root.querySelectorAll(".ls-onb-hit mark").length > 0);
  check(
    "统计显示命中篇数与处数",
    /2 篇 · \d+ 处/.test(root.querySelector(".ls-onb-sum")?.textContent || ""),
    root.querySelector(".ls-onb-sum")?.textContent || ""
  );

  // ---- 第四步：阅读器演示
  next().click();
  const readerBody = root.querySelector(".ls-onb-reader-body") as any;
  const tocBtn = root.querySelector(".ls-onb-reader-top .ls-onb-icbtn") as any;
  tocBtn.click();
  check("目录按钮能收起目录", readerBody.classList.contains("no-toc"));
  tocBtn.click();
  check("再点能展开目录", !readerBody.classList.contains("no-toc"));
  const fonts = Array.from(root.querySelectorAll(".ls-onb-fonts .ls-onb-icbtn")) as any[];
  const page = root.querySelector(".ls-onb-reader-page") as any;
  const before = page.style.fontSize;
  fonts[1].click();
  check("A+ 能放大演示正文", page.style.fontSize !== before, `${before} → ${page.style.fontSize}`);
  const dots = Array.from(root.querySelectorAll(".ls-onb-dot")) as any[];
  check("滑轨上有三个纲目圆点", dots.length === 3, String(dots.length));
  dots[2].click();
  check("点圆点切到对应章节", dots[2].classList.contains("is-active") && !dots[0].classList.contains("is-active"));
  check(
    "最后一步的主按钮是「完成」",
    (next().textContent || "") === "完成",
    next().textContent || ""
  );
  check("最后一步能直接打开书库", !!root.querySelector(".ls-onb-extra .mod-cta"));

  // ---- 关闭即算看过
  (root.querySelector(".ls-onb-skip") as any).click();
  check("关掉引导只记一次「已看过」", done === 1, String(done));
  check("引导浮层已从文档里移除", !document.querySelector(".ls-onb"));

  // ---- 底部「打开书库与阅读器」：关窗后回调宿主
  const modal2: any = new OnboardingModal({} as any, {
    dirs: () => [],
    roots: () => [],
    onDone: () => done++,
    onStart: () => started++,
  });
  modal2.open();
  const r2 = modal2.contentEl as any;
  for (let i = 0; i < 3; i++) {
    (Array.from(r2.querySelectorAll(".ls-onb-foot-right button")) as any[]).pop().click();
  }
  (r2.querySelector(".ls-onb-extra .mod-cta") as any).click();
  check("「打开书库」触发宿主回调", started === 1, String(started));
  check("「打开书库」同时算看过", done === 2, String(done));

  // ---- 空库：没有候选目录时给出别的出口
  const modal3: any = new OnboardingModal({} as any, { dirs: () => [], roots: () => [] });
  modal3.open();
  const r3 = modal3.contentEl as any;
  (Array.from(r3.querySelectorAll(".ls-onb-foot-right button")) as any[]).pop().click();
  check(
    "没有 md 时提示先放书进来",
    (r3.querySelector(".ls-onb-note")?.textContent || "").includes("还没有 .md"),
    r3.querySelector(".ls-onb-note")?.textContent || ""
  );
  const links = (Array.from(r3.querySelectorAll(".ls-onb-extra button")) as any[]).map(
    (b: any) => b.textContent
  );
  check("空库也能看制作说明", links.some((t) => t.includes("制作说明")), links.join("|"));
  modal3.close();

  // ---- 宿主接线：命令/设置页调的是 showOnboarding，首次自动弹靠 onboardingDone
  const fake: any = {
    app: mkApp(PATHS),
    settings: mkSettings({ onboardingDone: false }),
    saveCount: 0,
    openCount: 0,
    saveNow: async () => {
      fake.saveCount++;
    },
    setDataRoots: async (roots: string[], names: string[]) => {
      fake.settings.dataRoots = roots;
      fake.settings.dataRootNames = names;
      fake.library.build(roots);
      // 真实实现在这里会落盘，测试跟着记一笔，验证「改完就存」
      fake.saveCount++;
    },
    openWorkspace: async () => {
      fake.openCount++;
    },
  };
  fake.library = mkLibrary(PATHS);
  (global as any).__modals = [];
  LivingStonePlugin.prototype.showOnboarding.call(fake, true);
  check("宿主能打开引导", document.querySelectorAll(".ls-onb").length === 1);
  const opened = (global as any).__modals[(global as any).__modals.length - 1];
  check("首装文案生效", (opened?.contentEl?.textContent || "").includes("第一次使用"));
  LivingStonePlugin.prototype.showOnboarding.call(fake, true);
  check("已经开着不会再叠一个", document.querySelectorAll(".ls-onb").length === 1);

  // 引导里配书库：真的写到宿主设置上
  const or = opened.contentEl as any;
  (Array.from(or.querySelectorAll(".ls-onb-foot-right button")) as any[]).pop().click();
  const cand = (Array.from(or.querySelectorAll(".ls-onb-chip")) as any[])[0];
  cand.click();
  const chosen = (or.querySelector(".ls-onb-input") as any).value;
  check("候选会跳过已经配好的目录", chosen !== "书库", chosen);
  (or.querySelector(".ls-onb-add") as any).click();
  await new Promise((r) => setTimeout(r, 0));
  check(
    "引导里加的书库落到设置里",
    fake.settings.dataRoots.includes(chosen),
    fake.settings.dataRoots.join("|")
  );
  check("配置后立刻落盘", fake.saveCount >= 1, String(fake.saveCount));

  (or.querySelector(".ls-onb-skip") as any).click();
  check("看过引导后置位", fake.settings.onboardingDone === true);
  check("置位后也落盘", fake.saveCount >= 2, String(fake.saveCount));
}

// ============================================================ 中文序数 / 星期排序
function testChineseOrderSort() {
  const sorted = (list: string[]) => list.slice().sort(naturalCompare).join("|");
  check(
    "第X篇按数值排，不受字数影响",
    sorted(["第十一篇", "第一篇", "第十篇", "第二篇"]) === "第一篇|第二篇|第十篇|第十一篇",
    sorted(["第十一篇", "第一篇", "第十篇", "第二篇"])
  );
  check(
    "周一到周日按星期排",
    sorted(["周四", "周一", "周日", "周三", "周二"]) === "周一|周二|周三|周四|周日",
    sorted(["周四", "周一", "周日", "周三", "周二"])
  );
  check(
    "星期X 与周X 混写也按同一序",
    sorted(["星期二", "周一", "星期五"]) === "周一|星期二|星期五",
    sorted(["星期二", "周一", "星期五"])
  );
  check(
    "中文序数与阿拉伯数字等价",
    sorted(["第10篇", "第一篇", "第2篇"]) === "第一篇|第2篇|第10篇",
    sorted(["第10篇", "第一篇", "第2篇"])
  );
  check(
    "原有阿拉伯数字自然排序不变",
    sorted(["alpha10", "alpha2", "alpha1"]) === "alpha1|alpha2|alpha10",
    sorted(["alpha10", "alpha2", "alpha1"])
  );
  const lib = mkLibrary(["书库/系列/第十篇.md", "书库/系列/第一篇.md", "书库/系列/第二篇.md"]);
  check(
    "书库里按第一篇、第二篇、第十篇列出",
    lib.books.map((b: any) => b.title).join("|") === "第一篇|第二篇|第十篇",
    lib.books.map((b: any) => b.title).join("|")
  );
  const lib2 = mkLibrary(["书库/日程/周四.md", "书库/日程/周一.md", "书库/日程/周二.md"]);
  check(
    "书库里按周一、周二、周四列出",
    lib2.books.map((b: any) => b.title).join("|") === "周一|周二|周四",
    lib2.books.map((b: any) => b.title).join("|")
  );
}

// ============================================================ 移动端悬浮导航栏不能压住状态栏
function testMobileBottomInset() {
  const view: any = new ReaderView(
    { app: mkApp(PATHS) } as any,
    { settings: mkSettings() } as any
  );
  document.body.appendChild(view.contentEl);
  view.contentEl.getBoundingClientRect = () =>
    ({ top: 0, bottom: 900, left: 0, right: 400, width: 400, height: 900 } as DOMRect);
  const navbar = document.createElement("div");
  navbar.className = "mobile-navbar";
  document.body.appendChild(navbar);
  navbar.getBoundingClientRect = () =>
    ({ top: 836, bottom: 900, left: 0, right: 400, width: 400, height: 64 } as DOMRect);

  view.syncMobileBottomInset();
  check(
    "量出悬浮导航栏与视图的重叠高度",
    view.contentEl.style.getPropertyValue("--lsr-bottom-inset") === "66px",
    view.contentEl.style.getPropertyValue("--lsr-bottom-inset")
  );

  // 导航栏隐藏（滑出屏幕）时不再占正文高度
  navbar.getBoundingClientRect = () =>
    ({ top: 1000, bottom: 1064, left: 0, right: 400, width: 400, height: 64 } as DOMRect);
  view.syncMobileBottomInset();
  check(
    "导航栏不在视野内时不留白",
    view.contentEl.style.getPropertyValue("--lsr-bottom-inset") === "0px",
    view.contentEl.style.getPropertyValue("--lsr-bottom-inset")
  );

  const css = fs.readFileSync("styles.css", "utf8");
  check(
    "样式用这个变量给阅读视图底部留白",
    css.includes("padding-bottom: var(--lsr-bottom-inset, 0px)")
  );
  navbar.remove();
  view.contentEl.remove();
}

(async () => {
  await testReader();
  testIndexCache();
  await testMultiRoot();
  await testRootNamesAndOrder();
  await testSettingDefinitions();
  await testRootGroups();
  await testFlatFilterPaging();
  await testDeleteAndReveal();
  await testRename();
  testRevealScrollAndFolder();
  await testRevealConsecutive();
  await testRevealFirstClick();
  await testRevealExplorerAppearsLater();
  await testPathAutocomplete();
  await testMultiBookOpening();
  testChineseOrderSort();
  testIndexGuard();
  await testIgnoreFolders();
  await testIgnoreBooks();
  await testEmptyDirs();
  await testRootLevelBooks();
  await testLibPanel();
  await testReaderLinksAndMedia();
  await testReaderLayout();
  testMobileBottomInset();
  await testTocAnchor();
  await testLayoutSettings();
  testDocBannerAndUpdateSettings();
  await testOnboarding();
  testVersionCompare();
  await testUpdateFlow();
  await testDebugLogOff();
  testToolbarCss();
  await testScopes();
  await testScopeGroups();
  await testSidebarSearch();
  await testSidebarMarks();
  await testMarksIndexCache();
  await testMarksPaging();
  await testMultiKeyword();
  await testSearch();
  testSearchTitleHighlight();
  await testSearchRestart();
  await testSearchIndex();
  await testIncrementalIndexUpdate();
  await testSettingsIndexStatus();
  await testCollapseAll();
  await testReadingFeatures();
  await testCurrentBookMark();
  await testReadingNowShelf();
  await testFolderAsBookInShelf();
  await testSelectionTools();
  await testNoteManager();
  await testQuietRepaint();
  await testShareAndZip();
  testPrepareFidelity();
  testTocUnescape();
  testPlainRenderEligibility();
  await testRenderCache();
  testIcons();
  // ============================================================ 拆分落盘：data.json 设置 / 历史 / 正在阅读 / 索引
async function testSplitPersistence() {
  const rec = (path: string, at: number): any => ({
    path,
    at,
    scroll: 100,
    maxScroll: 200,
    headingDy: 5,
    heading: "第一章",
  });
  const history = [rec("书库/甲.md", 1000), rec("书库/乙.md", 2000)];
  const historyText = encodeHistory(history);
  const historyBag = JSON.parse(historyText);
  check(
    "历史记录文件带版本号且保留进度字段",
    historyBag.version === 1 && historyBag.records.length === 2 && historyBag.records[0].headingDy === 5
  );
  check(
    "历史记录解码还原",
    JSON.stringify(decodeHistory(historyText)) === JSON.stringify(history),
    JSON.stringify(decodeHistory(historyText))
  );
  check(
    "坏历史记录文件按没有处理",
    decodeHistory("{oops") === null && decodeHistory('{"version":1}') === null
  );
  check(
    "正在阅读列表编码解码保留顺序",
    JSON.stringify(decodeReadingNow(encodeReadingNow(["a.md", "b.md"]))) === JSON.stringify(["a.md", "b.md"])
  );
  check("坏正在阅读文件按没有处理", decodeReadingNow("[]") === null);

  const settings: any = {
    ...DEFAULT_SETTINGS,
    dataRoots: ["书库"],
    readingNow: ["书库/甲.md"],
  };
  const disk: any = settingsForDisk(settings);
  check(
    "data.json 设置里不再包含正在阅读（单独落盘）",
    !("readingNow" in disk) && disk.dataRoots[0] === "书库" && settings.readingNow[0] === "书库/甲.md"
  );

  const index = {
    version: 3,
    root: "书库",
    roots: ["书库"],
    books: [
      { path: "书库/甲.md", rel: "甲.md", cat: "", group: "", title: "甲", size: 1, mtime: 2 },
    ],
    ignore: [],
    ignoreBooks: [],
  };
  check(
    "书目索引编码解码完整",
    JSON.stringify(decodeIndex(encodeIndex(index as any))) === JSON.stringify(index)
  );

  const files = new Map<string, string>();
  const writes: string[] = [];
  const adapter = {
    exists: async (p: string) => files.has(p),
    read: async (p: string) => files.get(p)!,
    write: async (p: string, data: string) => {
      writes.push(p);
      files.set(p, data);
    },
  };
  const store = fileDataStore(adapter, ".obsidian/plugins/living-stone");
  const empty = await store.load();
  check(
    "没有独立数据文件时读出为空",
    empty.history === null && empty.readingNow === null && empty.index === null
  );
  await store.writeHistory(history);
  await store.writeReadingNow(["书库/甲.md"]);
  await store.writeIndex(index as any);
  check(
    "分别写进 history / reading-now / library-index 三个文件",
    writes.length === 3 &&
      [...files.keys()].sort().join("|") ===
        [
          ".obsidian/plugins/living-stone/history.json",
          ".obsidian/plugins/living-stone/library-index.json",
          ".obsidian/plugins/living-stone/reading-now.json",
        ]
          .sort()
          .join("|"),
    writes.join(",")
  );
  const loaded = await store.load();
  check(
    "重新读取三个文件都能还原",
    loaded.history?.[1]?.path === "书库/乙.md" &&
      loaded.readingNow?.[0] === "书库/甲.md" &&
      loaded.index?.books?.length === 1
  );
  const before = writes.length;
  await store.writeHistory(history);
  await store.writeIndex(index as any);
  check("内容没变时不重复写盘", writes.length === before, `${writes.length - before} 次`);
  await store.writeHistory([rec("书库/甲.md", 3000)]);
  check(
    "内容变化后只重写对应文件",
    writes.length === before + 1 && writes[writes.length - 1].endsWith("history.json"),
    writes.slice(before).join(",")
  );

  const broken = fileDataStore(
    {
      exists: async () => true,
      read: async () => "not json",
      write: async () => {
        throw new Error("disk full");
      },
    },
    "dir"
  );
  const bad = await broken.load();
  check(
    "损坏的独立文件不阻断启动",
    bad.history === null && bad.readingNow === null && bad.index === null
  );
  let threw = false;
  try {
    await broken.writeHistory(history);
  } catch {
    threw = true;
  }
  check("写盘失败只警告不抛异常", !threw);
}

  await testSplitPersistence();
  console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`);
  process.exit(fails === 0 ? 0 : 1);
})();
