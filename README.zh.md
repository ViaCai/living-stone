# 📖 Living Stone

[English](README.md) · **简体中文**

**在 Obsidian 里直接阅读电子书（EPUB、FB2、PDF、MOBI、AZW3、CBZ、DOCX、TXT）：保留原书排版，支持高亮与笔记、繁体简体互转，并与 Bible Search and Reader 联动识别经文出处。**

支持桌面端与移动端（Windows、macOS、Linux、Android、iOS）。

> **反馈与问题**：[GitHub Issues](https://github.com/ViaCai/living-stone/issues) · 若需要原注版 Bible 和 Hymns 等相关功能，请加 QQ 群：**1128049033**。[最新 Release](https://github.com/ViaCai/living-stone/releases/latest) · 插件内「设置 → 关于」提供使用指南与完整更新历史。

---

## 能做什么

**阅读。** EPUB（以及 FB2、PDF、无 DRM 的 MOBI / AZW3、CBZ 漫画、DOCX、TXT）直接在 Obsidian 主界面渲染，无需外部阅读器。双栏分页像真实书页一样翻页，也可以切换为滚动阅读。亮色、棕褐、深色与 E-ink 主题，可跟随 Obsidian 亮暗自动切换；字体、字号、行距、对齐、行宽与首行缩进均可调。目录来自书籍自身导航与标题，全文搜索覆盖整本书。扫描版 PDF、部分页面损坏的 PDF 以及无内嵌字体的中日韩 PDF 均可显示，EPUB 中的 SVG 插图可见，大体积 PDF 边加载边翻页。

**原书排版还原。** 解析整本书的 CSS 与元素内联样式，恢复原书的加粗、斜体、彩色重点与「点击才显示」的隐藏内容；原书中性黑 / 灰字自动映射为阅读器主题色，在深色模式下不再黑字难读，红、蓝等重点色保留并随深浅主题自动提亮。原书 `<aside epub:type="footnote">` 脚注改为点击弹出，晨兴 / 研读类 EPUB 中的黄色「经文」图片按钮改为点击弹出经文浮层，不再把脚注直接平铺在正文里。

**章节另起一页。** 明确标记每个 EPUB 章节边界：分页模式下每章从新页开始；滚动模式下各章独立渲染，不拼接成一条长滚动流。滑到本章末尾继续向上拖动，会在末尾拉出空白（不提前露出下一章文字），松手超过阈值后下一章从屏幕下缘滑入并停在**下一章开头**；在本章开头向下拖动则对称地切到**上一章末尾**。阈值约为视口高度的 20%，滚轮 / 触控板累计 180px 同样生效，未达阈值则空白平滑回弹。

**经文联动。** 配合 [Bible Search and Reader（BSAR）](https://github.com/ViaCai/obsidian-bible-search-reader)，打开 EPUB 时在 `bookHtml` 阶段一次性扫描「约 3:16」「创世记 1:1」「【太1:5】」等经文出处，不改 BSAR 源码。单击弹出 BSAR 经文卡片，双击直接跳转到圣经阅读器对应章节；「约一18，三16」这类多处引用可完整识别，书卷、章节、节号显示正确，并自动跳过 `<sup>` 脚注 / 注解序号，避免把普通数字误判为经文。可在设置中分别开关联动、单击浮窗与双击跳转。

**繁体简体互转。** 基于 `opencc-js` 词组级词典，提供整本显示层转换（繁体→简体 / 简体→繁体）与独立的书名显示转换（默认跟随正文）。选中文字后可在「更多」菜单即时互转并复制或创建笔记；书架搜索简繁互通。转换只作用于显示层，**不改动 EPUB 原文件、笔记原文与已存划线**。

**划线、笔记与进度。** 六种颜色高亮，可附评论；支持书籍笔记、逐条追加到书笔记，导出为 vault 内的 Markdown 并附回到书中位置的链接。结构化标注是唯一数据源，Markdown 笔记为派生产物。阅读位置按段落锚定，与书架、进度、历史一起保存在 vault 内，随你已有的同步方式（Obsidian Sync、iCloud、Google Drive、Remotely Save…）在手机与电脑之间同步。

**书架。** 封面、分类与阅读进度一目了然，添加书籍文件夹或直接拖入书籍即可；重命名或移动书籍后，进度、高亮与链接仍然保留。每本书的「⋯」菜单可设置书架（接下来读 / 在读 / 已读）与五星评分，或把 KOReader、Kindle 的划线与笔记导入到对应书籍（KOReader 新增划线也可自动导入）；书架、评分、进度与引文数可按需写入书籍笔记属性供 Bases 使用。搜索框默认按书名筛选，点「全文」按钮可检索加入书库的所有书正文；长按 / 右键 / Shift+Enter「全文」可多选范围（全部书籍、阅读状态、分类、文件夹及任意子文件夹）。简繁等价搜索，结果按书隔断、每 50 条分页，点击直达段落并标出关键词，焦点切换自动暂停 / 续检；索引只存在本机 IndexedDB，不写入书库。

**阅读辅助。** 脚注点击后在弹窗中显示、页面不跳动；目录、搜索或链接跳转后出现「返回 XX%」按钮可回到原位置。划线可生成方形 / 竖版 / 故事尺寸引文图片，或用鼠标拖入笔记、Canvas、Excalidraw 并附带回链。「设置 → 阅读」可设年度读书目标，「设置 → 主页」显示每日阅读日历、读完本数与目标进度。

**更新检查。** 启动后自动检查 GitHub 上的 Living Stone 最新 Release，发现新版本时提示更新；从旧版 Markdown 阅读器升级后会以翻页方式依次展示旧数据清理结果、新版更新说明与新版使用指导，并提醒旧 `.md` 书籍可自行删除；常规版本升级弹出 Living Stone 自己的中文更新说明，设置页「更新内容 → 显示」随时可查看当前说明与完整更新历史。

---

## 界面预览

**书库与分类**：封面、分类标签与阅读进度集中展示；添加书籍、按分类筛选、按书名检索都在同一页完成。重命名或移动书籍后，进度、高亮与链接仍然保留。

![书库界面：封面、分类标签与添加书籍](docs/images/screenshot-library.jpg)

**双栏阅读与原书排版**：像真实书页一样双栏翻页，保留原书插图、加粗标题与彩色重点；脚注上标改为点击弹出，不再把注解平铺在正文里，深浅主题下正文颜色自动适配。

![双栏阅读界面：原书插图、加粗标题与可点击的脚注上标](docs/images/screenshot-reading.png)

**书名检索与全库全文检索**：在书库搜索框输入关键词即可即时筛选（简繁互通）；点「全文」检索书籍正文，长按选范围，有内容时点「×」一键清除。

![书库搜索界面：按书名即时筛选](docs/images/screenshot-search.png)

---

## 安装

Living Stone 尚未收录进 Obsidian 官方社区插件目录，可通过以下方式安装：

### 通过 BRAT（推荐，便于跟进测试版）

1. 在 Obsidian 社区插件中安装并启用 **BRAT**。
2. BRAT → *Add Beta plugin* → 输入 `ViaCai/living-stone`。
3. 在社区插件列表启用 **Living Stone**。

### 手动安装

从 [最新 Release](https://github.com/ViaCai/living-stone/releases/latest) 下载 `main.js`、`manifest.json`、`styles.css`，放入 `<仓库>/.obsidian/plugins/living-stone/`，重新加载 Obsidian 并启用插件。

**从旧版 Markdown 阅读器升级时，不保留旧设置与阅读数据**：首次启动会自动清理 `data.json` 中的旧设置以及 `history.json`、`reading-now.json`、`library-index.json`、`marks-cache.json`，并在升级成功后弹窗与通知告知；库里原有的 `.md` 书籍不会被自动删除，新版本也不再读取，可按需自行删除。若计划回退旧版 1.1.24，请先备份插件目录（含 `data.json`）并保留 `.md` 书籍；回退时只需恢复旧版三个程序文件，无需卸载插件。

> 需要使用 BSAR 经文联动时，请同时安装并启用 **Bible Search and Reader**；未安装时，EPUB 阅读、繁简互转、笔记等功能不受影响。

---

## 使用与设置

- **打开书籍**：在书架中添加书籍文件夹并点击封面阅读，也可从 Obsidian 文件列表直接打开 EPUB、FB2、PDF、MOBI、AZW3、CBZ、DOCX、TXT（MOBI / AZW3 需无 DRM）。
- **目录与搜索**：阅读界面左侧打开目录跳转章节，全文搜索可跨章节定位。
- **全库全文检索**：书库「全文」按钮默认不选中（按书名筛选），单击检索加入书库的所有书正文，长按 / 右键 / Shift+Enter 可多选范围（全部书籍、阅读状态、分类、文件夹及任意子文件夹）；简繁等价，结果按文件夹名与文件名排序、按书隔断、每 50 条分页并可输入页码跳转，点击直达对应段落。点结果阅读时暂停，回到书库自动续检。退出全文模式与点「×」均会清空搜索框；PDF 纳入与索引重建 / 清空在「设置 → 功能 → 全库全文检索」。
- **高亮与笔记**：选中文字选择颜色高亮或添加评论；选区「更多」菜单可导出笔记、复制引文或进行繁简互转。书的「⋯」菜单可导入 KOReader / Kindle 划线、设置书架与评分；划线还可生成引文图片或拖动到笔记 / Canvas / Excalidraw。
- **年度阅读目标**：「设置 → 阅读」设定年度读完本数（0 为不设目标），「设置 → 主页」查看每日阅读日历、读完本数与目标进度。
- **经文联动**：设置页「BSAR 经文联动」调整开关；打开 / 重新打开书籍后生效。
- **繁简互转**：设置页「功能」中配置正文与书名的转换方式，选区菜单开关也在同一页。
- **章节另起一页**：在显示设置中开关；关闭后滚动模式退回连续滚动流。
- **插件使用指南**：设置 → 关于 →「插件使用指南」，含 6 屏快速导览与 22 屏完整分步说明。
- **更新内容**：设置 → 关于 →「更新内容 → 显示」，查看当前版本说明、更新历史与 GitHub Releases。

---

## 更新说明

**当前版本：2.1.0 — 上游 5.1.0 内核全面跟进**

- **内核升级**：以 elton-reader **5.1.0**（MIT）为内核基底全量合并，拿到全部新内核修复；Living Stone 的 BSAR 经文联动、繁简互转、原书样式与隐藏内容还原、脚注浮层、滚动模式逐章独立渲染与拖动切章、全库全文检索、自有指南与设置页、品牌文案全部保留，上游品牌、AI、朗读、翻译与付费入口依旧移除。
- **新增格式**：除 EPUB / FB2 / PDF 外，新增 Kindle 无 DRM 书籍（MOBI / AZW3）、漫画（CBZ）、Word 文档（DOCX）与纯文本（TXT）。
- **显示与 PDF 修复**：扫描版 PDF 不再白页、部分损坏页可打开、中日韩 PDF 无内嵌字体也能显示文字；EPUB 内 SVG 插图可见；大 PDF 边加载边翻页；换字号 / 字体 / 设备后仍定位同一页；修复手机横屏与旧版 Android / iOS 的 PDF 显示。
- **划线与笔记**：支持 KOReader / Kindle 划线导入并定位，KOReader 新划线可自动同步；脚注在弹窗中打开不离开当前页；引文可生成图片（方形 / 竖版 / 故事尺寸）或拖入笔记、Canvas、Excalidraw；跳转后提供「返回，XX%」一键回到原处。
- **书架与统计**：新增「继续读 / 在读 / 已读完」书架与五星评分，书架、评分、进度与引文数写入书籍笔记属性供 Bases 使用；「关于插件」页新增年度阅读日历、读完本数与年度目标。
- **设置与本地化**：设置按页签分组，面板开合自动重排不丢位置；修复输入路径时逐字符建文件夹；补齐 5.1.0 与历史遗留的全部俄文界面字符串（中文 279 条、英文 589 条），中英界面不再回退俄文；中英 README、使用指南与设置详细介绍已与实际界面对齐。
- **体积说明**：`main.js` 约 5.87 MB（内嵌 PDF worker / WASM / cmaps 与繁简词典），超过 Obsidian Sync Standard 的 5 MB 限制并会触发社区目录体积提示；使用 Remotely Save、iCloud、网盘或本地同步不受影响，阅读完全离线。
- **2.0.4 — 全库全文检索与书库搜索体验**：书库新增「全文」按钮检索全库正文，简繁等价搜索、范围多选、无上限结果与 50 条分页、焦点暂停续检、本机 IndexedDB 签名索引与双路看门狗、搜索框进度线与一键清除、封面缓存瘦身。
- **2.0.3 — 移动端外部面板交互修复**：移动端阅读时打开 BSAR 圣经检索、Hymns 诗歌面板或经文识别弹窗：搜索框可正常弹出输入法，修复安卓键盘高度二次扣减导致的面板压扁、收起输入法后经文弹窗翻页条溢出边框，并收起让位期间点不动的原生顶/底栏按钮与键盘工具条；抽屉常驻面板保留不误删。
- 「📖 返回《书名》」移到外部面板顶部标题位（左对齐、长书名右侧省略、明确按钮外观），避开状态栏与灵动岛且不遮挡经文和诗歌播放器；在圣经 / 诗歌面板间自动跟随，返回即关闭临时标签页并恢复书库。
- **2.0.2 — 品牌统一与移动端圣经侧栏修复**：统一残留的上游品牌名（`Book Reader` / `Elton Reader`）为 **Living Stone**（功能区图标名、阅读器左上角标题、书库英文副标题、命令、菜单、设置、升级提示与关于页等）；新增明确的「打开圣经侧栏」入口并与 Bible Search and Reader 桥接，点经文出处或节号可真正看到上下文。
- **2.0.1 — 社区目录合规修复版**：移除清单描述中的 `Obsidian` 字样；`LICENSE` 改为 GitHub 可识别的标准 MIT 文本；`README.md` 改为英文主文档、中文移至 `README.zh.md`；`main.js` 压缩至 5 MB 以下（4,816,365 B），方便 Obsidian Sync Standard 用户同步。
- **2.0.0 — EPUB 重构版**：以 elton-reader 5.0.4（MIT）为内核基底，完全重做为 EPUB 阅读器，移除旧版 Markdown 阅读功能；升级成功后自动清理旧版设置与阅读数据并弹窗告知，旧 `.md` 书籍可按需自行删除；保留三层回退备份（旧版插件备份、`backup/1.1.24` tag、冻结的 `main` 分支）。
- 新增 BSAR 经文联动、繁简互转、原书 CSS 与隐藏内容还原、深色主题自适应文字颜色、脚注 / 经文浮层、章节另起一页与滚动模式独立章节切换。
- 修复经文弹窗书卷章节显示 `NaN`、多处引用只弹第一处、`<sup>` 序号误识别为经文、切书后经文按钮无弹窗等问题。
- 设置、关于、指南、更新弹窗与品牌外链全部由 Living Stone 接管；自动更新提示与升级说明改为 Living Stone 中文文案与自有更新日志。

完整逐条说明见 [CHANGELOG.md](CHANGELOG.md)、插件内「更新内容」弹窗，以及 [GitHub Releases](https://github.com/ViaCai/living-stone/releases)。旧版 1.1.24 及更早版本的 Markdown 阅读器更新记录保留在插件「更新内容 → 查看更新历史」中。

---

## 隐私与网络使用

**插件离线即可阅读。** 书籍、进度、划线、笔记与转换词典均随插件打包在设备上，不上传任何内容，也没有遥测、统计或广告。

默认开启的网络请求只有一项：

| 用途 | 服务 | 发送内容 | 默认 |
| --- | --- | --- | --- |
| 检查新版本 | GitHub `api.github.com`（`ViaCai/living-stone` 最新 Release） | 仅一次版本查询，不含任何个人信息 | **开启**，可在「设置 → 关于 → 新版本提醒」关闭 |

- 不加载 EPUB 中的外部网络图片；更新说明弹窗不请求远程截图。
- 本 README 中的界面截图与末尾的捐赠收款码图片由 GitHub 在渲染页面时加载，与插件运行无关。

---

## elton-reader 来源与许可

Living Stone 的修改、新增内容及整体发行版采用 **MIT License** 许可（`Copyright (c) 2026 ViaCai`），完整条款见 [LICENSE](LICENSE)。

Living Stone 是基于 [swayinfo/elton-reader](https://github.com/swayinfo/elton-reader)（**Book Reader**，Copyright © 2026 Elton Labs，MIT License）二次改造而来的定制发行版。感谢 [swayinfo](https://github.com/swayinfo) 与 Elton Labs 提供的原始项目；上游原始代码部分继续遵循其原有 MIT 许可证，并保留上游 `Copyright (c) 2026 Elton Labs`、完整 MIT 许可声明及原有署名。

Living Stone 以 5.1.0 上游内核为基底，按上游 MIT 许可允许的范围进行了修改、删除与新增：移除了上游的品牌、AI、朗读、翻译、Telegram 与付费入口，替换了设置 / 关于 / 指南 / 更新外壳，新增 BSAR 经文联动、繁简互转、原书样式还原与独立章节滚动等功能。分层基线、自定义层与后续吸收上游更新的规则见 [docs/UPSTREAM.md](docs/UPSTREAM.md)。

此发行版由 [ViaCai](https://github.com/ViaCai) 独立维护，**不是** Elton Labs 的官方发布，不代表上游背书，也不由上游提供技术支持或承担任何责任。使用上游名称仅用于如实说明来源与履行许可署名义务。详细许可与署名说明见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)；`NOTICE.md` 与打包产物 `main.js` 中的「Bundled license information」同时列出了 epub.js、PDF.js、JSZip、localForage、@xmldom/xmldom、opencc-js 等第三方依赖的原始许可与版权声明。

Bible Search and Reader 是独立插件，并非 Living Stone 的组成部分，请通过 [其仓库](https://github.com/ViaCai/obsidian-bible-search-reader) 获取并遵循其自身许可。

Living Stone 的问题与建议请提交到 [ViaCai/living-stone/issues](https://github.com/ViaCai/living-stone/issues) 或 QQ 群 **1128049033**，不要提交给上游仓库。

---

## 从源码构建

```bash
npm install
npm run build      # 生成 main.js
npx eslint src/    # 社区插件代码规范检查
```

`src/main.js` 为插件源码，`src/custom/` 为 Living Stone 自有模块，仓库根目录的 `main.js` 是 esbuild 打包产物（内含 npm 依赖与许可信息）。维护与吸收上游更新的操作清单见 [docs/UPSTREAM.md](docs/UPSTREAM.md)。

---

## ☕ 如果觉得这款插件对您有帮助，也可以支持我的项目

加6:10 所以我们有了时机，就当向众人行善，尤其是向信仰之家的人。

<img src="https://raw.githubusercontent.com/ViaCai/bitiful-helper/main/images/wechat-pay.png" alt="微信收款码" width="240" />
