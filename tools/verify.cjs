"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// tools/verify.ts
var fs = __toESM(require("fs"));
var path = __toESM(require("path"));

// src/markdown.ts
var NAV_VOCAB = ["\u4E0A\u4E00\u7BC7", "\u4E0B\u4E00\u7BC7", "\u56DE\u76EE\u5F55", "\u56DE\u9875\u9996", "\u8FD4\u56DE\u76EE\u5F55", "\u8FD4\u56DE\u9875\u9996", "\u56DE\u4E66\u76EE", "\u4E0A\u4E00\u7BC7", "\u4E0B\u4E00\u7BC7"];
var NAV_RE = new RegExp(
  "^\\s*(?:(?:" + NAV_VOCAB.join("|") + ")\\|?[\\s\u3000]*)+$"
);
var WIKI_EMBED_RE = /^\s*!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]\s*$/;
var MD_EMBED_RE = /^\s*!\[[^\]]*\]\(([^)]+)\)\s*$/;
var HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
var VOLUME_RE = /^(?:第?[一二三四五六七八九十百千零〇\d]+[卷部篇]|卷[一二三四五六七八九十百千零〇\d]+)[\s　]+\S/;
var VERSE_RE = /^([A-Za-z]{2,4})\s+(\d+):(\d+)\s/;
function stripTrailingBookName(line) {
  if (line.length > 60) return line;
  return line.replace(/书名[:：][^。]*$/, "").replace(/[\s\u3000]+$/, "");
}
function prepare(raw, opts = {}) {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  const flatMap = [];
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (trimmed === "") {
      out.push("");
      flatMap.push(i);
      continue;
    }
    if (NAV_RE.test(trimmed)) continue;
    const wiki = WIKI_EMBED_RE.exec(trimmed);
    if (wiki) {
      const target = wiki[1].trim();
      if (opts.exists && !opts.exists(target)) continue;
      out.push(rawLine);
      flatMap.push(i);
      continue;
    }
    const mdimg = MD_EMBED_RE.exec(trimmed);
    if (mdimg) {
      const target = mdimg[1].trim();
      if (opts.exists && !opts.exists(target)) continue;
      out.push(rawLine);
      flatMap.push(i);
      continue;
    }
    out.push(stripTrailingBookName(rawLine));
    flatMap.push(i);
  }
  const cleaned = [];
  let blank = 0;
  for (const line of out) {
    if (line.trim() === "") {
      blank++;
      if (blank > 1) continue;
      cleaned.push("");
    } else {
      blank = 0;
      cleaned.push(line);
    }
  }
  const toc = [];
  let headingCount = 0;
  let verseLines = 0;
  let chapterMarks = [];
  for (let i = 0; i < cleaned.length; i++) {
    const line = cleaned[i];
    const trimmed = line.trim();
    if (!trimmed) continue;
    const h = HEADING_RE.exec(trimmed);
    if (h) {
      const level = h[1].length;
      const text2 = h[2].trim();
      if (text2) {
        toc.push({
          level,
          text: text2,
          line: i,
          id: `ls-h-${headingCount++}`,
          kind: "heading"
        });
      }
      continue;
    }
    if (VERSE_RE.test(trimmed)) verseLines++;
    if (trimmed.length <= 30 && VOLUME_RE.test(trimmed)) {
      toc.push({ level: 0, text: trimmed, line: i, id: `ls-v-${toc.length}`, kind: "volume" });
      continue;
    }
    const v = VERSE_RE.exec(trimmed);
    if (v && v[3] === "1") {
      chapterMarks.push({ text: `\u7B2C ${v[2]} \u7AE0`, line: i, num: parseInt(v[2], 10) });
    }
  }
  if (toc.length === 0 && chapterMarks.length >= 2) {
    for (const c of chapterMarks) {
      toc.push({ level: 0, text: c.text, line: c.line, id: `ls-c-${c.num}`, kind: "volume" });
    }
  }
  const text = cleaned.join("\n");
  const chars = text.replace(/\s/g, "").length;
  return { text, toc, chars, verseStyle: verseLines > 20 };
}

// tools/verify.ts
var ROOT = "E:/NAS/Data/Obsidian/ViaCai/02 \u8D44\u6E90/03 \u4E66\u5E93";
function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.name.endsWith(".md")) out.push(p);
  }
  return out;
}
var files = walk(ROOT);
var removedNav = 0;
var removedEmbed = 0;
var emptyToc = [];
var bodyLoss = [];
var totalToc = 0;
var verseFiles = 0;
for (const f of files) {
  const raw = fs.readFileSync(f, "utf8");
  const p = prepare(raw, { exists: () => false });
  const rawLines = raw.split("\n");
  for (const line of rawLines) {
    const t = line.trim();
    if (t && NAV_RE.test(t)) removedNav++;
  }
  for (const line of rawLines) {
    const t = line.trim();
    if (t.length > 60 && /^(上一篇|下一篇)/.test(t) && !NAV_RE.test(t)) {
      const probe = t.slice(0, 20);
      if (!p.text.includes(probe)) bodyLoss.push(path.basename(f) + " :: " + probe);
    }
  }
  const embeds = (raw.match(/!\[\[[^\]]+\]\]/g) ?? []).length;
  removedEmbed += embeds;
  totalToc += p.toc.length;
  if (p.toc.length === 0) emptyToc.push(path.relative(ROOT, f));
  if (p.verseStyle) verseFiles++;
}
console.log("=== \u5168\u5E93\u7EDF\u8BA1 ===");
console.log("\u6587\u4EF6\u6570:", files.length);
console.log("\u5254\u9664\u5BFC\u822A\u884C:", removedNav);
console.log("\u5254\u9664\u5931\u6548\u5D4C\u5165:", removedEmbed);
console.log("TOC \u6761\u76EE\u603B\u6570:", totalToc, "| \u5E73\u5747:", (totalToc / files.length).toFixed(1));
console.log("\u65E0 TOC \u7684\u6587\u4EF6:", emptyToc.length);
console.log("\u7ECF\u6587\u578B\u6587\u6863:", verseFiles);
console.log("\u8BEF\u5220\u6B63\u6587\u6BB5\u843D:", bodyLoss.length);
if (bodyLoss.length) console.log(bodyLoss.slice(0, 10).join("\n"));
console.log("\n\u65E0 TOC \u6837\u4F8B:", emptyToc.slice(0, 8).join("\n  "));
function show(rel) {
  const f = path.join(ROOT, rel);
  const raw = fs.readFileSync(f, "utf8");
  const p = prepare(raw, { exists: () => false });
  console.log(`
=== ${rel} ===`);
  console.log("\u5B57\u6570:", p.chars, "| TOC:", p.toc.length);
  for (const t of p.toc.slice(0, 18)) {
    console.log("  ".repeat(Math.min(3, t.level)) + (t.kind === "volume" ? "\u25C6 " : "\xB7 ") + t.text);
  }
  console.log("  \u6B63\u6587\u9996\u6BB5:", p.text.split("\n").filter((l) => l.trim()).slice(3, 5).join(" / ").slice(0, 120));
  console.log("  \u542B\u5BFC\u822A\u6B8B\u7559:", /上一篇 回目录/.test(p.text));
  console.log("  \u542B\u4E66\u540D\u6B8B\u7559:", /书名：/.test(p.text));
}
show("04 \u502A\u96C6/\u502A\u67DD\u58F0\u6587\u96C6 \u7B2C1\u8F91 \u7B2C12\u518C \u5C5E\u7075\u4EBA\u4E0A\u518C.md");
show("07 \u4E66\u62A5/2000\u9020\u5C31\u7C7B/2001 \u8F6C\u79FB\u65F6\u4EE3\u7684\u4EBA - \u674E\u5E38\u53D7.md");
show("01 \u5723\u7ECF/\u548C\u5408\u672C\u5723\u7ECF/\u548C\u5408\u672C\u5723\u7ECF\u65B0\u7EA6/40\u9A6C\u592A\u798F\u97F3.md");
show("00 \u8FDB\u5EA6/\u4E00\u5E74\u4E00\u904D/\u6BCF\u65E5\u7075\u7CAE/\u6BCF\u65E5\u7075\u7CAE-0101.md");
