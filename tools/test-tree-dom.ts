// 在 jsdom 里回放「点击分类展开」：虚拟列表必须逻辑上全展开、DOM 行数受控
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

function makeApp(paths: string[] = PATHS) {
  const files = paths.map((path) => {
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

function makeView(paths: string[] = PATHS, over: any = {}) {
  const app = makeApp(paths);
  const library = new Library(app as any);
  library.build("书库");
  const settings: any = {
    dataRoots: ["书库"], dataRootNames: [], expanded: [],
    treeInitialized: false, rootGroupsInitialized: false,
    ...over,
  };
  const plugin: any = {
    settings, library, saveSettings: async () => {},
    rebuildIndex: async () => {}, activateReader: () => {},
  };
  const view: any = new LibrarySidebarView({ app } as any, plugin);
  document.body.appendChild(view.contentEl);
  view.render();
  return { view, settings, plugin };
}

let fails = 0;
function check(name: string, cond: boolean, extra = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!cond) fails++;
}

const { view, settings } = makeView();
const root = view.contentEl;
const treeEl: any = root.querySelector(".lsb-tree");
const spacer = () => treeEl.querySelector(".lsb-virtual-spacer") as any;
const allRows = () => Array.from(spacer().querySelector(".lsb-window").children) as any[];
const rowByRel = (rel: string) => allRows().find((r) => r.getAttribute("data-rel") === rel);
const rowByDepth = (depth: number) =>
  allRows().filter((r) => r.getAttribute("data-row") === "dir" && r.getAttribute("data-depth") === String(depth));
const childrenAfter = (row: any) => {
  const rows = allRows();
  const i = rows.indexOf(row);
  const depth = Number(row.getAttribute("data-depth"));
  const out: any[] = [];
  for (let j = i + 1; j < rows.length; j++) {
    if (Number(rows[j].getAttribute("data-depth")) <= depth) break;
    out.push(rows[j]);
  }
  return out;
};

// ---- 1. 首次渲染：书库名 + 一级分类，逻辑上都已展开
check("侧栏先显示书库名", !!treeEl.querySelector('.lsb-lib[data-row="lib"]'));
const topDir = rowByDepth(1);
check("一级分类数量", topDir.length === 3, `实际 ${topDir.length}`);
const firstTop = topDir[0];
const firstRel = firstTop.getAttribute("data-rel");
check("一级分类自动展开后有子行", childrenAfter(firstTop).length > 0, `${childrenAfter(firstTop).length} 行`);
check("一级分类带 is-open", firstTop.classList.contains("is-open"));

// ---- 2. 点击折叠：子行从窗口里消失（行会重建，按 rel 重新认领）
firstTop.click();
check("点击后收起 is-open", !rowByRel(firstRel).classList.contains("is-open"));
check("点击后子行消失", childrenAfter(rowByRel(firstRel)).length === 0);

// ---- 3. 再点展开：子行回来
rowByRel(firstRel).click();
check("再点后展开 is-open", rowByRel(firstRel).classList.contains("is-open"));
check("再点后子行可见", childrenAfter(rowByRel(firstRel)).length > 0);

// ---- 4. 二级分类（此前从未展开）点击后必须出现书行
const shubao = rowByRel("07 书报/1000福音类");
check("找到二级分类", !!shubao, shubao?.textContent);
check("二级分类初始没有书行", childrenAfter(shubao).filter((r) => r.classList.contains("lsb-book")).length === 0);
shubao.click();
const kids = childrenAfter(rowByRel("07 书报/1000福音类"));
check("★ 点击二级分类后出现书行", kids.some((r) => r.classList.contains("lsb-book")), `${kids.length} 行`);
check("★ 二级分类带 is-open", rowByRel("07 书报/1000福音类").classList.contains("is-open"));

// ---- 5. 折叠再展开不重复
const before = childrenAfter(rowByRel("07 书报/1000福音类")).length;
rowByRel("07 书报/1000福音类").click();
rowByRel("07 书报/1000福音类").click();
check("重复展开行数不变", childrenAfter(rowByRel("07 书报/1000福音类")).length === before);

// ---- 6. 点书行不会误折叠父级
const bookRow = allRows().find((r) => r.classList.contains("lsb-book"));
bookRow.click();
check("点书目不影响父级展开态", rowByRel("07 书报/1000福音类").classList.contains("is-open"));

// ---- 7. 大目录：全部书都在行数组里，DOM 只留视口附近
{
  const many = Array.from({ length: 500 }, (_, i) => `书库/大分类/${String(i).padStart(4, "0")} 篇.md`);
  const { view: v2 } = makeView(many);
  const tree2: any = v2.contentEl.querySelector(".lsb-tree");
  const sp2 = tree2.querySelector(".lsb-virtual-spacer");
  const total = Number(sp2.getAttribute("data-total-rows"));
  const domCount = sp2.querySelector(".lsb-window").children.length;
  check("大目录全部书都进入行数组", total >= 500, `${total} 行`);
  check("大目录 DOM 行数受控", domCount > 0 && domCount <= 80, `${domCount} 行`);
  check("大目录没有「还有 N 篇」按钮", !v2.contentEl.querySelector(".lsb-more"));
}

// ---- 8. 恢复深层展开态：全部书在行数组里，DOM 仍受控
{
  const deep = Array.from({ length: 200 }, (_, i) => `书库/大分类/子目录/${String(i).padStart(4, "0")} 篇.md`);
  const { view: v3 } = makeView(deep, {
    expanded: ["@root:0", "大分类", "大分类/子目录"],
    treeInitialized: true, rootGroupsInitialized: true,
  });
  const tree3: any = v3.contentEl.querySelector(".lsb-tree");
  const sp3 = tree3.querySelector(".lsb-virtual-spacer");
  const total = Number(sp3.getAttribute("data-total-rows"));
  const domCount = sp3.querySelector(".lsb-window").children.length;
  check("深层展开态全部书都在", total >= 200, `${total} 行`);
  check("深层展开时 DOM 仍受控", domCount > 0 && domCount <= 80, `${domCount} 行`);
}

// ---- 9. 展开状态被持久化（persistExpanded 有 500ms 防抖，等一下再查）
setTimeout(() => {
  check(
    "展开状态已记录",
    Array.isArray(settings.expanded) && settings.expanded.length > 0,
    JSON.stringify(settings.expanded)
  );
  console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`);
  process.exit(fails === 0 ? 0 : 1);
}, 900);
