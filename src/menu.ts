import { setPluginIcon } from "./icons";

export interface PopupItem {
  icon?: string;
  label: string;
  /** 行末的次要说明，如「134 篇」，右对齐、浅色，不挤占标题 */
  hint?: string;
  /** 忽略、隐藏这类不可逆操作标红 */
  danger?: boolean;
  /** 在这一项之前加一条分隔线，把危险操作和常用操作分开 */
  sep?: boolean;
  onClick: () => void | Promise<void>;
}

let openPop: HTMLElement | null = null;

function onOutside(ev: MouseEvent) {
  if (openPop && !openPop.contains(ev.target as Node)) closePopup();
}

function onKey(ev: KeyboardEvent) {
  if (ev.key === "Escape") closePopup();
}

export function closePopup() {
  if (!openPop) return;
  openPop.remove();
  openPop = null;
  activeDocument.removeEventListener("mousedown", onOutside, true);
  activeDocument.removeEventListener("keydown", onKey, true);
  window.removeEventListener("resize", closePopup);
}

/**
 * 贴在按钮旁边的就地菜单。
 * 不用 Obsidian 的 Menu：侧栏是 overflow:hidden 的，原生菜单在某些窗口下会被裁掉，
 * 自己挂在 body 上再用 fixed 定位，位置可控、样式也和书库统一。
 *
 * title 是这条菜单操作的对象（书名 / 分类名），subtitle 是它的来路（分类 / 库内路径），
 * 两行都做省略号，长名字不会把菜单撑宽。
 */
export function showPopup(
  anchor: HTMLElement,
  items: PopupItem[],
  title?: string,
  subtitle?: string
): void {
  closePopup();
  if (!items.length) return;

  const pop = activeDocument.body.createDiv({ cls: "ls-pop" });
  openPop = pop;

  if (title) {
    const head = pop.createDiv({ cls: "ls-pop-head" });
    head.createDiv({ cls: "ls-pop-title", text: title });
    if (subtitle) head.createDiv({ cls: "ls-pop-sub", text: subtitle });
  }

  const list = pop.createDiv({ cls: "ls-pop-list" });
  for (const item of items) {
    if (item.sep) list.createDiv({ cls: "ls-pop-hr" });
    const row = list.createEl("button", {
      cls: "ls-pop-item" + (item.danger ? " is-danger" : ""),
      attr: { type: "button" },
    });
    setPluginIcon(row.createSpan({ cls: "ls-pop-ic" }), item.icon ?? "dot", "·");
    row.createSpan({ cls: "ls-pop-label", text: item.label });
    if (item.hint) row.createSpan({ cls: "ls-pop-hint", text: item.hint });
    row.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closePopup();
      void item.onClick();
    });
  }

  // 定位：右对齐按钮，下面放不开就翻到上面；左右都夹回视口内
  const rect = anchor.getBoundingClientRect();
  const box = pop.getBoundingClientRect();
  const vw = activeDocument.documentElement.clientWidth || window.innerWidth;
  const vh = activeDocument.documentElement.clientHeight || window.innerHeight;
  let left = rect.right - box.width;
  left = Math.max(6, Math.min(left, vw - box.width - 6));
  let top = rect.bottom + 4;
  if (top + box.height > vh - 6) top = Math.max(6, rect.top - box.height - 4);
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;

  window.setTimeout(() => {
    activeDocument.addEventListener("mousedown", onOutside, true);
    activeDocument.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", closePopup);
  }, 0);
}
