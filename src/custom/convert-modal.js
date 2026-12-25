import { Modal, Notice } from "obsidian";

// 由 main.js 注入宿主能力，避免本模块反向依赖上游主文件。
let host = { copy: null, createNote: null };
export function lsSetConvertHost(next) {
  host = { ...host, ...(next || {}) };
}
export function lsGetConvertHost() {
  return host;
}

// 选区繁简互转结果弹窗：只展示转换结果，不改动 EPUB 原文与已存高亮。
export class LsConvertModal extends Modal {
  constructor(app, text, mode, result, onNote) {
    super(app);
    this.text = text || "";
    this.mode = mode;
    this.result = result || "";
    this.onNote = onNote || null;
  }

  onOpen() {
    this.modalEl.addClass("ls-conv-modal");
    const c = this.contentEl;
    c.empty();
    c.createDiv({ cls: "ls-conv-title", text: "繁体简体互转" });
    c.createDiv({
      cls: "ls-conv-sub",
      text: this.mode === "s" ? "繁体 → 简体" : "简体 → 繁体"
    });

    const src = c.createDiv("ls-conv-block");
    src.createDiv({ cls: "ls-conv-label", text: "原文" });
    src.createEl("div", { cls: "ls-conv-orig", text: this.text });

    const out = c.createDiv("ls-conv-block");
    out.createDiv({ cls: "ls-conv-label", text: "转换结果" });
    const area = out.createEl("textarea", { cls: "ls-conv-out" });
    area.value = this.result;
    area.readOnly = true;
    area.rows = Math.min(12, Math.max(3, this.result.split("\n").length + 1));

    const foot = c.createDiv("ls-conv-foot");
    foot.createEl("button", { cls: "mod-cta", text: "复制结果" }).addEventListener("click", async () => {
      if (host.copy) {
        const ok = await host.copy(this.result);
        new Notice(ok ? "已复制转换结果" : "复制失败，请手动选中复制");
      }
    });
    foot.createEl("button", { text: "作为笔记创建" }).addEventListener("click", () => {
      if (this.onNote) this.onNote(this.result);
      else if (host.createNote) host.createNote(this.result);
      this.close();
    });
    foot.createEl("button", { text: "关闭" }).addEventListener("click", () => this.close());
  }
}
