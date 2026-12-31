import { Setting, Notice } from "obsidian";
import { LS_BRAND } from "./brand.js";
import { LS_ONBOARD_QUICK, LS_ONBOARD_SLIDES } from "./guide.js";
import { LsChangelogModal } from "./changelog-modal.js";

// Living Stone 外壳接管：只替换设置页中属于「产品外观 / 第三方服务」的接缝，
// 不复制上游的阅读 / 显示 / 笔记 / 数据页签，以便上游内核更新可直接合并。
export function lsInstallShell(SettingsTab, { zh, en, copy, quick, slides, OnboardingModal, WhatsNewModal, WHATS_NEW }) {
  // 「功能」页中 AI、语音和翻译分组的标题改为 BSAR 经文联动
  if (zh) zh["ИИ, голос и перевод"] = "BSAR 经文联动";
  if (en) en["ИИ, голос и перевод"] = "BSAR Bible references";
  // 把上游「章节另起一页」开关补上中文标题（原表只有英文标题）
  if (zh) zh["Главы с новой страницы"] = "章节另起一页";
  if (en) en["Главы с новой страницы"] = "Chapters start on a new page";
  // 升级弹窗沿用上游文案模板，中英映射里的上游品牌改为自有名称
  if (zh) zh["Book Reader обновлён до {0}"] = "Living Stone 已更新至 {0}";
  if (zh) zh["Что нового в Book Reader"] = "Living Stone 新功能";
  if (en) en["Book Reader обновлён до {0}"] = "Living Stone has been updated to {0}";
  if (en) en["Что нового в Book Reader"] = "What's new in Living Stone";
  if (WhatsNewModal) LsChangelogModal.setWhatsNewModal(WhatsNewModal, (WHATS_NEW || []).slice(0, 1));
  // 沿用上游 OnboardingModal 的翻页交互与样式，换成 Living Stone 的指南内容
  if (quick) quick.splice(0, quick.length, ...LS_ONBOARD_QUICK);
  if (slides) slides.splice(0, slides.length, ...LS_ONBOARD_SLIDES);
  if (OnboardingModal) LsChangelogModal.setGuideModal(OnboardingModal);

  SettingsTab.prototype._tabTranslate = function (c) {
    const s = this.plugin.settings;
    const bsar = (() => {
      try {
        const p = this.app && this.app.plugins && this.app.plugins.plugins;
        return (p && p["bible-search-reader"]) || null;
      } catch { return null; }
    })();

    new Setting(c)
      .setName("启用 BSAR 经文出处联动")
      .setDesc("打开 EPUB 时识别「约 3:16」「创世记 1:1」等经文出处，全本只扫描一次；下次打开书籍生效。")
      .addToggle((t) => t.setValue(s.lsBsarEnabled !== false).onChange(async (v) => {
        s.lsBsarEnabled = v;
        await this.plugin.saveAll();
        this._redraw();
      }));

    new Setting(c)
      .setName("单击显示经文浮窗")
      .setDesc("点击经文出处时调用 Bible Search and Reader 弹出经文卡片。")
      .addToggle((t) => t.setValue(s.lsBsarClickTooltip !== false).onChange(async (v) => {
        s.lsBsarClickTooltip = v;
        await this.plugin.saveAll();
      }));

    new Setting(c)
      .setName("双击跳转到圣经阅读器")
      .setDesc("双击经文出处直接在 Bible Search and Reader 中打开对应章节。")
      .addToggle((t) => t.setValue(s.lsBsarDblJump !== false).onChange(async (v) => {
        s.lsBsarDblJump = v;
        await this.plugin.saveAll();
      }));

    this._hint(c, bsar
      ? "已检测到 Bible Search and Reader，经文出处联动已就绪。"
      : "未检测到 Bible Search and Reader；启用该插件后，EPUB 中的经文出处会自动高亮。");

    c.createEl("h3", { cls: "er-set-sub", text: "繁体简体互转" });

    new Setting(c)
      .setName("正文显示转换")
      .setDesc("在显示层转换整本 EPUB 正文，不改动原文件与笔记原文；下次打开书籍生效。已存划线按原文定位，不受影响。")
      .addDropdown((d) => d
        .addOption("none", "不转换")
        .addOption("s", "繁体 → 简体")
        .addOption("t", "简体 → 繁体")
        .setValue(s.lsCharConvert || "none")
        .onChange(async (v) => {
          s.lsCharConvert = v;
          await this.plugin.saveAll();
        }));

    new Setting(c)
      .setName("书名显示转换")
      .setDesc("书库、书籍标题栏与书名排序的转换方式；默认跟随正文设置。书库搜索始终不区分简繁，输入简体也能搜到繁体书名。")
      .addDropdown((d) => d
        .addOption("follow", "跟随正文")
        .addOption("none", "不转换")
        .addOption("s", "繁体 → 简体")
        .addOption("t", "简体 → 繁体")
        .setValue(s.lsTitleConvert || "follow")
        .onChange(async (v) => {
          s.lsTitleConvert = v;
          await this.plugin.saveAll();
        }));

    new Setting(c)
      .setName("选区菜单显示繁简互转")
      .setDesc("选中文字后在「更多」菜单中提供「转为简体」「转为繁体」，转换结果可复制或创建笔记。")
      .addToggle((t) => t.setValue(s.lsConvertMenu !== false).onChange(async (v) => {
        s.lsConvertMenu = v;
        await this.plugin.saveAll();
      }));

    c.createEl("h3", { cls: "er-set-sub", text: "全库全文检索" });

    new Setting(c)
      .setName("把 PDF 纳入全文检索")
      .setDesc("默认只索引 EPUB / FB2 / FBZ / MD。PDF 需要逐页解析文字，书多时很慢，建议按需开启。")
      .addToggle((t) => t.setValue(s.lsAllSearchPdf === true).onChange(async (v) => {
        s.lsAllSearchPdf = v;
        await this.plugin.saveAll();
        if (this.plugin._lsAllSearchIndex) await this.plugin._lsAllSearchIndex.rebuild();
      }));

    const idx = this.plugin._lsAllSearchIndex;
    const st = idx ? idx.getStatus() : null;
    new Setting(c)
      .setName("全文索引")
      .setDesc(st && st.docs
        ? `已索引 ${st.docs} 本书，约 ${Math.max(1, Math.round(st.bytes / 1024))} KB；只存在本机 IndexedDB，不写入书库。重建需要重新解压所有书籍。`
        : "索引在首次开启书库「全文」检索时自动在后台建立，只索引变动过的书。")
      .addButton((b) => b.setButtonText("重建索引").onClick(async () => {
        if (!this.plugin._lsAllSearchIndex) return;
        await this.plugin._lsAllSearchIndex.rebuild();
        new Notice("全库全文索引已重建");
        this._redraw();
      }))
      .addButton((b) => b.setButtonText("清空索引").onClick(async () => {
        if (!this.plugin._lsAllSearchIndex) return;
        await this.plugin._lsAllSearchIndex.clearAll();
        new Notice("全库全文索引已清空");
        this._redraw();
      }));

    // 记录本组结束位置，供 _tabFeatures 裁掉上游残留的 AI 命令与密钥开关
    this._lsBsarEnd = c.children.length;
  };

  const origFeatures = SettingsTab.prototype._tabFeatures;
  SettingsTab.prototype._tabFeatures = function (c) {
    origFeatures.call(this, c);
    const end = this._lsBsarEnd;
    if (end != null) {
      while (c.children.length > end) c.lastElementChild.remove();
    }
  };

  SettingsTab.prototype._tabAbout = function (c) {
    new Setting(c)
      .setName("反馈与问题")
      .setDesc("在 GitHub Issues 提交问题或建议")
      .addButton((b) => b.setCta().setButtonText("打开 Issues").onClick(() => {
        window.open(LS_BRAND.issues, "_blank");
      }));

    new Setting(c)
      .setName("QQ群")
      .setDesc(`若需要原注版Bible和Hymns等相关功能，请加QQ群：${LS_BRAND.qqGroup}`)
      .addButton((b) => b.setButtonText("复制QQ群号").onClick(() => {
        void copy(LS_BRAND.qqGroup).then((ok) => {
          new Notice(ok ? `已复制 QQ 群号：${LS_BRAND.qqGroup}` : `QQ 群号：${LS_BRAND.qqGroup}`);
        });
      }));

    new Setting(c)
      .setName("插件使用指南")
      .setDesc("工作原理与各项设置的说明。")
      .addButton((b) => b.setButtonText("打开指南").onClick(() => {
        if (OnboardingModal) new OnboardingModal(this.app, this.plugin).open();
        else window.open(LS_BRAND.guide, "_blank");
      }));

    new Setting(c)
      .setName("更新内容")
      .setDesc("图文介绍本次新增功能，也可查看历次版本说明。")
      .addButton((b) => b.setButtonText("新功能图文").onClick(() => {
        const ModalClass = LsChangelogModal.whatsNewModal;
        const releases = LsChangelogModal.whatsNewReleases || [];
        if (ModalClass && releases.length) new ModalClass(this.app, this.plugin, releases, null).open();
        else new LsChangelogModal(this.app, this.plugin).open();
      }))
      .addButton((b) => b.setButtonText("更新历史").onClick(() => {
        const history = new LsChangelogModal(this.app, this.plugin);
        history.view = "history";
        history.open();
      }));

    new Setting(c)
      .setName("新版本提醒")
      .setDesc("每天检查一次 GitHub 上 Living Stone 的最新版本，如有更新会提示你。")
      .addButton((b) => b.setButtonText("立即检查").onClick(() => this.plugin._checkForUpdate(true)))
      .addToggle((t) => t.setValue(this.plugin.settings.updateCheck !== false).onChange(async (v) => {
        this.plugin.settings.updateCheck = v;
        await this.plugin.saveAll();
      }));

    const about = c.createDiv("er-set-hint");
    about.appendText(`${LS_BRAND.name} ${this.plugin.manifest.version} · 基于 `);
    about.createEl("a", { text: "elton-reader", href: LS_BRAND.upstream });
    about.appendText(" 二次改造（MIT，© 2026 Elton Labs，已保留原版权与许可声明）· 独立版本，非上游官方发布 · 源码 ");
    about.createEl("a", { text: "ViaCai/living-stone", href: LS_BRAND.repo });
    about.appendText(" · 许可 ");
    about.createEl("a", { text: "MIT", href: LS_BRAND.license });
    about.appendText(" · 第三方归属 ");
    about.createEl("a", { text: "NOTICE.md", href: "https://github.com/ViaCai/living-stone/blob/main/NOTICE.md" });
  };
}
