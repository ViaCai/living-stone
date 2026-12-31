import { Modal } from "obsidian";
import { LS_CHANGELOG } from "./changelog.js";
import { LS_BRAND } from "./brand.js";

// Living Stone 更新说明弹窗：默认展示当前版本说明，可进入更新历史逐条查看。
export class LsChangelogModal extends Modal {
  // 由 lsInstallShell 注入自有引导弹窗与图文更新弹窗，避免自定义模块与 main.js 循环依赖
  static guideModal = null;
  static whatsNewModal = null;
  static whatsNewReleases = [];

  static setGuideModal(ModalClass) {
    LsChangelogModal.guideModal = ModalClass || null;
  }

  static setWhatsNewModal(ModalClass, releases) {
    LsChangelogModal.whatsNewModal = ModalClass || null;
    LsChangelogModal.whatsNewReleases = releases || [];
  }

  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this.view = "current";
    this.selected = null;
  }

  onOpen() {
    this.modalEl.addClass("ls-changelog-modal");
    this._render();
  }

  onClose() {
    super.onClose();
    // 升级弹窗关闭后放行排在其后的启动流程（例如重开上次阅读的书）
    if (this.plugin) {
      this.plugin._wnModalOpen = false;
      const next = this.plugin._afterWhatsNew;
      this.plugin._afterWhatsNew = null;
      if (next) next();
    }
  }

  _render() {
    const c = this.contentEl;
    c.empty();
    const entries = LS_CHANGELOG || [];
    const current = entries[0];
    const head = c.createDiv("ls-cl-head");
    head.createDiv({ cls: "ls-cl-title", text: `${LS_BRAND.name} 更新说明` });
    if (this.view === "current" && current) {
      head.createDiv({ cls: "ls-cl-ver", text: current.version });
    }

    if (this.view === "history") {
      this._renderHistory(c, entries);
    } else if (this.view === "detail" && this.selected) {
      this._renderEntry(c, this.selected, () => {
        this.view = "history";
        this.selected = null;
        this._render();
      });
    } else if (current) {
      this._renderEntry(c, current, null);
    } else {
      c.createDiv({ cls: "ls-cl-empty", text: "暂无更新说明。" });
    }
    this._renderFoot(c);
  }

  _renderFoot(c) {
    const foot = c.createDiv("ls-cl-foot");
    const ModalClass = LsChangelogModal.whatsNewModal;
    const releases = LsChangelogModal.whatsNewReleases || [];
    if (ModalClass && releases.length) {
      foot.createEl("button", { cls: "mod-cta", text: "新功能图文" }).addEventListener("click", () => {
        this.close();
        new ModalClass(this.app, this.plugin, releases, null).open();
      });
    }
    // 常驻入口：任何视图下都能一键回到插件使用指南
    foot.createEl("button", { text: "插件使用指南" }).addEventListener("click", () => {
      const Guide = LsChangelogModal.guideModal;
      if (Guide) new Guide(this.app, this.plugin).open();
      else window.open(LS_BRAND.guide, "_blank");
    });
    foot.createEl("button", { cls: "mod-cta", text: this.view === "current" ? "查看更新历史" : "返回当前版本" })
      .addEventListener("click", () => {
        this.view = this.view === "current" ? "history" : "current";
        this.selected = null;
        this._render();
      });
    foot.createEl("button", { text: "查看 GitHub Releases" }).addEventListener("click", () => {
      window.open(LS_BRAND.changelog, "_blank");
    });
  }

  _renderEntry(c, entry, back) {
    if (back) {
      c.createEl("button", { cls: "ls-cl-back", text: "← 返回更新历史" }).addEventListener("click", back);
    }
    const wrap = c.createDiv("ls-cl-entry");
    const title = c.createDiv("ls-cl-entry-title");
    title.createSpan({ cls: "ls-cl-entry-ver", text: entry.version });
    if (entry.title) title.createSpan({ cls: "ls-cl-entry-tag", text: entry.title });
    title.createSpan({ cls: "ls-cl-entry-date", text: entry.date });
    if (entry.summary) wrap.createEl("p", { cls: "ls-cl-summary", text: entry.summary });
    if (entry.bullets && entry.bullets.length) {
      const ul = wrap.createEl("ul", { cls: "ls-cl-list" });
      for (const b of entry.bullets) ul.createEl("li", { text: b });
    }
  }

  _renderHistory(c, entries) {
    c.createEl("button", { cls: "ls-cl-back", text: "← 返回当前版本" }).addEventListener("click", () => {
      this.view = "current";
      this._render();
    });
    const list = c.createDiv("ls-cl-history");
    if (!entries.length) {
      list.createDiv({ cls: "ls-cl-empty", text: "暂无更新历史。" });
      return;
    }
    for (const e of entries) {
      const row = list.createDiv("ls-cl-row");
      row.createSpan({ cls: "ls-cl-row-ver", text: e.version });
      row.createSpan({ cls: "ls-cl-row-date", text: e.date });
      row.createSpan({ cls: "ls-cl-row-summary", text: e.title || e.summary || "" });
      row.setAttribute("role", "button");
      row.addEventListener("click", () => {
        this.view = "detail";
        this.selected = e;
        this._render();
      });
    }
  }
}
