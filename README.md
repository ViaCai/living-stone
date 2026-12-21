# Living Stone

把一堆 Markdown 文件，变成一个能翻目录、能全文搜索、能接着上次读的书库。

左边是书库，右边是阅读器；关掉 Obsidian 再打开，还停在上次读到的那一页。

> **插件本身不带书。** 需要现成的 md 书报文档，可以加 QQ 群 **1128049033** 下载（800+ 份），解压后放进 Obsidian 仓库的任意目录即可。

## 一分钟上手

1. **装插件**：把 Release 里的三个文件放进 `你的仓库/.obsidian/plugins/living-stone/`，再到「设置 → 第三方插件」里启用。（也可以用 BRAT，见下方「安装」）
2. **放书**：把 `.md` 文件放进仓库里的某个文件夹，一个文件就是一本。
3. **告诉插件书在哪**：打开插件设置，在「书库」里填这个文件夹的路径；或者点左侧栏顶部的 **⚙ 齿轮 → 添加书库**。
4. **开始读**：点左侧竖条最上面的**书本图标**，书库面板就会出现在左边；点书名，书会在右边的标签页里打开。

装好后第一次打开 Obsidian，会自动弹出**新手引导**：四步，每步都能直接点一点试试，看完就会用了。之后想重看，去「设置 → Living Stone → 新手引导」。

新装**不会预置任何书库**——你的书放在哪个文件夹只有你知道。左侧栏这时会显示「还没有添加书库」，点里面的「添加书库」按钮就能指定。

## 界面速览

| 位置 | 是什么 |
| --- | --- |
| **左侧栏** | 上面是「正在阅读」书架，下面是「书库 / 搜索」两个子页 |
| **阅读器标签页** | 正文、目录、阅读设置都在这里，可以同时开好几本 |
| **阅读区底部状态栏** | 总字数、整本进度、本章进度（可分别开关） |
| **右侧滚动滑轨** | 每个标题一条横杠，靠近时变长变粗并浮出标题与正文预览；长按可打开全局大纲 |

## 书库侧栏

**「书库」子页**按文件夹层级列出所有书，书名就是文件名。

- 顶部输入框输入几个字，立刻筛出书名里含这几个字的书，**命中的字会高亮标出**；右边的 × 一键清空。筛选时「正在阅读」书架暂时让位，结果紧贴搜索框，清空后书架会回来。结果按「书库 → 分类」两层展开，**每组默认展开，先列出前 20 本**，不用点开分类就能看到书；组末点「继续显示本类剩余 N 本」只加载这一组，收起某组也只清掉它自己的书行，其他组的书照常可见。换关键词会重置各组加载量。
- 文件夹前面的小三角可以展开/收起；后面的数字是这个文件夹里有几篇。
- 每行书末尾有 **⋯**，点开可以：加入「正在阅读」、分享这篇 md、在新标签页打开、**在文件列表中定位**、**删除这本书**、忽略这本书。删除会先弹二次确认，文件移入回收站（不可用时进库内 `.trash`），不是永久删除。
- 文件夹行的 **⋯** 可以：把整个分类加入书架、把整个分类打包分享、**在文件列表中定位**、**删除整个分类**、忽略这个文件夹；整类删除同样需要二次确认。
- 空文件夹也会列出来（显示「0」），不想要就隐藏掉，之后能在「已忽略」里恢复。

**顶部的「正在阅读」书架**放你常读或正在读的书：有封面图就用封面图，没有就把正文开头几行排成一本摊开的书的样子。往书架里加书用上面说的 **⋯** 菜单；封面大小可以在齿轮里的「书库管理」调（小 / 中 / 大）。

如果一本书被拆成了很多篇 md、放在同一个文件夹里，可以在文件夹的 **⋯** 里「加入「正在阅读」」——书架上只会多出一条文件夹卡片，不会把里面的文章一篇篇摊出来。点这张卡片不打开正文，而是在书库里展开并高亮那个文件夹。

**⚙ 齿轮（书库管理）**：改书库名字、上下移动排序、移除书库、添加新书库，都在这个浮层里完成，不用跳回设置页。

## 搜索

左侧栏切到「搜索」子页：

- 默认**全文搜索正文**，不只搜书名；结果里会用高亮标出命中的那段话。
- 可以直接贴**完整的一句话**来搜（标点不用去掉），不要求拆成一个个词。
- 插件会在后台建一份本地索引（只存很小的签名，不往你的笔记里写文件）。建好之后搜索只需读很少几本书，几千篇的大库也不会卡。新增、删除或修改书籍都会自动更新索引；索引还没建好或被系统清理时会自动重建，期间退回全库扫描，结果不受影响；手机和平板同样可用。
- 搜索页最上方只保留一句**索引状态**（例如「索引已就绪（1234 篇）」）。索引大小、最后更新时间和建立进度放在设置页「搜索」分组里；那里有两个按钮：「**增量更新**」只重读改动过的书，「**全部重建**」清空后重新生成全部索引。
- 多个关键词用**空格**分开，比如 `信心 祷告`。
- 搜的时候**边搜边出**：找到一篇就先列一篇，不用等整库扫完。列表**不会自己往下跳**——停在哪儿就还在哪儿，下面又长出新结果时，右下角会出现「↓ 还有 N 条」，点一下就到底部看最新的。
- 结果行的操作和左侧书库一致：**单击**切换当前这本书；**长按**（电脑上右键、`Ctrl`/`⌘`+单击、中键）在新标签页另开。正在读的那本会在结果里标出来，换书时标记跟着走。
- 搜索框右边有个**范围按钮**（像一棵小树），点开是「检索范围」浮层：
  - 默认「全库」；
  - 目录按书库顺序排列，书库之间有分割线；也可以按文件夹勾选，只搜某几个分类；
  - 每个书库名字前有全选框：点一下选整个库（✓），再点一下全部取消；只勾了部分分类时显示「–」，这时点一下会补齐整库；
  - 勾了父文件夹等于勾中它下面所有内容；
  - 已经选了哪些，列在浮层最下方，点 × 就能去掉一个；
  - 选好点「完成」，浮层关掉，范围按钮上会显示选了几个。
- 点浮层外面任意位置，或者按 Esc，同样会关掉浮层，不会丢掉已经勾好的范围。

## 阅读器

打开一本书，就在一个独立标签页里读：

- **目录**：左上角按钮开合；开合时正文不会跳位置。
- **阅读设置**（工具栏里的 A 图标）：字号、行距、段距、版心宽度、不限制行宽、首行缩进两字、显示行号，每一项后面都有 ↺ 单独恢复默认。
- **行号**只显示在左边，不会被复制进文字里。
- **滑轨纲目**：正文右侧每个标题一条横杠，平时是短灰线；鼠标靠近或手指贴着右缘滑动时，附近的横杠按距离渐长、变粗，最近的一条浮出标题和正文预览，同一时刻只浮出一张卡片，点横杠即跳到卡片显示的那一节。触屏的命中距离跟着横杠长度变化，横杠够不到正文右缘时至少伸到正文右缘；按住或拖动滚动条滑块时，卡片显示当前正在读的章节；触屏在横条区滑动后抬手，落点还在横条或拉长横条围成的曲线范围内才跳转。滑轨开关在「阅读设置」和插件设置里都有。
- **全局大纲**：长按一条横杠（鼠标左键或触屏按住约 0.45 秒）弹出纲目面板，面板出现在最长横条的左侧并随横条伸缩让位；鼠标或手指沿横条滑动时，面板纲目跟着高亮并滚动到对应条目，面板打开时不再显示标题卡片。支持按标题搜索、折叠层级、点标题跳转；点面板外或按 Esc 关闭。面板右上角齿轮里可调字号、点标题后保持纲目打开、显示完整标题、标题间分割线，点设置弹窗以外会收起设置。拖滑轨、按滑块或长按滑轨空白处不会弹出面板。
- **正文链接与媒体**：正文里的双链、内链可以直接点击跳转（`Ctrl`/`⌘` 点击在新标签页打开），悬停时沿用 Obsidian 的页面预览；`![[音频]]`、`![[视频]]` 等嵌入带播放控件，点一下就能播放；宽表格只在表格内部横向滚动，不会把阅读区撑出横向滚动条。
- **进度与历史**：「阅读历史」里是最近读过的书，保留多少本可以设（5–200）；每本书读到哪儿都自动记住，下次打开直接续上。点历史里的旧书只是回到它读到的地方，不会把它顶到列表最前面。
- **划词工具条**：选中正文后上方浮出小工具条——**复制**（得到去掉标记的干净正文）、**高亮**（`==`）、**删除线**（`~~`）、**加粗**（`**`）。后三种直接写回原 md 文件，用别的编辑器打开也看得见；对同一段再点一次同样的格式就是取消。
- **在书库中显示当前文件**：工具栏里的文件夹图标，点一下就在左侧书库里展开并高亮正在读的这本。

## 分享与导出

- **分享一篇**：书行 **⋯ → 分享 md 文档**。
- **分享一整个分类**：文件夹 **⋯ → 分享整个分类**，会把里面的书打成一個 zip 包，微信、Windows、macOS 都能直接打开。
- 电脑上会弹出系统分享/保存窗口；手机上如果系统不给分享面板，文件会自动存进库里的 **Living Stone 分享** 文件夹，去系统「文件」里找到再转发即可。

## 手机与平板

- 界面同样分「书库 / 搜索」，改为浮层的地方（检索范围、书库管理）都会贴着按钮弹出，点外面就收起，不会把整屏占满，横屏也能完整显示。
- 单击换书，**长按**在新标签页另开一本（电脑上也可以右键）。
- 目录、阅读设置、检索范围都是按钮点开的浮层，小屏上不会把正文挤没；字号、行距这些排版设置手机上一样能用。

## 安装

### 手动安装

1. 到 [Releases](https://github.com/ViaCai/living-stone/releases) 下载最新的 `main.js`、`manifest.json`、`styles.css`；
2. 在仓库里建文件夹 `.obsidian/plugins/living-stone/`，把三个文件放进去；
3. 打开 Obsidian →「设置 → 第三方插件」→ 关闭安全模式 → 启用 **Living Stone**。

### BRAT（能自动跟进新版本）

先装 [BRAT](https://github.com/TfTHacker/obsidian42-brat)，再添加仓库 `ViaCai/living-stone`。

## 更新

插件每次启动会去 GitHub 看一眼有没有新版本（可以在设置里关掉）。有的话，右上角会弹出提示：

- **立即更新**：自动下载三个插件文件并替换，校验不通过会自动回滚到更新前的版本，插件目录里不会留下多余文件；完成后按提示重启 Obsidian；
- **查看详情**：看这个版本改了什么；
- **不再提醒**：这个版本先跳过，之后仍可在设置里手动检查。

设置页底部「更新」里可以：开关自动检查、立刻检查一次（发现新版本同样能直接更新，也可以打开 Release 页面手动下载）、看当前版本的更新说明、翻历史更新。

## 书报文档怎么写

一个 `.md` 文件就是一本书，**文件名就是书名**。

- 用 `#` / `##` / `###` 标层级；
- 也可以直接写「第一章　…」「卷一　…」「第一篇、序言」这类**独立成行**的标题，插件会自动认出来；
- 段落之间空一行；插图用 `![[图片.png]]`；
- 「上一篇 回目录 下一篇」这类导航行会被自动去掉。

设置页顶部有「MD 文档制作说明」，里面有一份可以直接照抄的最小示例。

## 常见问题

**书库里看不到书？**
多半是「书库」路径填到了子层。把**上一级**文件夹也加进去；或者到「已忽略」里看看是不是被忽略了。放进去的新文件如果没出现，执行命令「重建书库索引」。

**书名是一串英文/数字？**
书名取的是文件名，改文件名即可。

**搜索搜不到？**
先确认搜的是正文里的词，且没有被检索范围限制在某个空分类里；被忽略的书和文件夹不参与搜索。

**排版改乱了？**
「阅读设置」里每一项后面都有 ↺，点一下恢复默认；也可以在设置页里逐项恢复。

**手机上找不到「更多」按钮？**
每行书末尾都有 **⋯**；也可以长按书行另开一本。

## 网络使用说明

插件只在以下情况访问 `raw.githubusercontent.com`（本仓库的公开文件），除此之外不联网：

- 「自动检查更新」开启时，每次启动读取 `manifest.json` 比对版本号；
- 点击「立即更新」时下载 `main.js` / `manifest.json` / `styles.css`，校验通过后覆盖当前插件文件；
- 打开「更新说明 / 历史更新」时读取 `CHANGELOG.md`。

只做读取与下载：不上传任何数据，不收集统计信息，不加载远程脚本。书库里的 md 文档始终只在本机。

## 开发

```bash
npm install
npm run dev     # 监听构建
npm run build   # 生产构建
npm test        # 回归测试（test:views / test:tree / test:open / test:bible / test:sibling）
```

发版流程：

```bash
# 1. 改 manifest.json / package.json / versions.json 里的版本号并更新 CHANGELOG
npm run build
git add -A && git commit -m "release: 1.0.0" && git push
# 2. 建 Release：tag 必须与 manifest.json 的 version 完全一致（不带 v 前缀）
gh release create 1.0.0 --title "Living Stone 1.0.0" --notes-file CHANGELOG.md \
  main.js styles.css manifest.json
```

## English

**Living Stone** turns a folder of Markdown files into a browsable book library inside Obsidian: a library sidebar on the left, a reader in a tab on the right, and your reading position is remembered between sessions.

- **Library sidebar** — folder tree plus instant title filtering (matched words are highlighted), split into “Library” and “Search” tabs. Each book/category “⋯” menu can reveal the file in Obsidian's file explorer or move it to trash after a confirmation.
- **Full-text search** — searches the body text by default, with highlighted hits; you can paste a whole sentence (punctuation included), or separate keywords with spaces. A background local index keeps large libraries fast (only tiny signatures are stored, nothing is written into your vault); adding, deleting or editing books updates it automatically. Progress, ready state, index size and last build time appear at the top of the search pane and in Settings → Library. If the index is missing or cleared by the system it is rebuilt automatically, falling back to a full scan in the meantime; works on mobile too. A scope button next to the search box opens a floating panel where you tick the folders to search.
- **“Reading now” shelf** — pin books to a shelf at the top of the sidebar; covers use the book's first image, or a text preview when there is none.
- **Reader in a tab** — table of contents, font size, line height, paragraph spacing, content width, first-line indent and line numbers, each resettable on its own.
- **Progress and history** — remembers where you stopped in every book and keeps a configurable list of recently read books.
- **Scroll rail outline** — each heading gets a bar on the right rail; bars near the mouse or finger lengthen and thicken, and only one nearest bar shows a card with its title and a text excerpt. Click or tap a bar to jump to the heading shown on the card; hold or drag the scrollbar thumb to see the section currently being read; a touch swipe across the bars jumps only when you lift your finger inside the rail band or the curved profile of the lengthened bars. Long-press a bar to open a searchable, collapsible outline panel that sits to the left of the rail and shifts with the bars; sliding along the bars moves the highlighted entry and scrolls the list to it, and the title card is hidden while the panel is open. The settings popover offers font size, keep-open, full-title and divider options; click outside it or press Esc to close. Holding or dragging the rail/thumb never opens the panel.
- **Links and media** — wikilinks and internal links in the reader can be clicked directly (`Ctrl`/`⌘`-click opens in a new tab) and show Obsidian's page preview on hover; audio/video embeds come with playback controls, and wide tables scroll horizontally inside the table instead of adding a horizontal scrollbar to the reader.
- **Share** — send one `.md` file, or pack a whole folder into a zip.
- **Multiple libraries and ignore lists** — add several root folders, rename and reorder them from the sidebar; ignore folders or single books and restore them later.
- **Onboarding** — a four-step interactive tour opens automatically on first install and can be replayed from the settings.
- **Automatic updates** — checks GitHub at startup and shows a notice when a newer release exists; one click downloads and replaces the three plugin files after verifying them.

### Installation

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release.
2. Put them in `<vault>/.obsidian/plugins/living-stone/`.
3. Enable **Living Stone** in **Settings → Community plugins**.

You can also install it with [BRAT](https://github.com/TfTHacker/obsidian42-brat) by adding `ViaCai/living-stone`.

### Book documents

The plugin does not ship any books. Each `.md` file is one book, and the file name becomes the title. Use `#`, `##`, `###` for heading levels, or write standalone lines such as `第一章 …` / `卷一 …` and they will be detected as headings. The “MD 文档制作说明” dialog in the plugin settings documents the format in detail.

### Network use

The plugin contacts `raw.githubusercontent.com` only to read this repository's public files: `manifest.json` (version check, when automatic checking is enabled), the three plugin files when you click “立即更新” (verified before they are written), and `CHANGELOG.md` (release notes and history). It never uploads data, collects telemetry, or loads remote scripts.

## 许可 / License

MIT — see [LICENSE](./LICENSE).

## ☕ 如果觉得这款插件对您有帮助，也可以支持我的项目

加6:10 所以我们有了时机，就当向众人行善，尤其是向信仰之家的人。

<img src="https://raw.githubusercontent.com/ViaCai/bitiful-helper/main/images/wechat-pay.png" alt="微信收款码" width="240" />
