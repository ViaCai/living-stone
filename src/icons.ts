import { setIcon } from "obsidian";

/**
 * 图标按钮统一走 Obsidian 原生 setIcon()——这正是本库其它插件
 * （Bible Search & Reader 等）在所有端都能正常显示按钮的做法。
 *
 * 之前这里自造了一整套 SVG 路径表 + createElementNS + CSS mask + :has() 兜底，
 * 反而偏离了原生实现，越修越复杂。现在只保留一层极薄的兜底：
 * setIcon 后如果元素里没有 svg（极少数环境会裁掉图标字体），就把文字写进去，
 * 保证按钮永远不会是一个空白方块。各端外观因此完全一致。
 *
 * @param el       按钮或图标容器
 * @param name     Obsidian 内置 lucide 图标名
 * @param fallback 取不到图标时显示的文字符号，如 "↺" / "设置"
 */
export function setPluginIcon(el: HTMLElement, name: string, fallback: string): void {
  let hasIcon = false;
  try {
    setIcon(el, name);
  } catch (_e) {
    /* 取不到图标时走文字兜底 */
  }
  try {
    hasIcon = !!(el.querySelector && el.querySelector("svg"));
  } catch (_e) {
    /* 忽略：没有 DOM 查询能力时按无图标处理 */
  }
  if (!hasIcon) {
    el.setText(fallback);
    // 标记一下：文字比图标宽，CSS 会把这类按钮从固定 28px 改成按内容撑开
    el.addClass("ls-icon-fallback");
  }
}
