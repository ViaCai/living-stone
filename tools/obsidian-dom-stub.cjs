// 用于 jsdom 环境下的视图测试：顶替 obsidian 模块
class TFile {
  constructor(path) {
    this.path = path;
  }
}
class App {}

class Notice {
  constructor(message) {
    this.message = message;
    (global.__notices = global.__notices || []).push(String(message));
    this.messageEl = document.createElement("div");
    if (message) this.messageEl.textContent = String(message);
    document.body.appendChild(this.messageEl);
  }
  setMessage(m) {
    this.message = m;
    this.messageEl.empty && this.messageEl.empty();
    if (typeof m === "string") this.messageEl.textContent = m;
    else if (m && this.messageEl.appendChild) this.messageEl.appendChild(m);
    return this;
  }
  hide() {
    this.messageEl.remove();
  }
}
class WorkspaceLeaf {}
class Scope {}

// 最小 Component：CacheWarmer 继承它，测试里只需要 addChild 能把子对象收下
class Component {
  addChild(child) {
    child._parent = this;
    return child;
  }
  removeChild(child) {
    if (child) child._parent = null;
  }
  onload() {}
  onunload() {}
  registerEvent() {}
}

class ItemView {
  constructor(leaf) {
    this.leaf = leaf;
    this.app = (leaf && leaf.app) || { vault: { on: () => ({}) } };
    this.containerEl = document.createElement("div");
    this.containerEl.className = "workspace-leaf-content";
    this.contentEl = document.createElement("div");
    this.contentEl.className = "view-content";
    this.containerEl.appendChild(this.contentEl);
    // 真实现里容器是建出来就挂到 leaf 上的，替换视图时再被摘掉重挂
    if (leaf && leaf.containerEl) leaf.containerEl.appendChild(this.containerEl);
  }
  registerEvent() {}
  // 真实现会把回调挂到 DOM 上并在 unload 时解绑；测试里直接挂，行为才可验证
  registerDomEvent(el, type, cb) {
    if (el && typeof el.addEventListener === "function") el.addEventListener(type, cb);
  }
  addAction() {}
  // 与 Obsidian 1.15 一致：View.open(parentEl) 才是「挂载 + load + onOpen」
  async open(parentEl) {
    parentEl.appendChild(this.containerEl);
    const p = this.load();
    if (p) await p;
    await this.onOpen();
  }
  load() {
    if (this._loaded) return;
    this._loaded = true;
    return this.onload();
  }
  async onload() {}
  async onOpen() {}
  async onClose() {}
  async setState() {}
  getState() {
    return {};
  }
}

function setIcon(el, name) {
  el.setAttribute("data-icon", name);
  // 测试用哨兵：模拟「图标字体被裁掉，setIcon 没生成 svg」的环境，验证文字兜底
  if (name === "__no_svg__") return;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("svg-icon");
  el.appendChild(svg);
}

function debounce(fn, wait, immediate) {
  let t = 0;
  const wrapped = (...args) => {
    window.clearTimeout(t);
    if (immediate && !t) fn(...args);
    t = window.setTimeout(() => {
      t = 0;
      if (!immediate) fn(...args);
    }, wait);
  };
  return wrapped;
}

// 只保留「把 markdown 塞进容器」这一层，测试不需要真正的渲染管线
const MarkdownRenderer = {
  render(app, markdown, el) {
    const div = document.createElement("div");
    div.className = "markdown-rendered-stub";
    div.textContent = markdown;
    el.appendChild(div);
    return Promise.resolve();
  },
};

/** 测试里一律按「老版本」处理：设置页走 display() */
function requireApiVersion() {
  return false;
}

/** 平台探测：测试默认当作 Windows 桌面版 */
const Platform = {
  isMobile: false,
  isDesktop: true,
  isMobileApp: false,
  isDesktopApp: true,
  isWin: true,
  isMacOS: false,
  isLinux: false,
  isIosApp: false,
  isAndroidApp: false,
};

class PluginSettingTab {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
    this.containerEl = document.createElement("div");
  }
  display() {}
}

/** 弹窗：open() 直接渲染，close() 清理，供更新说明 / 制作说明测试使用 */
class Modal {
  constructor(app) {
    this.app = app;
    this.contentEl = document.createElement("div");
    this.contentEl.className = "modal-content";
    document.body.appendChild(this.contentEl);
  }
  open() {
    this.contentEl.empty();
    this.onOpen && this.onOpen();
    (global.__modals = global.__modals || []).push(this);
  }
  close() {
    this.onClose && this.onClose();
    this.contentEl.remove();
  }
}

/** 联网请求：测试里默认失败（返回 404 响应），可用 global.__requestUrlHandler 覆盖 */
const requestUrl = async (params) => {
  const handler = global.__requestUrlHandler;
  if (handler) return handler(params);
  return {
    status: 404,
    text: "",
    json: null,
    arrayBuffer: new ArrayBuffer(0),
    headers: {},
  };
};

/** 链式 no-op：slider / toggle 这类只关心「不报错」的控件 */
function chainStub(extra) {
  const api = {
    setLimits: () => api,
    setValue: () => api,
    setDynamicTooltip: () => api,
    setPlaceholder: () => api,
    setDisabled: () => api,
    setButtonText: () => api,
    setCta: () => api,
    addOption: () => api,
    onChange: () => api,
    onClick: () => api,
    ...(extra || {}),
  };
  return api;
}

class Setting {
  constructor(containerEl) {
    this.containerEl = containerEl;
    this.settingEl = document.createElement("div");
    this.settingEl.className = "setting-item";
    this.nameEl = document.createElement("div");
    this.nameEl.className = "setting-item-name";
    this.descEl = document.createElement("div");
    this.descEl.className = "setting-item-description";
    this.controlEl = document.createElement("div");
    this.controlEl.className = "setting-item-control";
    this.settingEl.appendChild(this.nameEl);
    this.settingEl.appendChild(this.descEl);
    this.settingEl.appendChild(this.controlEl);
    containerEl.appendChild(this.settingEl);
  }
  setName(t) {
    this.nameEl.textContent = t;
    return this;
  }
  setDesc(t) {
    this.descEl.textContent = t;
    return this;
  }
  setClass() {
    return this;
  }
  setHeading() {
    this.settingEl.classList.add("setting-item-heading");
    this.descEl.remove();
    return this;
  }
  addSlider(cb) {
    const input = document.createElement("input");
    input.type = "range";
    this.controlEl.appendChild(input);
    if (cb) {
      let handler = null;
      const api = chainStub({
        sliderEl: input,
        setLimits: (min, max, step) => {
          input.min = String(min);
          input.max = String(max);
          input.step = String(step);
          return api;
        },
        setValue: (v) => {
          input.value = String(v);
          return api;
        },
        setDynamicTooltip: () => api,
        onChange: (fn) => {
          handler = fn;
          input.addEventListener("input", () => fn(Number(input.value)));
          return api;
        },
      });
      cb(api);
      input.__handler = () => handler && handler(Number(input.value));
    }
    return this;
  }
  addExtraButton(cb) {
    const btn = document.createElement("button");
    btn.className = "extra-button";
    this.controlEl.appendChild(btn);
    if (cb) {
      const api = chainStub({
        extraSettingsEl: btn,
        extraButtonEl: btn,
        setIcon: (name) => {
          btn.setAttribute("data-icon", name);
          btn.textContent = name;
          return api;
        },
        setTooltip: (t) => {
          btn.setAttribute("aria-label", t);
          btn.title = t;
          return api;
        },
        setDisabled: (v) => {
          btn.disabled = !!v;
          return api;
        },
        onClick: (fn) => {
          btn.addEventListener("click", () => fn());
          return api;
        },
      });
      cb(api);
    }
    return this;
  }
  addToggle(cb) {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "checkbox-container";
    this.controlEl.appendChild(input);
    if (cb) {
      let handler = null;
      const api = chainStub({
        toggleEl: input,
        setValue: (v) => {
          input.checked = !!v;
          return api;
        },
        setTooltip: () => api,
        onChange: (fn) => {
          handler = fn;
          input.addEventListener("change", () => fn(input.checked));
          return api;
        },
      });
      cb(api);
      input.__handler = () => handler && handler(input.checked);
    }
    return this;
  }
  addText(cb) {
    const input = document.createElement("input");
    this.controlEl.appendChild(input);
    if (cb) {
      let handler = null;
      const api = chainStub({
        inputEl: input,
        setValue: (v) => {
          input.value = v;
          return api;
        },
        setPlaceholder: (v) => {
          input.placeholder = v;
          return api;
        },
        onChange: (fn) => {
          handler = fn;
          input.addEventListener("input", () => fn(input.value));
          return api;
        },
      });
      cb(api);
      // 供测试直接改值
      input.__handler = () => handler && handler(input.value);
    }
    return this;
  }
  addDropdown(cb) {
    const select = document.createElement("select");
    this.controlEl.appendChild(select);
    if (cb) {
      const api = chainStub({
        selectEl: select,
        addOption: (value, label) => {
          const opt = document.createElement("option");
          opt.value = value;
          opt.textContent = label;
          select.appendChild(opt);
          return api;
        },
        addOptions: (map) => {
          for (const key of Object.keys(map)) {
            const opt = document.createElement("option");
            opt.value = key;
            opt.textContent = map[key];
            select.appendChild(opt);
          }
          return api;
        },
        setValue: (v) => {
          select.value = v;
          return api;
        },
        onChange: (fn) => {
          select.addEventListener("change", () => fn(select.value));
          return api;
        },
      });
      cb(api);
    }
    return this;
  }
  addButton(cb) {
    const btn = document.createElement("button");
    btn.className = "setting-btn";
    this.controlEl.appendChild(btn);
    if (cb) {
      const api = chainStub({
        buttonEl: btn,
        setButtonText: (t) => {
          btn.textContent = t;
          return api;
        },
        setTooltip: (t) => {
          btn.title = t;
          btn.setAttribute("aria-label", t);
          return api;
        },
        setDisabled: (v) => {
          btn.disabled = !!v;
          return api;
        },
        onClick: (fn) => {
          btn.addEventListener("click", () => fn());
          return api;
        },
      });
      cb(api);
    }
    return this;
  }
}

module.exports = {
  App,
  TFile,
  ItemView,
  WorkspaceLeaf,
  Scope,
  setIcon,
  debounce,
  MarkdownRenderer,
  Notice,
  Modal,
  requestUrl,
  PluginSettingTab,
  Setting,
  requireApiVersion,
  Platform,
  Component,
  Plugin: class {
    addChild(child) {
      return child;
    }
    removeChild() {}
  },
};
