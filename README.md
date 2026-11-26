# Living Stone

Obsidian 书库阅读插件：**书库在左栏、阅读器在标签页**。按目录树浏览、全文检索、记住阅读进度与历史，纲目在右侧滑轨上以圆点定位。

> 插件本体不含书报文档。本插件需要 **md 格式的书报文档**，由于文件较大（800+ 份），请加 QQ 群 **1128049033** 下载，解压后放进 Obsidian 仓库的任意目录，再到插件设置里把该目录填进「书库」。

## 功能

- **书库侧栏**：目录树 + 书名筛选；「书库 / 搜索」两个子页，搜索默认全文检索正文。
- **阅读器**：独立标签页阅读，目录面板、可调字号/行距/段距/版心宽度、首行缩进、行号。
- **进度与历史**：自动记住每本书读到哪；最近阅读记录可配置保留本数。
- **滑轨圆点**：右侧滚动滑轨按纲目标题打点，悬停显示章节名。
- **多书库**：可添加多个根目录，分别命名、排序；侧栏齿轮里就地管理。
- **忽略**：目录与单本书都能忽略，随时可恢复；空文件夹以「0 篇」列出。
- **多书打开**：单击切换书籍，长按在新标签页另开一本。
- **自动更新**：每次启动检查 GitHub 上的新版本，右上角提示，一键更新。

## 安装

### 手动安装

1. 下载本仓库的 `main.js`、`manifest.json`、`styles.css`；
2. 放进 `仓库/.obsidian/plugins/living-stone/`；
3. 在「设置 → 第三方插件」里启用 Living Stone。

### BRAT

添加本仓库 `ViaCai/living-stone` 即可。

## 书报文档

一个 `.md` 文件就是一本书，文件名即书名；用 `#` / `##` / `###` 标层级，或直接写「第一章　…」「卷一　…」这类独立成行的标题也能识别。详细规则见插件设置顶部的「MD文档制作说明」。

## 自动更新

插件启动时读取本仓库 `main` 分支的 `manifest.json` 比对版本，发现新版本会在右上角弹出通知，可直接下载并覆盖 `main.js` / `manifest.json` / `styles.css`（旧文件备份为 `.old`）。也可以在设置页关闭自动检查、手动检查或查看历史更新。

发版流程：

```bash
# 1. 改 manifest.json / package.json / versions.json 里的版本号并更新 CHANGELOG
npm run build
git add -A && git commit -m "release: v1.1.0" && git push
# 2. 建 Release（附带三个插件文件，BRAT / 手动下载都从这里取）
gh release create v1.1.0 --title "Living Stone v1.1.0" --notes-file CHANGELOG.md \
  main.js styles.css manifest.json
```

> 自动更新读取的是 `main` 分支上的 `main.js` / `manifest.json` / `styles.css`，所以第 1 步推送后新版即已生效；Release 只是给用户多一个下载入口。

## 开发

```bash
npm install
npm run dev     # 监听构建
npm run build   # 生产构建
npm test        # 回归测试（test:views / test:tree / test:open）
```

## 许可

MIT
