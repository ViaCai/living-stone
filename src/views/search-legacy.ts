import { ItemView, WorkspaceLeaf } from "obsidian";
import type LivingStonePlugin from "../main";

/**
 * 旧版右侧「检索」侧栏的占位视图。
 * 检索已并入左侧书库栏，这里只负责给已经在工作区里留下旧叶子的用户一句提示，
 * 插件在布局就绪后会主动 detach 这些叶子。
 */
export const VIEW_TYPE_SEARCH = "living-stone-search";

export class LegacySearchView extends ItemView {
  private plugin: LivingStonePlugin;

  constructor(leaf: WorkspaceLeaf, plugin: LivingStonePlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_SEARCH;
  }

  getDisplayText(): string {
    return "检索";
  }

  getIcon(): string {
    return "search";
  }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("ls-legacy");
    root.createDiv({ cls: "ls-legacy-title", text: "检索已合并到左侧书库栏" });
    root.createDiv({
      cls: "ls-legacy-tip",
      text: "左侧栏的「搜索」分页就是全文检索，点开书库栏上方的「搜索」即可。",
    });
    const btn = root.createEl("button", { cls: "ls-legacy-btn", text: "打开书库侧栏" });
    btn.addEventListener("click", () => {
      void this.plugin.activateLibrary();
      this.leaf.detach();
    });
  }
}
