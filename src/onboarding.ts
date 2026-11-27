import { App, Modal } from "obsidian";
import { setPluginIcon } from "./icons";
import { BookDocGuideModal, copyText, QQ_GROUP } from "./update";
import type { DirItem } from "./suggest";

/**
 * 首次安装的新手引导。
 *
 * 四步：认识界面 → 放书进来 → 浏览与检索 → 开始阅读。
 * 每一步都配一块能直接点、直接输入的模拟界面 —— 光看图记不住，
 * 自己点一下才知道「原来这里能展开」「这里能检索」。
 */

export interface OnboardingOptions {
  /** vault 里带 Markdown 的目录，用来列「设为书库」的候选 */
  dirs?: () => DirItem[];
  /** 已经配置好的书库根目录 */
  roots?: () => string[];
  /** 当前书库里的书目数：配置成功后用它报数 */
  bookCount?: () => number;
  /** 真正把某个目录写进设置；返回 false 表示没写进去 */
  applyRoot?: (path: string) => Promise<boolean>;
  /** 引导结束（完成、跳过、或直接关掉）时调用一次：宿主据此记住「看过了」 */
  onDone?: () => void;
  /** 「现在就用起来」：打开书库侧栏与阅读器 */
  onStart?: () => void;
  /** 首次安装：文案上更强调「先把书库配起来」 */
  firstRun?: boolean;
}

/** 模拟检索用的示例书目：不碰真实书库，慢一点也不会卡住界面 */
const DEMO_BOOKS = [
  {
    cat: "07 书报",
    title: "到底有没有神",
    text: "宇宙的秩序指向一位设计者，神的存在从受造之物就能晓得。",
  },
  {
    cat: "07 书报",
    title: "转移时代的人",
    text: "神在每一个时代寻找合用的器皿，为着转移这个时代。",
  },
  {
    cat: "01 圣经",
    title: "45 罗马书",
    text: "因信称义；生命之灵的律，在基督耶稣里释放了我。",
  },
  {
    cat: "01 圣经",
    title: "03 利未记",
    text: "献祭与节期，圣别生活的条例。",
  },
];

const DEMO_PASSAGES = [
  "圣经头一幅图画不是罪，也不是救赎，而是一位创造万有的神。",
  "人受造有三个部分：灵、魂与身体。灵是接触神的器官。",
  "当我们呼求主的名，那灵就进到我们的灵里，使我们得着生命。",
];

/**
 * 老用户升级时不该被新手引导拦住：只要留下过任何使用痕迹
 * （版本记录 / 索引里的书 / 阅读历史），就当作「已经会用了」。
 */
export function onboardingSeenBefore(data: unknown): boolean {
  const d = (data ?? {}) as {
    settings?: { lastVersion?: unknown };
    index?: { books?: unknown };
    reading?: unknown;
    recent?: unknown;
  };
  const lastVersion = typeof d.settings?.lastVersion === "string" ? d.settings.lastVersion : "";
  const books = Array.isArray(d.index?.books) ? d.index.books.length : 0;
  const reading = Array.isArray(d.reading) ? d.reading.length : 0;
  const recent = Array.isArray(d.recent) ? d.recent.length : 0;
  return !!lastVersion || books > 0 || reading > 0 || recent > 0;
}

/** 每一步给演示区与说明条的上下文 */
interface StepContext {
  /** 可视化演示区 */
  demo: HTMLElement;
  /** 演示区下面的说明条：交互后改这里的文字 */
  note: HTMLElement;
  /** 额外的按钮行（只有最后一步用到） */
  extra: HTMLElement;
}

interface StepDef {
  /** 步骤条上的短名 */
  tab: string;
  title: string;
  lead: string;
  build: (ctx: StepContext) => void;
}

/** 把一段文字按命中的关键词切开，命中的包进 <mark>（不用 innerHTML） */
function paintMarks(parent: HTMLElement, text: string, terms: string[]) {
  const list = terms.filter(Boolean);
  if (!list.length) {
    parent.appendChild(activeDocument.createTextNode(text));
    return;
  }
  const escaped = list.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${escaped.join("|")})`, "gi");
  for (const part of text.split(re)) {
    if (!part) continue;
    if (list.some((t) => t.toLowerCase() === part.toLowerCase())) {
      parent.createEl("mark", { text: part });
    } else {
      parent.appendChild(activeDocument.createTextNode(part));
    }
  }
}

function countOf(text: string, terms: string[]): number {
  return terms.reduce((n, t) => {
    if (!t) return n;
    return n + text.toLowerCase().split(t.toLowerCase()).length - 1;
  }, 0);
}

export class OnboardingModal extends Modal {
  private opts: OnboardingOptions;
  private index = 0;
  private stageEl: HTMLElement | null = null;
  private progressEl: HTMLElement | null = null;
  private prevBtn: HTMLButtonElement | null = null;
  private nextBtn: HTMLButtonElement | null = null;
  private stepNoEl: HTMLElement | null = null;
  /** 本次引导里已经加进书库的目录：设置可能还没来得及回读，先自己记着 */
  private applied = new Set<string>();
  private done = false;

  constructor(app: App, opts: OnboardingOptions = {}) {
    super(app);
    this.opts = opts;
  }

  onOpen() {
    const el = this.contentEl;
    el.empty();
    el.addClass("ls-onb");
    el.setAttr("role", "dialog");
    el.setAttr("aria-label", "Living Stone 新手引导");

    const head = el.createDiv({ cls: "ls-onb-head" });
    const brand = head.createDiv({ cls: "ls-onb-brand" });
    brand.createSpan({ cls: "ls-onb-brand-name", text: "Living Stone" });
    brand.createSpan({
      cls: "ls-onb-brand-tag",
      text: this.opts.firstRun ? "第一次使用，先花一分钟" : "新手引导",
    });
    const close = head.createEl("button", {
      cls: "ls-onb-close clickable-icon",
      attr: { "aria-label": "关闭引导", title: "关闭" },
    });
    setPluginIcon(close, "x", "×");
    close.addEventListener("click", () => this.close());

    this.progressEl = el.createDiv({ cls: "ls-onb-progress", attr: { role: "tablist" } });
    this.stageEl = el.createDiv({ cls: "ls-onb-stage" });

    const foot = el.createDiv({ cls: "ls-onb-foot" });
    this.stepNoEl = foot.createSpan({ cls: "ls-onb-stepno", text: "" });
    const skip = foot.createEl("button", { cls: "ls-onb-skip", text: "跳过" });
    skip.addEventListener("click", () => this.close());

    const right = foot.createDiv({ cls: "ls-onb-foot-right" });
    this.prevBtn = right.createEl("button", { cls: "ls-onb-btn", text: "上一步" });
    this.prevBtn.addEventListener("click", () => this.go(this.index - 1));
    this.nextBtn = right.createEl("button", { cls: "ls-onb-btn mod-cta", text: "下一步" });
    this.nextBtn.addEventListener("click", () => {
      if (this.index >= this.steps().length - 1) this.close();
      else this.go(this.index + 1);
    });

    this.renderProgress();
    this.renderStep();
  }

  onClose() {
    // 关掉就算看过：不管是点完成、跳过，还是顺手按了 Esc，
    // 都不该在下次启动时再弹一遍（想重看有命令面板和设置页入口）。
    if (!this.done) {
      this.done = true;
      this.opts.onDone?.();
    }
    this.contentEl.empty();
  }

  /** 说明条：交互后用一句话解释刚才发生了什么 */
  private say(note: HTMLElement, text: string) {
    note.empty();
    const ic = note.createSpan({ cls: "ls-onb-note-ic" });
    setPluginIcon(ic, "lightbulb", "·");
    note.createSpan({ cls: "ls-onb-note-text", text });
  }

  /** 演示区左上角的小标签，提示这里可以点 */
  private hint(parent: HTMLElement, text: string) {
    parent.createSpan({ cls: "ls-onb-try", text });
  }

  private steps(): StepDef[] {
    return [
      {
        tab: "认识",
        title: "两块地方，各司其职",
        lead:
          "左边是书库侧栏，右边是阅读器标签页。点一点下面的示意图，看看各自管什么。",
        build: (ctx) => this.buildIntro(ctx),
      },
      {
        tab: "放书",
        title: "一个 .md 文件，就是一本书",
        lead:
          "把 Markdown 文档放进仓库里的任意目录，再把那个目录填成「书库」；子文件夹会自动变成分类。",
        build: (ctx) => this.buildSetup(ctx),
      },
      {
        tab: "找书",
        title: "浏览目录，或直接在正文里搜",
        lead:
          "书库页按目录树浏览、输入即筛书名；搜索页默认全文检索正文，空格可以分隔多个关键词。",
        build: (ctx) => this.buildBrowse(ctx),
      },
      {
        tab: "阅读",
        title: "读起来：目录、字号、进度都在手边",
        lead:
          "一本书一个标签页，自动记住读到哪。点目录按钮和 A− / A+ 试试，再点点右侧滑轨上的圆点。",
        build: (ctx) => this.buildReader(ctx),
      },
    ];
  }

  private go(next: number) {
    const last = this.steps().length - 1;
    const i = Math.max(0, Math.min(last, next));
    if (i === this.index) return;
    this.index = i;
    // 换步时回到演示区顶部：上一步可能滚到过底部
    if (this.stageEl) this.stageEl.scrollTop = 0;
    this.renderProgress();
    this.renderStep();
  }

  private renderProgress() {
    const bar = this.progressEl;
    if (!bar) return;
    bar.empty();
    this.steps().forEach((s, i) => {
      const b = bar.createEl("button", {
        cls:
          "ls-onb-step-chip" +
          (i === this.index ? " is-active" : "") +
          (i < this.index ? " is-done" : ""),
        attr: {
          role: "tab",
          "aria-selected": i === this.index ? "true" : "false",
          "aria-label": `第 ${i + 1} 步：${s.tab}`,
          title: s.tab,
        },
      });
      b.createSpan({ cls: "ls-onb-chip-n", text: String(i + 1) });
      b.createSpan({ cls: "ls-onb-chip-label", text: s.tab });
      b.addEventListener("click", () => this.go(i));
    });
  }

  private renderStep() {
    const stage = this.stageEl;
    if (!stage) return;
    stage.empty();
    const list = this.steps();
    const step = list[this.index];
    const wrap = stage.createDiv({ cls: "ls-onb-step" });
    wrap.createDiv({ cls: "ls-onb-step-title", text: step.title });
    wrap.createDiv({ cls: "ls-onb-step-lead", text: step.lead });
    const demo = wrap.createDiv({ cls: "ls-onb-demo" });
    const note = wrap.createDiv({ cls: "ls-onb-note" });
    const extra = wrap.createDiv({ cls: "ls-onb-extra" });
    step.build({ demo, note, extra });

    if (this.stepNoEl) this.stepNoEl.setText(`${this.index + 1} / ${list.length}`);
    if (this.prevBtn) {
      this.prevBtn.disabled = this.index === 0;
      this.prevBtn.toggleClass("is-hidden", this.index === 0);
    }
    if (this.nextBtn) {
      this.nextBtn.setText(this.index === list.length - 1 ? "完成" : "下一步");
    }
  }

  // ------------------------------------------------------------ 第 1 步：认识界面

  private buildIntro({ demo, note }: StepContext) {
    // 提示做成独立一行放在示意上方：压在示意图里会挡住内容
    this.hint(demo.createDiv({ cls: "ls-onb-hintrow" }), "点一下左右两侧");
    const mock = demo.createDiv({ cls: "ls-onb-mock" });

    const side = mock.createDiv({
      cls: "ls-onb-mock-side",
      attr: { role: "button", tabindex: "0", "aria-label": "书库侧栏示意，点击查看说明" },
    });
    const brand = side.createDiv({ cls: "ls-onb-mock-brand" });
    brand.createSpan({ text: "Living Stone" });
    brand.createSpan({ cls: "ls-onb-mock-sub", text: "4 篇 · 2 类" });
    const tabs = side.createDiv({ cls: "ls-onb-mock-tabs" });
    tabs.createSpan({ cls: "ls-onb-mock-tab is-active", text: "书库" });
    tabs.createSpan({ cls: "ls-onb-mock-tab", text: "搜索" });
    side.createDiv({ cls: "ls-onb-mock-input", text: "筛选书名…" });
    const row1 = side.createDiv({ cls: "ls-onb-mock-row" });
    setPluginIcon(row1.createSpan({ cls: "ls-onb-mock-caret" }), "chevron-right", "▸");
    row1.createSpan({ text: "07 书报" });
    row1.createSpan({ cls: "ls-onb-mock-n", text: "2" });
    side.createDiv({ cls: "ls-onb-mock-row is-leaf", text: "到底有没有神" });
    side.createDiv({ cls: "ls-onb-mock-row is-leaf", text: "转移时代的人" });
    const row2 = side.createDiv({ cls: "ls-onb-mock-row" });
    setPluginIcon(row2.createSpan({ cls: "ls-onb-mock-caret" }), "chevron-right", "▸");
    row2.createSpan({ text: "01 圣经" });
    row2.createSpan({ cls: "ls-onb-mock-n", text: "2" });

    const main = mock.createDiv({
      cls: "ls-onb-mock-main",
      attr: { role: "button", tabindex: "0", "aria-label": "阅读器示意，点击查看说明" },
    });
    const top = main.createDiv({ cls: "ls-onb-mock-top" });
    setPluginIcon(top.createSpan({ cls: "ls-onb-mock-topic" }), "panel-left", "☰");
    top.createSpan({ cls: "ls-onb-mock-title", text: "到底有没有神" });
    const article = main.createDiv({ cls: "ls-onb-mock-article" });
    article.createEl("h6", { text: "第一章　全本圣经的一幅图画" });
    article.createDiv({ text: "神是一切的创造者。" });
    article.createEl("h6", { text: "第二章　人的三部分" });
    article.createDiv({ text: "灵、魂与身体。" });
    const status = main.createDiv({ cls: "ls-onb-mock-status" });
    status.createSpan({ text: "1,240 字" });
    status.createSpan({ text: "全文 32%" });

    const light = (zone: "side" | "main") => {
      side.toggleClass("is-lit", zone === "side");
      main.toggleClass("is-lit", zone === "main");
      this.say(
        note,
        zone === "side"
          ? "书库侧栏：上面是「书库 / 搜索」两个子页。书库按目录树浏览、输入即筛书名；搜索在正文里全文检索。"
          : "阅读器标签页：一本书一个标签，自动记住读到哪。顶栏有目录、本文检索、阅读设置和历史。"
      );
    };
    const bindZone = (el: HTMLElement, zone: "side" | "main") => {
      el.addEventListener("click", () => light(zone));
      el.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        light(zone);
      });
    };
    bindZone(side, "side");
    bindZone(main, "main");
    light("side");
  }

  // ------------------------------------------------------------ 第 2 步：放书进来

  private buildSetup({ demo, note, extra }: StepContext) {
    const wrap = demo.createDiv({ cls: "ls-onb-setup" });

    // 左：仓库里的样子 —— 目录 + md 文件
    const tree = wrap.createDiv({ cls: "ls-onb-tree" });
    tree.createDiv({ cls: "ls-onb-tree-cap", text: "你的 Obsidian 仓库" });
    const group = (name: string, count: string, files: string[]) => {
      const head = tree.createDiv({ cls: "ls-onb-tree-row" });
      setPluginIcon(head.createSpan({ cls: "ls-onb-tree-ic" }), "folder", "▸");
      head.createSpan({ text: name });
      head.createSpan({ cls: "ls-onb-tree-n", text: count });
      for (const f of files) {
        const row = tree.createDiv({ cls: "ls-onb-tree-row is-file" });
        setPluginIcon(row.createSpan({ cls: "ls-onb-tree-ic" }), "file-text", "·");
        row.createSpan({ text: f, attr: { title: f } });
      }
    };
    group("07 书报", "2", ["1001 到底有没有神.md", "1002 转移时代的人.md"]);
    group("01 圣经", "1", ["45 罗马书.md"]);
    tree.createDiv({
      cls: "ls-onb-tree-tip",
      text: "文件名就是书名，子文件夹就是分类。",
    });

    // 右：添加书库的表单（真的能提交）
    const form = wrap.createDiv({ cls: "ls-onb-form" });
    form.createDiv({ cls: "ls-onb-form-cap", text: "库内路径" });
    const input = form.createEl("input", {
      cls: "ls-onb-input",
      attr: {
        type: "text",
        placeholder: "如 02 资源/03 书库",
        spellcheck: "false",
        "aria-label": "书库的库内路径",
      },
    });
    const dirs = this.opts.dirs?.() ?? [];
    const firstRoot = this.opts.roots?.()?.[0] ?? "";
    input.value = firstRoot || dirs[0]?.path || "";
    const add = form.createEl("button", { cls: "ls-onb-btn mod-cta ls-onb-add", text: "添加书库" });
    const chips = form.createDiv({ cls: "ls-onb-chips" });

    const libHas = (p: string) =>
      this.applied.has(p) || (this.opts.roots?.() ?? []).some((r) => r === p);

    // 候选按篇数从多到少：一个仓库里上级目录也会被算成候选，
    // 篇数最多的那个通常正是放书的地方；已经配过的直接不列。
    const candidates = () =>
      (this.opts.dirs?.() ?? [])
        .filter((d) => !libHas(d.path))
        .sort((a, b) => b.count - a.count)
        .slice(0, 4);

    const renderChips = () => {
      chips.empty();
      const list = candidates();
      if (!list.length) {
        chips.createSpan({
          cls: "ls-onb-chips-empty",
          text: dirs.length ? "带 .md 的目录都已经在书库里了" : "还没找到带 .md 的目录",
        });
        return;
      }
      chips.createSpan({ cls: "ls-onb-chips-cap", text: "检测到：" });
      for (const d of list) {
        const b = chips.createEl("button", {
          cls: "ls-onb-chip",
          text: `${d.path} · ${d.count} 篇`,
          attr: { title: `填入「${d.path}」` },
        });
        b.addEventListener("click", () => {
          input.value = d.path;
          this.say(note, `「${d.path}」里有 ${d.count} 篇 Markdown，点「添加书库」就配好了。`);
        });
      }
    };

    const submit = async () => {
      const path = input.value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      if (!path) {
        this.say(note, "先填一个库内路径：就是放 .md 的那个文件夹，例如「02 资源/03 书库」。");
        input.focus();
        return;
      }
      if (libHas(path)) {
        this.say(note, `「${path}」已经在书库里了，不用重复添加。`);
        return;
      }
      if (this.opts.applyRoot) {
        add.disabled = true;
        add.setText("添加中…");
        let ok = false;
        try {
          ok = await this.opts.applyRoot(path);
        } catch {
          ok = false;
        }
        add.disabled = false;
        add.setText("添加书库");
        if (!ok) {
          this.say(note, "没能写入这个目录，可以稍后到设置页手动添加。");
          return;
        }
      }
      this.applied.add(path);
      const n = this.opts.bookCount?.() ?? 0;
      this.say(
        note,
        n > 0
          ? `已加入书库：${path} · 共 ${n} 篇。切到左侧「书库」子页就能看到目录树了。`
          : `已加入书库：${path}。把 .md 放进去，侧栏立刻就会出现书目。`
      );
      renderChips();
    };
    add.addEventListener("click", () => void submit());
    input.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      void submit();
    });

    renderChips();
    this.say(
      note,
      dirs.length
        ? `仓库里已经找到 ${dirs.length} 个带 .md 的目录：点下面的候选填进输入框，再点「添加书库」。`
        : "仓库里还没有 .md 文件。先放几本书进来，或者去群里下载现成的书报文档。"
    );

    // 没有文档时的出口：制作说明 + 群号，都放在说明条下面
    const doc = extra.createEl("button", { cls: "ls-onb-link", text: "MD 文档制作说明" });
    doc.addEventListener("click", () => new BookDocGuideModal(this.app).open());
    const qq = extra.createEl("button", { cls: "ls-onb-link", text: `复制群号 ${QQ_GROUP}` });
    qq.addEventListener("click", () => void copyText(QQ_GROUP));
  }

  // ------------------------------------------------------------ 第 3 步：浏览与检索

  private buildBrowse({ demo, note }: StepContext) {
    const shell = demo.createDiv({ cls: "ls-onb-browse" });
    const tabs = shell.createDiv({ cls: "ls-onb-browse-tabs" });
    const libTab = tabs.createEl("button", { cls: "ls-onb-browse-tab is-active", text: "书库" });
    const searchTab = tabs.createEl("button", { cls: "ls-onb-browse-tab", text: "搜索" });

    // ---- 书库子页：目录树
    const lib = shell.createDiv({ cls: "ls-onb-pane" });
    const cats = Array.from(new Set(DEMO_BOOKS.map((b) => b.cat)));
    const childRows: HTMLElement[] = [];
    let expanded = new Set<string>([cats[0] ?? ""]);
    const drawTree = () => {
      lib.empty();
      childRows.length = 0;
      for (const cat of cats) {
        const row = lib.createDiv({ cls: "ls-onb-cat" + (expanded.has(cat) ? " is-open" : "") });
        setPluginIcon(row.createSpan({ cls: "ls-onb-caret" }), "chevron-right", "▸");
        row.createSpan({ text: cat });
        row.createSpan({
          cls: "ls-onb-mock-n",
          text: String(DEMO_BOOKS.filter((b) => b.cat === cat).length),
        });
        row.addEventListener("click", () => {
          if (expanded.has(cat)) expanded.delete(cat);
          else expanded.add(cat);
          this.say(
            note,
            expanded.has(cat)
              ? `展开了「${cat}」。勾父目录就等于整棵子树一起计入检索范围。`
              : `收起了「${cat}」。侧栏里点分类名就能展开或收起。`
          );
          drawTree();
        });
        for (const book of DEMO_BOOKS.filter((b) => b.cat === cat)) {
          const leaf = lib.createDiv({ cls: "ls-onb-book" });
          leaf.createSpan({ text: book.title });
          leaf.addEventListener("click", () => {
            for (const r of childRows) r.removeClass("is-current");
            leaf.addClass("is-current");
            this.say(note, `单击「${book.title}」在阅读器里打开；长按或右键则在新标签页另开一本。`);
          });
          leaf.toggleClass("is-hidden", !expanded.has(cat));
          childRows.push(leaf);
        }
      }
    };
    drawTree();

    // ---- 搜索子页：输入即检索
    const search = shell.createDiv({ cls: "ls-onb-pane is-hidden" });
    const field = search.createDiv({ cls: "ls-onb-searchfield" });
    setPluginIcon(field.createSpan({ cls: "ls-onb-searchic" }), "search", "⌕");
    const find = field.createEl("input", {
      cls: "ls-onb-input",
      attr: {
        type: "text",
        placeholder: "检索正文，空格分隔多个关键词…",
        spellcheck: "false",
        "aria-label": "模拟全文检索",
      },
    });
    const sum = search.createDiv({ cls: "ls-onb-sum", text: "" });
    const results = search.createDiv({ cls: "ls-onb-results" });

    const run = () => {
      const terms = find.value.trim().split(/\s+/).filter(Boolean);
      results.empty();
      if (!terms.length) {
        for (const b of DEMO_BOOKS) {
          const hitEl = results.createDiv({ cls: "ls-onb-hit" });
          hitEl.createDiv({ cls: "ls-onb-hit-title", text: b.title });
          hitEl.createDiv({ cls: "ls-onb-hit-snip", text: b.text });
        }
        sum.setText(`共 ${DEMO_BOOKS.length} 篇 · 输入关键词试试`);
        return;
      }
      let hits = 0;
      let mentions = 0;
      for (const b of DEMO_BOOKS) {
        const n = countOf(b.title + b.text, terms);
        if (!n) continue;
        hits++;
        mentions += n;
        const hitEl = results.createDiv({ cls: "ls-onb-hit" });
        const t = hitEl.createDiv({ cls: "ls-onb-hit-title" });
        paintMarks(t, b.title, terms);
        const s = hitEl.createDiv({ cls: "ls-onb-hit-snip" });
        paintMarks(s, b.text, terms);
      }
      if (!hits) {
        results.createDiv({ cls: "ls-onb-empty", text: "没有命中，换个词试试。" });
        sum.setText("0 篇");
        return;
      }
      sum.setText(`${hits} 篇 · ${mentions} 处`);
    };
    find.addEventListener("input", run);
    run();

    const setPane = (which: "lib" | "search") => {
      libTab.toggleClass("is-active", which === "lib");
      searchTab.toggleClass("is-active", which === "search");
      lib.toggleClass("is-hidden", which !== "lib");
      search.toggleClass("is-hidden", which !== "search");
      if (which === "search") find.focus();
      this.say(
        note,
        which === "lib"
          ? "书库页：目录树 + 输入即筛书名。点分类名展开，点书名打开。"
          : "搜索页：默认全文检索正文，空格分隔多个关键词，命中处会高亮。"
      );
    };
    libTab.addEventListener("click", () => setPane("lib"));
    searchTab.addEventListener("click", () => setPane("search"));
    this.say(note, "点上面的「搜索」试试，再输入「神」或「生命」。");
  }

  // ------------------------------------------------------------ 第 4 步：开始阅读

  private buildReader({ demo, note, extra }: StepContext) {
    const shell = demo.createDiv({ cls: "ls-onb-reader" });
    const top = shell.createDiv({ cls: "ls-onb-reader-top" });
    const tocBtn = top.createEl("button", {
      cls: "ls-onb-icbtn clickable-icon",
      attr: { "aria-label": "展开或收起目录", title: "目录" },
    });
    setPluginIcon(tocBtn, "panel-left", "☰");
    top.createSpan({ cls: "ls-onb-reader-title", text: "到底有没有神" });

    const fonts = top.createDiv({ cls: "ls-onb-fonts" });
    const minus = fonts.createEl("button", {
      cls: "ls-onb-icbtn",
      text: "A−",
      attr: { "aria-label": "缩小字号", title: "字号 −" },
    });
    const sizeTag = fonts.createSpan({ cls: "ls-onb-fontval", text: "15" });
    const plus = fonts.createEl("button", {
      cls: "ls-onb-icbtn",
      text: "A+",
      attr: { "aria-label": "放大字号", title: "字号 +" },
    });

    const body = shell.createDiv({ cls: "ls-onb-reader-body" });
    const toc = body.createDiv({ cls: "ls-onb-reader-toc" });
    toc.createDiv({ cls: "ls-onb-toc-cap", text: "目录" });
    const page = body.createDiv({ cls: "ls-onb-reader-page" });
    const rail = body.createDiv({ cls: "ls-onb-reader-rail" });

    const heads: string[] = [
      "第一章　全本圣经的一幅图画",
      "第二章　人的三部分",
      "第三章　灵与魂",
    ];
    const headEls: HTMLElement[] = [];
    const dots: HTMLElement[] = [];
    heads.forEach((text, i) => {
      const tocRow = toc.createDiv({ cls: "ls-onb-toc-row" + (i === 0 ? " is-active" : "") });
      tocRow.createSpan({ cls: "ls-onb-toc-n", text: String(i + 1) });
      tocRow.createSpan({ cls: "ls-onb-toc-t", text: text.replace(/^第.章\u3000/, "") });
      const h = page.createEl("h5", { text });
      page.createDiv({ cls: "ls-onb-p", text: DEMO_PASSAGES[i] ?? "" });
      headEls.push(h);
      const dot = rail.createSpan({
        cls: "ls-onb-dot" + (i === 0 ? " is-active" : ""),
        attr: { role: "button", tabindex: "0", "aria-label": `跳到${text}`, title: text },
      });
      dots.push(dot);
      const jump = () => {
        dots.forEach((d, j) => d.toggleClass("is-active", j === i));
        headEls.forEach((el, j) => el.toggleClass("is-flash", j === i));
        tocRow.addClass("is-active");
        for (const r of Array.from(toc.children) as HTMLElement[]) {
          if (r !== tocRow) r.removeClass("is-active");
        }
        if (headEls[i]) page.scrollTop = Math.max(0, headEls[i].offsetTop - 6);
        this.say(note, `跳到「${text}」。滑轨上的圆点对应每个纲目标题，悬停能看到章节名。`);
      };
      dot.addEventListener("click", jump);
      dot.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        jump();
      });
    });

    const status = shell.createDiv({ cls: "ls-onb-reader-status" });
    status.createSpan({ text: "1,240 字" });
    status.createSpan({ text: "本章 48%" });
    status.createSpan({ text: "全文 32%" });

    let tocOpen = true;
    tocBtn.addEventListener("click", () => {
      tocOpen = !tocOpen;
      body.toggleClass("no-toc", !tocOpen);
      tocBtn.toggleClass("is-on", tocOpen);
      this.say(
        note,
        tocOpen
          ? "目录展开了。开合目录时正文会停在原来那一段，不会跳走。"
          : "目录收起了，正文变宽；右侧滑轨的圆点还在，随时能跳章节。"
      );
    });

    let size = 15;
    const applySize = (next: number) => {
      size = Math.max(12, Math.min(22, next));
      page.style.fontSize = `${size}px`;
      sizeTag.setText(String(size));
      this.say(note, `字号 ${size}px。阅读设置里还能调行距、段距和版心宽度，每项都能单独恢复默认。`);
    };
    minus.addEventListener("click", () => applySize(size - 1));
    plus.addEventListener("click", () => applySize(size + 1));
    applySize(size);

    this.say(note, "点目录按钮、A− / A+，或者右侧滑轨上的圆点，都能立刻看到变化。");

    // 收尾：真正打开书库
    const start = extra.createEl("button", {
      cls: "ls-onb-btn mod-cta",
      text: "打开书库与阅读器",
    });
    start.addEventListener("click", () => {
      this.close();
      this.opts.onStart?.();
    });
    extra.createSpan({
      cls: "ls-onb-extra-tip",
      text: "以后想重看：命令面板搜「新手引导」，或插件设置页顶部。",
    });
  }
}
