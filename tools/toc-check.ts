import * as fs from "fs";
import { prepare } from "../src/markdown";

const file = process.argv[2];
const raw = fs.readFileSync(file, "utf8");
const p = prepare(raw, { exists: () => false });
console.log(`正文 ${p.chars} 字 / 目录 ${p.toc.length} 节`);
for (const t of p.toc.slice(0, Number(process.argv[3] ?? 40))) {
  console.log(`${"  ".repeat(t.level)}[${t.kind}] L${t.level} ${t.text.slice(0, 46)}`);
}
