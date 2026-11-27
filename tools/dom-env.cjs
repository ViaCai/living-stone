// jsdom 环境引导：补齐 Obsidian 给 DOM 增加的 Element 方法
const { JSDOM } = require("jsdom");

function setupDom() {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { pretendToBeVisual: true });
  const { window } = dom;

  global.window = window;
  global.document = window.document;
  global.HTMLElement = window.HTMLElement;
  global.Node = window.Node;
  global.NodeFilter = window.NodeFilter;
  global.MutationObserver = window.MutationObserver;
  global.requestAnimationFrame = (fn) => setTimeout(() => fn(Date.now()), 0);

  const P = window.Element.prototype;

  const applyOpts = (el, o) => {
    if (!o) return;
    if (typeof o === "string") {
      el.className = o;
      return;
    }
    if (o.cls) el.className = o.cls;
    if (o.text !== undefined) el.textContent = String(o.text);
    if (o.attr) for (const k of Object.keys(o.attr)) el.setAttribute(k, o.attr[k]);
    // 与 Obsidian 的 createEl 对齐：value / type / placeholder / href 是直接赋值的
    for (const k of ["value", "type", "placeholder", "href", "title"]) {
      if (o[k] !== undefined) el[k] = o[k];
    }
  };

  P.createEl = function (tag, o) {
    const el = this.ownerDocument.createElement(tag);
    applyOpts(el, o);
    this.appendChild(el);
    return el;
  };
  P.createDiv = function (o) {
    return this.createEl("div", o);
  };
  P.createSpan = function (o) {
    return this.createEl("span", o);
  };
  P.addClass = function (...cs) {
    for (const c of cs) if (c) this.classList.add(c);
    return this;
  };
  P.removeClass = function (...cs) {
    for (const c of cs) if (c) this.classList.remove(c);
    return this;
  };
  P.toggleClass = function (c, on) {
    if (on === undefined) this.classList.toggle(c);
    else this.classList.toggle(c, !!on);
    return this;
  };
  P.setText = function (t) {
    this.textContent = t === undefined || t === null ? "" : String(t);
    return this;
  };
  P.appendText = function (t) {
    this.appendChild(this.ownerDocument.createTextNode(t === undefined || t === null ? "" : String(t)));
    return this;
  };
  P.setAttr = function (k, v) {
    this.setAttribute(k, v);
    return this;
  };
  P.empty = function () {
    while (this.firstChild) this.removeChild(this.firstChild);
    return this;
  };
  // jsdom 没有实现滚动相关 API，阅读器定位会用到
  P.scrollTo = function () {};
  P.scrollIntoView = function () {};

  return dom;
}

module.exports = { setupDom };
