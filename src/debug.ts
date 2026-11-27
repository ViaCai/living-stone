import type { App } from "obsidian";

/**
 * 极简运行时日志：开启后写进库根的「Living Stone-调试.log」。
 *
 * 默认关闭：早期排查「标签页空白」时是永久开启的，结果每个用户的仓库根目录都会
 * 多出一个日志文件，还会无限增长。现在改成显式开启：
 *
 *   打开开发者工具（Ctrl/Cmd+Shift+I），在 Console 里执行
 *   localStorage.setItem("living-stone-debug", "1")
 *   然后重载 Obsidian。排查完执行 removeItem 并重载即恢复安静。
 *
 * 即使开启，文件也有大小上限，超过就清空重写，不会把仓库撑大。
 */
const LOG_PATH = "Living Stone-调试.log";
const DEBUG_FLAG = "living-stone-debug";
/** 日志文件上限 256KB：调试够用，又不会无限增长 */
const MAX_BYTES = 256 * 1024;

let app: App | null = null;
let queue: string[] = [];
let timer = 0;
let enabled = readFlag();

function readFlag(): boolean {
  try {
    return window.localStorage.getItem(DEBUG_FLAG) === "1";
  } catch {
    return false;
  }
}

export function initDebug(a: App) {
  app = a;
  // 捕获未处理的 Promise 异常，这类错误最容易表现为「一片空白」
  window.addEventListener("unhandledrejection", (ev) => {
    const r = ev.reason;
    dlog(`UNHANDLED REJECTION: ${r?.stack ?? r?.message ?? String(r)}`);
  });
  window.addEventListener("error", (ev) => {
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
  const line = `${new Date().toISOString().slice(11, 23)}  ${msg}`;
  // 同时打到控制台，方便在开发者工具里也能看到
  console.log("[Living Stone]", msg);
  queue.push(line);
  if (!timer) timer = window.setTimeout(flush, 250);
}

async function flush() {
  timer = 0;
  if (!app || !queue.length) return;
  const text = queue.join("\n") + "\n";
  queue = [];
  try {
    const stat = await app.vault.adapter.stat(LOG_PATH);
    if (stat && stat.size + text.length > MAX_BYTES) await app.vault.adapter.write(LOG_PATH, "");
    await app.vault.adapter.append(LOG_PATH, text);
  } catch {
    try {
      await app.vault.adapter.write(LOG_PATH, text);
    } catch (e) {
      console.warn("[Living Stone] 日志写入失败", e);
    }
  }
}

export function clearLog() {
  queue = [];
  if (!app) return;
  void app.vault.adapter.write(LOG_PATH, "");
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
