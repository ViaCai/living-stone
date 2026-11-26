// 用假 obsidian 模块把 main.js 跑一遍，验证加载期没有未定义引用
const Module = require("module");
const orig = Module._load;
const noop = () => {};
class Base {
  constructor() {
    this.app = {};
    this.contentEl = {};
  }
  registerView() {}
  addRibbonIcon() {}
  addCommand() {}
  addSettingTab() {}
  registerEvent() {}
  async loadData() {
    return null;
  }
  async saveData() {}
}
const stub = {
  Plugin: Base,
  ItemView: Base,
  WorkspaceLeaf: class {},
  Component: class {},
  TFile: class {},
  MarkdownRenderer: { render: async () => {} },
  Notice: class {},
  PluginSettingTab: class {},
  Setting: class {},
  setIcon: noop,
  debounce: (fn) => fn,
  normalizePath: (p) => p,
};
Module._load = function (request, parent, isMain) {
  if (request === "obsidian") return stub;
  return orig.apply(this, arguments);
};

const mod = require("../main.js");
const Cls = mod.default ?? mod;
console.log("exports keys:", Object.keys(mod));
console.log("Plugin class:", typeof Cls, Cls && Cls.name);
if (typeof Cls !== "function") {
  console.error("FAIL: 没有导出插件类");
  process.exit(1);
}
const inst = new Cls();
const want = ["onload", "onunload", "openWorkspace", "activateLibrary", "activateSearch", "activateReader", "openInNewTab", "bumpFont"];
const missing = want.filter((m) => typeof inst[m] !== "function");
if (missing.length) {
  console.error("FAIL: 缺少方法", missing.join(","));
  process.exit(1);
}
console.log("methods ok:", want.length);
console.log("LOAD OK");
