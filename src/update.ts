import { App, Modal, Notice, requestUrl } from "obsidian";

/* ============ 自动更新 ============
   只更新插件本体三个文件：main.js / manifest.json / styles.css。
   更新源是 GitHub 仓库 main 分支的原始文件，因此发版流程只有两步：
     1. 改版本号 → npm run build → 提交并推送 main；
     2. 打 tag（必须与 manifest.version 完全一致）建 Release，便于手动下载。
   书库里的 md 文档不参与更新（体积大，且由用户自己维护）。 */
export const UPDATE_REPO = "ViaCai/living-stone";
export const UPDATE_BRANCH = "main";
export const UPDATE_BASE = `https://raw.githubusercontent.com/${UPDATE_REPO}/${UPDATE_BRANCH}/`;

/** 某个版本的 Release 页面；不传版本则指向列表页 */
export function releaseUrl(version?: string) {
  return version
    ? `https://github.com/${UPDATE_REPO}/releases/tag/${version}`
    : `https://github.com/${UPDATE_REPO}/releases`;
}

/* 书报文档不随插件分发：全量 800+ 份 md 体积太大，放 QQ 群。 */
export const QQ_GROUP = "1128049033";
export const MD_DOC_TIP =
  "本插件需要 md 格式的书报文档。由于文件较大，请加 QQ 群 " +
  QQ_GROUP +
  " 下载 800+ 份 md 文档，解压后放进 Obsidian 仓库的任意目录，再到下方「书库」里填写该目录即可。";

/* 1.1.0 的更新说明：措辞与仓库 CHANGELOG.md 保持一致。
   发下一版时，照这个样子再加一段，键用新的版本号。 */
const CHANGELOG_1_1_0 = `## [1.1.0] - 2026-11-27

这次主要是把用起来别扭的地方修顺，书库里的 md 文件一个都不用动，覆盖安装即可。

### 新增
- **新手引导**：第一次装好插件、打开 Obsidian 时会自动弹出四步小教程——认识界面、把书放进来、浏览与搜索、开始阅读。每一步都能直接点着试一试，之后可在设置里重看。
- **「正在阅读」书架**：侧栏顶部放常读的书，一眼点开；没有封面图时用正文开头几行当封面。加书用书行末尾的 ⋯。
- **分享书**：书行 ⋯ 里可以分享这一篇 md；文件夹 ⋯ 里可以把整个分类打包成 zip，微信和电脑都能直接打开。手机上没有分享面板时会自动存进库里的「Living Stone 分享」文件夹。

### 改进
- **检索范围改成浮层**：以前范围选择会占掉侧栏上半屏，手机横屏几乎看不到。现在收在搜索框右边的小树按钮里，勾完点「完成」就收起；点外面或按 Esc 也会关。
- **书库管理改成浮层**：改名、排序、添加书库都在侧栏齿轮的小浮层里完成，矮窗口也能完整显示。
- **已选范围只在浮层里显示**，侧栏不再挂一排标签。
- **搜索结果顶部那一栏**：排序和翻页不再透出背后的 × 字样，窄侧栏下也不会挤成一团。

### 修复
- 路径输入框的自动补全列表在浮层关掉后仍留在页面上，已清理。
- 手机横屏、窗口很矮时浮层不再超出屏幕。
`;

/* 1.1.8 的更新说明：措辞与仓库 CHANGELOG.md 保持一致。 */
const CHANGELOG_1_1_10 = `## [1.1.10] - 2026-12-05

修一处标记叠用的小毛病。

### 修复
- **相邻两句分别加标记不再串位**：上一句已经加了高亮，接着给下一句加下划线时，下划线的开头会跑到上一句高亮的收尾符前面，正文里还多出一个「==」符号。现在会老老实实接在后面。
- **标记清单不再漏下划线**：接着上一处，这种看起来只有高亮的句子，其实还带着一条下划线。侧栏标记页现在也能列出来，跟阅读器目录里的数量对得上。
`;

const CHANGELOG_1_1_9 = `## [1.1.9] - 2026-12-05

这一版把「标记」做成了能管起来的东西：哪句加了高亮，都能翻出来、跳过去、批量撤掉。

### 新增
- **阅读器里的标记清单**：目录面板多了「标记」页签，这一篇里的高亮、下划线按顺序列出，点一下就跳到原文那一处。
- **侧栏管全库标记**：左侧栏多了「标记」子页，全库所有书报的标记按书分组，一处不漏。几千处也不卡，一边滚一边续。
- **批量取消标记**：清单里可以勾多条一起处理，也可以单条撤掉。
- **只认高亮和下划线**：标记清单默认只列高亮与下划线。加粗、删除线在长文里太常见，想一起看就在设置里单独打开。

### 改进
- **取消标记只去符号，不删正文**：按钮叫「取消标记」，做的是把高亮、删除线、加粗的那几个符号本身拿掉，文字一个字不动。同一句里套了好几层时，取消外层不会连带砍掉里层。
- **做标记时不再闪**：加或撤一处标记，正文不会再整屏白一下，滚动位置也不跳。
- **扫描快了很多，而且会记住**：全库标记扫过一次就存到插件目录，下次启动只重读改过的篇；扫的过程中列表不跳回顶部，改完一篇只重扫那一篇。
- **标记缓存瘦身**：默认不列加粗，缓存里也就不存加粗。之前一份三兆多的缓存，现在只有几百 KB。

### 修复
- **阅读区漏正文**：正文里孤零零一行「回目录」被当成导航删掉了；标题行末尾的「书名：…」有时候把整个标题吞成空。现在只清理真正的导航行和章节标题上的尾注。
`;

const CHANGELOG_1_1_8 = `## [1.1.8] - 2026-12-04

小修补，专治书库里两个「位置」问题。

### 修复
- **展开文件夹不再跳回顶部**：在书库里展开或收起文件夹，列表会停在原处，被点的那个文件夹也不会挪位。之前从中间往下滚着点，偶尔会被甩回最上面。
- **首次启动时定位一次就成功**：刚打开 Obsidian、侧栏还停在书库时，点「在文件列表中定位」现在会直接滚到目标文件并标出方框，不用再点第二次。
`;

/* 1.1.7 的更新说明：措辞与仓库 CHANGELOG.md 保持一致。 */
const CHANGELOG_1_1_7 = `## [1.1.7] - 2026-12-04

这一版让正文可以动手：选中文字就能复制、高亮、加删除线、加粗；还把「一个文件夹就是一本书」这件事补齐，顺手修了移动端状态栏和书库定位的几处别扭。

### 新增
- **选中文字就能动手**：阅读区里选中一段正文，上方会浮出小工具条——复制、高亮、删除线、加粗。复制得到的是去掉标记的干净正文；另外三种直接写回原 md 文件，在 Obsidian 里打开原文也看得见，重启还在。
- **再点一次就是取消**：对同一段文字再点一次同样的格式，加的标记会撤掉。同一句话在原文里出现多次时，取离当前阅读位置最近的那一处，并提示共有几处。
- **跨段、列表也能加**：选中跨段落时按段分别加标记；选中列表时逐行加，符号留在标记外面。
- **文件夹当一本书**：一个文件夹里装了很多篇 md 时，可以整个文件夹一起加入「正在阅读」，书架上只有一条。点这条卡片会在书库里展开并高亮那个文件夹。
- **显示当前文件**：阅读器工具栏多了个文件夹按钮，点一下就在左侧书库里定位到当前正在读的这本书。

### 改进
- **状态栏不再被挡住**：手机端底部那排悬浮按钮会盖住阅读区的字数、全文进度和章节进度。现在会按实际遮挡的高度把状态栏抬到按钮上方，按钮收起时不留白。
- **写完正文停回原处**：加完标记重画后仍停在你刚才读的位置，阅读历史顺序也不受影响。

### 修复
- **点阅读历史不再重排**：以前点开一条旧记录、读过之后它会被顶到最前面。现在只更新「读到哪儿」，顺序和上次阅读时间都不变。
- **「在文件夹中定位」第一次就成功**：以前常常要再点一次才定位到。现在会等目标真正出现后再滚动和高亮。
- **定位的方框不再漏亮**：书库需要滚动较远距离时，以前只会滚过去却不显示外框；现在滚完仍会亮出边框。
`;

/* 1.1.6 的更新说明：措辞与仓库 CHANGELOG.md 保持一致。 */
const CHANGELOG_1_1_6 = `## [1.1.6] - 2026-12-03

这一版主要把「更多」菜单补齐：书和文件夹都能改名，空文件夹也能定位和删除，右键直接叫出菜单；顺手修好了中文序号的排序。

### 新增
- **重命名**：书行和文件夹行的 ⋯ 里都多了「重命名」。书只改文件名、扩展名自动保留；文件夹改名后，里面的子目录和书一起跟着走。名字里有非法字符或目标位置已有同名文件时会当场提示，改完直接回车即可。
- **改名不留死路径**：这本书的阅读进度、「正在阅读」清单、正开着的阅读器都会自动换到新名字，不会出现点不开的旧记录。

### 改进
- **右键就是「更多」**：书行、文件夹行、阅读历史条目的右键，弹出的就是行末 ⋯ 那个菜单，不用再瞄准小按钮；长按仍是新标签页打开。
- **空文件夹也有完整菜单**：以前没有书的文件夹只剩「忽略」，现在同样提供「在文件列表中定位」「重命名文件夹」「删除文件夹」；只剩空子文件夹的父目录也一样。
- **「删除整个分类」删的是真文件夹**：整个文件夹连同里面的子目录、md 和其他文件一起移到回收站，不再逐篇删除；确认框写清了删的是哪个文件夹、能不能恢复。
- **中文序号排序**：「第一篇 / 第二篇 / 第十篇」「周一～周日（星期一～星期日）」按实际顺序排列，不再按汉字编码乱排；和阿拉伯数字混排也按同一数值排。
`;

/* 1.1.5 的更新说明：措辞与仓库 CHANGELOG.md 保持一致。 */
const CHANGELOG_1_1_5 = `## [1.1.5] - 2026-12-01

打开分类不再卡顿，几千本书也能一口气看完。

### 改进
- **书库改成虚拟滚动**：点开分类后所有书目立刻都在列表里，一路能滚到底，不用再点「还有 N 篇」。侧栏始终只保留屏幕附近的几十行，即使有 2000 多本书的分类也不会把 Obsidian 拖慢。
- **书行仍是原来的两行**：第一行书名、第二行来源；书名过长显示省略号，鼠标悬停仍可看全名。
- 展开状态、当前正在读的书、更多菜单和长按打开新标签页都照旧；滚动位置在重绘后也会保持在原来那一行。
`;

/* 1.1.4 的更新说明：措辞与仓库 CHANGELOG.md 保持一致。 */
const CHANGELOG_1_1_4 = `## [1.1.4] - 2026-11-29

搜索结果列表不再自己往下跑，位置由你说了算。

### 改进
- **列表不会自己往下跳了**：检索过程中长出新结果时，你停在哪一条就还在哪一条，读到的内容不会被顶走。视口下方还有没看到的，右下角会出现「↓ 还有 N 条」，点一下才跳到底部看最新的，到底后提示自动收起。

### 修复
- 换个词重新搜索时，列表还停在上一次的位置；现在换关键词、改检索范围、换排序都会回到顶部。
- 新搜索时滑块跑到最下面、还一直自动往下拉，已修好。
- 检索结束整页重画后仍停在你正在看的那一条；结果变多切成按页显示时，也落在你所在的那一页。
`;

/* 1.1.3 的更新说明：措辞与仓库 CHANGELOG.md 保持一致。 */
const CHANGELOG_1_1_3 = `## [1.1.3] - 2026-11-29

搜索这块几乎重做了一遍：结果不再等全部扫完才出来，往下翻也不会被打断。

### 改进
- **边搜边出**：找到一篇就先显示一篇，列表边搜边长，统计行写着「检索中 217/4113」，不用再对着进度条干等整库扫完。
- **滚到底也能继续看**：检索过程中不再只显示 50 条，已经找到的都铺出来；贴着底部时新结果自动接在下面。极端情况最多铺 400 条，超出会提示还有多少条。
- **检索结果的点击和书库一致**：单击在当前阅读器里切换这本书，长按（电脑上右键、Ctrl/⌘+单击、中键）在新标签页另开。原来的「双击才新开」取消，单击立刻生效。
- **结果里标出正在读的那本**：标题用强调色、左侧加一道竖条，换书时标记跟着走。

### 修复
- 检索结束时列表不再跳回开头，仍停在你正在看的那一条；切成按页显示时也落在对应那一页。
- 检索过程中不会再出现「滚到底却一直等不到新结果」的情况。
`;

/* 1.1.2 的更新说明：措辞与仓库 CHANGELOG.md 保持一致。 */
const CHANGELOG_1_1_2 = `## [1.1.2] - 2026-11-28

第一次安装的人拿到的是一个干净的插件，不再替你把书库路径填好。

### 修复
- **新装不再预置书库**：以前装好就自带一个「02 资源/03 书库」，可多数人的书并不放在那儿，于是侧栏一片空白还报「这个目录下没有 Markdown 文档」。现在第一次打开时书库是空的，左侧栏写明「还没有添加书库」，点按钮就能指定你真正放书的文件夹，光标直接落到路径输入框。
- 搜索页在没有书库时也会指路，不再只提示「输入关键词检索」。
- 已经配过书库的老用户不受影响：原来的路径、书库名、顺序都照旧。
`;

/* 1.1.1 的更新说明：措辞与仓库 CHANGELOG.md 保持一致。 */
const CHANGELOG_1_1_1 = `## [1.1.1] - 2026-11-28

这一版把找书、认书、读书三个环节里最容易卡手的地方一一修了，书库里的 md 文件不用动，覆盖安装即可。

### 改进
- **在文件列表中定位**重做：点书或文件夹的 ⋯ → 在文件列表中定位，会自动展开文件列表、滚到目标并停在可视区中央，目标文件闪一下、所在文件夹也会标出来。列表很长、连着点好几本、空文件夹都能正确定位。
- **书名和文件名上的关键词更醒目**：高亮改用主题强调色底、反白加粗，书名和文件名都会标出来。
- **索引可以按需要重算**：设置页「搜索」分组能看到索引篇数、大小、更新时间，并提供「增量更新」（只补改动过的书）和「全部重建」；书库侧栏齿轮浮层里也有这两个按钮。
- **搜索页更清爽**：索引详情收成一行「✓ 索引已就绪（N 篇）」。

### 修复
- 右侧滑轨的章节名被正文盖住：纲目改为贴着横线上沿的实底贴条，宽度与横线一致。
- 鼠标移到两圆点之间的空白处，不再弹出旁边章节的纲目。
- 鼠标压在圆点上滚滚轮时正文滚不动，已修好。
- 拖动右侧滚动条时不再误触发纲目。
`;

/* 更新日志的离线兜底：联网失败时也能看到当前版本改了什么。
   完整历史请查看插件设置里的「历史更新」（读仓库 CHANGELOG.md）。 */
export const CHANGELOG_CONTENT: Record<string, string> = {
  "1.1.10": CHANGELOG_1_1_10,
  "1.1.9": CHANGELOG_1_1_9,
  "1.1.8": CHANGELOG_1_1_8,
  "1.1.7": CHANGELOG_1_1_7,
  "1.1.6": CHANGELOG_1_1_6,
  "1.1.5": CHANGELOG_1_1_5,
  "1.1.4": CHANGELOG_1_1_4,
  "1.1.3": CHANGELOG_1_1_3,
  "1.1.2": CHANGELOG_1_1_2,
  "1.1.1": CHANGELOG_1_1_1,
  "1.1.0": CHANGELOG_1_1_0,
  "1.0.0": `## [1.0.0] - 2026-11-27

第一个公开发布的版本。装好之后，你可以：

- **在侧栏按文件夹找书**：左边一栏就是书库，文件夹就是分类，文件名就是书名。顶上输入几个字，马上筛出想要的书。书库可以加好几个，各自起名字、排顺序。
- **搜索正文里的字**：侧栏切到「搜索」，输入关键词就能在全书库里找，命中的那段话会高亮。多个词用空格分开。
- **在独立标签页里读书**：一本书一个标签页，可以同时开好几本。带目录面板，开合目录时正文不会跳走。
- **按自己的习惯排版**：字号、行距、段距、每行最宽多少、首行缩进、左边显示行号，都能调；每一项后面有 ↺，随时恢复默认。
- **知道还剩多少**：阅读区底部显示总字数、整本读了多少、这一章读了多少，三项可以分别关掉。
- **下次接着读**：每本书读到哪儿都记着，重新打开直接回到那一页；「阅读历史」里是最近读过的书。
- **右侧滑轨上的圆点**：每个章节对应一个小圆点，鼠标停上去能看到章节名，不想要可以关掉。
- **一本书可以另开一页**：单击是切换当前这本，长按（电脑上右键）是在新标签页另开一本。
- **不想看的可以藏起来**：整个文件夹或某一本书都能忽略，不显示也不参与搜索，随时能恢复。
- **自动检查新版本**：每次启动看一眼 GitHub，有新版本就在右上角提示，可以一键更新、查看改了什么，或者这个版本先不提醒。

### 说明
- 插件本身不含书报文档，需要 md 格式的文档。800+ 份整理好的书可以加 QQ 群 1128049033 下载。
- 检查更新只读取本仓库放在 GitHub 上的公开文件，不上传任何数据、不收集统计信息、不加载远程脚本。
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

/** 复制文本：交给 Clipboard API，失败时提示用户手动记下 */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    new Notice(`已复制：${text}`);
  } catch {
    new Notice(`复制失败，请手动记下：${text}`);
  }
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
      // 整条内容包在一个块里，加粗标签保持行内；项目符号交给 CSS 的 ::before，
      // 避免 strong / 文本各自成为 flex 子项被挤成一字一列。
      const row = container.createDiv({ cls: "ls-upd-li" });
      renderInline(row.createDiv({ cls: "ls-upd-text" }), line.slice(2));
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
      parent.appendChild(activeDocument.createTextNode(part.replace(/`([^`]+)`/g, "$1")));
    }
  }
}

interface ModalOpts {
  title?: string;
  historyOnly?: boolean;
  /** 传入要下载的版本号：弹窗底部出现更新按钮 */
  downloadVersion?: string;
  /** 有一键更新能力时传进来：主按钮变成「立即更新」，另留一个跳 Release 页面的次按钮 */
  onUpdate?: (version: string) => void;
}

/** 更新说明 / 历史更新弹窗 */
export class UpdateModal extends Modal {
  plugin: UpdateHost;
  version: string;
  content: string;
  title: string;
  historyOnly: boolean;
  downloadVersion: string;
  onUpdate: ((version: string) => void) | null;

  constructor(app: App, plugin: UpdateHost, version: string, content: string, opts: ModalOpts = {}) {
    super(app);
    this.plugin = plugin;
    this.version = version || "";
    this.content = content || "";
    this.title = opts.title || "";
    this.historyOnly = !!opts.historyOnly;
    this.downloadVersion = opts.downloadVersion || "";
    this.onUpdate = opts.onUpdate ?? null;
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
    const right = bar.createDiv({ cls: "ls-upd-actions-right" });
    if (this.downloadVersion) {
      if (this.onUpdate) {
        const up = right.createEl("button", { cls: "mod-cta", text: "立即更新" });
        up.addEventListener("click", () => {
          const v = this.downloadVersion;
          this.close();
          this.onUpdate?.(v);
        });
        const link = right.createEl("button", { text: "打开 Release 页面" });
        link.addEventListener("click", () => {
          window.open(releaseUrl(this.downloadVersion), "_blank");
        });
      } else {
        const dl = right.createEl("button", { cls: "mod-cta", text: "前往下载" });
        dl.addEventListener("click", () => {
          window.open(releaseUrl(this.downloadVersion), "_blank");
          this.close();
        });
      }
    }
    const ok = right.createEl("button", { text: "关闭" });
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
      if (sec.date) head.createSpan({ cls: "ls-upd-hist-date", text: sec.date });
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
