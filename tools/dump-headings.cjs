/* 打印指定文件的章节候选行上下文，用于设计识别规则 */
const fs = require("fs");
const ROOT = process.env.LS_ROOT || "E:/NAS/Data/Obsidian/ViaCai/02 资源/03 书库";
const CH_RE = /^第\s*[一二三四五六七八九十百千零〇\d]+\s*(章|篇|讲|课|节|部分|部)\s*[　 :：、.．]?\s*\S{1,40}$/;
const HEAD_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;

const rel = process.argv[2];
const raw = fs.readFileSync(require("path").join(ROOT, rel), "utf8").replace(/\r\n?/g, "\n");
const lines = raw.split("\n").map((l) => l.trim());
const nxt = (i) => {
  for (let j = i + 1; j < lines.length; j++) if (lines[j]) return { j, t: lines[j] };
  return { j: -1, t: "" };
};
let cand = 0;
for (let i = 0; i < lines.length; i++) {
  const t = lines[i];
  if (!t) continue;
  if (HEAD_RE.test(t)) {
    console.log(`${i + 1}\tH\t${t.slice(0, 50)}`);
    continue;
  }
  if (t.length <= 40 && CH_RE.test(t)) {
    const n = nxt(i);
    const isCand = n.t.length <= 40 && CH_RE.test(n.t);
    console.log(`${i + 1}\t${isCand ? "L" : "C"}\t${t.slice(0, 42)}\t→ ${n.t.slice(0, 26)}(${n.t.length})`);
    cand++;
  }
}
console.log("候选数", cand);
