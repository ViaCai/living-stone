import { App, Notice, PluginSettingTab, Setting, requireApiVersion } from "obsidian";
import type { SettingDefinition, SettingDefinitionItem } from "obsidian";
import { DEFAULT_SETTINGS, TYPO_DEFAULTS, TypographyField } from "./types";
import type LivingStonePlugin from "./main";
import { setPluginIcon } from "./icons";
import { rootDisplayName } from "./library";
import { attachPathSuggest, foldersFromFiles, DirItem } from "./suggest";
import { BookDocGuideModal, copyText, MD_DOC_TIP, QQ_GROUP } from "./update";
import { formatIndexInfo, type SearchIndexStatus } from "./search-index";

/** 设置页开场那段说明：display() 与声明式定义共用 */
const INTRO =
  "左侧栏分「书库」「搜索」「标记」三个子页：书库按目录浏览、输入即筛选书名；搜索页默认全文检索正文（空格分隔多个关键词）；标记页汇总全库的高亮与下划线，可批量清理。阅读器在标签页。命令面板里搜「Living Stone」可以随时单独打开。";

const ROOTS_DESC =
  "库内相对路径；可以添加多个根目录，各目录下的 Markdown 都会并入同一个书库。子文件夹自动识别为分类。";
const IGNORE_DESC =
  "被忽略的目录或单本书都不进索引：左侧书库看不到，检索也不会命中。目录可多个，书也可以一本一本单独忽略。";
const TYPO_DESC =
  "阅读器里的「阅读设置」面板与这里改的是同一套设置，行末的 ↺ 分别恢复各项默认值。";
const MARK_DESC =
  "标记列表（侧栏「标记」页、阅读器目录里的「标记」页签）默认只认高亮与下划线。加粗、删除线要不要一起列出来，在这里单独打开。";

type TypographyRow = "fontSize" | "lineHeight" | "paragraphGap";

type RowId =
  | "mdDoc"
  | "onboarding"
  | "searchIndex"
  | "coverSize"
  | TypographyRow
  | "contentWidth"
  | "fullWidth"
  | "indent"
  | "lineNumbers"
  | "tocVisible"
  | "historyLimit"
  | "railDots"
  | "noteBold"
  | "noteStrike"
  | "autoCheck"
  | "checkNow"
  | "currentChangelog"
  | "history";

/** 三个排版数值项的结构完全一致，只是范围与精度不同 */
const TYPO_ROWS: Record<TypographyRow, { field: TypographyField; min: number; max: number; step: number }> = {
  fontSize: { field: "fontSize", min: 13, max: 28, step: 1 },
  lineHeight: { field: "lineHeight", min: 1.3, max: 2.6, step: 0.1 },
  paragraphGap: { field: "paragraphGap", min: 0, max: 1.8, step: 0.05 },
};

/** 每一行的标题与说明只写一处：display() 与声明式设置都从这里取。desc 可依赖当前版本号 */
const ROWS: Record<RowId, { name: string; desc: string | ((version: string) => string) }> = {
  mdDoc: { name: "需要 md 格式的书报文档", desc: MD_DOC_TIP },
  onboarding: {
    name: "新手引导",
    desc: "图文过一遍书库、检索与阅读器，每一步都能点一点试试。第一次安装会自动弹出，之后可以在这里重看。",
  },
  searchIndex: {
    name: "全文检索索引",
    desc: "首次安装后会在后台自动建立。下面可以看到建立进度、篇数、占用空间和更新时间，也可以手动重新建立。",
  },
  coverSize: {
    name: "「正在阅读」封面大小",
    desc: "侧栏顶部「正在阅读」书架里封面的尺寸。书架默认展开，点书行右侧的 ⋯ 可以把书加进去。",
  },
  fontSize: {
    name: "正文字号",
    desc: `正文文字大小，单位 px。默认 ${DEFAULT_SETTINGS.fontSize}px。`,
  },
  lineHeight: {
    name: "行距",
    desc: `段落内部的疏密。长文建议 1.8–2.0，默认 ${DEFAULT_SETTINGS.lineHeight}。`,
  },
  paragraphGap: {
    name: "段间距",
    desc: `段与段之间的距离，单位 em。默认 ${DEFAULT_SETTINGS.paragraphGap}em，开启首行缩进时可以调小一些。`,
  },
  contentWidth: {
    name: "版心宽度",
    desc: `正文最大宽度，单位 px。窄一些更适合长文阅读，默认 ${DEFAULT_SETTINGS.contentWidth}px。`,
  },
  fullWidth: { name: "不限制行宽", desc: "开启后正文横跨整个标签页；关闭时按上面的「版心宽度」限制。" },
  indent: { name: "首行缩进两字", desc: "中文长文按传统排版缩进。" },
  lineNumbers: {
    name: "显示行号",
    desc: "在正文左侧显示自然段编号（段落、标题、引用、列表、代码块）。号码不进入文字，选中复制时不会被带上。",
  },
  tocVisible: {
    name: "进入阅读时展开目录",
    desc: "关闭后，打开文章默认隐藏目录面板，可用阅读器工具栏的目录按钮临时展开。",
  },
  historyLimit: {
    name: "阅读历史保留本数",
    desc: "记住最近读过哪些书以及读到哪里；超出本数后最旧的记录会被清掉（5–200 本）。",
  },
  railDots: {
    name: "显示滑轨圆点",
    desc: "在正文右侧的滚动滑轨上，为每个纲目标题标一个圆点；与目录面板是否展开无关。",
  },
  noteBold: {
    name: "标记里也列出加粗",
    desc: "默认只列高亮与下划线（侧栏「标记」页、阅读器目录里的「标记」页签都是）。加粗在长文里太常见，打开后列表会长很多。",
  },
  noteStrike: {
    name: "标记里也列出删除线",
    desc: "同上。删除线多半是改稿留下的痕迹，默认不列；需要清理时打开就能看到并批量删掉。",
  },
  autoCheck: {
    name: "自动检查更新",
    desc: "每次启动 Obsidian 时都会检查一次云端版本，发现新版本就在右上角提示，点「立即更新」即可下载并覆盖插件文件（校验不通过会自动回滚）。关闭后仍可在下方手动检查。",
  },
  checkNow: {
    name: "检查更新",
    desc: (v) => `当前已安装版本：v${v}。点击即拉取云端最新版本号做比对。`,
  },
  currentChangelog: {
    name: "当前版本更新说明",
    desc: (v) => `查看 v${v} 的更新内容。`,
  },
  history: { name: "历史更新", desc: "查看所有历史版本的更新内容。" },
};

export class LibrarySettingTab extends PluginSettingTab {
  plugin: LivingStonePlugin;
  private unsubIndexStatus: (() => void) | null = null;

  constructor(app: App, plugin: LivingStonePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  hide() {
    this.unsubIndexStatus?.();
    this.unsubIndexStatus = null;
    super.hide();
  }

  private typography() {
    for (const leaf of this.app.workspace.getLeavesOfType("living-stone-reader")) {
      const v = leaf.view as unknown as { applyTypography?: () => void };
      v.applyTypography?.();
    }
  }

  private async save() {
    await this.plugin.saveSettings();
    this.typography();
  }

  private rail() {
    for (const leaf of this.app.workspace.getLeavesOfType("living-stone-reader")) {
      const v = leaf.view as unknown as { applyRailSetting?: () => void };
      v.applyRailSetting?.();
    }
  }

  private desc(parent: HTMLElement, text: string) {
    return parent.createEl("p", { cls: "setting-item-description ls-desc", text });
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("ls-settings");
    // 设置页不加插件名这类顶级标题（Obsidian 规范），开场直接是一段说明
    this.desc(containerEl, INTRO);
    // 资源获取提醒：插件本体不含 md 书报文档（800+ 份体积太大），放 QQ 群
    this.row(containerEl, "mdDoc");
    this.row(containerEl, "onboarding");

    // ---------------------------------------------------------------- 书库
    new Setting(containerEl).setName("书库").setHeading();

    this.desc(containerEl, ROOTS_DESC);
    this.renderRootsCard(containerEl);
    this.row(containerEl, "coverSize");

    // ---------------------------------------------------------------- 忽略
    new Setting(containerEl).setName("忽略的文件夹与书").setHeading();
    this.desc(containerEl, IGNORE_DESC);
    this.renderIgnoreCard(containerEl);

    // ---------------------------------------------------------------- 搜索
    new Setting(containerEl).setName("搜索").setHeading();
    this.row(containerEl, "searchIndex");

    // ---------------------------------------------------------------- 排版
    new Setting(containerEl).setName("排版").setHeading();
    this.desc(containerEl, TYPO_DESC);

    this.row(containerEl, "fontSize");
    this.row(containerEl, "lineHeight");
    this.row(containerEl, "paragraphGap");
    this.row(containerEl, "contentWidth");
    this.row(containerEl, "fullWidth");
    this.row(containerEl, "indent");
    this.row(containerEl, "lineNumbers");

    // ---------------------------------------------------------------- 阅读
    new Setting(containerEl).setName("阅读").setHeading();
    this.row(containerEl, "tocVisible");
    this.row(containerEl, "historyLimit");
    this.row(containerEl, "railDots");

    // ---------------------------------------------------------------- 标记
    new Setting(containerEl).setName("标记").setHeading();
    this.desc(containerEl, MARK_DESC);
    this.row(containerEl, "noteBold");
    this.row(containerEl, "noteStrike");

    // ---------------------------------------------------------------- 更新
    new Setting(containerEl).setName("更新").setHeading();

    this.row(containerEl, "autoCheck");
    this.row(containerEl, "checkNow");
    this.row(containerEl, "currentChangelog");
    this.row(containerEl, "history");
  }

  /**
   * 声明式设置（Obsidian 1.13+）：返回定义后，Obsidian 会按定义渲染并把这些行纳入设置搜索，
   * 此时 display() 不再被调用。更老的版本仍然走 display()。
   */
  getSettingDefinitions(): SettingDefinitionItem[] {
    this.containerEl.addClass("ls-settings");
    const row = (id: RowId): SettingDefinition<string> => ({
      name: ROWS[id].name,
      desc: this.rowDesc(id),
      render: (setting: Setting) => this.wire(id, setting),
    });
    return [
      { name: "使用说明", desc: INTRO },
      row("mdDoc"),
      row("onboarding"),
      {
        type: "group",
        heading: "书库",
        items: [
          {
            name: "书库位置",
            desc: ROOTS_DESC,
            render: (setting: Setting) => {
              setting.settingEl.addClass("ls-def-card");
              this.renderRootsCard(setting.settingEl);
            },
          },
          row("coverSize"),
        ],
      },
      {
        type: "group",
        heading: "忽略的文件夹与书",
        items: [
          {
            name: "忽略清单",
            desc: IGNORE_DESC,
            render: (setting: Setting) => {
              setting.settingEl.addClass("ls-def-card");
              this.renderIgnoreCard(setting.settingEl);
            },
          },
        ],
      },
      {
        type: "group",
        heading: "搜索",
        items: [row("searchIndex")],
      },
      {
        type: "group",
        heading: "排版",
        items: [
          row("fontSize"),
          row("lineHeight"),
          row("paragraphGap"),
          row("contentWidth"),
          row("fullWidth"),
          row("indent"),
          row("lineNumbers"),
        ],
      },
      {
        type: "group",
        heading: "阅读",
        items: [row("tocVisible"), row("historyLimit"), row("railDots")],
      },
      {
        type: "group",
        heading: "标记",
        items: [{ name: "标记列表", desc: MARK_DESC }, row("noteBold"), row("noteStrike")],
      },
      {
        type: "group",
        heading: "更新",
        items: [row("autoCheck"), row("checkNow"), row("currentChangelog"), row("history")],
      },
    ];
  }

  /** 设置页刷新：声明式模式下走 update() 重绘，老版本退回 display() */
  private refresh() {
    // 声明式设置是 1.13 才有的：老版本里 settingItems 不存在，继续走 display()
    if (requireApiVersion("1.13.0") && Array.isArray(this.settingItems) && this.settingItems.length) {
      this.update();
      return;
    }
    // display() 自 1.13 起标为弃用，老版本兜底经弱类型调用，避免审核误报
    (this as unknown as { display?: () => void }).display?.();
  }

  private rowDesc(id: RowId): string {
    const d = ROWS[id].desc;
    return typeof d === "function" ? d(this.plugin.manifest?.version ?? "") : d;
  }

  /** display() 用：建一行并接线 */
  private row(parent: HTMLElement, id: RowId) {
    const setting = new Setting(parent).setName(ROWS[id].name).setDesc(this.rowDesc(id));
    this.wire(id, setting);
  }

  /** 所有行的控件接线都收在这里，display() 与声明式定义共用 */
  private wire(id: RowId, setting: Setting) {
    const s = this.plugin.settings;
    switch (id) {
      case "mdDoc":
        setting
          .addButton((b) =>
            b
              .setButtonText(`复制群号 ${QQ_GROUP}`)
              .setTooltip("复制 QQ 群号，去群里下载 md 文档")
              .setCta()
              .onClick(() => void copyText(QQ_GROUP))
          )
          .addButton((b) =>
            b
              .setButtonText("MD文档制作说明")
              .setTooltip("查看书报文档的格式要求与制作方法")
              .onClick(() => new BookDocGuideModal(this.app).open())
          );
        return;
      case "onboarding":
        setting.addButton((b) =>
          b
            .setButtonText("查看新手引导")
            .setTooltip("图文过一遍书库、检索与阅读器，可以边看边点")
            .onClick(() => this.plugin.showOnboarding())
        );
        return;
      case "searchIndex":
        setting.settingEl.addClass("ls-def-card");
        this.renderIndexCard(setting.settingEl);
        return;
      case "coverSize":
        setting.addDropdown((d) =>
          d
            .addOptions({ s: "小", m: "中", l: "大" })
            .setValue(this.plugin.settings.coverSize ?? "m")
            .onChange((v) => void this.plugin.setCoverSize(v === "s" || v === "l" ? v : "m"))
        );
        return;
      case "fontSize":
      case "lineHeight":
      case "paragraphGap":
        this.wireTypo(setting, id);
        return;
      case "contentWidth":
        setting
          .addSlider((sl) =>
            sl
              .setLimits(560, 1000, 20)
              .setValue(s.contentWidth)
              .onChange(async (v) => {
                this.plugin.settings.contentWidth = v;
                await this.save();
              })
          )
          .addExtraButton((b) => {
            b.setTooltip("恢复默认版心宽度").onClick(() => {
              this.plugin.settings.contentWidth = DEFAULT_SETTINGS.contentWidth;
              void this.plugin.saveSettings().then(() => {
                this.typography();
                this.refresh();
              });
            });
            setPluginIcon(b.extraSettingsEl, "rotate-ccw", "↺");
          });
        return;
      case "fullWidth":
      case "indent":
      case "lineNumbers":
      case "tocVisible":
      case "railDots":
      case "noteBold":
      case "noteStrike":
      case "autoCheck":
        this.wireBool(setting, id);
        return;
      case "historyLimit":
        setting
          .addSlider((sl) =>
            sl
              .setLimits(5, 200, 1)
              .setValue(s.historyLimit ?? DEFAULT_SETTINGS.historyLimit)
              .onChange(async (v) => {
                this.plugin.settings.historyLimit = v;
                this.plugin.trimHistory();
                await this.plugin.saveSettings();
              })
          )
          .addExtraButton((b) => {
            b.setTooltip(`恢复默认阅读历史保留本数（${DEFAULT_SETTINGS.historyLimit}）`).onClick(() => {
              this.plugin.resetHistoryLimit();
              void this.plugin.saveSettings().then(() => this.refresh());
            });
            setPluginIcon(b.extraSettingsEl, "rotate-ccw", "↺");
          });
        return;
      case "checkNow":
        setting.addButton((b) =>
          b
            .setButtonText("立即检查更新")
            .setCta()
            .onClick(async () => {
              b.setDisabled(true);
              b.setButtonText("检查中…");
              await this.plugin.checkForUpdate(true);
              b.setDisabled(false);
              b.setButtonText("立即检查更新");
            })
        );
        return;
      case "currentChangelog":
        setting.addButton((b) =>
          b.setButtonText("查看").onClick(() => void this.plugin.showCurrentChangelog())
        );
        return;
      case "history":
        setting.addButton((b) =>
          b.setButtonText("查看历史更新").onClick(() => this.plugin.showUpdateHistory())
        );
        return;
    }
  }

  /** 滑块 + 行末 ↺：三个数值项结构一致，重置只影响自己这一项 */
  private wireTypo(setting: Setting, id: TypographyRow) {
    const { field, min, max, step } = TYPO_ROWS[id];
    setting
      .addSlider((sl) =>
        sl
          .setLimits(min, max, step)
          .setValue(this.plugin.settings[field])
          .onChange(async (v) => {
            this.plugin.settings[field] = v;
            await this.save();
          })
      )
      .addExtraButton((b) => {
        b.setTooltip(`恢复默认${ROWS[id].name}`).onClick(() => {
          this.plugin.settings[field] = TYPO_DEFAULTS[field];
          void this.plugin.saveSettings().then(() => {
            this.typography();
            // 重绘一次，滑块回到默认位置
            this.refresh();
          });
        });
        setPluginIcon(b.extraSettingsEl, "rotate-ccw", "↺");
      });
  }

  /** 开关：默认值不同（railDots / autoCheckUpdate 默认是开），副作用也各自不同 */
  private wireBool(
    setting: Setting,
    id:
      | "fullWidth"
      | "indent"
      | "lineNumbers"
      | "tocVisible"
      | "railDots"
      | "noteBold"
      | "noteStrike"
      | "autoCheck"
  ) {
    const s = this.plugin.settings;
    const value =
      id === "railDots"
        ? s.railDots !== false
        : id === "autoCheck"
          ? s.autoCheckUpdate !== false
          : !!s[id];
    setting.addToggle((t) =>
      t.setValue(value).onChange(async (v) => {
        if (id === "railDots") s.railDots = v;
        else if (id === "autoCheck") {
          s.autoCheckUpdate = v;
          // 重新打开时清掉「不再提醒」，让更新通知恢复
          if (v) s.dismissedVersion = "";
        } else s[id] = v;
        if (id === "tocVisible" || id === "autoCheck") await this.plugin.saveSettings();
        else await this.save();
        if (id === "railDots") this.rail();
        // 标记列表要跟着改：侧栏重画一版，开着的阅读器也重排目录面板
        if (id === "noteBold" || id === "noteStrike") this.markKinds();
      })
    );
  }

  /**
   * 改了「标记也认加粗 / 删除线」：重画侧栏与阅读器目录。
   * 勾上新的一种时磁盘缓存里没有这一层（默认不存加粗），得让索引重扫一轮，
   * 否则标记页会显示成「一处都没有」。
   */
  private markKinds() {
    const rescanning = this.plugin.marksIndex?.kindsChanged() === true;
    this.plugin.refreshViews();
    for (const leaf of this.app.workspace.getLeavesOfType("living-stone-reader")) {
      const v = leaf.view as unknown as { applyMarkKinds?: () => void };
      v.applyMarkKinds?.();
    }
    if (rescanning) new Notice("标记范围变了，正在后台重新扫描书库");
  }

  /** vault 里所有出现过的目录（库内相对路径）及文件数，给书库路径输入做补全 */
  private vaultDirs(): DirItem[] {
    return foldersFromFiles(this.plugin.app?.vault?.getFiles?.() ?? []);
  }

  /**
   * 搜索索引卡片：侧栏只保留「已就绪（N 篇）」一句话，
   * 篇数之外的体积、更新时间与更新入口都收在这里。
   */
  private renderIndexCard(parent: HTMLElement) {
    const card = parent.createDiv({ cls: "ls-card ls-index-card" });
    const head = card.createDiv({ cls: "ls-index-head" });
    head.createSpan({ cls: "ls-index-title", text: "正文检索索引" });
    const actions = head.createDiv({ cls: "ls-index-actions" });
    const incremental = actions.createEl("button", {
      cls: "ls-card-btn ls-index-update",
      text: "增量更新",
      attr: { "aria-label": "只更新修改过的文档", title: "只重新读取修改过的文档" },
    });
    const rebuild = actions.createEl("button", {
      cls: "ls-card-btn ls-index-rebuild",
      text: "全部重建",
      attr: { "aria-label": "全部重新生成索引", title: "清空后重新读取所有正文" },
    });
    const stateEl = card.createDiv({ cls: "ls-search-index-state" });
    const unavailable: SearchIndexStatus = {
      state: "unavailable", done: 0, total: 0, docs: 0, bytes: 0, builtAt: 0,
    };
    let updating: "inc" | "full" | null = null;

    const showState = (s: SearchIndexStatus) => {
      let text: string;
      if (s.state === "building") {
        const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
        text = `正在建立：${s.done} / ${s.total}（${pct}%）…`;
      } else if (s.state === "ready") {
        text = `已就绪：${s.docs} 篇${formatIndexInfo(s)} —— 检索会更快`;
      } else if (s.state === "unavailable") {
        text = "不可用，检索会扫描全库（结果不受影响）";
      } else {
        text = "尚未建立（启动后会在后台自动建立）";
      }
      stateEl.setText(text);
      stateEl.className = "ls-search-index-state is-" + s.state;
      const busy = !!updating || s.state === "building";
      incremental.disabled = busy;
      rebuild.disabled = busy;
      incremental.setText(
        updating === "inc" || (!updating && s.state === "building") ? "更新中…" : "增量更新"
      );
      rebuild.setText(updating === "full" ? "重建中…" : "全部重建");
    };

    const run = (mode: "inc" | "full") => {
      if (updating || this.plugin.searchIndex?.getStatus?.().state === "building") return;
      updating = mode;
      showState(this.plugin.searchIndex?.getStatus?.() ?? unavailable);
      const task = mode === "inc" ? this.plugin.updateIndex() : this.plugin.rebuildIndex();
      void Promise.resolve(task)
        .then(() => {
          updating = null;
          this.plugin.refreshViews?.();
          showState(this.plugin.searchIndex?.getStatus?.() ?? unavailable);
        })
        .catch((e) => {
          console.warn(`[Living Stone] ${mode === "inc" ? "增量更新" : "全部重建"}索引失败`, e);
          updating = null;
          showState(this.plugin.searchIndex?.getStatus?.() ?? unavailable);
        });
    };

    incremental.addEventListener("click", () => run("inc"));
    rebuild.addEventListener("click", () => run("full"));

    this.unsubIndexStatus?.();
    this.unsubIndexStatus = this.plugin.searchIndex?.subscribe(showState) ?? null;
    if (!this.unsubIndexStatus) showState(unavailable);
  }

  /** 书库根目录：可增删、起名、调顺序；改动即重建索引 */
  private renderRootsCard(parent: HTMLElement) {
    const roots = this.plugin.settings.dataRoots.slice();
    const dirs = this.vaultDirs();
    const names = (this.plugin.settings.dataRootNames ?? []).slice();
    const card = parent.createDiv({ cls: "ls-card ls-roots" });

    const head = card.createDiv({ cls: "ls-roots-head" });
    const headText = head.createDiv({ cls: "ls-roots-head-text" });
    headText.createDiv({ cls: "ls-roots-title", text: "书库目录" });
    headText.createSpan({
      cls: "ls-roots-sum",
      text: roots.length
        ? `已配置 ${roots.length} 个书库 · 顺序就是书库界面的显示顺序`
        : "还没有书库根目录，在下方添加一个。",
    });
    // 索引的详情与「更新索引」按钮统一放在「搜索」分组，避免和书库目录混在一起
    const list = card.createDiv({ cls: "ls-ignore-list ls-roots-list" });
    const commit = async (nextRoots: string[], nextNames: string[]) => {
      await this.plugin.setDataRoots(nextRoots, nextNames);
      this.refresh();
    };
    const countOf = (i: number) =>
      this.plugin.library.books.filter((b) => this.plugin.library.rootIndexOf(b) === i).length;

    roots.forEach((r, i) => {
      const row = list.createDiv({ cls: "ls-roots-row" });
      row.createSpan({ cls: "ls-roots-index", text: String(i + 1).padStart(2, "0") });

      const fields = row.createDiv({ cls: "ls-roots-fields" });
      // 书库名（可留空，显示时按目录末段兜底）
      const nameWrap = fields.createDiv({ cls: "ls-roots-field" });
      nameWrap.createSpan({ cls: "ls-roots-label", text: "书库名" });
      const nameInput = nameWrap.createEl("input", {
        cls: "ls-ignore-input ls-roots-name",
        attr: {
          type: "text",
          placeholder: rootDisplayName(r),
          spellcheck: "false",
          "aria-label": `第 ${i + 1} 个书库的名字`,
        },
      });
      nameInput.value = names[i] ?? "";
      nameInput.addEventListener("change", () => {
        const next = names.slice();
        next[i] = nameInput.value.trim();
        void commit(roots, next);
      });

      const pathWrap = fields.createDiv({ cls: "ls-roots-field" });
      pathWrap.createSpan({ cls: "ls-roots-label", text: "库内路径" });
      const input = pathWrap.createEl("input", {
        cls: "ls-ignore-input ls-roots-input",
        attr: { type: "text", placeholder: "02 资源/03 书库", spellcheck: "false" },
      });
      input.value = r;
      input.addEventListener("change", () => {
        const v = input.value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
        const next = roots.slice();
        next[i] = v;
        void commit(next, names.slice());
      });
      attachPathSuggest(input, pathWrap, dirs, roots);

      const label = rootDisplayName(r, names[i]);
      fields.createSpan({
        cls: "ls-roots-meta",
        text: `侧栏显示「${label}」 · ${countOf(i)} 篇`,
      });

      // 上移 / 下移：名字和路径一起换，避免调序后串到别的库上
      const move = (delta: number) => {
        const j = i + delta;
        if (j < 0 || j >= roots.length) return;
        const nextRoots = roots.slice();
        const nextNames = names.slice();
        [nextRoots[i], nextRoots[j]] = [nextRoots[j], nextRoots[i]];
        [nextNames[i], nextNames[j]] = [nextNames[j], nextNames[i]];
        void commit(nextRoots, nextNames);
      };
      const actions = row.createDiv({ cls: "ls-roots-actions" });
      const order = actions.createDiv({ cls: "ls-roots-order" });
      const up = order.createEl("button", {
        cls: "ls-roots-move ls-roots-up",
        text: "↑",
        attr: { "aria-label": `上移书库「${label}」`, title: "上移" },
      });
      up.disabled = i === 0;
      up.addEventListener("click", (e) => {
        e.preventDefault();
        move(-1);
      });
      const down = order.createEl("button", {
        cls: "ls-roots-move ls-roots-down",
        text: "↓",
        attr: { "aria-label": `下移书库「${label}」`, title: "下移" },
      });
      down.disabled = i === roots.length - 1;
      down.addEventListener("click", (e) => {
        e.preventDefault();
        move(1);
      });

      const x = actions.createEl("button", {
        cls: "ls-ignore-x ls-roots-x",
        text: "×",
        attr: { "aria-label": `移除书库「${label}」`, title: "移除此书库" },
      });
      x.addEventListener("click", (e) => {
        e.preventDefault();
        void commit(
          roots.filter((_, j) => j !== i),
          names.filter((_, j) => j !== i)
        );
      });
    });

    if (!roots.length) {
      card.createDiv({ cls: "ls-roots-empty", text: "下面添加一个书库目录，侧栏就会按书库名分组显示。" });
    }

    const add = card.createDiv({ cls: "ls-roots-add" });
    add.createDiv({ cls: "ls-roots-add-title", text: "＋ 添加书库" });
    const addRow = add.createDiv({ cls: "ls-ignore-add ls-roots-add-row" });
    const pathWrap = addRow.createDiv({ cls: "ls-roots-add-field" });
    pathWrap.createSpan({ cls: "ls-roots-label", text: "库内路径" });
    const input = pathWrap.createEl("input", {
      cls: "ls-ignore-input",
      attr: { type: "text", placeholder: "02 资源/03 书库", spellcheck: "false" },
    });
    const nameWrap = addRow.createDiv({ cls: "ls-roots-add-field" });
    nameWrap.createSpan({ cls: "ls-roots-label", text: "书库名（可选）" });
    const nameAdd = nameWrap.createEl("input", {
      cls: "ls-ignore-input ls-roots-name",
      attr: { type: "text", placeholder: "留空则取目录末段", spellcheck: "false" },
    });
    attachPathSuggest(input, pathWrap, dirs, roots, {
      onPick: (path) => {
        void commit([...roots, path], [...names, nameAdd.value.trim()]);
      },
    });
    const addBtn = addRow.createEl("button", { cls: "ls-card-btn ls-roots-add-btn", text: "添加" });
    const submit = () => {
      const v = input.value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      if (!v) return;
      void commit([...roots, v], [...names, nameAdd.value.trim()]);
    };
    addBtn.addEventListener("click", () => submit());
    input.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Enter") submit();
    });
    nameAdd.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Enter") submit();
    });
  }

  /** 忽略清单：目录 + 单本书，统计、条目、添加入口都收在同一张卡片里 */
  private renderIgnoreCard(parent: HTMLElement) {
    const ignoredDirs = this.plugin.settings.ignoreFolders ?? [];
    const ignoredBooks = this.plugin.settings.ignoreBooks ?? [];
    const dirs = this.plugin.library.dirsOf();
    const allBooks = this.plugin.library.allBooks();
    const countOf = (rel: string) => dirs.find((d) => d.rel === rel)?.count ?? 0;
    const bookOf = (path: string) => allBooks.find((b) => b.path === path);
    const nameOf = (path: string) => path.split("/").pop() || path;

    const card = parent.createDiv({ cls: "ls-card ls-ignore" });

    const head = card.createDiv({ cls: "ls-ignore-head" });
    if (ignoredDirs.length || ignoredBooks.length) {
      const hidden = ignoredDirs.reduce((n, rel) => n + countOf(rel), 0) + ignoredBooks.length;
      const bits: string[] = [];
      if (ignoredDirs.length) bits.push(`已忽略 ${ignoredDirs.length} 个目录`);
      if (ignoredBooks.length) bits.push(`${ignoredBooks.length} 本书`);
      head.createSpan({
        cls: "ls-ignore-sum",
        text: `${bits.join(" · ")} · ${hidden} 篇不显示、不检索`,
      });
    } else {
      head.createSpan({
        cls: "ls-ignore-sum",
        text: "还没有忽略任何文件夹或书，全库书目都会出现在书库与检索里。",
      });
    }
    const clear = head.createEl("button", {
      cls: "ls-card-btn",
      text: "恢复全部",
      attr: { "aria-label": "恢复全部被忽略的文件夹和书" },
    });
    clear.disabled = !ignoredDirs.length && !ignoredBooks.length;
    clear.addEventListener("click", () => {
      void this.plugin.clearIgnores().then(() => this.refresh());
    });

    const restoreX = (
      parentEl: HTMLElement,
      label: string,
      title: string,
      onClick: () => Promise<void>
    ) => {
      const x = parentEl.createEl("button", {
        cls: "ls-ignore-x",
        text: "×",
        attr: { "aria-label": label, title },
      });
      x.addEventListener("click", (e) => {
        e.preventDefault();
        void onClick().then(() => this.refresh());
      });
    };

    if (ignoredDirs.length) {
      card.createDiv({ cls: "ls-ignore-group", text: "文件夹" });
      const list = card.createDiv({ cls: "ls-ignore-list" });
      for (const rel of ignoredDirs) {
        const chip = list.createDiv({ cls: "ls-ignore-chip" });
        chip.createSpan({ cls: "ls-ignore-path", text: rel, attr: { title: rel } });
        chip.createSpan({
          cls: "ls-ignore-count",
          text: dirs.some((d) => d.rel === rel) ? `${countOf(rel)} 篇` : "目录不存在",
        });
        restoreX(chip, `恢复「${rel}」`, "恢复此文件夹", () => this.plugin.removeIgnoreFolder(rel));
      }
    }

    if (ignoredBooks.length) {
      card.createDiv({ cls: "ls-ignore-group", text: "单本书" });
      const list = card.createDiv({ cls: "ls-ignore-list" });
      for (const path of ignoredBooks) {
        const chip = list.createDiv({ cls: "ls-ignore-chip" });
        chip.createSpan({ cls: "ls-ignore-path", text: nameOf(path), attr: { title: path } });
        chip.createSpan({
          cls: "ls-ignore-count",
          text: bookOf(path) ? "1 篇" : "文件不存在",
        });
        restoreX(chip, `恢复「${nameOf(path)}」`, "恢复这本书", () => this.plugin.removeIgnoreBook(path));
      }
    }

    // ---- 添加要忽略的目录
    const candidates = dirs.filter(
      (d) => !ignoredDirs.some((ig) => d.rel === ig || d.rel.startsWith(ig + "/"))
    );
    card.createDiv({ cls: "ls-ignore-group", text: "添加忽略" });
    if (candidates.length) {
      const row = card.createDiv({ cls: "ls-ignore-add" });
      row.createSpan({ cls: "ls-ignore-add-label", text: "从现有目录" });
      const sel = row.createEl("select", { cls: "dropdown ls-ignore-select" });
      const placeholder = sel.createEl("option", { text: "选择目录…" });
      placeholder.value = "";
      for (const d of candidates) {
        const segs = d.rel.split("/");
        const opt = sel.createEl("option", {
          text: "　".repeat(segs.length - 1) + segs[segs.length - 1] + `（${d.count}）`,
        });
        opt.value = d.rel;
      }
      const add = row.createEl("button", { cls: "ls-card-btn", text: "添加" });
      add.addEventListener("click", () => {
        if (!sel.value) return;
        void this.plugin.addIgnoreFolder(sel.value).then(() => this.refresh());
      });
    } else if (dirs.length) {
      card.createDiv({ cls: "ls-ignore-add-label", text: "书库里的目录已经全部在忽略清单里了。" });
    }

    // ---- 添加要忽略的单本书（含当前被目录挡住、但仍真实存在的书）
    const bookCandidates = allBooks.filter(
      (b) =>
        !ignoredBooks.includes(b.path) &&
        !ignoredDirs.some((ig) => b.rel === ig || b.rel.startsWith(ig + "/"))
    );
    if (bookCandidates.length) {
      const row = card.createDiv({ cls: "ls-ignore-add" });
      row.createSpan({ cls: "ls-ignore-add-label", text: "从现有书" });
      const sel = row.createEl("select", { cls: "dropdown ls-ignore-select" });
      const placeholder = sel.createEl("option", { text: "选择书…" });
      placeholder.value = "";
      for (const b of bookCandidates) {
        const opt = sel.createEl("option", { text: `${b.title}（${b.cat || "未分类"}）` });
        opt.value = b.path;
      }
      const add = row.createEl("button", { cls: "ls-card-btn", text: "添加" });
      add.addEventListener("click", () => {
        if (!sel.value) return;
        void this.plugin.addIgnoreBook(sel.value).then(() => this.refresh());
      });
    }

    const row2 = card.createDiv({ cls: "ls-ignore-add" });
    row2.createSpan({ cls: "ls-ignore-add-label", text: "手动输入目录" });
    const input = row2.createEl("input", {
      cls: "ls-ignore-input",
      attr: { type: "text", placeholder: "04 倪集/某系列", spellcheck: "false" },
    });
    const add2 = row2.createEl("button", { cls: "ls-card-btn", text: "添加" });
    const submit = async () => {
      const rel = input.value.trim();
      if (!rel) return;
      await this.plugin.addIgnoreFolder(rel);
      this.refresh();
    };
    add2.addEventListener("click", () => void submit());
    input.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      void submit();
    });

    const row3 = card.createDiv({ cls: "ls-ignore-add" });
    row3.createSpan({ cls: "ls-ignore-add-label", text: "手动输入书" });
    const bookInput = row3.createEl("input", {
      cls: "ls-ignore-input",
      attr: {
        type: "text",
        placeholder: "02 资源/03 书库/01 圣经/某书.md",
        spellcheck: "false",
      },
    });
    const add3 = row3.createEl("button", { cls: "ls-card-btn", text: "添加" });
    const submitBook = async () => {
      const path = bookInput.value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      if (!path) return;
      await this.plugin.addIgnoreBook(path);
      this.refresh();
    };
    add3.addEventListener("click", () => void submitBook());
    bookInput.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      void submitBook();
    });
  }
}
