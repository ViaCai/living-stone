import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import vm from "vm";
import JSZip from "jszip/dist/jszip.js";

const workerCode = (await esbuild.build({
  entryPoints: ["src/custom/all-search-worker.js"],
  bundle: true, write: false, format: "iife", target: "es2018", platform: "browser", minify: true
})).outputFiles[0].text;
const res = await esbuild.build({
  entryPoints: ["src/custom/all-search.js"],
  bundle: true, write: false, format: "cjs", target: "es2018", platform: "browser",
  external: ["obsidian"], define: { __ALL_SEARCH_WORKER_CODE__: JSON.stringify(workerCode) }
});
let code = res.outputFiles[0].text
  .replace("var BOOK_PIPELINE_MS = 18e3;", "var BOOK_PIPELINE_MS = 350;")
  .replace("var READ_TIMEOUT_MS = 1e4;", "var READ_TIMEOUT_MS = 200;")
  .replace("var CACHE_TIMEOUT_MS = 4e3;", "var CACHE_TIMEOUT_MS = 60;")
  .replace("var SLOW_BOOK_MS = 2500;", "var SLOW_BOOK_MS = 80;")
  .replace("var PROBE_INTERVAL_MS = 400;", "var PROBE_INTERVAL_MS = 50;")
  .replace("var STALL_MS = 15e3;", "var STALL_MS = 600;");
if (code.includes("var SLOW_BOOK_MS = 2500;")) throw new Error("constant replace failed");

const dom = new JSDOM("<!doctype html><body></body>");
const { window } = dom;
Object.assign(globalThis, {
  window, document: window.document, performance: { now: () => Date.now() },
  indexedDB: undefined, setTimeout, clearTimeout, setInterval, clearInterval,
  requestAnimationFrame: (f) => setTimeout(() => f(Date.now()), 0)
});
window.setTimeout = setTimeout; window.clearTimeout = clearTimeout;
window.HTMLElement.prototype.empty = function () { while (this.firstChild) this.removeChild(this.firstChild); };
window.HTMLElement.prototype.createDiv = function (cls, opts) { const e = this.ownerDocument.createElement("div"); if (cls) e.className = cls; if (opts?.text) e.textContent = opts.text; this.appendChild(e); return e; };
window.HTMLElement.prototype.createSpan = function (opts) { const e = this.ownerDocument.createElement("span"); if (opts?.cls) e.className = opts.cls; if (opts?.text) e.textContent = opts.text; this.appendChild(e); return e; };
window.HTMLElement.prototype.createEl = function (tag, opts) { const e = this.ownerDocument.createElement(tag); if (opts?.cls) e.className = opts.cls; if (opts?.text) e.textContent = opts.text; this.appendChild(e); return e; };
window.HTMLElement.prototype.setText = function (s) { this.textContent = s == null ? "" : String(s); };
window.HTMLElement.prototype.toggleClass = function (c, on) { this.classList.toggle(c, !!on); };

class FakeWorker {
  constructor() {
    this.onmessage = null; this.onerror = null; this.terminated = false;
    this.sb = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval,
      setImmediate: (fn) => setTimeout(fn, 0),
      TextDecoder, postMessage: (m) => { if (!this.terminated && this.onmessage) this.onmessage({ data: m }); } });
    vm.runInContext(workerCode, this.sb);
  }
  postMessage(msg) {
    const U8 = vm.runInContext("Uint8Array", this.sb);
    const buf = msg.buf ? new U8(new Uint8Array(msg.buf)).buffer : msg.buf;
    vm.runInContext("onmessage", this.sb)({ data: { ...msg, buf } });
  }
  terminate() { this.terminated = true; }
}
globalThis.Worker = FakeWorker;
globalThis.Blob = window.Blob;
globalThis.URL = Object.assign({}, window.URL, { createObjectURL: () => "blob:fake", revokeObjectURL: () => {} });
const mod = { exports: {} };
new Function("module", "exports", "require", code)(mod, mod.exports,
  (id) => id === "obsidian" ? { Modal: class {}, setIcon: () => {} } : (() => { throw new Error(id); })());
const { LsAllSearchIndex, lsPaintAllHits } = mod.exports;

async function makeEpub(text) {
  const zip = new JSZip();
  zip.file("META-INF/container.xml", `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`);
  zip.file("OEBPS/content.opf", `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="c1" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`);
  zip.file("OEBPS/c.xhtml", `<html xmlns="http://www.w3.org/1999/xhtml"><body><p>${text}</p></body></html>`);
  const b = await zip.generateAsync({ type: "uint8array" });
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}
const books = [];
for (const [path, text] of [
  ["A/1 书.epub", "恩典一"],
  ["A/2 书.epub", "恩典二，擇偶之書"],
  ["A/3 书.epub", "恩典三"]
]) {
  const buf = await makeEpub(text);
  books.push({ path, basename: path.split("/").pop(), extension: "epub", stat: { mtime: 1, size: buf.byteLength }, _buf: buf });
}
const app = { vault: { getName: () => "smoke", readBinary: (f) => f.path.endsWith("3 书.epub") ? new Promise(() => {}) : Promise.resolve(f._buf) } };
const index = new LsAllSearchIndex({ app, settings: { language: "zh" }, bookFiles: () => books }, {});
const probes = [];
let skipped = [];
const t0 = Date.now();
const hits = await index.search("恩典", {
  onProbe: (list) => probes.push(list),
  onHits: (h, d, t, n, list) => { skipped = list || []; }
});
const ms = Date.now() - t0;
console.log("search", ms + "ms", "hits", hits.length, "probes", probes.length,
  "lastProbe", probes[probes.length - 1], "skipped", skipped);
if (ms > 3000) throw new Error("hang not timed out");
if (hits.length < 2) throw new Error("other books lost");
if (!probes.some(p => p.some(x => x.basename === "3 书.epub" && x.stage))) throw new Error("probe did not report stuck book/stage");
if (!skipped.some(s => s.path === "A/3 书.epub" && s.stage && s.reason)) throw new Error("skipped missing stage/reason");

// 繁简等价：繁体关键词搜简体正文、简体关键词搜繁体正文，且高亮区间对齐原文
const tradHits = await index.search("擇偶", {});
const simpHits = await index.search("择偶", {});
console.log("tradHits", tradHits.length, "simpHits", simpHits.length, tradHits[0]?.snippet);
if (tradHits.length !== 1 || simpHits.length !== 1) throw new Error("trad/simp equivalence failed");
if (!tradHits[0].snippet.includes("擇偶")) throw new Error("snippet lost original traditional text");
const h0 = tradHits[0];
if (h0.ranges.some(r => h0.snippet.slice(r.start, r.start + r.length) !== "擇偶")) throw new Error("highlight range misaligned");

// 展示转换：按设置转简/转繁时，结果片段与高亮区间仍逐字符对齐
const dispHits = await new LsAllSearchIndex({ app, settings: { language: "zh" }, bookFiles: () => books },
  { displayConv: (s) => String(s).replace(/偶/g, "耦") }).search("擇偶", {});
console.log("displayConv snippet:", dispHits[0]?.snippet);
if (dispHits.length !== 1 || !dispHits[0].snippet.includes("擇耦")) throw new Error("displayConv not applied");
if (dispHits[0].ranges.some(r => dispHits[0].snippet.slice(r.start, r.start + r.length) !== "擇耦")) throw new Error("displayConv broke highlight ranges");

// 主线程定时器完全失灵时，Worker 心跳仍能驱动停滞看门狗，绝不卡在 N-1/N
const origSetTimeout = window.setTimeout, origSetInterval = window.setInterval;
window.setTimeout = () => 0;
window.setInterval = () => 0;
const stallStarted = Date.now();
const stallHits = await new LsAllSearchIndex({ app, settings: { language: "zh" }, bookFiles: () => books }, {}).search("恩典", {});
const stallMs = Date.now() - stallStarted;
window.setTimeout = origSetTimeout;
window.setInterval = origSetInterval;
console.log("worker-tick stall", stallMs + "ms", "hits", stallHits.length);
if (stallMs > 5000) throw new Error("worker tick watchdog did not fire");
const listEl = document.createElement("div");
lsPaintAllHits(listEl, hits, "恩典", () => {}, (zh) => zh, 2, 3, 3, 1, null, false, skipped, []);
const status = listEl.querySelector(".ls-all-count").textContent;
console.log("status:", status);
if (!status.includes("3 书.epub") || !status.includes("读取文件")) throw new Error("status missing book/stage");

// 终态重绘回归测试：复刻书库 onHits + painter，验证完成时不会停在 N-1/N
const finalList = document.createElement("div");
const { lsMakePainter } = mod.exports;
const paint = (h, d, t) => lsPaintAllHits(finalList, h, "恩典", () => {}, (zh) => zh, d, t, 3);
const painter = lsMakePainter(paint);
const onHits = (h, d, t) => {
  if (d >= t) { painter.cancel(); paint(h, d, t); }
  else painter.push(h, d, t);
};
await new LsAllSearchIndex({ app, settings: { language: "zh" }, bookFiles: () => books }, {}).search("恩典", { onHits });
const finalStatus = finalList.querySelector(".ls-all-count").textContent;
console.log("final status:", finalStatus);
if (!finalStatus.includes("检索完成")) throw new Error("final status stuck at N-1/N: " + finalStatus);
// 分页条应贴住面板底部（list 的兄弟节点），而不是留在滚动结果内部
const panel = document.createElement("div");
const scrollList = panel.appendChild(document.createElement("div"));
lsPaintAllHits(scrollList, hits, "恩典", () => {}, (zh) => zh, 3, 3, 3);
if (panel.querySelector(".ls-all-pager").parentNode !== panel) throw new Error("pager not docked at panel bottom");
index.destroy();
console.log("SMOKE OK");
process.exit(0);
