import { App, PluginSettingTab, Setting } from "obsidian";
import { DEFAULT_SETTINGS, TYPO_DEFAULTS, TypographyField } from "./types";
import type LivingStonePlugin from "./main";
import { setPluginIcon } from "./icons";
import { naturalCompare, rootDisplayName } from "./library";
import { BookDocGuideModal, copyText, MD_DOC_TIP, QQ_GROUP } from "./update";

export class LibrarySettingTab extends PluginSettingTab {
  plugin: LivingStonePlugin;

  constructor(app: App, plugin: LivingStonePlugin) {
    super(app, plugin);
    this.plugin = plugin;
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
    containerEl.createEl("h2", { text: "Living Stone" });
    this.desc(
      containerEl,
      "左侧栏分「书库」「搜索」两个子页：书库按目录浏览、输入即筛选书名；搜索页默认全文检索正文（空格分隔多个关键词）。阅读器在标签页。命令面板里搜「Living Stone」可以随时单独打开。"
    );

    // 资源获取提醒：插件本体不含 md 书报文档（800+ 份体积太大），放 QQ 群
    new Setting(containerEl)
      .setName("需要 md 格式的书报文档")
      .setDesc(MD_DOC_TIP)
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

    // ---------------------------------------------------------------- 书库
    new Setting(containerEl).setName("书库").setHeading();

    this.desc(
      containerEl,
      "库内相对路径；可以添加多个根目录，各目录下的 Markdown 都会并入同一个书库。子文件夹自动识别为分类。"
    );
    this.renderRootsCard(containerEl);

    // ---------------------------------------------------------------- 忽略
    new Setting(containerEl).setName("忽略的文件夹与书").setHeading();
    this.desc(
      containerEl,
      "被忽略的目录或单本书都不进索引：左侧书库看不到，检索也不会命中。目录可多个，书也可以一本一本单独忽略。"
    );
    this.renderIgnoreCard(containerEl);

    // ---------------------------------------------------------------- 排版
    new Setting(containerEl).setName("排版").setHeading();
    this.desc(containerEl, "阅读器里的「阅读设置」面板与这里改的是同一套设置，行末的 ↺ 分别恢复各项默认值。");

    this.numSetting(containerEl, {
      name: "正文字号",
      desc: `正文文字大小，单位 px。默认 ${DEFAULT_SETTINGS.fontSize}px。`,
      field: "fontSize",
      min: 13,
      max: 28,
      step: 1,
    });

    this.numSetting(containerEl, {
      name: "行距",
      desc: `段落内部的疏密。长文建议 1.8–2.0，默认 ${DEFAULT_SETTINGS.lineHeight}。`,
      field: "lineHeight",
      min: 1.3,
      max: 2.6,
      step: 0.1,
    });

    this.numSetting(containerEl, {
      name: "段间距",
      desc: `段与段之间的距离，单位 em。默认 ${DEFAULT_SETTINGS.paragraphGap}em，开启首行缩进时可以调小一些。`,
      field: "paragraphGap",
      min: 0,
      max: 1.8,
      step: 0.05,
    });

    new Setting(containerEl)
      .setName("版心宽度")
      .setDesc(`正文最大宽度，单位 px。窄一些更适合长文阅读，默认 ${DEFAULT_SETTINGS.contentWidth}px。`)
      .addSlider((s) =>
        s
          .setLimits(560, 1000, 20)
          .setValue(this.plugin.settings.contentWidth)
          .setDynamicTooltip()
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
            this.display();
          });
        });
        const el = (b as any).buttonEl ?? (b as any).extraButtonEl;
        if (el) setPluginIcon(el, "rotate-ccw", "↺");
      });

    new Setting(containerEl)
      .setName("不限制行宽")
      .setDesc("开启后正文横跨整个标签页；关闭时按上面的「版心宽度」限制。")
      .addToggle((t) =>
        t.setValue(!!this.plugin.settings.fullWidth).onChange(async (v) => {
          this.plugin.settings.fullWidth = v;
          await this.save();
        })
      );

    new Setting(containerEl)
      .setName("首行缩进两字")
      .setDesc("中文长文按传统排版缩进。")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.indent).onChange(async (v) => {
          this.plugin.settings.indent = v;
          await this.save();
        })
      );

    new Setting(containerEl)
      .setName("显示行号")
      .setDesc("在正文左侧显示自然段编号（段落、标题、引用、列表、代码块）。号码不进入文字，选中复制时不会被带上。")
      .addToggle((t) =>
        t.setValue(!!this.plugin.settings.lineNumbers).onChange(async (v) => {
          this.plugin.settings.lineNumbers = v;
          await this.save();
        })
      );

    // ---------------------------------------------------------------- 阅读
    new Setting(containerEl).setName("阅读").setHeading();

    new Setting(containerEl)
      .setName("进入阅读时展开目录")
      .setDesc("关闭后，打开文章默认隐藏目录面板，可用阅读器工具栏的目录按钮临时展开。")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.tocVisible).onChange(async (v) => {
          this.plugin.settings.tocVisible = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("阅读历史保留本数")
      .setDesc("记住最近读过哪些书以及读到哪里；超出本数后最旧的记录会被清掉（5–200 本）。")
      .addSlider((sl) =>
        sl
          .setLimits(5, 200, 1)
          .setValue(this.plugin.settings.historyLimit ?? DEFAULT_SETTINGS.historyLimit)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.historyLimit = v;
            this.plugin.trimHistory();
            await this.plugin.saveSettings();
          })
      )
      .addExtraButton((b) => {
        b.setTooltip(`恢复默认阅读历史保留本数（${DEFAULT_SETTINGS.historyLimit}）`).onClick(() => {
          this.plugin.resetHistoryLimit();
          void this.plugin.saveSettings().then(() => this.display());
        });
        const el = (b as any).buttonEl ?? (b as any).extraButtonEl;
        if (el) setPluginIcon(el, "rotate-ccw", "↺");
      });

    new Setting(containerEl)
      .setName("显示滑轨圆点")
      .setDesc("在正文右侧的滚动滑轨上，为每个纲目标题标一个圆点；与目录面板是否展开无关。")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.railDots !== false).onChange(async (v) => {
          this.plugin.settings.railDots = v;
          await this.plugin.saveSettings();
          this.rail();
        })
      );

    // ---------------------------------------------------------------- 更新
    new Setting(containerEl).setName("更新").setHeading();

    const current = this.plugin.manifest?.version ?? "";
    new Setting(containerEl)
      .setName("自动检查更新")
      .setDesc("每次启动 Obsidian 时都会检查一次云端版本，发现新版本即在右上角弹出通知，可前往 GitHub 下载安装。关闭后仍可在下方手动检查。")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.autoCheckUpdate !== false).onChange(async (v) => {
          this.plugin.settings.autoCheckUpdate = v;
          // 重新打开时清掉「不再提醒」，让更新通知恢复
          if (v) this.plugin.settings.dismissedVersion = "";
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("检查更新")
      .setDesc(`当前已安装版本：v${current}。点击即拉取云端最新版本号做比对。`)
      .addButton((b) =>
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

    new Setting(containerEl)
      .setName("当前版本更新说明")
      .setDesc(`查看 v${current} 的更新内容。`)
      .addButton((b) => b.setButtonText("查看").onClick(() => void this.plugin.showCurrentChangelog()));

    new Setting(containerEl)
      .setName("历史更新")
      .setDesc("查看所有历史版本的更新内容。")
      .addButton((b) => b.setButtonText("查看历史更新").onClick(() => this.plugin.showUpdateHistory()));
  }

  /** 滑块 + 行末 ↺：三个数值项结构一致，重置只影响自己这一项 */
  private numSetting(
    parent: HTMLElement,
    opt: { name: string; desc: string; field: TypographyField; min: number; max: number; step: number }
  ) {
    const s = this.plugin.settings;
    new Setting(parent)
      .setName(opt.name)
      .setDesc(opt.desc)
      .addSlider((sl) =>
        sl
          .setLimits(opt.min, opt.max, opt.step)
          .setValue(s[opt.field])
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings[opt.field] = v;
            await this.save();
          })
      )
      .addExtraButton((b) => {
        b.setTooltip(`恢复默认${opt.name}`).onClick(() => {
          this.plugin.settings[opt.field] = TYPO_DEFAULTS[opt.field];
          void this.plugin.saveSettings().then(() => {
            this.typography();
            // 重绘一次，滑块回到默认位置
            this.display();
          });
        });
        const el = (b as any).buttonEl ?? (b as any).extraButtonEl;
        if (el) setPluginIcon(el, "rotate-ccw", "↺");
      });
  }

  /** vault 里所有出现过的目录（库内相对路径）及文件数，给书库路径输入做补全 */
  private vaultDirs(): { path: string; count: number }[] {
    const map = new Map<string, number>();
    const files = this.plugin.app?.vault?.getFiles?.() ?? [];
    for (const f of files) {
      const parts = f.path.split("/");
      parts.pop();
      let cur = "";
      for (const seg of parts) {
        cur = cur ? cur + "/" + seg : seg;
        map.set(cur, (map.get(cur) ?? 0) + 1);
      }
    }
    return Array.from(map.entries())
      .map(([path, count]) => ({ path, count }))
      .sort((a, b) => naturalCompare(a.path, b.path));
  }

  /**
   * 给路径输入框挂一个就地补全列表：聚焦即列出目录，输入即过滤；
   * ↑↓ 选中、Enter 或点条目填入，并照常触发原来的 change 逻辑。
   */
  private attachPathCompletion(
    input: HTMLInputElement,
    host: HTMLElement,
    dirs: { path: string; count: number }[],
    configured: string[],
    onPick?: (path: string) => void
  ) {
    const box = host.createDiv({ cls: "ls-path-ac lsr-hidden" });
    let items: { path: string; count: number }[] = [];
    let active = -1;

    const pick = (path: string) => {
      input.value = path;
      box.addClass("lsr-hidden");
      // 已有输入框靠 change 提交；「添加书库」输入框没有 change，交给回调提交
      if (onPick) onPick(path);
      else input.dispatchEvent(new window.Event("change", { bubbles: true }));
    };
    const render = () => {
      const q = input.value.trim().toLowerCase();
      items = dirs.filter((d) => !q || d.path.toLowerCase().includes(q)).slice(0, 40);
      box.empty();
      active = Math.min(active, items.length - 1);
      if (!items.length) {
        box.addClass("lsr-hidden");
        return;
      }
      items.forEach((d, i) => {
        const row = box.createDiv({
          cls: "ls-path-ac-item" + (i === active ? " is-active" : "") + (configured.includes(d.path) ? " is-configured" : ""),
        });
        row.createSpan({ cls: "ls-path-ac-path", text: d.path, attr: { title: d.path } });
        row.createSpan({ cls: "ls-path-ac-count", text: String(d.count) });
        row.addEventListener("mousedown", (e: MouseEvent) => {
          e.preventDefault();
          pick(d.path);
        });
      });
      box.removeClass("lsr-hidden");
    };

    input.addEventListener("focus", render);
    input.addEventListener("input", render);
    input.addEventListener("blur", () => window.setTimeout(() => box.addClass("lsr-hidden"), 120));
    input.addEventListener("keydown", (e: KeyboardEvent) => {
      if (box.classList.contains("lsr-hidden")) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        active = Math.min(items.length - 1, active + 1);
        render();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        active = Math.max(0, active - 1);
        render();
      } else if (e.key === "Enter" && active >= 0) {
        e.preventDefault();
        // 别让输入框自己的 Enter「添加」再提交一次
        e.stopImmediatePropagation();
        pick(items[active].path);
      } else if (e.key === "Escape") {
        box.addClass("lsr-hidden");
      }
    });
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
    const rebuild = head.createEl("button", {
      cls: "ls-card-btn",
      text: "重建索引",
      attr: { "aria-label": "重建书库索引", title: "按当前根目录重新扫描 Markdown 文档" },
    });
    rebuild.addEventListener("click", async () => {
      await this.plugin.rebuildIndex();
      this.plugin.refreshViews();
      rebuild.setText("已重建");
      window.setTimeout(() => rebuild.setText("重建索引"), 1500);
    });

    const list = card.createDiv({ cls: "ls-ignore-list ls-roots-list" });
    const commit = async (nextRoots: string[], nextNames: string[]) => {
      await this.plugin.setDataRoots(nextRoots, nextNames);
      this.display();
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
      this.attachPathCompletion(input, pathWrap, dirs, roots);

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
    this.attachPathCompletion(input, pathWrap, dirs, roots, (path) =>
      commit([...roots, path], [...names, nameAdd.value.trim()])
    );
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
    clear.addEventListener("click", async () => {
      await this.plugin.clearIgnores();
      this.display();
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
      x.addEventListener("click", async (e) => {
        e.preventDefault();
        await onClick();
        this.display();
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
      add.addEventListener("click", async () => {
        if (!sel.value) return;
        await this.plugin.addIgnoreFolder(sel.value);
        this.display();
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
      add.addEventListener("click", async () => {
        if (!sel.value) return;
        await this.plugin.addIgnoreBook(sel.value);
        this.display();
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
      this.display();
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
      this.display();
    };
    add3.addEventListener("click", () => void submitBook());
    bookInput.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      void submitBook();
    });
  }
}
