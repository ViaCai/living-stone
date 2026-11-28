import { setPluginIcon } from "./icons";

/**
 * 把文本中的关键词包成 <mark>，不用 innerHTML。
 * 多个关键词各自标出，重叠区间只画一次；书库筛选和检索结果共用同一套高亮。
 */
export function appendHit(el: HTMLElement, text: string, query: string) {
  const terms = String(query ?? "")
    .trim()
    .split(/[\s\u3000]+/)
    .filter(Boolean)
    .map((t) => t.toLowerCase());
  if (!terms.length) {
    el.setText(text);
    return;
  }
  const low = text.toLowerCase();
  const ranges: [number, number][] = [];
  for (const term of terms) {
    let from = 0;
    while (from <= low.length - term.length) {
      const i = low.indexOf(term, from);
      if (i < 0) break;
      ranges.push([i, i + term.length]);
      from = i + term.length;
    }
  }
  if (!ranges.length) {
    el.setText(text);
    return;
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start < cursor) continue;
    if (start > cursor) el.appendText(text.slice(cursor, start));
    el.createEl("mark", { cls: "ls-hit", text: text.slice(start, end) });
    cursor = end;
  }
  if (cursor < text.length) el.appendText(text.slice(cursor));
}

/**
 * 给输入框挂一个「一键清空」按钮。
 *
 * - 有内容才显示，空的时候占位但不可见，避免输入时输入框宽度跳动；
 * - 点击后清空 value，并派发一次 input 事件，让输入框原有的筛选/检索逻辑照常跑，
 *   调用方不用再单独写一遍清空处理；
 * - 代码里主动改 value（比如切换子页换词）时不会触发 input，返回的 sync 用来手动刷新。
 */
export function attachClearButton(parent: HTMLElement, input: HTMLInputElement): () => void {
  const btn = parent.createEl("button", {
    cls: "ls-input-clear",
    attr: { type: "button", "aria-label": "清空", title: "清空" },
  });
  const ic = btn.createSpan({ cls: "ls-input-clear-ic" });
  setPluginIcon(ic, "x", "×");

  const sync = () => {
    btn.toggleClass("is-shown", input.value.length > 0);
  };
  sync();

  input.addEventListener("input", sync);
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!input.value) return;
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  });

  return sync;
}
