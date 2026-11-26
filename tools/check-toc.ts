/* 全库跑一遍 prepare()，检查章节伪标题的识别质量 */
import * as fs from "fs";
import * as path from "path";
import { prepare } from "../src/markdown";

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
let withChapter = 0;
let totalChapter = 0;
const rows: { rel: string; added: number; before: number; after: number }[] = [];
const fat: { rel: string; n: number }[] = [];
const odd: { rel: string; text: string }[] = [];

for (const f of files) {
  const raw = fs.readFileSync(f, "utf8");
  const p = prepare(raw, { exists: () => false });
  const ch = p.toc.filter((t) => t.kind === "chapter");
  if (!ch.length) continue;
  withChapter++;
  totalChapter += ch.length;
  rows.push({
    rel: path.relative(ROOT, f),
    added: ch.length,
    before: p.toc.length - ch.length,
    after: p.toc.length,
  });
  if (ch.length > 120) fat.push({ rel: path.relative(ROOT, f), n: ch.length });
  for (const t of ch) {
    // 可疑：太长的、带句末标点的、以虚词开头的
    if (t.text.length > 30 || /[。；]$/.test(t.text) || /^第[^章篇讲课节部]*[章篇讲课节部]\s*[是的中里有着把被]/.test(t.text)) {
      odd.push({ rel: path.relative(ROOT, f), text: t.text });
    }
  }
}

console.log(`全库 ${files.length} 篇；识别出章节的 ${withChapter} 篇，共 ${totalChapter} 条章节`);
console.log(`\n—— 新增条目最多的 12 篇 ——`);
for (const r of rows.sort((a, b) => b.added - a.added).slice(0, 12)) {
  console.log(`${String(r.added).padStart(4)} 条（原目录 ${r.before}）  ${r.rel}`);
}
console.log(`\n—— 章节条目 >120 的（可能误判）——`);
for (const f of fat.slice(0, 12)) console.log(`${f.n}\t${f.rel}`);
console.log(`\n—— 可疑条目（>30 字 / 句末标点 / 虚词开头）共 ${odd.length} 条，前 25 ——`);
for (const o of odd.slice(0, 25)) console.log(`${o.rel}\t| ${o.text}`);
