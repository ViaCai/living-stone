# 上游跟踪台账

## 基线

- 上游：https://github.com/swayinfo/elton-reader （MIT）
- 当前基线 tag：`5.1.0`（`fd3fcfe`，2026-12-31）
- 原基线：`5.0.4`（`29c8f51`，2026-12-16），基线提交 `import: elton-reader 5.0.4 原样基线` 与上游 tag 树完全一致；`epub-upstream-510` 已通过 `-s ours` 把 `29c8f51` 接为共同祖先，再三方合并 `5.1.0`
- 共同祖先：已将上游 `5.0.4` 接为 `epub-rewrite` 的祖先，可直接 `git merge <新 tag>` 或 `git cherry-pick <commit>`

## 分层规则

- **内核层**（EPUB/FB2/PDF 解析、分页、渲染、高亮锚点、进度、笔记数据）→ 跟上游，用 Git 三方合并或按需 cherry-pick。
- **外壳层**（设置页、关于页、品牌文案、AI/翻译/朗读入口）→ 由 `src/custom/` 接管，不再吸收上游在这部分的改动。
- 自定义代码集中处：
  - `src/custom/brand.js`：品牌名与外链
  - `src/custom/guide.js`：插件指南幻灯片内容（替换 `ONBOARD_QUICK` / `ONBOARD_SLIDES` 数组，沿用上游 `OnboardingModal` 翻页引擎）
  - `src/custom/changelog.js` + `src/custom/changelog-modal.js`：更新说明与更新历史弹窗（「更新内容」拆为「新功能图文」与「更新历史」，并注入图文弹窗与指南入口）
  - `src/custom/whats-new.js` + `src/custom/whats-new-shots.js`：图文故事卡片（14 张，仅含本插件真实功能，剔除上游 AI / 朗读 / 翻译等未移植项）与内嵌 WebP 截图 data URI（离线可用，不请求远程主机）
  - `src/custom/shell.js`：接管 `_tabTranslate`（BSAR 经文联动与繁简互转设置）、`_tabAbout`（关于 Living Stone）、`_tabFeatures` 尾部裁剪
  - `src/custom/convert.js` + `src/custom/convert-modal.js`：基于 opencc-js 的繁简互转（整本显示层 + 书名显示与检索 + 选区即时互转），只做等长替换以免高亮锚点错位，书名转换带缓存
  - `src/custom/epub-style.js`：把原书 CSS（`<style>` + `<link>`）解析成仅含安全视觉属性（颜色、字重、字形、下划线、相对字号、`display:none`）的 `data-ls-css`，由 `inlineHtml`/`nodeToHtml` 输出为 `style=""`；中性黑/灰字映射为 `var(--er-text)` 跟随主题，深色重点色用 `--ls-ink-mix`/`--er-ink-lift` 自适应提亮；不改多栏分页
  - `src/custom/epub-note.js`：抽出 `<aside epub:type="footnote">` 到按书存储的表，点击 `data-ls-note` 按钮弹出经文/脚注浮层
  - `src/main.js` 中的 `ls*` 函数：BSAR 经文扫描与事件委托、`lsPrepareBookHtml` 转换与标注串联、`extractEpub` 的 CSS/脚注/章节边界标记、`inlineHtml`/`nodeToHtml` 的样式输出
  - `styles.css` 中的 `.ls-*` 样式

## 已接管、不再吸收的上游改动

- 设置「功能」页的 AI、语音和翻译分组（原 `_tabTranslate` / `erSecretsAvailable` 开关 / AI 预设命令）
- 设置「关于插件」页（原 Telegram 机器人、ceo@eltonlabs.org、上游指南、What's New、页脚）
- 欢迎页/插件指南内容（`ONBOARD_QUICK`、`ONBOARD_SLIDES`）、What's New 与「更新内容」弹窗、更新检查文案中的 Elton 品牌信息
- 上游 `WHATS_NEW` 常量已替换为 `src/custom/changelog.js` 驱动的 `WHATS_NEW`；`WHATS_NEW_SLIDES` 指向 `src/custom/whats-new.js` 的自有故事卡片，复用上游 `WhatsNewModal` 翻页/样式引擎但截图改为 `whats-new-shots.js` 内嵌 WebP data URI（不请求远程截图）；`__erEN`/`__erZH` 末尾有 Living Stone 文案覆盖块
- 构建产物 banner 中的上游仓库地址

## 2026-12-31 合并 5.1.0（分支 `epub-upstream-510`，待用户实测）

- 三方合并基线 `29c8f51`，ours = Living Stone 2.0.4，theirs = 5.1.0；26 处 `src/main.js` 冲突已逐一合并，保留 `ls*` 锚点、`chapterScroll`、BSAR/繁简/全库检索与 `WHATS_NEW_SLIDES = {}`。
- 上游新内核全部接入：`src/formats.js`（MOBI/AZW3/CBZ/DOCX/TXT）、`src/clips.js`（KOReader/Kindle 高亮导入）、`src/card.js`（引文图片）、`src/svg.js`（SVG 插图）、`extractBook` / `erWhenQuiet` / `erGoToBlock` / `erGoToPdfPage`、PDF worker/WASM/cmaps 内嵌。
- 合并注意点：`extractEpub(file, app, opts = {})` 的 `opts.textOnly` 必须保留（全库检索占位像素）；`_anchorFor` 的图片锚点 `erLastAnchor.block` 需按 `base + own` 换算；两处打开书入口的 `lsPrepareBookHtml` / `lsBindBsarDelegation` 需在 `extractBook` 之后调用；移动端用 `this.file.path`；`filterLibBooks` 新增 `getShelf` 参数且保留 `lsBookSearchNeedle`；`jumpToBlockWhenReady(idx, markQuery)` 基于 `erGoToBlock` 并补回全库检索高亮。
- `esbuild.config.mjs` 已把 `loadAllSearchWorker` / `__ALL_SEARCH_WORKER_CODE__` / `minify: true` / `legalComments: "eof"` 与 Living Stone banner 合并进上游新构建；`eslint.config.mjs` 合并两侧 globals。
- **体积决定（2026-12-31 用户拍板）**：接受 `main.js` 超过 5 MB（保留全部转换方向与原词组词典，不走 Obsidian Sync Standard，社区目录会有 >5MB 警告）。5.1.0 内核自身约 4.70 MB，加 opencc-js 简→繁词组词典约 1.0 MB 与 Living Stone 定制。
- **本地化补齐（2026-12-31）**：上游 5.1.0 与旧版遗留的 `__erZH` / `__erEN` 缺译已补齐到 `__ertr("…")` 字面量 0 缺译（中文 +279 条、英文 +589 条），中文与英文界面不再回退显示俄文；`lsBrandText()` 仍负责把残留上游产品名替换为 Living Stone。

## 2027-01-01 2.1.1 本地修复与弹窗改版

- 滚动模式拖拽引文：`erSelectionParts` 去掉 `blockBase` 二次偏移，`Paginator._blockIndexAtScroll` 返回全局块索引，页码与 `&block=` 回链和分页模式一致。
- 升级弹窗复用上游 `WhatsNewModal` 引擎，替换为 `src/custom/whats-new.js` 的 14 张故事卡与 `src/custom/whats-new-shots.js` 的 8 张离线 WebP data URI；`WHATS_NEW_SLIDES` 的版本键必须随 `manifest.version` 一起改（否则新版本找不到故事卡、弹窗降级为纯列表），`LS_WHATS_NEW_EN` 必须覆盖全部中文字串与 changelog 条目（否则英文界面回退中文）。
- `whatsNewSince()` 改为只返回当前版本条目，`LsChangelogModal` 的「新功能图文」入口本就 `.slice(0, 1)`；更早版本说明统一走「查看更新历史」。
- 发布前检查清单新增第五项：除 README（中英）、更新说明、使用指南、设置详细介绍外，还需检查「新功能图文」（卡片版本键、文案、截图、中英映射）。

## 合并上游时需要特别留意的锚点

- 上游 `inlineHtml()` 是标签白名单，会丢掉 `class`/`style` 与原书 CSS；我们的 `data-ls-css` → `style=""` 输出挂在这个函数里，上游改动它时须同步保留 `lsInlineStyleAttr` 与 `data-ls-note` 分支。
- 上游 `nodeToHtml()` 对 `<aside>` 直接渲染 `.er-side-notes`；我们的 `data-ls-footnote-removed` 短路对应该改动。
- 章节边界用 `data-ls-chapter-break="1"`：分页模式用 `break-before:column` 另起一页；滚动模式由 `Paginator` 的 `chapterScroll` 分支一次只显示一章（`.ls-chapter-hidden`），到章末/章首后继续拖动时在当前章末尾/开头插入 `.ls-chapter-gap` 空白占位（不露出相邻章内容，拖拽距离按 `LS_CHAPTER_DRAG_GAIN=2.4` 放大，最多一屏），松手不足阈值则空白平滑回弹，超过阈值（触屏 `_chapterThreshold()`＝视口高 20%，100~160px；滚轮 `LS_CHAPTER_WHEEL_PX=180`）立即切到新章并由 rAF 缓动把新章从对应边缘滑入（`LS_CHAPTER_SETTLE_MS=480`，不再先铺满空白）；全局段落序号仍沿用上游。上游若改 `Paginator.build()` / `applyTransform()` / `_blocks()` / `spreadForBlock()` 须同步保留这套映射。
- BSAR 经文标注桥接 `lsAnnotateBibleRefs` 扫描期间临时扩展 `bsar.shouldSkipNode` 跳过 `<sup>` 脚注上标序号（EPUB 中 `1`、`2` 等注解编号不是经节），扫描结束即还原；同时临时包裹 `bsar.findBibleReferences` 把完整 match 写入 `data-ls-bsar-match`。
- BSAR 桥接：`lsAnnotateBibleRefs` 临时包 `bsar.findBibleReferences` 收集完整 match，按 DOM 顺序写入 span 的 `data-ls-bsar-match`，`lsMatchFromRefSpan` 优先还原（否则弹窗标题 NaN、`allRefs` 多处引用漏识别）；`lsBindBsarDelegation` 每次打开书都更新 `rootEl.dataset.lsBookPath`，脚注委托按该路径查表（避免切书后「经文」图片点不开）。

## 吸收上游更新的流程

1. `git fetch upstream --tags`，读 release notes 的 EN 段落，只关注内核相关条目；
2. `git log --oneline upstream/5.0.4..upstream/<新tag>` 与 `git show <commit>` 逐条确认；
3. 整 tag 合并（`git merge upstream/<新tag>`）或只 `git cherry-pick <commit>`；
4. 检查 `src/main.js` 末尾的 `lsInstallShell(...)` 挂钩、`ls*` 函数锚点是否仍有效；
5. 构建 + 回归清单（打开 EPUB / 分页模式章节另起一页 / 滚动模式单章独立渲染与越界拖动切章 / 原书加粗与彩色重点 / 深浅主题下正文颜色 / 经文按钮点击弹出 / 翻页改字号 / BSAR 单击弹窗与双击跳转 / 划线高亮与笔记导出 / 繁简互转与划线定位）；
6. 同步「测试」vault 实测 → 同步 `ViaCai` → 确认无误后才按发布规则升版本、push、发 Release。
