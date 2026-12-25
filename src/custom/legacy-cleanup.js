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

// 升级告知弹窗：沿用使用指南的翻页交互（上一页 / 下一页 / 圆点 / 左右方向键），
// 逐页依次展示「旧数据清理结果 → 新版更新说明 → 新版使用指导」，
// 其中使用指导直接复用插件指南的快速导览，一页一页翻阅。
const NOTES_PER_PAGE = 4;

export class LsLegacyUpgradeModal extends Modal {
  constructor(app, plugin, info, OnboardingModal) {
    super(app);
    this.plugin = plugin;
    this.info = info || { settings: false, removed: [] };
    this.OnboardingModal = OnboardingModal || null;
    this.idx = 0;
    this.pages = [];
  }

  _buildPages() {
    const info = this.info;
    const ver = (this.plugin && this.plugin.manifest && this.plugin.manifest.version) || "";
    const entry = (LS_CHANGELOG || [])[0] || null;
    const pages = [];

    // 1. 升级结果与旧数据清理告知
    pages.push({
      section: "升级告知 · 旧数据清理",
      emoji: "🎉",
      title: "已升级为 EPUB 阅读器",
      tone: "warn",
      body: [
        `${LS_BRAND.name} ${ver} · 旧版 Markdown 阅读功能已移除，数据已重新开始。`,
        "旧版数据已清理：升级成功后不再保留旧版 Markdown 阅读器的设置与阅读数据，已自动清理 data.json 中的旧设置"
          + (info.removed && info.removed.length ? `，以及 ${info.removed.join("、")}` : "")
          + "。这些旧数据不会被新版本读取或恢复。",
        "旧的 .md 书籍可以自行删除：库里原有的 .md 文件不会被自动删除，新版本也不再读取它们，确认不再需要后可自行删除。若计划回退到旧版 1.1.24，请先保留 .md 书籍与旧版程序 / data.json 备份（见 README 与 docs/UPSTREAM.md）。"
      ]
    });

    // 2. 新版更新说明：取自自有更新日志，每页 4 条，避免一页堆满
    if (entry) {
      const bullets = entry.bullets || [];
      const chunks = [];
      for (let i = 0; i < bullets.length; i += NOTES_PER_PAGE) chunks.push(bullets.slice(i, i + NOTES_PER_PAGE));
      if (!chunks.length) chunks.push([]);
      chunks.forEach((items, i) => {
        pages.push({
          section: `新版更新说明 · ${i + 1} / ${chunks.length}`,
          emoji: "✨",
          title: i === 0 ? `新版更新说明 · ${entry.version}` : "新版更新说明（续）",
          body: i === 0 && entry.summary ? [entry.summary] : [],
          list: items,
          note: i === chunks.length - 1 ? "完整更新历史可在「设置 → 关于 → 更新内容」查看。" : ""
        });
      });
    }

    // 3. 新版使用指导：与「插件使用指南」共用同一份快速导览，逐页翻阅
    for (const s of LS_ONBOARD_QUICK || []) {
      pages.push({
        section: "新版使用指导",
        emoji: s.emoji || "📖",
        title: s.title,
        body: Array.isArray(s.body) ? s.body : (s.body ? [s.body] : []),
        actions: s.actions || []
      });
    }
    return pages;
  }

  onOpen() {
    this.modalEl.addClass("er-onb-modal", "ls-upgrade-modal");
    this.pages = this._buildPages();
    this.idx = 0;
    this.scope.register([], "ArrowRight", (e) => { e.preventDefault(); this._go(1); });
    this.scope.register([], "ArrowLeft", (e) => { e.preventDefault(); this._go(-1); });
    this._render();
  }

  _go(dir) {
    const n = this.idx + dir;
    if (n < 0 || n >= this.pages.length) return;
    this.idx = n;
    this._render();
  }

  _render() {
    const c = this.contentEl;
    c.empty();
    c.addClass("er-onb-quick");
    const p = this.pages[this.idx];
    const total = this.pages.length;
    const last = this.idx === total - 1;

    c.createDiv({ cls: "ls-up-kicker", text: p.section });
    const card = c.createDiv("er-onb-card" + (p.tone === "warn" ? " er-onb-warn" : ""));
    if (p.emoji) card.createDiv("er-onb-emoji").setText(p.emoji);
    card.createDiv("er-onb-title").setText(p.title);
    const body = card.createDiv("er-onb-body");
    for (const para of p.body || []) body.createEl("p").setText(para);
    if (p.list && p.list.length) {
      const ul = body.createEl("ul", { cls: "ls-up-list" });
      for (const item of p.list) ul.createEl("li").setText(item);
    }
    if (p.note) body.createEl("p", { cls: "ls-up-note", text: p.note });

    const acts = card.createDiv("er-onb-acts");
    for (const a of p.actions || []) {
      acts.createEl("button", { text: a.label }).addEventListener("click", () => a.run && a.run(this));
    }
    if (last) {
      if (this.OnboardingModal) {
        acts.createEl("button", { text: "打开完整使用指南" }).addEventListener("click", () => {
          this.close();
          new this.OnboardingModal(this.app, this.plugin).open();
        });
      }
      acts.createEl("button", { text: "查看更新历史" }).addEventListener("click", () => {
        this.close();
        new LsChangelogModal(this.app, this.plugin).open();
      });
    }

    const dots = c.createDiv("er-onb-dots");
    this.pages.forEach((_, i) => {
      const d = dots.createDiv("er-onb-dot" + (i === this.idx ? " er-onb-dot-on" : ""));
      d.setAttribute("aria-label", `第 ${i + 1} 页`);
      d.addEventListener("click", () => { this.idx = i; this._render(); });
    });

    const nav = c.createDiv("er-onb-nav");
    const prev = nav.createEl("button", { text: "‹ 上一页", cls: "er-onb-prev" });
    prev.disabled = this.idx === 0;
    prev.addEventListener("click", () => this._go(-1));
    nav.createDiv("er-onb-counter").setText(`${this.idx + 1} / ${total}`);
    const next = nav.createEl("button", {
      text: last ? "开始阅读" : "下一页 ›",
      cls: last ? "er-onb-start" : "er-onb-next",
    });
    next.addEventListener("click", () => {
      if (last) this.close();
      else this._go(1);
    });
    if (!last) {
      const skip = c.createDiv("er-onb-skip");
      skip.setText("跳过");
      skip.addEventListener("click", () => this.close());
    }
  }
}

export function lsNotifyLegacyCleanup(info) {
  const removed = info && info.removed && info.removed.length ? `（${info.removed.join("、")}）` : "";
  new Notice(`Living Stone 已升级：旧版数据已清理${removed}；旧的 .md 书籍可自行删除`, 10000);
}
