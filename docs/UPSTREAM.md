# 上游跟踪台账

## 基线

- 上游：https://github.com/swayinfo/elton-reader （MIT）
- 当前基线 tag：`5.0.4`（`29c8f51`，2026-12-16）
- 基线提交：`import: elton-reader 5.0.4 原样基线`，与上游 tag 树完全一致
- 共同祖先：已将上游 `5.0.4` 接为 `epub-rewrite` 的祖先，可直接 `git merge <新 tag>` 或 `git cherry-pick <commit>`

## 分层规则

- **内核层**（EPUB/FB2/PDF 解析、分页、渲染、高亮锚点、进度、笔记数据）→ 跟上游，用 Git 三方合并或按需 cherry-pick。
- **外壳层**（设置页、关于页、品牌文案、AI/翻译/朗读入口）→ 由 `src/custom/` 接管，不再吸收上游在这部分的改动。
- 自定义代码集中处：
  - `src/custom/brand.js`：品牌名与外链
  - `src/custom/guide.js`：插件指南幻灯片内容（替换 `ONBOARD_QUICK` / `ONBOARD_SLIDES` 数组，沿用上游 `OnboardingModal` 翻页引擎）
  - `src/custom/changelog.js` + `src/custom/changelog-modal.js`：更新说明与更新历史弹窗（替换「更新内容 → 显示」按钮行为）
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
- 上游 `WHATS_NEW` / `WHATS_NEW_SLIDES` 常量已替换为 `src/custom/changelog.js` 驱动的 `WHATS_NEW`（空 `WHATS_NEW_SLIDES` 直接显示中文列表，不请求远程截图）；`__erEN`/`__erZH` 末尾有 Living Stone 文案覆盖块
- 构建产物 banner 中的上游仓库地址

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
