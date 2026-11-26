import type { App } from "obsidian";

/**
 * 极简运行时日志：写进库根的「Living Stone-调试.log」。
 * 只在排查「标签页空白」这类真机才复现的问题时用，出问题能直接看文件，不用靠猜。
 */
const LOG_PATH = "Living Stone-调试.log";

let app: App | null = null;
let queue: string[] = [];
let timer = 0;
let enabled = true;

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

export function setDebugEnabled(on: boolean) {
  enabled = on;
}

export function dlog(msg: string) {
  const line = `${new Date().toISOString().slice(11, 23)}  ${msg}`;
  // 同时打到控制台，方便用户在开发者工具里也能看到
  console.log("[Living Stone]", msg);
  if (!enabled) return;
  queue.push(line);
  if (!timer) timer = window.setTimeout(flush, 250);
}

function flush() {
  timer = 0;
  if (!app || !queue.length) return;
  const text = queue.join("\n") + "\n";
  queue = [];
  void (async () => {
    try {
      await app!.vault.adapter.append(LOG_PATH, text);
    } catch {
      try {
        await app!.vault.adapter.write(LOG_PATH, text);
      } catch (e) {
        console.warn("[Living Stone] 日志写入失败", e);
      }
    }
  })();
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
