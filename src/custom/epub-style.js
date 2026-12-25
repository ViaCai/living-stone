// Living Stone: EPUB 视觉样式还原
//
// 上游 nodeToHtml()/inlineHtml() 只保留 b/strong/i/em/a 等白名单标签，
// 并把 class、style 与原书 CSS 全部丢弃。许多中文研读类 EPUB 用
// <span class="c2">（font-weight:600 表示加粗）和 <span class="c6">
// （color:#EE220C 表示红字）表达重点，于是加粗与颜色全部消失。
//
// 本模块在 extractEpub 阶段把整本书的 CSS（<style> + <link rel=stylesheet>）
// 解析一次，为每个元素计算出「仅含安全视觉属性」的内联样式，存到
// data-ls-css；再由 inlineHtml/nodeToHtml 输出为 style="…"。
// 只放行颜色、字重、字形、下划线、相对字号与 display:none/visibility:hidden，
// 绝不引入会影响多栏分页的布局属性，也不污染 Obsidian 全局样式。

const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.%,\s/]+\)|hsla?\(\s*[\d.%,\s/]+\)|[a-z]{3,20})$/i;
const WEIGHT_RE = /^(normal|bold|bolder|lighter|[1-9]00)$/i;
const STYLE_RE = /^(normal|italic|oblique)$/i;
const DECOR_RE = /^(none|underline|overline|line-through|blink)(\s+(none|underline|overline|line-through))*$/i;
const SIZE_RE = /^(\d+(?:\.\d+)?)(em|rem|%)$/i;
const NAMED_COLORS = {
  black: "#000000", white: "#ffffff",
  gray: "#808080", grey: "#808080", silver: "#c0c0c0",
  dimgray: "#696969", darkgray: "#a9a9a9", lightgray: "#d3d3d3",
  whitesmoke: "#f5f5f5", gainsboro: "#dcdcdc"
};

function parseColor(raw) {
  const v = String(raw || "").trim().toLowerCase();
  if (NAMED_COLORS[v]) return parseColor(NAMED_COLORS[v]);
  if (v[0] === "#") {
    const h = v.slice(1);
    if (/^[0-9a-f]{3,4}$/.test(h)) {
      const c = (i) => parseInt(h[i] + h[i], 16);
      return { r: c(0), g: c(1), b: c(2), a: h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1 };
    }
    if (/^[0-9a-f]{6,8}$/.test(h)) {
      const c = (i) => parseInt(h.slice(i, i + 2), 16);
      return { r: c(0), g: c(2), b: c(4), a: h.length === 8 ? c(6) / 255 : 1 };
    }
    return null;
  }
  const m = v.match(/^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (!m) return null;
  const ch = (s) => Math.max(0, Math.min(255, parseFloat(s) || 0));
  let a = 1;
  if (m[4]) a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return { r: ch(m[1]), g: ch(m[2]), b: ch(m[3]), a: Math.max(0, Math.min(1, a)) };
}

function relLum(c) {
  const f = (x) => { const u = x / 255; return u <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

// 原书在亮色排版下用 #000 / #000000 / #333 / gray 表示「正文默认色」。
// 把它们硬编码进正文会压过阅读器的深色 / 复古色 / E-ink 主题，
// 因此统一映射到 var(--er-text)，随主题即时生效（无需重新解析 EPUB）。
// 红、蓝、绿等语义重点色保留，只在深色主题下提亮过暗的颜色。
function adaptColor(v, prop) {
  const c = parseColor(v);
  if (!c || c.a <= 0) return v;
  const achromatic = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) <= 24;
  const lum = relLum(c);
  if (prop === "background-color") {
    if (achromatic && (lum >= 0.85 || lum <= 0.05)) return "var(--er-ui)";
    return v;
  }
  if (prop !== "color") return v;
  if (achromatic && lum <= 0.62) {
    return c.a < 0.999
      ? `color-mix(in srgb, var(--er-text) ${Math.round(c.a * 100)}%, transparent)`
      : "var(--er-text)";
  }
  // 深色主题底色 #12121a：对比度不足 3.2 的深色重点字提亮，
  // 浅色主题通过 --ls-ink-mix:100% + transparent 保持原色不变。
  if (!achromatic) {
    const contrast = (lum + 0.05) / (relLum({ r: 18, g: 18, b: 26 }) + 0.05);
    if (contrast < 3.2 && c.a >= 0.999) {
      return `color-mix(in srgb, ${v} var(--ls-ink-mix, 100%), var(--er-ink-lift, transparent))`;
    }
  }
  return v;
}

function sanitize(prop, raw) {
  const p = String(prop || "").toLowerCase().trim();
  const v = String(raw || "").trim().replace(/\s*!important\s*$/i, "").trim();
  if (!v || /url\s*\(|var\s*\(|expression\s*\(|@import/i.test(v)) return null;
  switch (p) {
    case "color":
    case "background-color":
      return COLOR_RE.test(v) && !/^(inherit|initial|unset)$/i.test(v) ? adaptColor(v, p) : null;
    case "font-weight":
      return WEIGHT_RE.test(v) ? v : null;
    case "font-style":
      return STYLE_RE.test(v) ? v : null;
    case "text-decoration":
    case "text-decoration-line":
      return DECOR_RE.test(v) ? v : null;
    case "text-decoration-color":
      return COLOR_RE.test(v) ? adaptColor(v, p) : null;
    case "display":
      return /^none$/i.test(v) ? "none" : null;
    case "visibility":
      return /^(hidden|visible)$/i.test(v) ? v.toLowerCase() : null;
    case "font-size": {
      const m = v.match(SIZE_RE);
      if (!m) return null;
      const n = parseFloat(m[1]);
      if (!(n >= 0.7 && n <= 1.5)) return null;
      return `${n}${m[2].toLowerCase()}`;
    }
    default:
      return null;
  }
}

function parseDecls(body) {
  const out = {};
  for (const part of String(body || "").split(";")) {
    const i = part.indexOf(":");
    if (i < 0) continue;
    const v = sanitize(part.slice(0, i), part.slice(i + 1));
    if (v) out[part.slice(0, i).toLowerCase().trim()] = v;
  }
  return out;
}

// 阅读器主题变化时更新这两个变量，深色重点色自动提亮。
export function lsApplyInkLift(rootEl, isDark) {
  if (!rootEl || !rootEl.style) return;
  rootEl.style.setProperty("--ls-ink-mix", isDark ? "62%" : "100%");
  rootEl.style.setProperty("--er-ink-lift", isDark ? "#ffffff" : "transparent");
}

export function lsIsDarkTheme(theme, settings) {
  if (settings && settings.einkMode === true) return false;
  if (theme === "dark") return true;
  if (theme === "auto" && typeof document !== "undefined" && document.body) {
    return document.body.classList.contains("theme-dark");
  }
  return false;
}

function cleanSelector(sel) {
  let s = String(sel || "").replace(/\/\*[\s\S]*?\*\//g, "").trim();
  if (!s || s.startsWith("@")) return "";
  if (/::?(before|after|first-line|first-letter|placeholder|selection)\b/i.test(s)) return "";
  // 去掉不参与静态排版的伪类；残留其他伪类则整条跳过
  s = s.replace(/:(link|visited|hover|active|focus|focus-visible|enabled|disabled|root|lang\([^)]*\))/gi, "")
    .replace(/\s+/g, " ").trim();
  if (/:not\(|:is\(|:where\(|:nth-|:first-child|:last-child|:only-child|:empty|:checked|:target/i.test(s)) return "";
  if (/[+~]/.test(s)) return ""; // 兄弟组合器在扁平化输出里不可靠
  return s;
}

function specificity(sel) {
  const ids = (sel.match(/#[\w-]+/g) || []).length;
  const cls = (sel.match(/\.[\w-]+/g) || []).length + (sel.match(/\[[^\]]+\]/g) || []).length;
  const tags = (sel.replace(/#[\w-]+|\.[\w-]+|\[[^\]]+\]|\*|::?[\w-]+/g, " ").match(/[a-z][\w-]*/gi) || []).length;
  return ids * 10000 + cls * 100 + tags;
}

function ruleKey(sel) {
  const parts = sel.split(/\s+|>/).filter(Boolean);
  const last = parts[parts.length - 1] || "";
  const id = last.match(/#[\w-]+/);
  if (id) return id[0];
  const cls = last.match(/\.[\w-]+/);
  if (cls) return cls[0];
  const tag = last.match(/^[a-z][\w-]*/i);
  return tag ? tag[0].toLowerCase() : "*";
}

function parseCss(text) {
  const s = String(text || "").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  let i = 0;
  while (i < s.length) {
    const open = s.indexOf("{", i);
    if (open < 0) break;
    const rawSel = s.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    while (j < s.length && depth > 0) {
      if (s[j] === "{") depth++;
      else if (s[j] === "}") depth--;
      j++;
    }
    const body = s.slice(open + 1, j - 1);
    i = j;
    // @media/@supports/@font-face/@page 等整块跳过，避免覆盖阅读器主题
    if (!rawSel || rawSel.startsWith("@")) continue;
    const sel = cleanSelector(rawSel);
    if (!sel) continue;
    const decls = parseDecls(body);
    const props = Object.keys(decls);
    if (!props.length) continue;
    for (const one of sel.split(",")) {
      const single = one.trim();
      if (!single) continue;
      const score = specificity(single);
      rules.push({ sel: single, key: ruleKey(single), decls, score, order: rules.length });
    }
  }
  return rules;
}

export function lsCompileEpubCss(cssTexts) {
  const rules = [];
  const byKey = new Map();
  for (const text of cssTexts || []) {
    for (const r of parseCss(text)) {
      rules.push(r);
      if (!byKey.has(r.key)) byKey.set(r.key, []);
      byKey.get(r.key).push(r);
    }
  }
  return {
    count: rules.length,
    apply(root) {
      if (!rules.length || !root || !root.querySelectorAll) return;
      const elements = [root, ...Array.from(root.querySelectorAll("*"))];
      for (const el of elements) {
        if (!el || !el.getAttribute) continue;
        const candidates = [];
        const seen = new Set();
        const push = (k) => {
          for (const r of byKey.get(k) || []) {
            if (!seen.has(r.order)) { seen.add(r.order); candidates.push(r); }
          }
        };
        push(String(el.tagName || "").toLowerCase());
        const cls = el.getAttribute("class") || "";
        for (const c of cls.split(/\s+/)) if (c) push("." + c);
        const id = el.getAttribute("id");
        if (id) push("#" + id);
        push("*");
        const merged = {};
        const ordered = candidates.sort((a, b) => (a.score - b.score) || (a.order - b.order));
        for (const r of ordered) {
          let ok = false;
          try { ok = el.matches ? el.matches(r.sel) : false; } catch { ok = false; }
          if (!ok) continue;
          for (const [k, v] of Object.entries(r.decls)) merged[k] = v;
        }
        const inline = parseDecls(el.getAttribute("style") || "");
        Object.assign(merged, inline);
        const parts = Object.entries(merged).map(([k, v]) => `${k}:${v}`);
        if (el.hasAttribute("hidden")) {
          merged.display = "none";
          if (!parts.includes("display:none")) parts.push("display:none");
        }
        if (parts.length) {
          el.setAttribute("data-ls-css", parts.join(";"));
          el.removeAttribute("style");
        } else {
          el.removeAttribute("data-ls-css");
        }
      }
    }
  };
}

// 输出 nodeToHtml / inlineHtml 时的安全 style="" 属性
export function lsInlineStyleAttr(el) {
  const css = el && el.getAttribute ? el.getAttribute("data-ls-css") : "";
  return css ? ` style="${String(css).replace(/"/g, "&quot;")}"` : "";
}

// 判断 <aside> 是否为「点击才显示」的脚注/经文块
export function lsIsFootnoteAside(el) {
  if (!el || !el.getAttribute) return false;
  const type = String(el.getAttribute("epub:type") || el.getAttribute("role") || "").toLowerCase();
  const cls = String(el.getAttribute("class") || "").toLowerCase();
  return type.includes("footnote") || type.includes("note")
    || /\bduokan-footnote\b|footnote|noteref-content|\bnote\d+\b/i.test(cls);
}
