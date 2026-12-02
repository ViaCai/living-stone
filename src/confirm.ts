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

/* ------------------------------------------------------------------ 重命名 */

export interface PromptOpts {
  title: string;
  /** 输入框上方的一行说明（放所在路径之类的上下文） */
  label?: string;
  initial?: string;
  placeholder?: string;
  confirmText?: string;
  /** 返回字符串 = 不通过并显示这句错误；返回 null = 通过 */
  validate?: (value: string) => string | null;
  onSubmit: (value: string) => void | Promise<void>;
}

/**
 * 单行输入弹窗（重命名用）。
 * 与 ConfirmModal 一样自己实现，不依赖未公开 API；回车提交、Esc 取消。
 */
export class PromptModal extends Modal {
  private input: HTMLInputElement | null = null;
  private errEl: HTMLElement | null = null;

  constructor(app: App, private opts: PromptOpts) {
    super(app);
  }

  onOpen() {
    this.contentEl.addClass("ls-prompt");
    this.contentEl.createDiv({ cls: "ls-confirm-title", text: this.opts.title });
    if (this.opts.label) this.contentEl.createDiv({ cls: "ls-confirm-msg", text: this.opts.label });

    const input = this.contentEl.createEl("input", {
      cls: "ls-prompt-input",
      attr: {
        type: "text",
        spellcheck: "false",
        placeholder: this.opts.placeholder ?? "",
      },
    });
    input.value = this.opts.initial ?? "";
    this.input = input;
    this.errEl = this.contentEl.createDiv({ cls: "ls-confirm-err" });

    const bar = this.contentEl.createDiv({ cls: "ls-confirm-bar" });
    const cancel = bar.createEl("button", { cls: "ls-confirm-btn ls-confirm-btn", text: "取消" });
    cancel.addEventListener("click", () => this.close());
    const ok = bar.createEl("button", {
      cls: "ls-confirm-btn ls-confirm-btn mod-cta",
      text: this.opts.confirmText || "确定",
    });
    ok.addEventListener("click", () => this.submit());
    input.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      this.submit();
    });

    // 打开时选中原名字（不含扩展名）：直接打字就能整体替换
    window.setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
  }

  private submit() {
    const value = (this.input?.value ?? "").trim();
    const bad = this.opts.validate?.(value) ?? (value ? null : "名字不能为空");
    if (bad) {
      this.errEl?.setText(bad);
      this.input?.focus();
      return;
    }
    this.close();
    void this.opts.onSubmit(value);
  }

  onClose() {
    this.contentEl.empty();
  }
}
