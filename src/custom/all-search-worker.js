/* Living Stone 全库全文检索 Worker
 *
 * esbuild 把本文件打成一段字符串注入 main.js（__ALL_SEARCH_WORKER_CODE__），
 * 运行时以 Blob URL 起 Worker。所有解包/剥标签/取块都在独立线程完成：
 *  - 主线程永远不因单本坏书卡住；看门狗超时直接 terminate 该 Worker 重建；
 *  - 一次 readBinary + 一次 JSZip.loadAsync 同时完成布隆签名、精确预筛和正文块，
 *    彻底绕开 epub.js 的 book.ready / item.load（实测 903 本 EPUB 全部解包仅 40s，
 *    而 epub.js 会在个别书上永久 pending，这是「卡在最后一本」的真正原因）。
 */
import JSZip from "jszip/dist/jszip";
import { lsFoldCharCode, lsFoldSearchText } from "./fold-char.js";

const BLOOM_BYTES = 16384;
const BLOOM_MASK = BLOOM_BYTES * 8 - 1;
const SEEDS = [0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
const RAW_CHUNK_CHARS = 120000;

function fold(code) {
  const c = lsFoldCharCode(code);
  return c >= 65 && c <= 90 ? c + 32 : c;
}

/** Worker 独立时钟心跳：主线程定时器被节流/暂停时，由 Worker 侧驱动停滞看门狗 */
globalThis.setInterval(() => {
  try { globalThis.postMessage({ op: "tick", t: Date.now() }); } catch { /* ignore */ }
}, 500);
function isGap(code) {
  return code <= 32 || code === 0x3000 || code === 0xa0;
}
function bitOf(a, b, seed) {
  let h = seed >>> 0;
  h = Math.imul(h ^ a, 0x01000193) >>> 0;
  h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h & BLOOM_MASK;
}
function addTextChunked(bits, text, st) {
  for (let i = 0; i < text.length; i++) {
    const c = fold(text.charCodeAt(i));
    if (isGap(c)) continue;
    if (st.prev >= 0) {
      for (const seed of SEEDS) {
        const bit = bitOf(st.prev, c, seed);
        bits[bit >>> 3] |= 1 << (bit & 7);
      }
    }
    st.prev = c;
  }
}

const ENTITY = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  mdash: "\u2014", ndash: "\u2013", hellip: "\u2026", laquo: "\u00ab",
  raquo: "\u00bb", copy: "\u00a9", reg: "\u00ae", times: "\u00d7",
  middot: "\u00b7", bull: "\u2022", lsquo: "\u2018", rsquo: "\u2019",
  ldquo: "\u201c", rdquo: "\u201d"
};
function decodeEntities(s) {
  if (s.indexOf("&") < 0) return s;
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITY[e.toLowerCase()] ?? m;
  });
}
function stripHtml(raw) {
  return decodeEntities(String(raw || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " "));
}

/** 按 OPF spine 顺序取正文 XHTML，和阅读器 extractEpub 的章节顺序一致 */
function epubTextEntries(zip) {
  const entries = [];
  for (const name of Object.keys(zip.files)) {
    const f = zip.files[name];
    if (f.dir || /^META-INF\//i.test(name)) continue;
    if (/\.(x?html|htm)$/i.test(name)) entries.push(f);
  }
  if (!entries.length) {
    for (const name of Object.keys(zip.files)) {
      const f = zip.files[name];
      if (f.dir || !/\.(opf|ncx)$/i.test(name)) continue;
      entries.push(f);
    }
  }
  return entries;
}

async function epubSpineEntries(zip) {
  let container = "";
  try {
    const c = zip.file("META-INF/container.xml");
    if (c) container = await c.async("string");
  } catch { /* fallback */ }
  const root = /full-path\s*=\s*["']([^"']+)["']/i.exec(container || "");
  let opf = "";
  if (root) {
    try { const f = zip.file(root[1]); if (f) opf = await f.async("string"); } catch { /* fallback */ }
  }
  if (!opf) {
    const name = Object.keys(zip.files).find((n) => /\.opf$/i.test(n));
    if (name) { try { opf = await zip.files[name].async("string"); } catch { /* fallback */ } }
  }
  if (!opf) return epubTextEntries(zip);
  const opfDir = root ? root[1].split("/").slice(0, -1).join("/") : "";
  const manifest = new Map();
  for (const m of opf.matchAll(/<item\b([^>]*)>/gi)) {
    const id = /id\s*=\s*["']([^"']+)["']/i.exec(m[1]);
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(m[1]);
    if (!id || !href) continue;
    let p = href[1].split("#")[0];
    try { p = decodeURIComponent(p); } catch { /* keep */ }
    if (opfDir && p[0] !== "/") p = opfDir + "/" + p;
    manifest.set(id[1], p.replace(/^\/+/, ""));
  }
  const ids = [];
  for (const m of opf.matchAll(/<itemref\b([^>]*)>/gi)) {
    const idref = /idref\s*=\s*["']([^"']+)["']/i.exec(m[1]);
    if (idref) ids.push(idref[1]);
  }
  const entries = [];
  for (const id of ids) {
    const p = manifest.get(id);
    if (!p) continue;
    const en = zip.file(p);
    if (en && !en.dir) entries.push(en);
  }
  return entries.length ? entries : epubTextEntries(zip);
}

/** 纯 JS 逐标签取 p,h1..h4 块（与阅读器 DOMParser querySelectorAll 同序）。
 *  Worker 没有 DOMParser；按 HTML 解析惯例在块级标签前自动闭合未关闭的 <p>。 */
const OPEN_BLOCK = /^<(p|h[1-4])\b[^>]*>/i;
const CLOSE_BLOCK = /^<\/(p|h[1-4])\s*>/i;
const BLOCKISH = /^<(div|li|ul|ol|blockquote|table|tr|td|th|section|article|pre|hr|figure|figcaption|header|footer|main|nav|address|details|summary|form|dl|dt|dd)\b[^>]*>/i;
const SKIP_OPEN = /^<(script|style|head|title|svg|math)\b[^>]*>/i;
const SKIP_CLOSE = /^<\/(script|style|head|title|svg|math)\s*>/i;
const FOOTNOTE_ASIDE = /^<aside\b([^>]*)>/i;

function htmlBlocks(raw) {
  let s = String(raw || "");
  s = s.replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|head|title)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
  const out = [];
  let heading = "";
  let cur = null;
  let skip = "";
  let asideDepth = 0;
  const flush = () => {
    if (!cur) return;
    const text = cur.parts.join("").replace(/\s+/g, " ").trim();
    // 空段落也要占位：阅读器 blockTexts 按 querySelectorAll("p,h1..h4") 计数，
    // 跳过空 <p> 会让后续所有块号偏移，点击结果就跳错位置
    if (text && cur.tag[0] === "h") heading = text;
    out.push({ t: text, h: heading, tag: cur.tag });
    cur = null;
  };
  for (const m of s.matchAll(/<[^>]*>|[^<]+/g)) {
    const tok = m[0];
    if (tok[0] !== "<") {
      if (!cur && !skip && !asideDepth) continue;
      if (cur && !skip) cur.parts.push(decodeEntities(tok));
      continue;
    }
    const sk = SKIP_OPEN.exec(tok);
    if (sk) { if (!skip) skip = sk[1].toLowerCase(); continue; }
    const skc = SKIP_CLOSE.exec(tok);
    if (skc) { if (skip === skc[1].toLowerCase()) skip = ""; continue; }
    if (skip) continue;
    const as = FOOTNOTE_ASIDE.exec(tok);
    if (as) {
      if (/footnote|doc-footnote|\bid\s*=\s*["'](?:fn|note)/i.test(as[1])) asideDepth++;
      else if (/\/>$/.test(tok)) { /* self-closing */ }
      continue;
    }
    if (/^<\/aside\s*>/i.test(tok)) { if (asideDepth > 0) asideDepth--; continue; }
    if (asideDepth) continue;
    const cl = CLOSE_BLOCK.exec(tok);
    if (cl) {
      if (cur && cur.tag === cl[1].toLowerCase()) flush();
      continue;
    }
    const op = OPEN_BLOCK.exec(tok);
    if (op) {
      // XHTML 里 <p class="..."/> 在 HTML 解析下仍是开启一个 <p>（斜杠被忽略），
      // 阅读器正是按 HTML 解析计数，所以这里不能当自闭合跳过，否则块号会整体偏移
      flush();
      cur = { tag: op[1].toLowerCase(), parts: [] };
      continue;
    }
    if (/^<br\b/i.test(tok)) { if (cur) cur.parts.push(" "); continue; }
    if (BLOCKISH.test(tok)) flush();
  }
  flush();
  return out;
}

function fb2Raw(buf) {
  const bytes = new Uint8Array(buf);
  let raw = buf;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const zip = JSZip.loadAsync(buf);
    return zip.then((z) => {
      const files = Object.values(z.files).filter((f) => !f.dir);
      const en = files.find((f) => /\.fb2$/i.test(f.name)) || (files.length === 1 ? files[0] : null);
      return en ? en.async("arraybuffer") : new ArrayBuffer(0);
    });
  }
  return Promise.resolve(raw);
}

/** 单次扫描：布隆 / 精确预筛 / 正文块一次过，返回给主线程 */
async function scan(req) {
  const { buf, ext, needles = [], needBloom = false, needCheck = false, needBlocks = false } = req;
  const bits = needBloom ? new Uint8Array(BLOOM_BYTES) : null;
  const bloomState = { prev: -1 };
  const lows = needles.map((n) => lsFoldSearchText(String(n).toLowerCase().replace(/\s+/g, "")));
  const maxLen = Math.max(1, ...lows.map((n) => n.length));
  const found = new Set();
  let tail = "";
  const keep = Math.max(0, maxLen - 1);
  const blocks = [];
  let heading = "";

  const feed = (raw) => {
    const s = String(raw || "");
    if (!s) return;
    if (bits) {
      for (let off = 0; off < s.length; off += RAW_CHUNK_CHARS) {
        addTextChunked(bits, stripHtml(s.slice(off, off + RAW_CHUNK_CHARS)), bloomState);
      }
    }
    if (needCheck && found.size < lows.length) {
      let probe = tail;
      for (let off = 0; off < s.length; off += RAW_CHUNK_CHARS) {
        probe += lsFoldSearchText(stripHtml(s.slice(off, off + RAW_CHUNK_CHARS)).replace(/\s+/g, "").toLowerCase());
        for (const n of lows) if (!found.has(n) && probe.includes(n)) found.add(n);
        probe = keep ? probe.slice(-keep) : "";
      }
      tail = probe;
    }
    if (needBlocks) {
      for (const b of htmlBlocks(s)) {
        if (b.tag[0] === "h") heading = b.t;
        blocks.push({ t: b.t, h: heading, tag: b.tag });
      }
    }
  };

  if (ext === "epub" || ext === "fbz" || ext === "zip") {
    const zip = await JSZip.loadAsync(buf);
    const entries = ext === "epub" ? await epubSpineEntries(zip) :
      Object.values(zip.files).filter((f) => !f.dir && /\.fb2$/i.test(f.name));
    const list = entries.length ? entries :
      Object.values(zip.files).filter((f) => !f.dir && /\.(x?html|htm|opf|ncx)$/i.test(f.name));
    for (const en of list) {
      try {
        const s = await en.async("string");
        feed(s);
      } catch { /* 单章坏掉就跳过，不让整本书失败 */ }
    }
  } else if (ext === "fb2" || ext === "md") {
    const raw = ext === "fb2" ? await fb2Raw(buf) : buf;
    try {
      const text = new TextDecoder("utf-8").decode(raw);
      feed(ext === "fb2" ? text : text);
    } catch { /* ignore */ }
  }

  const contains = needCheck ? found.size >= lows.length : undefined;
  return {
    bloom: bits || undefined,
    contains,
    blocks: needBlocks ? blocks : undefined
  };
}

globalThis.onmessage = (e) => {
  const msg = e && e.data;
  if (!msg || msg.op !== "scan") return;
  scan(msg).then(
    (res) => {
      const transfer = res.bloom ? [res.bloom.buffer] : [];
      globalThis.postMessage({ id: msg.id, ok: true, res }, transfer);
    },
    (err) => globalThis.postMessage({ id: msg.id, ok: false, error: String(err && err.message || err) })
  );
};
