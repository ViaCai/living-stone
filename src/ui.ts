import { setPluginIcon } from "./icons";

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
