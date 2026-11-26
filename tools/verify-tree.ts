import * as fs from "fs";
import * as path from "path";
import { Library } from "../src/library";
import { TreeNode } from "../src/types";

const ROOT = "E:/NAS/Data/Obsidian/ViaCai/02 资源/03 书库";

function walk(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.name.endsWith(".md")) out.push(p);
  }
  return out;
}

const files = walk(ROOT).map((p) => {
  const st = fs.statSync(p);
  return {
    path: p.replace(/\\/g, "/"),
    extension: "md",
    stat: { size: st.size, mtime: st.mtimeMs },
  };
});

const app = { vault: { getFiles: () => files } } as unknown as ConstructorParameters<typeof Library>[0];
const lib = new Library(app);
lib.build(ROOT);

console.log("书目总数:", lib.books.length);

const tree = lib.buildTree();
console.log("一级分类:", tree.children.length, "| 根计数:", tree.count);

const depthOf = (n: TreeNode, d = 1): number =>
  n.children.reduce((m, c) => Math.max(m, depthOf(c, d + 1)), d);
console.log("树最大层级:", depthOf(tree));

function dump(n: TreeNode, depth = 0, limit = 6) {
  if (depth > limit) return;
  const pad = "  ".repeat(depth);
  console.log(`${pad}${n.name || "(root)"}  [${n.count}]`);
  for (const c of n.children) dump(c, depth + 1, limit);
  if (n.books.length) {
    for (const b of n.books.slice(0, depth === 0 ? 0 : 2)) {
      console.log(`${pad}  · ${b.title}`);
    }
  }
}

// 只展开 07 书报 与 01 圣经，检查子分类是否正确
for (const name of ["07 书报", "01 圣经", "12 其他"]) {
  const node = tree.children.find((c) => c.name === name);
  if (!node) {
    console.log("缺失分类:", name);
    continue;
  }
  console.log("\n===", name, "===");
  dump(node, 0, 3);
}

console.log("\n=== 搜索范围抽查 ===");
for (const scope of ["", "07 书报", "07 书报/1000福音类", "01 圣经/和合本圣经/和合本圣经新约"]) {
  console.log(`${scope || "(全库)"} -> ${lib.booksInScope(scope).length} 篇`);
}

console.log("\n范围节点数:", lib.scopeNodes().length);
const deep = lib.scopeNodes().filter((n) => n.rel.split("/").length >= 3);
console.log("三层范围样例:");
for (const n of deep.slice(0, 6)) console.log("  ", n.rel, `(${n.count})`);
