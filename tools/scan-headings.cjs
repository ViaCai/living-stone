/* 一次性分析脚本：统计书库里「有第X章等章节行、但缺少 # 标题」的文档分布 */
const fs = require("fs");
const path = require("path");

const ROOT = process.env.LS_ROOT || "E:/NAS/Data/Obsidian/ViaCai/02 资源/03 书库";

const CH_RE = /^第\s*[一二三四五六七八九十百千零〇\d]+\s*(章|篇|讲|课|节|部分|部)\s*[　 :：、.．]?\s*\S{1,40}$/;
const HEAD_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".md")) out.push(p);
  }
}

const files = [];
walk(ROOT, files);

const rows = [];
for (const f of files) {
  const raw = fs.readFileSync(f, "utf8").replace(/\r\n?/g, "\n");
  const lines = raw.split("\n");
  let heads = 0;
  const chs = [];
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;
    if (HEAD_RE.test(t)) heads++;
    else if (t.length <= 40 && CH_RE.test(t)) chs.push(t);
  }
  if (chs.length >= 2) rows.push({ f: path.relative(ROOT, f), heads, n: chs.length, first: chs[0] });
}

rows.sort((a, b) => b.n - a.n);
const noHead = rows.filter((r) => r.heads <= 1);
console.log("含>=2 个章节行 的文档：", rows.length);
console.log("其中 # 标题 <=1 个（目录识别不到）：", noHead.length);
console.log("\n—— # 标题 <=1 且章节行 >=3 的文档（前 40）——");
for (const r of noHead.filter((r) => r.n >= 3).slice(0, 40)) {
  console.log(`${r.n}\t${r.heads}\t${r.f}\t| ${r.first}`);
}
console.log("\n—— 章节行最多前 15（不论标题数）——");
for (const r of rows.slice(0, 15)) console.log(`${r.n}\t${r.heads}\t${r.f}\t| ${r.first}`);
