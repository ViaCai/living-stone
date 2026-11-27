import { App, Modal, Notice, requestUrl } from "obsidian";

/* ============ 自动更新 ============
   只更新插件本体三个文件：main.js / manifest.json / styles.css。
   更新源是 GitHub 仓库 main 分支的原始文件，因此发版流程只有两步：
     1. 改版本号 → npm run build → 提交并推送 main；
     2. 打 tag（如 v1.1.0）触发 Release，便于手动下载与官方市场收录。
   书库里的 md 文档不参与更新（体积大，且由用户自己维护）。 */
export const UPDATE_REPO = "ViaCai/living-stone";
export const UPDATE_BRANCH = "main";
export const UPDATE_BASE = `https://raw.githubusercontent.com/${UPDATE_REPO}/${UPDATE_BRANCH}/`;

/* 书报文档不随插件分发：全量 800+ 份 md 体积太大，放 QQ 群。 */
export const QQ_GROUP = "1128049033";
export const MD_DOC_TIP =
  "本插件需要 md 格式的书报文档。由于文件较大，请加 QQ 群 " +
  QQ_GROUP +
  " 下载 800+ 份 md 文档，解压后放进 Obsidian 仓库的任意目录，再到下方「书库」里填写该目录即可。";

/* 更新日志的离线兜底：联网失败时也能看到当前版本改了什么。
   完整历史请查看插件设置里的「历史更新」（读仓库 CHANGELOG.md）。 */
export const CHANGELOG_CONTENT: Record<string, string> = {
  "1.1.1": `## [1.1.1] - 2026-11-27

### 修复
- **仓库根目录多出「Living Stone-调试.log」**：调试日志改为默认关闭，不再生成、不再写入日志文件；已生成的旧文件可直接删除，不影响插件。

### 说明
- 需要排查问题时在开发者工具 Console 执行 \`localStorage.setItem("living-stone-debug", "1")\` 并重载 Obsidian 即可开启；日志超过 256KB 自动清空重写，排查完执行 \`removeItem\` 恢复安静。
`,
  "1.1.0": `## [1.1.0] - 2026-11-27

### 新增
- **自动更新**：每次启动 Obsidian 检查一次云端版本，发现新版本在右上角弹出通知，可直接「立即更新」；更新完成提示重启。设置页可关闭自动检查、手动检查、查看当前版本说明与历史更新。
- **书库设置面板**：左侧栏顶部的齿轮按钮，就地改名、排序、删除、添加书库，不用跳设置页。
- **书库根目录下的 Markdown** 现在也会出现在目录树里，不再只显示子文件夹中的书。
- **空文件夹**会以「0 篇」列出，可像普通目录一样点行末按钮隐藏，也能在「已忽略」里恢复。
- **单本书忽略**：书行末尾的图标按钮与文件夹忽略同一套操作，书和目录分别记录、可分别恢复。
- **设置页顶部说明**：写明需要 md 格式书报文档，提供「复制群号」与「MD 文档制作说明」。

### 说明
- 初次使用请先准备书报文档（md），再把所在目录填进「书库」。
`,
  "1.0.0": `## [1.0.0] - 2026-11-25

### 新增
- **书库与阅读器**：左侧栏按目录树浏览书库，标签页阅读；全文检索、目录跳转、右侧滑轨纲目圆点。
- **阅读进度与历史**：自动记住每本书读到哪、保留最近阅读记录。
- **阅读设置**：字号、行距、段距、版心宽度、首行缩进、行号、状态栏三项进度独立开关。
- **多书库**：可添加多个根目录，分别命名、排序；目录与单本书都可忽略。
`,
};

/** 语义化版本比较：a>b 返回 1，a<b 返回 -1，相等 0 */
export function compareVersion(a: string, b: string): number {
  const pa = String(a || "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

/** 复制文本：优先 Clipboard API，失败时退回隐藏 textarea（移动端与旧内核都能用） */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    new Notice(`已复制：${text}`);
    return;
  } catch {
    /* 继续走兜底 */
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
    new Notice(`已复制：${text}`);
  } catch {
    new Notice(`复制失败，请手动记下：${text}`);
  }
  ta.remove();
}

/** 极简 Markdown 渲染：只处理 ## / ### / - 列表 / 粗体，够更新日志用 */
export function renderChangelog(container: HTMLElement, text: string) {
  const lines = String(text || "").split("\n");
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line === "---") continue;
    if (line.startsWith("### ")) {
      const h = container.createEl("h4", { text: line.slice(4) });
      h.addClass("ls-upd-sub");
      continue;
    }
    if (line.startsWith("## ")) {
      container.createEl("h3", { text: line.slice(3) });
      continue;
    }
    if (line.startsWith("- ")) {
      const row = container.createDiv({ cls: "ls-upd-li" });
      row.createSpan({ cls: "ls-upd-dot", text: "•" });
      renderInline(row, line.slice(2));
      continue;
    }
    renderInline(container.createDiv({ cls: "ls-upd-p" }), line);
  }
}

function renderInline(parent: HTMLElement, text: string) {
  // **粗体** 拆成多段，其余原样输出
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (!part) continue;
    if (/^\*\*[^*]+\*\*$/.test(part)) {
      parent.createEl("strong", { text: part.slice(2, -2) });
    } else {
      parent.appendChild(document.createTextNode(part.replace(/`([^`]+)`/g, "$1")));
    }
  }
}

interface ModalOpts {
  title?: string;
  historyOnly?: boolean;
}

/** 更新说明 / 历史更新弹窗 */
export class UpdateModal extends Modal {
  plugin: UpdateHost;
  version: string;
  content: string;
  title: string;
  historyOnly: boolean;

  constructor(app: App, plugin: UpdateHost, version: string, content: string, opts: ModalOpts = {}) {
    super(app);
    this.plugin = plugin;
    this.version = version || "";
    this.content = content || "";
    this.title = opts.title || "";
    this.historyOnly = !!opts.historyOnly;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ls-update-modal");
    if (this.historyOnly) {
      contentEl.createEl("h2", { text: this.title || "📜 Living Stone 历史更新" });
      void this.renderHistory(contentEl);
      return;
    }
    contentEl.createEl("h2", { text: this.title || `🎉 Living Stone 已更新至 v${this.version}` });
    const body = contentEl.createDiv({ cls: "ls-upd-body" });
    if (!this.content.trim()) {
      body.createDiv({
        cls: "ls-upd-empty",
        text: "暂无该版本的更新说明。可查看插件设置里的「历史更新」，或仓库中的 CHANGELOG.md。",
      });
    } else {
      renderChangelog(body, this.content);
    }

    const bar = contentEl.createDiv({ cls: "ls-upd-actions" });
    const historyBtn = bar.createEl("button", { text: "查看历史更新" });
    historyBtn.addEventListener("click", () => {
      this.close();
      this.plugin.showUpdateHistory();
    });
    const ok = bar.createEl("button", { cls: "mod-cta", text: "知道了" });
    ok.addEventListener("click", () => this.close());
  }

  async renderHistory(container: HTMLElement) {
    const loading = container.createDiv({ cls: "ls-upd-empty", text: "正在加载历史更新…" });
    const sections = await this.plugin.fetchRemoteChangelogAll();
    loading.remove();
    if (!sections.length) {
      container.createDiv({ cls: "ls-upd-empty", text: "暂无历史更新记录。" });
      return;
    }
    for (const sec of sections) {
      const item = container.createDiv({ cls: "ls-upd-hist" });
      const head = item.createDiv({ cls: "ls-upd-hist-head" });
      head.createEl("strong", { text: `v${sec.version}` });
      if (sec.date) head.createEl("span", { cls: "ls-upd-hist-date", text: sec.date });
      const caret = head.createSpan({ cls: "ls-upd-hist-caret", text: "▸" });
      const detail = item.createDiv({ cls: "ls-upd-hist-body" });
      let open = false;
      head.addEventListener("click", () => {
        open = !open;
        caret.setText(open ? "▾" : "▸");
        detail.toggleClass("is-open", open);
        if (open && !detail.childElementCount) renderChangelog(detail, sec.body.join("\n"));
      });
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

/** 「MD 文档制作说明」弹窗：把插件的解析规则讲清楚，用户可照着自己做书 */
export class BookDocGuideModal extends Modal {
  constructor(app: App) {
    super(app);
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ls-guide-modal");
    contentEl.createEl("h2", { text: "MD 书报文档制作说明" });
    contentEl.createEl("p", {
      cls: "ls-guide-lead",
      text: "Living Stone 只认 Markdown（.md）文件：一个文件就是一本书，文件名就是书库里显示的书名。下面是最省事的做法。",
    });

    const sec = (title: string) => {
      const h = contentEl.createEl("h3", { text: title });
      h.addClass("ls-guide-h");
      return contentEl.createDiv({ cls: "ls-guide-body" });
    };

    let box = sec("一、放文件");
    const ul1 = box.createEl("ul");
    ul1.createEl("li", { text: "每本书单独一个 .md 文件，文件名直接写书名，例如「属灵人（上册）.md」。" });
    ul1.createEl("li", {
      text: "把文件放进同一个目录（或其下的子目录），再把该目录填进「书库」；子文件夹会变成书库里的分类层级。",
    });
    ul1.createEl("li", { text: "目录层级建议不超过三层，太深时侧栏翻起来费劲。" });
    ul1.createEl("li", { text: "文件的编码用 UTF-8；不需要 front matter，有也不影响阅读。" });

    box = sec("二、标标题");
    const ul2 = box.createEl("ul");
    ul2.createEl("li", { text: "用 # / ## / ### 标层级：卷、部用 # 或 ##，章用 ## 或 ###，节再往下一级。" });
    ul2.createEl("li", {
      text: "懒得打 # 也可以：正文里单独一行的「第一章　全本圣经的一幅图画」「第一篇、序言」「第一课　圣经」会被自动认成章节标题。",
    });
    ul2.createEl("li", { text: "「卷一　灵魂体的总论」「第一卷 …」这类单独一行会被认成卷，在目录里单列一层。" });
    ul2.createEl("li", {
      text: "标题尽量短（40 字以内）且独立成行；写成「第一章是…」这种正文句子不会被误认成标题。",
    });

    box = sec("三、正文与插图");
    const ul3 = box.createEl("ul");
    ul3.createEl("li", { text: "段落之间空一行；连续多个空行会被合并，不影响排版。" });
    ul3.createEl("li", { text: "插图用 Obsidian 的嵌入写法 ![[图片.png]]，图片缺失时该行会自动跳过，不会留破图。" });
    ul3.createEl("li", { text: "「上一篇 回目录 下一篇」这类导航行会被自动去掉；书名、版权页想留就正常写。" });
    ul3.createEl("li", { text: "标题里的 **粗体**、==高亮== 等标记，目录与正文都会按渲染后的样子显示。" });

    box = sec("四、最小示例");
    const pre = box.createEl("pre", { cls: "ls-guide-code" });
    pre.createEl("code", {
      text: [
        "# 卷一　灵魂体的总论",
        "",
        "## 第一章　全本圣经的一幅图画",
        "",
        "正文第一段……",
        "",
        "正文第二段……",
        "",
        "## 第二章　人的三部分",
        "",
        "正文……",
        "",
        "### 一、灵",
        "",
        "正文……",
      ].join("\n"),
    });

    box = sec("五、做完之后");
    const ul5 = box.createEl("ul");
    ul5.createEl("li", { text: "回到插件设置，在「书库」里添加刚才的目录；左侧栏立刻能看到书目与目录树。" });
    ul5.createEl("li", { text: "书名不对、分类太乱，多半是目录填到了子层：把上一级目录也加进去即可。" });
    ul5.createEl("li", { text: "不想看到某本书或某个文件夹，用书行 / 目录行末尾的忽略按钮，随时可恢复。" });

    const foot = contentEl.createDiv({ cls: "ls-guide-foot" });
    foot.createDiv({
      cls: "ls-guide-tip",
      text: `懒得自己做？加 QQ 群 ${QQ_GROUP} 可直接下载 800+ 份已整理好的 md 书报文档。`,
    });
    const copy = foot.createEl("button", { cls: "mod-cta", text: `复制群号 ${QQ_GROUP}` });
    copy.addEventListener("click", () => void copyText(QQ_GROUP));
    const ok = foot.createEl("button", { text: "知道了" });
    ok.addEventListener("click", () => this.close());
  }

  onClose() {
    this.contentEl.empty();
  }
}

/** 更新功能对插件实例的最小依赖（避免和 main.ts 循环引用） */
export interface UpdateHost {
  manifest: { version: string; dir?: string; id: string };
  app: App;
  settings: {
    autoCheckUpdate: boolean;
    lastVersion: string;
    lastUpdateCheckAt: number;
    dismissedVersion: string;
  };
  saveSettings(): Promise<void>;
  showUpdateHistory(): void;
  fetchRemoteChangelogAll(): Promise<{ version: string; date: string; body: string[] }[]>;
}

/** 拉取远端文件；失败返回 null（调用方决定提示方式） */
export async function fetchRemote(file: string) {
  try {
    const res = await requestUrl({ url: UPDATE_BASE + file, method: "GET", throw: false });
    if (!res || res.status !== 200) return null;
    return res;
  } catch {
    return null;
  }
}
