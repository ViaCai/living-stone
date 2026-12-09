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
  global.DOMParser = window.DOMParser;
  global.MutationObserver = window.MutationObserver;
  // 源码里会 new Event(...) 派发事件；Node 自带的 Event 和 jsdom 的派发校验不是同一个类，
  // 直接传过去会抛「parameter 1 is not of type Event」，所以统一用 jsdom 的那套构造器
  global.Event = window.Event;
  global.CustomEvent = window.CustomEvent;
  global.KeyboardEvent = window.KeyboardEvent;
  global.MouseEvent = window.MouseEvent;
  global.requestAnimationFrame = (fn) => setTimeout(() => fn(Date.now()), 0);
  global.activeDocument = window.document;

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

  // Obsidian 的样式辅助方法
  P.setCssStyles = function (styles) {
    for (const k of Object.keys(styles)) this.style[k] = styles[k];
    return this;
  };
  P.setCssProps = function (props) {
    for (const k of Object.keys(props)) this.style.setProperty(k, props[k]);
    return this;
  };

  // 全局 createEl / createDiv / createSpan / createFragment：都返回游离节点，不挂到 body
  const detached = (tag, o) => {
    const el = window.document.createElement(tag);
    applyOpts(el, o);
    return el;
  };
  global.createEl = (tag, o) => detached(tag, o);
  global.createDiv = (o) => detached("div", o);
  global.createSpan = (o) => detached("span", o);
  global.createFragment = (cb) => {
    const frag = window.document.createDocumentFragment();
    if (typeof cb === "function") cb(frag);
    return frag;
  };

  return dom;
}

module.exports = { setupDom };
