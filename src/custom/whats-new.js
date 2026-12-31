// Living Stone 升级弹窗的故事卡片：一面功能一张卡，可左右翻页、点按查看大图。
// 严格按本插件实际拥有的能力编写：上游 5.1.0 已合并的部分 + Living Stone 自有功能；
// 上游的 Elton AI、朗读、翻译、Telegram、付费等未移植能力一律不出现在此处。
// 中文文案keys同时写入 __erZH（自身）与 __erEN（LS_WHATS_NEW_EN），保证中英界面都不串语言。

export const LS_WHATS_NEW_SLIDES = {
  "2.1.1": [
    {
      icon: "library",
      title: "新增书籍格式：Kindle、漫画与 Word",
      text: "MOBI / AZW3 / CBZ / DOCX / TXT 现在都能直接读。",
      more: [
        "原先支持 EPUB、FB2 与 PDF；现在又加入 Kindle 无 DRM 书籍（MOBI / AZW3）、漫画（CBZ）、Word 文档（DOCX）和纯文本（TXT）。把文件放进书库文件夹，或直接拖入书库即可。",
        "之后和其他书一样：目录、查找、高亮与笔记都可用。漫画按页翻看，深色主题不会给漫画重新上色。",
        "带复制保护（DRM）的 Kindle 书籍仍需在 Kindle 中打开。"
      ],
      where: "书库 →「添加书籍」，或直接拖入书库",
      shot: "formats.jpg",
      marks: ["Word 文档（DOCX）", "纯文本（TXT）", "漫画（CBZ）", "Kindle 书籍（AZW3 或 MOBI）"]
    },
    {
      icon: "highlighter",
      title: "把电子书上的划线带进书里",
      text: "KOReader 与 Kindle 的划线、笔记，自动落到对应位置。",
      more: [
        "在电子墨水屏上读过的书，划线与笔记可以搬进仓库中的同一本书，并落在原文对应位置。",
        "KOReader：书旁边的「….sdr」文件夹；若它就在仓库内，插件会自行找到，并可在每次打开该书时自动导入新增划线。Kindle：My Clippings.txt 文件。",
        "导错了？「撤销导入」一次点掉全部。"
      ],
      where: "书库 → 书名旁「⋯」→「来自 KOReader、Kindle 的划线…」",
      shot: "clips.png",
      marks: ["自动发现本书的 KOReader 数据", "划线与笔记落在对应位置"]
    },
    {
      icon: "star",
      title: "书架与五星评分",
      text: "「继续读 / 在读 / 已读完」与五颗星。",
      more: [
        "给书标上接下来读、正在读或已读完，并打 1～5 星。点书库顶部的书架标签，只看这一类书。",
        "书架、评分、阅读进度与引文数可写入书籍笔记属性，方便在 Bases 里汇总成自己的书单。开关在「设置 → 笔记 → 进度写入书籍笔记属性」。"
      ],
      where: "书库 → 书名旁「⋯」→「书架与评分…」",
      shot: "shelf.jpg",
      marks: ["书架标签：点击筛选书籍", "书卡上的星级", "本书书架（「按进度」由插件自动判断）", "评分：一至五颗星"]
    },
    {
      icon: "message-square-text",
      title: "脚注在弹窗中打开",
      text: "看注释时，正文停在原地。",
      more: [
        "点脚注编号，注释就在旁边的小窗里展开，不再跳到书尾；点窗外即关闭。",
        "长脚注也可以在书中打开，再一键回到原来的脚注编号。Living Stone 原有的原书脚注还原与脚注浮层仍然保留。"
      ],
      where: "自动生效；可在「设置 → 功能 → 脚注在弹窗中」关闭",
      shot: "footnote.png",
      marks: ["脚注编号", "在书中打开脚注"]
    },
    {
      icon: "image",
      title: "把引文做成图片",
      text: "方形、竖版或故事尺寸，带封面与署名。",
      more: [
        "把喜欢的句子存成图片，方便分享或收进笔记。作者与书名会自动填入，署名可以修改。",
        "背景可选原书样式、浅色、深色或高亮色，并可附上封面；手机上可直接分享图片。"
      ],
      where: "点已有高亮 →「⋯」→「生成引文图片…」",
      shot: "card.png",
      marks: ["图片背景", "版式：方形 / 竖版 / 故事", "署名", "保存图片到仓库"]
    },
    {
      icon: "move",
      title: "引文可以直接拖走",
      text: "拖进笔记、Canvas 与 Excalidraw。",
      more: [
        "在旁边打开笔记或白板，选中书中文字并用鼠标拖过去，落点会生成一段带「返回书中位置」链接的引文。",
        "侧栏划线列表里的条目同样可以拖出；滚动模式下拖出的页码与回链，也已与分页模式完全对齐。"
      ],
      where: "电脑端，用鼠标拖拽",
      shot: "drag.png",
      marks: ["选中正文：按住拖走", "落到笔记里的引文与回链"]
    },
    {
      icon: "undo-2",
      title: "「返回，XX%」一键回到原处",
      text: "翻目录、搜词或点链接后，随时退回来。",
      more: [
        "翻目录、搜关键词或点链接跳走之后，页底会出现「返回，XX%」，点它就能回到刚才读到的地方。",
        "连续跳转多次也会被依次记住，可以一路退回。"
      ],
      where: "每次跳转后出现在页底",
      shot: "back.png",
      marks: ["返回刚才阅读的位置"]
    },
    {
      icon: "calendar-days",
      title: "一年读过的日子",
      text: "阅读日历、读完本数与年度目标。",
      more: [
        "「关于插件」页可以看到整年的阅读日历：哪天读过、读了多久，颜色越深时间越长；点一天可看具体分钟数。",
        "设定年度目标（例如 24 本），随时查看已经读完几本。"
      ],
      where: "设置 → 主页看日历；目标在「设置 → 阅读 → 年度目标（本）」",
      shot: "year.png",
      marks: ["今年读完几本 / 目标几本", "有阅读的日子：颜色越深越久", "选中某一天的阅读时长"]
    },
    {
      icon: "file-image",
      title: "扫描版 PDF 与超大书籍更好读",
      text: "扫描页不再白屏，大文件边读边加载。",
      more: [
        "扫描版 PDF 过去可能只显示白页，现在在电脑、手机与平板上都能看到页面；部分页面损坏的 PDF 也能打开其余页，中日韩 PDF 缺少内嵌字体时仍能显示文字。",
        "上千页的 PDF 先显示开头，其余在后台准备；长篇小说与多图 EPUB 打开更快。",
        "旧版 Android / iOS 与手机横屏下的 PDF 显示也一并修复。"
      ],
      where: "自动生效"
    },
    {
      icon: "monitor-smartphone",
      title: "换字号、换设备，还在同一页",
      text: "阅读位置不再被面板或同步记录覆盖。",
      more: [
        "改字号、换字体或换设备后仍定位到同一页；打开或关闭侧边面板时正文自动重排，且不丢当前位置。",
        "跨设备阅读进度不再被旧记录覆盖；更换书籍文件夹后，高亮与进度跟随迁移。",
        "手机上阅读时不熄屏；iPhone 等系统主题下的返回箭头不再被状态栏遮挡。"
      ],
      where: "自动生效；不熄屏可在「设置 → 阅读」开关"
    },
    {
      icon: "search",
      title: "全库全文检索",
      text: "一次搜遍书库所有书的正文，简繁等价。",
      more: [
        "书库顶部点「全文」即可检索加入书库的全部书籍正文；长按 / 右键 / Shift+Enter 可多选范围（全部书籍、阅读状态、分类、文件夹及子文件夹）。",
        "简繁等价（输「擇偶」也能搜到「择偶」），结果片段、章节标题与书名跟随「转简体 / 转繁体」显示并逐字符对齐高亮；点击结果直达对应段落并标出关键词。",
        "结果按书隔断、每 50 条分页；切去阅读时暂停，焦点回书库自动续检。索引只存在本机 IndexedDB，不写入书库。"
      ],
      where: "书库 → 搜索框旁「全文」"
    },
    {
      icon: "book-open",
      title: "经文联动、繁简互转与原书排版",
      text: "识别「约 3:16」直达圣经，简繁一键互转。",
      more: [
        "打开 EPUB 时自动识别「约 3:16」「创世记 1:1」等经文出处：单击弹出经文卡片，双击跳转 Bible Search and Reader；移动端也可从阅读器菜单打开圣经 / 诗歌侧栏。",
        "正文与检索支持简体 ⇄ 繁体互转，并保留原书 CSS 排版、原书彩色重点与脚注浮层。",
        "滚动模式逐章独立渲染，拖到章末越过阈值后下一章平滑滑入。"
      ],
      where: "设置 → 功能 →「启用 BSAR 经文出处联动」；阅读器菜单 →「转简体 / 转繁体」"
    },
    {
      icon: "languages",
      title: "中英界面全量本地化",
      text: "中文与英文界面不再出现俄文。",
      more: [
        "补齐 5.1.0 新增与历史遗留的界面字符串（中文 279 条、英文 589 条），设置页签、常用按钮与提示均有完整译文。",
        "插件内的「使用指南 / 设置详细介绍」与中英 README 已按当前界面逐项核对更新。"
      ],
      where: "设置 → 主页 →「界面语言」"
    },
    {
      icon: "list-plus",
      title: "还有更多",
      text: "让阅读更安稳的一批细节。",
      list: true,
      more: [
        "EPUB 里的 SVG 插图正常显示",
        "脚注小窗的「返回到文本」放在底栏，不遮注释，并回到脚注编号",
        "侧栏目录首次点击即可打开章节，即使书被笔记挡住",
        "换封面、移动或删除书籍后，书库停留在原位置；路径设置不再逐字符创建文件夹",
        "低矮窗口、半屏、手机横屏与滚动模式下，正文与底部状态行完整可见",
        "浅色 Obsidian 下的深色 / 棕褐书页不再出现白边",
        "云端未下载完的划线文件不再被当成空文件，插件会读取自己的副本",
        "封面统一缩放压缩并自动清理失效缓存，不再无限膨胀",
        "滚动模式下拖进笔记的引文页码与回链，已和分页模式对齐",
        "升级弹窗改为图文故事卡片，「所有更改」只显示当前版本"
      ],
      where: "完整列表见「所有更改」"
    }
  ]
};

// 供 __erEN 合并：中文故事文案 → 英文译文。
// __erZH 会把这些中文键映射到自身，避免中文界面落到 __erEN 而显示英文。
export const LS_WHATS_NEW_EN = {
  "新增书籍格式：Kindle、漫画与 Word": "New formats: Kindle, comics and Word",
  "MOBI / AZW3 / CBZ / DOCX / TXT 现在都能直接读。": "MOBI, AZW3, CBZ, DOCX and TXT now open right in the reader.",
  "原先支持 EPUB、FB2 与 PDF；现在又加入 Kindle 无 DRM 书籍（MOBI / AZW3）、漫画（CBZ）、Word 文档（DOCX）和纯文本（TXT）。把文件放进书库文件夹，或直接拖入书库即可。": "EPUB, FB2 and PDF were already supported; now you can also read DRM-free Kindle books (MOBI / AZW3), comics (CBZ), Word documents (DOCX) and plain text (TXT). Drop a file into your books folder or drag it into the library.",
  "之后和其他书一样：目录、查找、高亮与笔记都可用。漫画按页翻看，深色主题不会给漫画重新上色。": "From there it behaves like any other book: contents, search, highlights and notes all work. Comics turn page by page, and dark themes do not recolour them.",
  "带复制保护（DRM）的 Kindle 书籍仍需在 Kindle 中打开。": "Kindle books with DRM still need to be opened in Kindle.",
  "书库 →「添加书籍」，或直接拖入书库": "Library → Add Books, or drag a file into the library",
  "Word 文档（DOCX）": "Word document (DOCX)",
  "纯文本（TXT）": "Plain text (TXT)",
  "漫画（CBZ）": "Comic (CBZ)",
  "Kindle 书籍（AZW3 或 MOBI）": "Kindle book (AZW3 or MOBI)",
  "把电子书上的划线带进书里": "Bring highlights from your e-reader",
  "KOReader 与 Kindle 的划线、笔记，自动落到对应位置。": "Highlights and notes from KOReader and Kindle land in the right place.",
  "在电子墨水屏上读过的书，划线与笔记可以搬进仓库中的同一本书，并落在原文对应位置。": "Highlights and notes you made on an e-ink device can be brought into the same book in your vault, placed at the matching passages.",
  "KOReader：书旁边的「….sdr」文件夹；若它就在仓库内，插件会自行找到，并可在每次打开该书时自动导入新增划线。Kindle：My Clippings.txt 文件。": "KOReader: the .sdr folder beside the book. If it is inside your vault, the plugin finds it by itself and can bring in new highlights whenever you open the book. Kindle: the My Clippings.txt file.",
  "导错了？「撤销导入」一次点掉全部。": "Imported the wrong thing? Undo import removes all of it in one tap.",
  "书库 → 书名旁「⋯」→「来自 KOReader、Kindle 的划线…」": "Library → ⋯ beside the book → Highlights from KOReader, Kindle…",
  "自动发现本书的 KOReader 数据": "KOReader data found automatically for this book",
  "划线与笔记落在对应位置": "Highlight and note placed at the matching passage",
  "书架与五星评分": "Shelves and five-star ratings",
  "「继续读 / 在读 / 已读完」与五颗星。": "Next / Reading / Finished, plus one to five stars.",
  "给书标上接下来读、正在读或已读完，并打 1～5 星。点书库顶部的书架标签，只看这一类书。": "Mark a book as Next, Reading or Finished and give it 1–5 stars. Tap a shelf tab at the top of the library to filter to just that shelf.",
  "书架、评分、阅读进度与引文数可写入书籍笔记属性，方便在 Bases 里汇总成自己的书单。开关在「设置 → 笔记 → 进度写入书籍笔记属性」。": "Shelf, rating, progress and quote count can be written to book note properties for Bases. Enable it in Settings → Notes → Progress in book note properties.",
  "书库 → 书名旁「⋯」→「书架与评分…」": "Library → ⋯ beside the book → Shelf and rating…",
  "书架标签：点击筛选书籍": "Shelf tabs: tap to filter books",
  "书卡上的星级": "Star rating on a book card",
  "本书书架（「按进度」由插件自动判断）": "Book's shelf (By progress is decided by the plugin)",
  "评分：一至五颗星": "Rating: one to five stars",
  "脚注在弹窗中打开": "Footnotes open in a popover",
  "看注释时，正文停在原地。": "The page stays right where you were.",
  "点脚注编号，注释就在旁边的小窗里展开，不再跳到书尾；点窗外即关闭。": "Tap a footnote number and its text opens beside the page, without jumping to the end of the book. Tap outside to close.",
  "长脚注也可以在书中打开，再一键回到原来的脚注编号。Living Stone 原有的原书脚注还原与脚注浮层仍然保留。": "A long footnote can also be opened inside the book, with a one-tap return to its number. Living Stone's original footnote restoration and popover are kept as well.",
  "自动生效；可在「设置 → 功能 → 脚注在弹窗中」关闭": "On by default; turn off in Settings → Features → Footnotes in a popover",
  "脚注编号": "Footnote number",
  "在书中打开脚注": "Open the footnote in the book",
  "把引文做成图片": "Quotes as images",
  "方形、竖版或故事尺寸，带封面与署名。": "Square, portrait or story, with cover and attribution.",
  "把喜欢的句子存成图片，方便分享或收进笔记。作者与书名会自动填入，署名可以修改。": "Save a passage as an image to share or keep in a note. Author and title are filled in for you, and the caption can be edited.",
  "背景可选原书样式、浅色、深色或高亮色，并可附上封面；手机上可直接分享图片。": "Choose a background — as in the book, light, dark or highlight colour — and optionally add the cover. On a phone you can share the image directly.",
  "点已有高亮 →「⋯」→「生成引文图片…」": "Tap a highlight → ⋯ → Quote as image…",
  "图片背景": "Image background",
  "版式：方形 / 竖版 / 故事": "Shape: square / portrait / story",
  "署名": "Caption",
  "保存图片到仓库": "Save image to vault",
  "引文可以直接拖走": "Drag a quote out",
  "拖进笔记、Canvas 与 Excalidraw。": "Into a note, Canvas or Excalidraw.",
  "在旁边打开笔记或白板，选中书中文字并用鼠标拖过去，落点会生成一段带「返回书中位置」链接的引文。": "Open a note or canvas beside the book, select text and drag it with the mouse. The quote arrives with a link back to the passage.",
  "侧栏划线列表里的条目同样可以拖出；滚动模式下拖出的页码与回链，也已与分页模式完全对齐。": "Highlights in the sidebar list can be dragged out too; in scroll mode the page number and backlink now match paged mode exactly.",
  "电脑端，用鼠标拖拽": "On desktop, drag with the mouse",
  "选中正文：按住拖走": "Selected text: drag it out",
  "落到笔记里的引文与回链": "Quote and backlink in the note",
  "「返回，XX%」一键回到原处": "Back to XX% in one tap",
  "翻目录、搜词或点链接后，随时退回来。": "Return after jumping through contents, search or links.",
  "翻目录、搜关键词或点链接跳走之后，页底会出现「返回，XX%」，点它就能回到刚才读到的地方。": "After a jump from contents, search or a link, Back to XX% appears at the bottom and takes you back to where you were reading.",
  "连续跳转多次也会被依次记住，可以一路退回。": "Multiple jumps in a row are remembered, so you can step back through all of them.",
  "每次跳转后出现在页底": "Appears at the bottom after each jump",
  "返回刚才阅读的位置": "Return to where you were reading",
  "一年读过的日子": "A year of reading",
  "阅读日历、读完本数与年度目标。": "A calendar of days, books finished and an annual goal.",
  "「关于插件」页可以看到整年的阅读日历：哪天读过、读了多久，颜色越深时间越长；点一天可看具体分钟数。": "The About tab shows the whole year: which days you read and for how long, with darker squares for longer sessions. Tap a day for the exact minutes.",
  "设定年度目标（例如 24 本），随时查看已经读完几本。": "Set a yearly goal, say 24 books, and see how many you have finished.",
  "设置 → 主页看日历；目标在「设置 → 阅读 → 年度目标（本）」": "Settings → Home for the calendar; goal in Settings → Reading → Yearly goal (books)",
  "今年读完几本 / 目标几本": "Books finished this year / goal",
  "有阅读的日子：颜色越深越久": "Days with reading: darker means longer",
  "选中某一天的阅读时长": "Reading time on the selected day",
  "扫描版 PDF 与超大书籍更好读": "Scanned PDFs and big books open better",
  "扫描页不再白屏，大文件边读边加载。": "No more blank scan pages; large files load as you read.",
  "扫描版 PDF 过去可能只显示白页，现在在电脑、手机与平板上都能看到页面；部分页面损坏的 PDF 也能打开其余页，中日韩 PDF 缺少内嵌字体时仍能显示文字。": "Scanned PDFs could appear as blank white pages; pages now render on desktop, phone and tablet. PDFs with a few damaged pages still open, and CJK PDFs without embedded fonts still show text.",
  "上千页的 PDF 先显示开头，其余在后台准备；长篇小说与多图 EPUB 打开更快。": "A thousand-page PDF shows its first pages right away and prepares the rest while you read; long novels and image-heavy EPUBs open faster too.",
  "旧版 Android / iOS 与手机横屏下的 PDF 显示也一并修复。": "PDF display on older Android / iOS versions and in phone landscape is fixed as well.",
  "自动生效": "On automatically",
  "换字号、换设备，还在同一页": "Same page after a font or device change",
  "阅读位置不再被面板或同步记录覆盖。": "Your place is no longer lost to panels or stale sync records.",
  "改字号、换字体或换设备后仍定位到同一页；打开或关闭侧边面板时正文自动重排，且不丢当前位置。": "Changing font size, typeface or device keeps you on the same page, and opening or closing side panels reflows the text without losing your place.",
  "跨设备阅读进度不再被旧记录覆盖；更换书籍文件夹后，高亮与进度跟随迁移。": "Progress from another device is no longer overwritten by a stale record; highlights and progress follow when you change the books folder.",
  "手机上阅读时不熄屏；iPhone 等系统主题下的返回箭头不再被状态栏遮挡。": "The screen stays awake while reading on a phone, and the back arrow is no longer hidden under the status bar on iPhone themes.",
  "自动生效；不熄屏可在「设置 → 阅读」开关": "On automatically; wake lock can be toggled in Settings → Reading",
  "全库全文检索": "Library-wide full-text search",
  "一次搜遍书库所有书的正文，简繁等价。": "Search the body text of every book, with Simplified / Traditional equivalence.",
  "书库顶部点「全文」即可检索加入书库的全部书籍正文；长按 / 右键 / Shift+Enter 可多选范围（全部书籍、阅读状态、分类、文件夹及子文件夹）。": "Tap Full Text beside the library search box to search all books in the library; long-press, right-click or Shift+Enter to pick a scope (all books, reading states, categories, folders and subfolders).",
  "简繁等价（输「擇偶」也能搜到「择偶」），结果片段、章节标题与书名跟随「转简体 / 转繁体」显示并逐字符对齐高亮；点击结果直达对应段落并标出关键词。": "Simplified and Traditional Chinese match each other; snippets, headings and titles follow your display conversion setting with aligned highlighting. Tap a hit to jump to the passage with the keyword marked.",
  "结果按书隔断、每 50 条分页；切去阅读时暂停，焦点回书库自动续检。索引只存在本机 IndexedDB，不写入书库。": "Results are grouped by book, 50 per page; the scan pauses while you read and resumes when you return. The local index lives in IndexedDB and never writes to your vault.",
  "书库 → 搜索框旁「全文」": "Library → Full Text beside the search box",
  "经文联动、繁简互转与原书排版": "Bible references, script conversion and original typography",
  "识别「约 3:16」直达圣经，简繁一键互转。": "Detect John 3:16 and jump to Scripture; convert Simplified / Traditional in one tap.",
  "打开 EPUB 时自动识别「约 3:16」「创世记 1:1」等经文出处：单击弹出经文卡片，双击跳转 Bible Search and Reader；移动端也可从阅读器菜单打开圣经 / 诗歌侧栏。": "Opening an EPUB detects references such as John 3:16 or Genesis 1:1: a single tap shows a verse popover, a double tap jumps to Bible Search and Reader; on mobile you can also open the Bible / Hymns sidebar from the reader menu.",
  "正文与检索支持简体 ⇄ 繁体互转，并保留原书 CSS 排版、原书彩色重点与脚注浮层。": "Reading and search support Simplified ⇄ Traditional conversion, while preserving the book's own CSS, coloured emphasis and footnote popovers.",
  "滚动模式逐章独立渲染，拖到章末越过阈值后下一章平滑滑入。": "Scroll mode renders one chapter at a time and slides the next chapter in when you drag past the end.",
  "设置 → 功能 →「启用 BSAR 经文出处联动」；阅读器菜单 →「转简体 / 转繁体」": "Settings → Features → Enable BSAR Bible references; reader menu → Convert to Simplified / Traditional",
  "中英界面全量本地化": "Complete Chinese and English localisation",
  "中文与英文界面不再出现俄文。": "No leftover Russian strings in Chinese or English mode.",
  "补齐 5.1.0 新增与历史遗留的界面字符串（中文 279 条、英文 589 条），设置页签、常用按钮与提示均有完整译文。": "Filled in 279 Chinese and 589 English translations covering 5.1.0 additions and older leftovers — settings tabs, buttons and notices are all translated.",
  "插件内的「使用指南 / 设置详细介绍」与中英 README 已按当前界面逐项核对更新。": "The in-plugin guide, settings walkthrough, and both READMEs have been checked against the actual interface.",
  "设置 → 主页 →「界面语言」": "Settings → Home → Interface language",
  "还有更多": "And more",
  "让阅读更安稳的一批细节。": "Small changes that make reading calmer.",
  "EPUB 里的 SVG 插图正常显示": "SVG illustrations in EPUBs are now visible",
  "脚注小窗的「返回到文本」放在底栏，不遮注释，并回到脚注编号": "Back to text in the footnote popover sits in the bottom bar, out of the way, and returns to the footnote number",
  "侧栏目录首次点击即可打开章节，即使书被笔记挡住": "Sidebar contents open a chapter on the first click, even when a note covers the book",
  "换封面、移动或删除书籍后，书库停留在原位置；路径设置不再逐字符创建文件夹": "The library stays put after a cover change, move or delete; path settings no longer create a folder per character",
  "低矮窗口、半屏、手机横屏与滚动模式下，正文与底部状态行完整可见": "Short windows, half-screen, phone landscape and scroll mode all keep text and the bottom status line visible",
  "浅色 Obsidian 下的深色 / 棕褐书页不再出现白边": "Dark and sepia pages no longer show a white frame in light Obsidian",
  "云端未下载完的划线文件不再被当成空文件，插件会读取自己的副本": "A highlights file still downloading from the cloud is no longer treated as empty; the plugin reads its own copy",
  "封面统一缩放压缩并自动清理失效缓存，不再无限膨胀": "Covers are downscaled and stale cache entries pruned automatically",
  "滚动模式下拖进笔记的引文页码与回链，已和分页模式对齐": "Page numbers and backlinks of quotes dragged into notes in scroll mode now match paged mode",
  "升级弹窗改为图文故事卡片，「所有更改」只显示当前版本": "The update dialog is now an illustrated story walkthrough, and All changes lists the current version only",
  "完整列表见「所有更改」": "See All changes for the complete list",
  "Living Stone {0} — 更新说明": "Living Stone {0} — What's new",
  "Living Stone 已更新至 {0}。本次变化：": "Living Stone has been updated to {0}. Here is what changed:",
  "使用指南：逐项了解功能与设置": "Guide: a step-by-step walkthrough of features and settings",
  "查看更新历史": "Version history",
  "查看 GitHub Releases": "View GitHub Releases",
  "内核升级到 5.1.0：从 5.0.4 基线三方合并上游 5.1.0，保留原书样式、脚注、章节边界、滚动模式章节切换、BSAR 经文联动等全部挂接点与 src/custom/ 自有层；上游品牌、AI、朗读、翻译、Telegram 与付费入口依旧移除": "Core upgraded to 5.1.0: three-way merge of upstream 5.1.0 onto the 5.0.4 baseline, keeping all Living Stone hooks and src/custom/ layers (original book CSS, footnotes, chapter boundaries, scroll-mode chapter switching, BSAR Bible references); upstream branding, AI, text-to-speech, translation, Telegram and payment entry points remain removed",
  "新增书籍格式：在原 EPUB / FB2 / PDF 之外，新增 Kindle 无 DRM 书籍（MOBI / AZW3）、漫画（CBZ）、Word 文档（DOCX）与纯文本（TXT）": "New book formats: alongside EPUB / FB2 / PDF, added DRM-free Kindle books (MOBI / AZW3), comics (CBZ), Word documents (DOCX) and plain text (TXT)",
  "阅读显示与 PDF 修复：扫描版 PDF 不再白页，部分损坏页的 PDF 可正常打开，中日韩 PDF 无内嵌字体也能显示文字；EPUB 中的 SVG 插图可见；大 PDF 边加载边翻页；换字号 / 字体 / 设备后仍定位到同一页；修复手机横屏与旧版 Android / iOS 的 PDF 显示": "Reading and PDF fixes: scanned PDFs no longer show blank pages, PDFs with some damaged pages open, CJK PDFs without embedded fonts still render text; SVG illustrations in EPUBs are visible; large PDFs load while you read; position stays on the same page after font size / typeface / device changes; PDF display on phone landscape and older Android / iOS fixed",
  "划线与笔记：支持从 KOReader 与 Kindle 导入划线与笔记并落到书中对应位置，KOReader 的新划线可自动同步；脚注在弹窗中打开，页面不再跳走；引文可生成图片（方形 / 竖版 / 故事尺寸，带封面与署名），也可拖拽到笔记、Canvas 与 Excalidraw；目录、搜索与链接跳转后提供「返回，XX%」一键回到原处": "Highlights and notes: import highlights and notes from KOReader and Kindle with correct in-book placement, plus automatic import of new KOReader highlights; footnotes open in a popover without leaving the page; quotes can be rendered as images (square, portrait, story, with cover and attribution) or dragged into notes, Canvas and Excalidraw; a Back to XX% action returns after TOC, search or link jumps",
  "书架与年度统计：新增「继续读 / 在读 / 已读完」书架与五星评分，书架分类、评分、阅读进度与引文数写入书籍笔记属性供 Bases 使用；「关于插件」页新增年度阅读日历、读完本数与年度目标": "Shelves and yearly stats: Next / Reading / Finished shelves with five-star ratings; shelf, rating, progress and quote count are written to book note properties for Bases; the About tab adds a yearly reading calendar, books finished and an annual goal",
  "设置与交互：设置按页签分组，低频选项收入附加设置；打开 / 关闭面板时正文自动重排且不丢当前位置；修复在设置中输入路径时逐字符创建文件夹的问题；阅读时不熄屏、进度属性等新设置项已并入「设置详细介绍」": "Settings and interaction: grouped tab layout with infrequent options tucked into extra settings; panels opening or closing reflow the text without losing your place; fixed path settings creating a folder per typed character; wake lock and progress properties added to the settings walkthrough",
  "Living Stone 自有功能全部保留：BSAR 经文联动（单击弹窗 / 双击跳转）、繁简互转、原书 CSS 与隐藏内容还原、脚注浮层、滚动模式逐章独立渲染与越界拖动切章、全库全文检索与搜索进度线、封面缓存瘦身、自有使用指南 / 关于页 / 更新说明弹窗与品牌文案": "All Living Stone features preserved: BSAR Bible references (single-tap popover / double-tap jump), Simplified / Traditional conversion, original CSS and hidden-content restoration, footnote popovers, independent per-chapter scroll rendering with drag-to-switch, library-wide full-text search with progress lines, slimmer cover cache, and Living Stone's own guide, About tab, changelog dialog and branding",
  "中英界面本地化：补齐 5.1.0 新增与历史遗留的俄文界面字符串（中文 279 条，英文 589 条），中文与英文模式不再回退显示俄文": "Chinese and English localisation: filled in 279 Chinese and 589 English translations covering 5.1.0 additions and older leftovers, so neither Chinese nor English mode falls back to Russian",
  "文档同步：中英 README、插件使用指南与设置详细介绍已按 5.1.0 实际界面更新，移除已不存在的「同步方式」下拉说明；上游基线台账同步更新到 5.1.0": "Documentation: both READMEs, the in-plugin guide and the settings walkthrough updated to match the actual 5.1.0 UI, removed the obsolete sync-mode dropdown description, and updated the upstream baseline ledger to 5.1.0",
  "体积说明：内嵌 PDF worker / WASM / cmaps 与繁简互转词典后 main.js 约 5.87 MB，超过 Obsidian Sync Standard 的 5 MB 单文件限制并会触发社区目录的体积提示；使用 Remotely Save、iCloud、网盘或本地同步不受影响，阅读完全离线": "File size note: with embedded PDF worker / WASM / cmaps and Simplified / Traditional conversion dictionaries, main.js is about 5.87 MB — above Obsidian Sync Standard's 5 MB file limit and triggering the community directory size warning. Remotely Save, iCloud, network drive or local sync are unaffected; reading stays fully offline",
  "滚动模式拖拽引文修复：erSelectionParts 不再把当前章之前块数二次加到选区 block 上，Paginator._blockIndexAtScroll 在滚动模式下返回全局块索引；滚动模式中选中正文拖进笔记或 Canvas / Excalidraw 时，页码与 &block= 回链和分页模式一致。此前已生成的错误笔记需重新拖拽生成或手动修改回链": "Scroll-mode quote drag fix: erSelectionParts no longer adds the previous chapters' block count a second time, and Paginator._blockIndexAtScroll returns a global block index in scroll mode; page numbers and &block= backlinks of quotes dragged into notes, Canvas or Excalidraw now match paged mode. Quotes created earlier with a wrong page need to be dragged again or edited manually",
  "Book Reader 同款图文更新弹窗：升级弹窗改为逐页图文故事卡片，内嵌 8 张离线 WebP 截图（可点图看大图）、编号说明与「哪里找」入口，支持按钮 / 左右滑动 / 方向键翻页；内容只保留本插件实际拥有的功能（5.1.0 内核新增能力 + 全库全文检索、经文联动、繁简互转、原书排版、中英本地化等自有功能），剔除上游 AI、朗读、翻译、Telegram、付费、FSRS 等未移植项。设置 → 关于插件 →「更新内容」新增「新功能图文」入口，与「更新历史」互通": "Illustrated update dialog: upgrades now open a card-by-card story with 8 offline WebP screenshots (tap to enlarge), numbered callouts and where-to-find hints, navigable with buttons, swipes or arrow keys; it covers only features actually present in Living Stone (5.1.0 core additions plus library-wide full-text search, Bible references, Simplified / Traditional conversion, original book styling and Chinese / English localisation), leaving out upstream-only AI, text-to-speech, translation, Telegram, payment and FSRS features. Settings → About → What's New adds a Feature tour entry alongside Version history",
  "弹窗「所有更改」只列当前版本：升级时的完整条目只展示本次版本，不再同时列出上一版更新说明；更早版本可从「查看更新历史」逐条查看": "All changes shows the current version only: the full list in the update dialog covers just this release instead of also repeating the previous one; older versions remain available under Version history",
  "体积说明：内嵌 PDF worker / WASM / cmaps 与繁简互转词典后 main.js 约 6.2 MB，超过 Obsidian Sync Standard 的 5 MB 单文件限制并会触发社区目录的体积提示；使用 Remotely Save、iCloud、网盘或本地同步不受影响，阅读完全离线": "File size note: with embedded PDF worker / WASM / cmaps and Simplified / Traditional conversion dictionaries, main.js is about 6.2 MB — above Obsidian Sync Standard's 5 MB file limit and triggering the community directory size warning. Remotely Save, iCloud, network drive or local sync are unaffected; reading stays fully offline"
};
