# Living Stone

在 Obsidian 内直接阅读 **EPUB** 的阅读器插件：保留原书排版，支持高亮与笔记、阅读进度记忆、繁体简体互转，并可与 **Bible Search and Reader（BSAR）** 联动识别经文出处。

> **来源与许可**：Living Stone 基于 [elton-reader（Book Reader）](https://github.com/swayinfo/elton-reader) 二次改造而来。上游采用 MIT 许可（Copyright © 2026 Elton Labs），本仓库完整保留其版权声明与许可文本，详见下方「来源、许可与致谢」以及 [LICENSE](LICENSE)、[NOTICE.md](NOTICE.md)、[docs/UPSTREAM.md](docs/UPSTREAM.md)。
>
> **反馈与问题**：[GitHub Issues](https://github.com/ViaCai/living-stone/issues) · 更新历史：[GitHub Releases](https://github.com/ViaCai/living-stone/releases) · 若需要原注版 Bible 和 Hymns 等相关功能，请加 QQ 群：**1128049033**。

---

## 功能一览

### EPUB 阅读

- **原书排版还原**：解析整本书的 CSS 与元素内联样式，恢复原书的加粗、斜体、彩色重点与「点击才显示」的隐藏内容；原书中性黑 / 灰字自动映射为阅读器主题色，在 Obsidian 深色模式、棕褐、E-ink 等主题下不再出现黑字难读；红、蓝等重点色保留，并随深浅主题自动提亮。
- **两种阅读模式**：双栏分页（像真实书页一样翻页）与滚动阅读。
- **章节另起一页**：明确标记每个 EPUB 章节边界；分页模式下每章从新页开始，滚动模式下各章独立渲染、不拼接成一条长滚动流。
  - 滚动到本章末尾继续**向上拖动**，拉出空白（橡皮筋式，不提前露出下一章内容）；松手超过阈值后下一章从屏幕下缘滑入并停在**下一章开头**。
  - 在本章开头继续**向下拖动**，同样拉出空白；超过阈值后切换到**上一章末尾**。
  - 阈值约为视口高度的 20%（100–160px），滚轮 / 触控板累计 180px 同样触发；未达阈值则空白平滑回弹。
- **脚注与经文浮层**：原书 `<aside epub:type="footnote">` 脚注不再平铺在正文里，改为点击弹出；晨兴 / 研读类 EPUB 中黄色「经文」图片按钮改为点击弹出经文浮层，浮层内的经文出处同样可联动 BSAR。
- **书架与目录**：封面、分类、阅读进度、全本全文搜索；重命名或移动书籍后进度、高亮与链接保留。
- **排版可调**：字体、字号、行距、对齐、行宽、首行缩进、亮色 / 棕褐 / 深色 / E-ink 主题（可跟随 Obsidian 亮暗自动切换）。

### 与 Bible Search and Reader 联动

- 打开 EPUB 时在 `bookHtml` 阶段**一次性扫描**「约 3:16」「创世记 1:1」「【太1:5】」等经文出处，全本只扫一次，不改动 BSAR 源码。
- **单击**经文出处弹出 BSAR 经文卡片，**双击**直接跳转到圣经阅读器对应章节；多处引用（如「约一18，三16」）完整识别，弹窗中的书卷、章节、节号显示正确。
- 自动跳过 `<sup>` 脚注 / 注解序号，避免把普通数字（如「撒门从<sup>1</sup>喇合氏……」）误判为经文出处。
- 设置页「BSAR 经文联动」可分别开关联动、单击浮窗、双击跳转，并显示是否检测到 BSAR。

### 繁体简体互转

- 基于 `opencc-js` 词组级词典，提供**整本显示层转换**（繁体→简体 / 简体→繁体）与独立的**书名显示转换**（默认跟随正文）。
- 选中文字后在「更多」菜单中可即时「转为简体 / 转为繁体」，结果可复制或创建笔记。
- 书架搜索简繁互通，输入简体也能搜到繁体书名（反之亦然）。
- 只在显示层转换，**不改动 EPUB 原文件、笔记原文与已存划线**；已存划线按原文定位，不受转换影响。

### 划线、笔记与进度

- 六种颜色高亮，可附评论；支持书籍笔记、逐条追加到书笔记，导出为 vault 内 Markdown 并附回到书中位置的链接。
- 结构化标注为唯一数据源，Markdown 笔记为派生产物；阅读位置、进度、历史自动保存。

### 更新检查

- Obsidian 布局就绪后 30 秒首次检查、之后每 6 小时检查一次 GitHub 上 Living Stone 的最新 Release；发现新版本时提示更新。
- 检查结果只存在设备本地存储，不写入 `data.json`，不触发 vault 同步；支持每天最多提示一次、「不再提醒」与设置页「立即检查」。
- 升级后自动弹出 Living Stone 自己的更新说明，并可按设置保存为 vault 笔记；设置页「更新内容 → 显示」随时可查看当前说明与完整更新历史。

---

## 安装

1. 在 Obsidian **设置 → 第三方插件** 中关闭「安全模式」，点击「浏览」搜索 `Living Stone` 安装；或
2. 使用 [BRAT](https://github.com/TfTHacker/obsidian42-brat) 添加 `ViaCai/living-stone` 安装测试版；或
3. 从 [最新 Release](https://github.com/ViaCai/living-stone/releases/latest) 下载 `main.js`、`manifest.json`、`styles.css`，放到 `<仓库>/.obsidian/plugins/living-stone/`，重新加载 Obsidian 并启用插件。

> 需要 **Bible Search and Reader** 联动时，请同时安装并启用该插件；未安装时，EPUB 阅读、繁简互转、笔记等功能不受影响。

---

## 使用与设置

- **打开书籍**：在插件书架中添加 EPUB 文件夹，点击封面阅读；也可以从 Obsidian 文件列表直接打开 EPUB。
- **目录与搜索**：阅读界面左侧打开目录跳转章节，全文搜索可跨章节定位。
- **高亮与笔记**：选中文字后选择颜色高亮或添加评论；在选区「更多」菜单中可导出笔记、复制引用，或进行繁简互转。
- **经文联动**：在设置页「BSAR 经文联动」调整开关；打开 / 重新打开书籍后生效。
- **繁简互转**：在设置页「功能」中配置正文与书名的转换方式；选区菜单开关也在同一页。
- **章节另起一页**：在显示设置中开关；关闭后滚动模式退回连续滚动流。
- **使用指南**：设置 → 关于 →「插件使用指南」提供 4 屏快速导览与完整分步说明。
- **更新内容**：设置 → 关于 →「更新内容 → 显示」查看当前版本说明、更新历史与 GitHub Releases。

---

## 更新说明

**当前版本：1.1.24 — EPUB 重构版（发布前测试）**

- 以 elton-reader 5.0.4（MIT）为内核基底，完全重做为 EPUB 阅读器，移除旧版 Markdown 阅读功能；保留三层回退备份（旧版插件备份、`backup/1.1.24` tag、冻结的 `main` 分支）。
- 新增 BSAR 经文联动、繁简互转、原书 CSS 与隐藏内容还原、深色主题自适应文字颜色、脚注 / 经文浮层、章节另起一页与滚动模式独立章节切换。
- 修复经文弹窗书卷章节显示 `NaN`、多处引用只弹第一处、`<sup>` 序号误识别为经文、切书后经文按钮无弹窗等问题。
- 设置、关于、指南、更新弹窗与品牌外链全部由 Living Stone 接管；自动更新提示与升级说明改为 Living Stone 中文文案与自有更新日志。

完整逐条说明见 [CHANGELOG.md](CHANGELOG.md)、插件内「更新内容」弹窗，以及 [GitHub Releases](https://github.com/ViaCai/living-stone/releases)。旧版 1.1.24 及更早版本的 Markdown 阅读器更新记录保留在插件「更新内容 → 查看更新历史」中。

---

## 隐私与网络使用

插件运行时只访问以下地址：

| 用途 | 地址 | 何时请求 | 发送内容 |
| --- | --- | --- | --- |
| 检查新版本 | `https://api.github.com/repos/ViaCai/living-stone/releases/latest` | 自动检查或点击「立即检查」 | 无，仅一次 GET |

- 不上传书籍内容、划线、笔记或阅读进度；不收集遥测；不调用任何 AI / 朗读 / 翻译服务。
- 不加载 EPUB 中的外部网络图片；更新说明弹窗不请求远程截图。
- 本 README 末尾的捐赠收款码图片由 GitHub 在渲染页面时加载，与插件运行无关。

---

## 来源、许可与致谢

Living Stone 是从 **elton-reader（Book Reader）** 二次改造而来的衍生作品，严格遵循上游的 MIT 许可规则：

- **上游项目**：[swayinfo/elton-reader](https://github.com/swayinfo/elton-reader)（Book Reader），Copyright © 2026 Elton Labs，MIT License。
- **许可文本**：[LICENSE](LICENSE) 完整保留了上游的版权声明与 MIT 许可条款，并附有 Living Stone 的版权声明；任何再分发都必须一并保留。
- **第三方库**：[NOTICE.md](NOTICE.md) 与打包产物 `main.js` 中的「Bundled license information」列出了 epub.js、PDF.js、JSZip、localForage、@xmldom/xmldom、opencc-js 等依赖的原始许可与版权声明。
- **改造说明**：上游允许的修改、删除与新增均在本项目内进行——移除了上游的品牌、AI、朗读、翻译、Telegram 与付费入口，替换了设置 / 关于 / 指南 / 更新外壳，新增了 BSAR 联动、繁简互转等自有功能；分层基线、自定义层与后续合并上游更新的规则见 [docs/UPSTREAM.md](docs/UPSTREAM.md)。
- **责任与背书声明**：Living Stone 是独立维护的改造版，**不是** Elton Labs 的官方发布，不代表上游背书，也不由上游提供技术支持或承担任何责任。使用上游名称仅用于如实说明来源与履行许可署名义务。
- **反馈渠道**：Living Stone 的问题与建议请提交到 [ViaCai/living-stone/issues](https://github.com/ViaCai/living-stone/issues) 或 QQ 群 **1128049033**，不要提交给上游仓库。

---

## 从源码构建与维护

```bash
npm install
npm run build      # 生成 main.js
npx eslint src/    # 插件目录代码规范检查
```

`src/main.js` 为插件源码，`src/custom/` 为 Living Stone 自有模块，`main.js` 是 esbuild 打包产物（内含 npm 依赖与许可信息）。维护与吸收上游更新的操作清单见 [docs/UPSTREAM.md](docs/UPSTREAM.md)。

---

## ☕ 如果觉得这款插件对您有帮助，也可以支持我的项目

加6:10 所以我们有了时机，就当向众人行善，尤其是向信仰之家的人。

<img src="https://raw.githubusercontent.com/ViaCai/bitiful-helper/main/images/wechat-pay.png" alt="微信收款码" width="240" />
