import { Modal, Notice } from "obsidian";
import { LS_BRAND } from "./brand.js";
import { LS_CHANGELOG } from "./changelog.js";
import { LS_ONBOARD_QUICK } from "./guide.js";
import { LsChangelogModal } from "./changelog-modal.js";

// Living Stone EPUB 版从旧版 Markdown 阅读器（1.1.24 及更早）升级时，
// 不保留旧版设置与阅读数据；只清理插件目录内的旧数据文件和 data.json 中的旧设置，
// 绝不触碰库里的 .md 书籍与用户笔记。
const LEGACY_FILES = [
  "history.json",
  "reading-now.json",
  "library-index.json",
  "marks-cache.json",
];

// 旧版设置中独有的字段（不含 fontSize / lineHeight：这两项与新版重名，
// 不能单独作为判定依据）。命中任意一项即认定为旧版 Markdown 阅读器的 data.json。
const LEGACY_SETTING_KEYS = [
  "dataRoot", "dataRoots", "dataRootNames", "paragraphGap", "contentWidth",
  "fullWidth", "lineNumbers", "indent", "tocVisible", "railDots",
  "outlineFontSize", "outlineKeepOpen", "outlineFullTitle", "outlineDivider",
  "noteBold", "noteStrike", "statusChars", "statusOverall", "statusChapter",
  "historyLimit", "searchScopes", "ignoreFolders", "ignoreBooks", "readingNow",
  "coverSize", "expanded", "treeInitialized", "rootGroupsInitialized",
  "autoCheckUpdate", "lastVersion", "lastUpdateCheckAt", "dismissedVersion",
  "onboardingDone", "reading", "recent", "libraryIndex", "marksCache",
];

export function lsIsLegacyData(d) {
  if (!d || typeof d !== "object") return false;
  const s = d.settings && typeof d.settings === "object" ? d.settings : null;
  if (s && LEGACY_SETTING_KEYS.some((k) => Object.prototype.hasOwnProperty.call(s, k))) return true;
  return LEGACY_SETTING_KEYS.some((k) => Object.prototype.hasOwnProperty.call(d, k));
}

// 在 loadAll() 读取 data.json 之后调用。返回 null 表示不是旧版升级，无需清理。
export async function lsCleanLegacyData(app, pluginDir, data) {
  const ad = app && app.vault && app.vault.adapter;
  if (!ad) return null;
  const legacySettings = lsIsLegacyData(data);
  const dir = String(pluginDir || "").replace(/\/+$/, "");
  const base = dir ? `${dir}/` : "";
  const exists = [];
  for (const name of LEGACY_FILES) {
    const p = base + name;
    try {
      if (await ad.exists(p)) exists.push(name);
    } catch (e) {
      console.warn("Living Stone: legacy data check failed", p, e);
    }
  }
  if (!legacySettings && !exists.length) return null;
  const removed = [];
  for (const name of exists) {
    const p = base + name;
    try {
      await ad.remove(p);
      removed.push(name);
    } catch (e) {
      console.warn("Living Stone: legacy data removal failed", p, e);
    }
  }
  return { settings: legacySettings, removed };
}

// 升级成功后告知：旧数据已清理；库中的旧 .md 书籍不会被自动删除，可自行删除。
export class LsLegacyUpgradeModal extends Modal {
  constructor(app, plugin, info, OnboardingModal) {
    super(app);
    this.plugin = plugin;
    this.info = info || { settings: false, removed: [] };
    this.OnboardingModal = OnboardingModal || null;
  }

  onOpen() {
    this.modalEl.addClass("ls-upgrade-modal");
    const c = this.contentEl;
    c.empty();
    const info = this.info;
    const ver = (this.plugin && this.plugin.manifest && this.plugin.manifest.version) || "";
    const entry = (LS_CHANGELOG || [])[0] || null;

    c.createDiv({ cls: "ls-up-title", text: "已升级为 EPUB 阅读器" });
    c.createDiv({ cls: "ls-up-sub", text: `${LS_BRAND.name} ${ver} · 旧版 Markdown 阅读功能已移除，数据已重新开始` });

    // 1. 升级结果与旧数据清理告知
    const box = c.createDiv("ls-up-box");
    box.createDiv({ cls: "ls-up-head", text: "旧版数据已清理" });
    box.createEl("p", {
      text: "升级成功后不再保留旧版 Markdown 阅读器的设置与阅读数据，已自动清理 data.json 中的旧设置"
        + (info.removed && info.removed.length ? `，以及 ${info.removed.join("、")}` : "")
        + "。这些旧数据不会被新版本读取或恢复。",
    });
    box.createEl("p", {
      text: "旧的 .md 书籍可以自行删除：库里原有的 .md 文件不会被自动删除，新版本也不再读取它们，确认不再需要后可自行删除。若计划回退到旧版 1.1.24，请先保留 .md 书籍与旧版程序 / data.json 备份（见 README 与 docs/UPSTREAM.md）。",
    });

    // 2. 新版更新说明：直接取自自有更新日志，确保与「更新内容」弹窗一致
    if (entry) {
      const notes = c.createDiv("ls-up-sec");
      const title = notes.createDiv("ls-up-sec-title");
      title.createSpan({ text: "新版更新说明" });
      title.createSpan({ cls: "ls-up-sec-ver", text: `${entry.version} · ${entry.title || ""} · ${entry.date || ""}` });
      if (entry.summary) notes.createEl("p", { cls: "ls-up-desc", text: entry.summary });
      const list = notes.createEl("ul", { cls: "ls-up-list" });
      for (const b of entry.bullets || []) list.createEl("li", { text: b });
    }

    // 3. 新版使用指导：与插件内「使用指南」共用同一份快速导览内容
    const quick = (LS_ONBOARD_QUICK || []).filter((s) => s.title !== "开始阅读");
    if (quick.length) {
      const guide = c.createDiv("ls-up-sec");
      guide.createDiv({ cls: "ls-up-sec-title", text: "新版使用指导" });
      const list = guide.createEl("ul", { cls: "ls-up-guide" });
      for (const s of quick) {
        const li = list.createEl("li");
        li.createDiv({ cls: "ls-up-guide-title", text: `${s.emoji || "•"} ${s.title}` });
        for (const para of s.body || []) li.createEl("p", { text: para });
      }
      guide.createEl("p", {
        cls: "ls-up-desc",
        text: "设置入口：Obsidian 齿轮 → Living Stone；完整分步说明见「设置 → 关于 → 插件使用指南」。",
      });
    }

    const foot = c.createDiv("ls-up-foot");
    foot.createEl("button", { cls: "mod-cta", text: "开始阅读" }).addEventListener("click", () => this.close());
    if (this.OnboardingModal) {
      foot.createEl("button", { text: "打开完整使用指南" }).addEventListener("click", () => {
        this.close();
        new this.OnboardingModal(this.app, this.plugin).open();
      });
    }
    foot.createEl("button", { text: "查看更新历史" }).addEventListener("click", () => {
      this.close();
      new LsChangelogModal(this.app, this.plugin).open();
    });
  }
}

export function lsNotifyLegacyCleanup(info) {
  const removed = info && info.removed && info.removed.length ? `（${info.removed.join("、")}）` : "";
  new Notice(`Living Stone 已升级：旧版数据已清理${removed}；旧的 .md 书籍可自行删除`, 10000);
}
