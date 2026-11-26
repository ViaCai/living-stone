import * as fs from "fs";
import * as path from "path";
import { prepare, NAV_RE, VERSE_RE } from "../src/markdown";

const ROOT = "E:/NAS/Data/Obsidian/ViaCai/02 资源/03 书库";

function walk(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.name.endsWith(".md")) out.push(p);
  }
  return out;
}

const files = walk(ROOT);
let removedNav = 0;
let removedEmbed = 0;
let emptyToc: string[] = [];
let bodyLoss: string[] = [];
let totalToc = 0;
let verseFiles = 0;

for (const f of files) {
  const raw = fs.readFileSync(f, "utf8");
  // 模拟「嵌入目标不存在」——本库没有图片文件，全部剔除
  const p = prepare(raw, { exists: () => false });

  const rawLines = raw.split("\n");
  // 1) 导航行：原文里是纯导航才算合法删除
  for (const line of rawLines) {
    const t = line.trim();
    if (t && NAV_RE.test(t)) removedNav++;
  }
  // 2) 误删检查：任何「上一篇…」开头但很长的正文段落，必须还在
  for (const line of rawLines) {
    const t = line.trim();
    if (t.length > 60 && /^(上一篇|下一篇)/.test(t) && !NAV_RE.test(t)) {
      const probe = t.slice(0, 20);
      if (!p.text.includes(probe)) bodyLoss.push(path.basename(f) + " :: " + probe);
    }
  }
  // 3) 嵌入剔除数量
  const embeds = (raw.match(/!\[\[[^\]]+\]\]/g) ?? []).length;
  removedEmbed += embeds;

  totalToc += p.toc.length;
  if (p.toc.length === 0) emptyToc.push(path.relative(ROOT, f));
  if (p.verseStyle) verseFiles++;
}

console.log("=== 全库统计 ===");
console.log("文件数:", files.length);
console.log("剔除导航行:", removedNav);
console.log("剔除失效嵌入:", removedEmbed);
console.log("TOC 条目总数:", totalToc, "| 平均:", (totalToc / files.length).toFixed(1));
console.log("无 TOC 的文件:", emptyToc.length);
console.log("经文型文档:", verseFiles);
console.log("误删正文段落:", bodyLoss.length);
if (bodyLoss.length) console.log(bodyLoss.slice(0, 10).join("\n"));
console.log("\n无 TOC 样例:", emptyToc.slice(0, 8).join("\n  "));

function show(rel: string) {
  const f = path.join(ROOT, rel);
  const raw = fs.readFileSync(f, "utf8");
  const p = prepare(raw, { exists: () => false });
  console.log(`\n=== ${rel} ===`);
  console.log("字数:", p.chars, "| TOC:", p.toc.length);
  for (const t of p.toc.slice(0, 18)) {
    console.log("  ".repeat(Math.min(3, t.level)) + (t.kind === "volume" ? "◆ " : "· ") + t.text);
  }
  console.log("  正文首段:", p.text.split("\n").filter((l) => l.trim()).slice(3, 5).join(" / ").slice(0, 120));
  console.log("  含导航残留:", /上一篇 回目录/.test(p.text));
  console.log("  含书名残留:", /书名：/.test(p.text));
}

show("04 倪集/倪柝声文集 第1辑 第12册 属灵人上册.md");
show("07 书报/2000造就类/2001 转移时代的人 - 李常受.md");
show("01 圣经/和合本圣经/和合本圣经新约/40马太福音.md");
show("00 进度/一年一遍/每日灵粮/每日灵粮-0101.md");
