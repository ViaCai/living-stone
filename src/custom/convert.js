import OpenCC from "opencc-js";
import { LsConvertModal, lsGetConvertHost } from "./convert-modal.js";

// Living Stone 繁简互转：基于 OpenCC 词组级词典（MIT / Apache-2.0）。
// 两条安全约束：
// 1. 只做等长替换（UTF-16 字符数不变）——上游高亮锚点 erTextPoint 按文本节点
//    累计字符偏移定位，等长替换保证划线与进度不会错位；
// 2. 只改文本节点，不动标签与 data-* 属性——BSAR 经文 span 的数据在转换后照常有效。
let toSimplified = null;
let toTraditional = null;

function conv(t) {
  if (t === "s") {
    if (!toSimplified) toSimplified = OpenCC.Converter({ from: "tw", to: "cn" });
    return toSimplified;
  }
  if (!toTraditional) toTraditional = OpenCC.Converter({ from: "cn", to: "tw" });
  return toTraditional;
}

export function lsConvertText(text, mode) {
  if (!text || (mode !== "s" && mode !== "t")) return text;
  try {
    const out = conv(mode)(text);
    return out.length === text.length ? out : text;
  } catch (e) {
    console.warn("[Living Stone] 繁简转换跳过", e);
    return text;
  }
}

function lsConvertDom(root, mode) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const v = node.nodeValue;
      if (!v || !/[^\u0020-\u007e]/.test(v)) return NodeFilter.FILTER_REJECT;
      for (let p = node.parentElement; p && p !== root; p = p.parentElement) {
        const tag = p.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || p.hasAttribute("data-ls-noconvert")) {
          return NodeFilter.FILTER_REJECT;
        }
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const next = lsConvertText(n.nodeValue, mode);
    if (next !== n.nodeValue) n.nodeValue = next;
  }
}

export function lsConvertHtml(html, mode) {
  if (!html || (mode !== "s" && mode !== "t")) return html;
  try {
    const parsed = new DOMParser().parseFromString(html, "text/html");
    lsConvertDom(parsed.body, mode);
    return parsed.body.innerHTML;
  } catch (e) {
    console.warn("[Living Stone] 繁简转换跳过", e);
    return html;
  }
}

// ── 书名繁简转换 ────────────────────────────────────────────────────────
// 书架书名短、重复渲染频繁（排序、搜索、卡片标题、标题栏），用一层小缓存把
// 转换结果记住；切换转换模式时键里的 mode 会变，无需手动失效。
const titleCache = new Map();
const SEARCH_CACHE = new Map();
const CACHE_MAX = 4000;

function titleMode() {
  const s = lsGetConvertHost().getSettings?.() || {};
  const body = s.lsCharConvert || "none";
  const title = s.lsTitleConvert || "follow";
  return title === "follow" ? body : title;
}

export function lsConvertBookTitle(title) {
  if (!title) return title;
  const mode = titleMode();
  if (mode !== "s" && mode !== "t") return title;
  const key = mode + "\u0001" + title;
  const hit = titleCache.get(key);
  if (hit !== undefined) return hit;
  const out = lsConvertText(title, mode);
  if (titleCache.size >= CACHE_MAX) titleCache.clear();
  titleCache.set(key, out);
  return out;
}

// 书架搜索统一折成简体再比对：输简体能搜到繁体书名，反之亦然。
function lsSearchFold(text, cache) {
  const s = String(text || "").toLowerCase();
  const hit = cache.get(s);
  if (hit !== undefined) return hit;
  const out = lsConvertText(s, "s");
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(s, out);
  return out;
}
export function lsBookSearchNeedle(query) {
  return lsSearchFold(query, SEARCH_CACHE);
}
export function lsBookSearchHaystack(title) {
  return lsSearchFold(title, SEARCH_CACHE);
}

// 选区「更多」菜单里的两个即时互转入口。
export function lsAddConvertMenu(menu, text, view) {
  const s = (view && view.plugin && view.plugin.settings) || {};
  if (s.lsConvertMenu === false || !text) return;
  for (const [mode, label] of [["s", "转为简体"], ["t", "转为繁体"]]) {
    menu.addItem((it) => it.setTitle(label).setIcon("languages").onClick(() => {
      new LsConvertModal(view.app, text, mode, lsConvertText(text, mode), (res) => {
        const h = lsGetConvertHost();
        if (h.createNote) h.createNote(res, view);
      }).open();
    }));
  }
}
