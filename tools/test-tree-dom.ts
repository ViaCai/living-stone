// 在 jsdom 里回放「点击分类」这一操作，验证子节点真的会出现
import { Library } from "../src/library";
import { LibrarySidebarView } from "../src/views/library";

declare const document: any;
declare const window: any;
declare const HTMLElement: any;

const PATHS = [
  "书库/07 书报/1000福音类/1001 到底有没有神.md",
  "书库/07 书报/1000福音类/1002 第二篇.md",
  "书库/07 书报/2000造就类/2001 转移时代的人.md",
  "书库/01 圣经/和合本圣经/和合本圣经新约/45罗马书.md",
  "书库/01 圣经/和合本圣经/和合本圣经旧约/01创世记.md",
  "书库/01 圣经/恢复本圣经/03利未记.md",
  "书库/13 文学/单篇随笔.md",
];

function makeApp() {
  const files = PATHS.map((path) => {
    const parts = path.split("/");
    return {
      path,
      extension: "md",
      stat: { size: 100, mtime: 1 },
      basename: parts[parts.length - 1].replace(/\.md$/, ""),
    };
  });
  return { vault: { getFiles: () => files, on: () => ({}) } };
}

const app = makeApp();
const library = new Library(app as any);
library.build("书库");

const settings: any = { dataRoot: "书库", dataRoots: ["书库"], dataRootNames: [], expanded: [] };
const plugin: any = {
  settings,
  library,
  saveSettings: async () => {},
  rebuildIndex: async () => {},
  activateReader: () => {},
};

const leaf: any = { app };
const view: any = new LibrarySidebarView(leaf, plugin);
(document.body as any).appendChild(view.contentEl);

let fails = 0;
function check(name: string, cond: boolean, extra = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!cond) fails++;
}

// ---- 1. 首次渲染：一级分类应自动展开，能看到二级节点
view.render();
const root = view.contentEl;
const treeEl: any = root.querySelector(".lsb-tree");
// 现在树的第一层是书库名，分类在它下面
const libRow = Array.from(treeEl.children).find((e: any) => e.classList.contains("lsb-lib")) as any;
check("侧栏先显示书库名", !!libRow && (libRow.textContent || "").includes("书库"), libRow?.textContent);
const libKids = () => libRow.nextElementSibling as any;
const dirs = () =>
  Array.from(libKids().children).filter((e: any) => e.classList.contains("lsb-dir")) as any[];
const topDir = dirs();
check("一级分类数量", topDir.length === 3, `实际 ${topDir.length}`);

const topKids = (row: any) => row.nextElementSibling;
const firstTop = topDir[0];
check(
  "一级分类自动展开后有内容",
  topKids(firstTop).children.length > 0,
  `${topKids(firstTop).children.length} 个节点`
);
check("展开态无 lsb-hidden", !topKids(firstTop).classList.contains("lsb-hidden"));

// ---- 2. 点击「07 书报」折叠，子节点应隐藏
firstTop.click();
check("点击后折叠加 lsb-hidden", topKids(firstTop).classList.contains("lsb-hidden"));
check("点击后 caret 收起", !firstTop.querySelector(".lsb-caret").classList.contains("is-open"));

// ---- 3. 再点一次展开，子节点可见
firstTop.click();
check("再点后取消 lsb-hidden", !topKids(firstTop).classList.contains("lsb-hidden"));
check("再点后 caret 展开", firstTop.querySelector(".lsb-caret").classList.contains("is-open"));

// ---- 4. 二级分类（此前从未展开过）点击后必须真的出现子节点 —— 就是这次的 bug
const shubao = topDir.find((r: any) => (r.textContent || "").includes("书报"));
check("找到「07 书报」一级分类", !!shubao);
const secondDir = topKids(shubao).querySelector(".lsb-dir") as any;
check("找到二级分类", !!secondDir, secondDir ? secondDir.textContent : "");
const secondKids = topKids(secondDir);
check("二级分类初始为空（懒加载）", secondKids.children.length === 0);
check("二级分类初始隐藏", secondKids.classList.contains("lsb-hidden"));
secondDir.click();
check(
  "★★ 点击二级分类后出现子节点",
  secondKids.children.length > 0,
  `${secondKids.children.length} 个节点`
);
check("★★ 点击二级分类后不再隐藏", !secondKids.classList.contains("lsb-hidden"));
check(
  "子节点里有书目行",
  secondKids.querySelectorAll(".lsb-book").length > 0,
  `${secondKids.querySelectorAll(".lsb-book").length} 篇`
);

// ---- 5. 折叠再展开，不应重复追加
const before = secondKids.children.length;
secondDir.click();
secondDir.click();
check("重复展开不重复渲染", secondKids.children.length === before, `${secondKids.children.length} vs ${before}`);

// ---- 6. 点书目行不会误触发父级折叠
const bookRow = secondKids.querySelector(".lsb-book") as any;
const hiddenBefore = secondKids.classList.contains("lsb-hidden");
bookRow.click();
check("点书目不影响父级展开态", secondKids.classList.contains("lsb-hidden") === hiddenBefore);

// ---- 7. 展开状态被持久化（persistExpanded 有 500ms 防抖，等一下再查）
setTimeout(() => {
  check(
    "展开状态已记录",
    Array.isArray(settings.expanded) && settings.expanded.length > 0,
    JSON.stringify(settings.expanded)
  );
  console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`);
  process.exit(fails === 0 ? 0 : 1);
}, 900);
