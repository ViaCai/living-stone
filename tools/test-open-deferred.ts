/**
 * 复现「点书库/检索结果后新标签页空白」的几种真实生命周期，
 * 验证 mountReader 在延迟视图、state 未透传、跨模块实例下都能把正文渲染出来。
 *
 * 这几条都是纯 jsdom 下跑，不依赖 Obsidian 本体。
 */
import LivingStonePlugin from "../src/main";
import { ReaderView, VIEW_TYPE_READER } from "../src/views/reader";

let fails = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log(`PASS  ${name}${detail ? "  " + detail : ""}`);
  else {
    fails++;
    console.log(`FAIL  ${name}${detail ? "  " + detail : ""}`);
  }
}

const BOOKS = [
  { path: "02 资源/03 书库/07 书报/1000福音类/1001 到底有没有神.md", title: "到底有没有神", cat: "07 书报", group: "1000福音类" },
  { path: "02 资源/03 书库/04 倪集/属灵人上册.md", title: "属灵人上册", cat: "04 倪集", group: "" },
];

const MD = "# 第一章 开头\n\n神就是爱。神爱世人。\n\n## 一 小节\n\n正文一段。\n";

function mkLibrary() {
  const byPath = new Map(BOOKS.map((b) => [b.path, b]));
  return {
    books: BOOKS,
    byPath,
    root: "02 资源/03 书库",
    empty: false,
    read: async () => MD,
    build: () => BOOKS,
    isCacheValid: () => true,
    toRecord: () => ({ version: 3, root: "02 资源/03 书库", books: BOOKS, stamps: {} }),
    scopeNodes: () => [],
    booksInScope: () => BOOKS,
  };
}

function mkApp() {
  const workspace: any = {
    onLayoutReady: () => {},
    getLeavesOfType: () => [],
    revealLeaf: () => {},
    getLeaf: () => null,
    on: () => ({}) as any,
  };
  return {
    workspace,
    vault: { on: () => ({}) as any, getFiles: () => [], adapter: {} },
    metadataCache: { getFirstLinkpathDest: () => null },
  };
}

function mkPlugin() {
  // 不跑 onload，直接给足依赖，专注验证打开链路
  const plugin: any = new LivingStonePlugin();
  plugin.app = mkApp();
  plugin.library = mkLibrary();
  plugin.settings = { ...(plugin.settings ?? {}) };
  plugin.settings.dataRoot = "02 资源/03 书库";
  plugin.settings.tocVisible = true;
  plugin.rememberRecent = () => {};
  plugin.saveSettings = async () => {};
  return plugin;
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** 让 workspace 的 getLeaf / getLeavesOfType 指向测试用的假 leaf */
function wire(plugin: any, leaf: any) {
  plugin.app.workspace.getLeaf = () => leaf;
  plugin.app.workspace.getLeavesOfType = () => [];
}

// ---------------------------------------------------------------- 1. state 透传
async function caseStatePassed() {
  const plugin = mkPlugin();
  const leaf: any = { app: plugin.app, view: null };
  wire(plugin, leaf);

  leaf.setViewState = async (state: any) => {
    const v: any = new ReaderView(leaf as any, plugin); // 工厂：直接建视图
    leaf.view = v;
    if (state.state) await v.setState(state.state, {});
  };

  const view: any = await plugin.openInNewTab(BOOKS[0]);
  await tick(20);
  const el = leaf.view.contentEl;
  check("① state 透传：有正文容器", !!el.querySelector(".lsr-main"));
  check("① state 透传：正文已渲染", el.textContent.includes("神就是爱"));
  check("① state 透传：标题正确", el.textContent.includes("到底有没有神"));
  void view;
}

// ---------------------------------------------------------------- 2. 延迟视图 + 不传 state
async function caseDeferredNoState() {
  const plugin = mkPlugin();
  const leaf: any = { app: plugin.app, view: { getViewType: () => "empty", app: plugin.app } };
  wire(plugin, leaf);

  // setViewState 只登记，视图要到下一帧才真正创建（模拟 Obsidian 延迟视图）
  leaf.setViewState = async () => {
    setTimeout(() => {
      leaf.view = new ReaderView(leaf as any, plugin);
      void leaf.view.onOpen();
    }, 5);
  };

  await plugin.openInNewTab(BOOKS[1]);
  await tick(60);
  const el = leaf.view.contentEl;
  check("② 延迟视图：最终渲染出正文", !!el.querySelector(".lsr-main") && el.textContent.includes("神就是爱"));
  check("② 延迟视图：标题正确", el.textContent.includes("属灵人上册"));
}

// ---------------------------------------------------------------- 3. 跨模块实例（instanceof 假阴）
async function caseForeignInstance() {
  const plugin = mkPlugin();
  const leaf: any = { app: plugin.app, view: null };
  wire(plugin, leaf);

  leaf.setViewState = async (state: any) => {
    const real: any = new ReaderView(leaf as any, plugin);
    // 造一个「看着像阅读器、但不是同一个类」的对象，模拟插件模块被重复加载
    leaf.view = Object.create(real);
    leaf.view.getViewType = () => VIEW_TYPE_READER;
    leaf.view.open = real.open.bind(real);
    leaf.view.getState = real.getState.bind(real);
    if (state.state) await real.setState(state.state, {});
  };

  await plugin.openInNewTab(BOOKS[0]);
  await tick(30);
  const realView: any = Object.getPrototypeOf(leaf.view);
  check("③ instanceof 不再拦路：正文渲染成功", realView.contentEl.textContent.includes("神就是爱"));
}

// ---------------------------------------------------------------- 4. open() 自愈
async function caseSelfHeal() {
  const plugin = mkPlugin();
  const leaf: any = { app: plugin.app, view: null };
  wire(plugin, leaf);
  leaf.setViewState = async () => {
    leaf.view = new ReaderView(leaf as any, plugin);
  };
  await plugin.openInNewTab(BOOKS[0]);
  await tick(10);
  const view: any = leaf.view;
  // 模拟视图重新挂载把 contentEl 清空
  view.contentEl.empty();
  await tick(200);
  check("④ contentEl 被清空后自动补渲染", !!view.contentEl.querySelector(".lsr-main"));
}

async function main() {
  await caseStatePassed();
  await caseDeferredNoState();
  await caseForeignInstance();
  await caseSelfHeal();
  console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`);
  process.exit(fails === 0 ? 0 : 1);
}

void main();
