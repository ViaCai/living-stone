/* 二次确认弹窗：删除书籍 / 分类前必须让用户明确点一次。
   自己实现而不用内部 ConfirmModal，避免在手机端依赖未公开 API。 */

import { App, Modal } from "obsidian";

export interface ConfirmOpts {
  title: string;
  message: string;
  confirmText?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void;
}

export class ConfirmModal extends Modal {
  private settled = false;

  constructor(app: App, private opts: ConfirmOpts) {
    super(app);
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.createDiv({ cls: "ls-confirm-title", text: this.opts.title });
    contentEl.createDiv({ cls: "ls-confirm-msg", text: this.opts.message });
    const bar = contentEl.createDiv({ cls: "ls-confirm-bar" });

    const cancel = bar.createEl("button", { cls: "ls-confirm-btn", text: "取消" });
    cancel.addEventListener("click", () => this.close());

    const ok = bar.createEl("button", {
      cls: "ls-confirm-btn ls-confirm-btn" + (this.opts.danger ? " mod-warning" : " mod-cta"),
      text: this.opts.confirmText || "确定",
    });
    ok.addEventListener("click", () => {
      this.settled = true;
      this.close();
      void this.opts.onConfirm();
    });
  }

  onClose() {
    if (!this.settled) this.opts.onCancel?.();
    this.contentEl.empty();
  }
}
