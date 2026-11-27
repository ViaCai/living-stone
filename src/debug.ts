import type { Plugin } from "obsidian";

/**
 * 极简运行时日志：只输出到开发者工具的控制台，不创建、不写入任何文件。
 *
 * 默认关闭，排查问题时在 Console 里执行：
 *   localStorage.setItem("living-stone-debug", "1")
 * 然后重载 Obsidian。排查完执行 removeItem 并重载即恢复安静。
 */
const DEBUG_FLAG = "living-stone-debug";

let enabled = readFlag();

function readFlag(): boolean {
  try {
    return window.localStorage.getItem(DEBUG_FLAG) === "1";
  } catch {
    return false;
  }
}

/** 注册全局错误钩子；用 plugin.registerDomEvent 注册，卸载插件时自动解绑 */
export function initDebug(plugin: Plugin) {
  plugin.registerDomEvent(window, "unhandledrejection", (ev: PromiseRejectionEvent) => {
    const reason: unknown = ev.reason;
    const text = reason instanceof Error ? (reason.stack ?? reason.message) : String(reason);
    dlog(`UNHANDLED REJECTION: ${text}`);
  });
  plugin.registerDomEvent(window, "error", (ev: ErrorEvent) => {
    dlog(`WINDOW ERROR: ${ev.message} @ ${ev.filename}:${ev.lineno}`);
  });
  dlog("========= 会话开始 =========");
}

/** 运行时开关；写入 localStorage，重载后仍生效 */
export function setDebugEnabled(on: boolean) {
  enabled = on;
  try {
    if (on) window.localStorage.setItem(DEBUG_FLAG, "1");
    else window.localStorage.removeItem(DEBUG_FLAG);
  } catch {
    /* localStorage 不可用时只影响本次会话 */
  }
}

export function isDebugEnabled(): boolean {
  return enabled;
}

export function dlog(msg: string) {
  if (!enabled) return;
  console.debug("[Living Stone]", msg);
}

/** 把 DOM 元素的现场概括成一行，避免日志里塞整个节点树 */
export function describeEl(el: Element | null | undefined): string {
  if (!el) return "null";
  try {
    return `tag=${el.tagName} cls=${el.className} children=${el.childElementCount} connected=${el.isConnected}`;
  } catch {
    return "unreadable";
  }
}
