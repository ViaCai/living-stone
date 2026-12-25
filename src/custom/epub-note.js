// Living Stone: EPUB 脚注 / 经文折叠内容弹窗
//
// 晨兴、研读类 EPUB 常用 <a class="duokan-footnote" href="#note3">
//   <img src="verse.png" class="footnote_img"/></a>
// 配合 <aside epub:type="footnote" id="note3">…</aside> 存放「点击才显示」的经文。
// 上游 nodeToHtml 把 aside 直接平铺进正文，于是隐藏内容全部露出来。
// 这里把脚注从正文移除、按书存表，点击黄色「经文」按钮时以浮层显示，
// 不改变多栏分页，也不影响已保存的阅读位置与划线锚点。

const NOTES = new Map();
let host = {};

export function lsSetEpubNotes(bookPath, notes) {
  if (bookPath) NOTES.set(bookPath, notes || new Map());
}

export function lsSetEpubNoteHost(next) {
  host = { ...host, ...(next || {}) };
}

function closePopup() {
  const old = document.querySelector(".ls-epub-note-wrap");
  if (old) old.remove();
}

function openPopup(app, html, anchor, plugin, bookPath) {
  closePopup();
  const wrap = document.createElement("div");
  wrap.className = "ls-epub-note-wrap";
  const card = document.createElement("div");
  card.className = "ls-epub-note-card";
  const head = document.createElement("div");
  head.className = "ls-epub-note-head";
  const title = document.createElement("span");
  title.className = "ls-epub-note-title";
  title.textContent = "经文 / 脚注";
  const close = document.createElement("button");
  close.className = "ls-epub-note-close clickable-icon";
  close.setAttribute("aria-label", "关闭");
  close.textContent = "×";
  close.addEventListener("click", closePopup);
  head.append(title, close);
  const body = document.createElement("div");
  body.className = "ls-epub-note-body";
  const prepared = host.prepare ? host.prepare(plugin, html, "footnote") : html;
  const parsed = new DOMParser().parseFromString(prepared, "text/html");
  for (const node of Array.from(parsed.body.childNodes)) body.appendChild(document.importNode(node, true));
  card.append(head, body);
  wrap.appendChild(card);
  document.body.appendChild(wrap);
  if (host.bindBsar) host.bindBsar(card, plugin, bookPath);
  wrap.addEventListener("pointerdown", (e) => { if (e.target === wrap) closePopup(); });
  const onKey = (e) => {
    if (e.key === "Escape") { closePopup(); document.removeEventListener("keydown", onKey, true); }
  };
  document.addEventListener("keydown", onKey, true);
  // 尽量把浮窗摆在按钮附近，且不超出视口
  try {
    const r = anchor.getBoundingClientRect();
    const cw = card.offsetWidth || 360;
    const ch = card.offsetHeight || 300;
    const left = Math.max(8, Math.min(window.innerWidth - cw - 8, r.left));
    const top = Math.max(8, Math.min(window.innerHeight - ch - 8, r.bottom + 8));
    wrap.setCssProps({
      "--ls-note-x": left + "px",
      "--ls-note-y": top + "px",
      "--ls-note-tx": "0px",
      "--ls-note-ty": "0px"
    });
  } catch { /* 位置兜底由 CSS 居中给出 */ }
}

export function lsBindEpubNoteDelegation(rootEl, plugin, bookPath) {
  if (!rootEl || rootEl.dataset.lsEpubNotesBound === "1") return;
  rootEl.dataset.lsEpubNotesBound = "1";
  rootEl.addEventListener("click", (e) => {
    const el = e.target && e.target.closest ? e.target.closest("[data-ls-note]") : null;
    if (!el || !rootEl.contains(el)) return;
    const key = el.getAttribute("data-ls-note") || "";
    const notes = NOTES.get(rootEl.dataset.lsBookPath || bookPath || "");
    const html = notes && notes.get(key);
    if (!html) return;
    e.preventDefault();
    e.stopPropagation();
    openPopup(plugin && plugin.app, html, el, plugin, rootEl.dataset.lsBookPath || bookPath);
  }, true);
}
