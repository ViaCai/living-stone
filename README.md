# Living Stone

Obsidian 书库阅读插件：**书库在左栏、阅读器在标签页**。按目录树浏览、全文检索、记住阅读进度与历史，纲目在右侧滑轨上以圆点定位。

> 插件本体不含书报文档。本插件需要 **md 格式的书报文档**，由于文件较大（800+ 份），请加 QQ 群 **1128049033** 下载，解压后放进 Obsidian 仓库的任意目录，再到插件设置里把该目录填进「书库」。

## 功能

- **书库侧栏**：目录树 + 书名筛选；「书库 / 搜索」两个子页，搜索默认全文检索正文，命中片段高亮。
- **阅读器**：独立标签页阅读，目录面板、可调字号/行距/段距/版心宽度、首行缩进、行号，每一项都能单独恢复默认。
- **状态栏**：阅读区底部显示总字数、全文进度、章节进度，三项可独立开关。
- **进度与历史**：自动记住每本书读到哪，下次打开直接续读；最近阅读记录可配置保留本数。
- **滑轨圆点**：右侧滚动滑轨按纲目标题打点，悬停显示章节名，可关闭。
- **多书库**：可添加多个根目录，分别命名、排序；侧栏齿轮里就地管理，书库根目录直接存放的书也会显示。
- **忽略**：目录与单本书都能忽略，随时可恢复；空文件夹以「0 篇」列出并可隐藏。
- **多书打开**：单击切换书籍，长按（或右键）在新标签页另开一本。
- **自动更新**：每次启动检查 GitHub 上的新版本，右上角提示，一键下载覆盖；下载先校验、失败自动回滚，不在插件目录留多余文件。

## 安装

### 手动安装

1. 下载本仓库 Release 里的 `main.js`、`manifest.json`、`styles.css`；
2. 放进 `仓库/.obsidian/plugins/living-stone/`；
3. 在「设置 → 第三方插件」里启用 Living Stone。

### BRAT

添加本仓库 `ViaCai/living-stone` 即可。

## 书报文档

一个 `.md` 文件就是一本书，文件名即书名；用 `#` / `##` / `###` 标层级，或直接写「第一章　…」「卷一　…」这类独立成行的标题也能识别。详细规则见插件设置顶部的「MD文档制作说明」。

## 自动更新

插件启动时读取本仓库 `main` 分支的 `manifest.json` 比对版本，发现新版本会在右上角弹出通知：

- **立即更新**：直接下载 `main.js` / `manifest.json` / `styles.css` 覆盖插件本体，更新完提示重启 Obsidian；
- **查看详情**：看该版本更新了什么；
- **不再提醒**：跳过这个版本，之后仍可在设置页手动检查。

下载完成后会核对版本号与文件完整性，确认无误才写入；万一写入失败会自动回滚到更新前的版本。更新过程不会在插件目录里留下多余文件。

设置页底部「更新」分组里，可以开关自动检查、立即检查一次、查看当前版本说明与历史更新。

## 网络使用说明

插件在以下情况访问 `raw.githubusercontent.com`（本仓库的公开文件），除此之外不联网：

- 「自动检查更新」开启时，每次启动读取 `manifest.json` 比对版本号；
- 点击「立即更新」时下载 `main.js` / `manifest.json` / `styles.css`，校验通过后覆盖当前插件文件；
- 打开「更新说明 / 历史更新」时读取 `CHANGELOG.md`。

只做读取与下载，不上传任何数据，不收集统计信息，不加载远程脚本。

## 开发

```bash
npm install
npm run dev     # 监听构建
npm run build   # 生产构建
npm test        # 回归测试（test:views / test:tree / test:open）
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

**Living Stone** turns a folder of Markdown files into a browsable book library inside Obsidian.

- **Library sidebar** — a folder tree of your books plus a title filter, split into “Library” and “Search” tabs. Search runs over full text by default; separate keywords with spaces.
- **Reader in a tab** — open a book in its own tab with a table-of-contents panel, adjustable font size, line height, paragraph spacing and content width, first-line indent, and line numbers.
- **Progress and history** — the plugin remembers where you stopped in every book and keeps a configurable list of recently read books.
- **Chapter dots** — the scroll rail on the right marks each chapter heading; hover a dot to see the chapter title. Can be turned off.
- **Multiple libraries** — add several root folders, give each a name, and reorder them from the gear button in the sidebar.
- **Ignore lists** — ignore whole folders or single books and restore them at any time. Empty folders are listed with a count of 0 and can be hidden.
- **Multiple books open** — click to switch the current book, press and hold to open another one in a new tab.
- **Automatic updates** — checks GitHub at startup and shows a notice when a newer release exists; one click downloads and replaces the three plugin files, then asks you to restart. The download is verified before anything is written, a failed write rolls back automatically, and no leftover files are left in the plugin folder.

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
