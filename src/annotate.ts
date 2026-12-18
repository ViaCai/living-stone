/**
 * 划词加格式：把阅读视图里选中的文字对回 Markdown 原文，在原文上插入 / 移除行内标记。
 *
 * 阅读区是 MarkdownRenderer 渲染出来的只读 DOM，选中的是「渲染后的文字」，
 * 而 `**`、`[]()` 这些标记在 DOM 里根本不存在。所以这里做一张
 * 「纯文本 → 原文下标」的对照表：把原文里的行内标记与行首块标记跳过，
 * 其余字符按顺序收进 plain，同时记住每个字符来自原文的哪个下标。
 * 选中文字在 plain 里找到之后，就能拿到原文里的起止位置。
 */

export type FormatKind = "bold" | "strike" | "highlight" | "underline";

/** 行内标记：加粗 / 删除线 / 高亮是同型成对标记，下划线在 Obsidian 里只能写成 `<u>…</u>` */
export interface FormatMark {
  open: string;
  close: string;
}

export const FORMAT_MARK: Record<FormatKind, FormatMark> = {
  bold: { open: "**", close: "**" },
  strike: { open: "~~", close: "~~" },
  highlight: { open: "==", close: "==" },
  underline: { open: "<u>", close: "</u>" },
};

export const FORMAT_LABEL: Record<FormatKind, string> = {
  bold: "加粗",
  strike: "删除线",
  highlight: "高亮",
  underline: "下划线",
};

/**
 * 标记列表里默认认的格式。
 * 高亮、下划线是「特意标出来的」，量少而有用；加粗和删除线在长文里太常见
 * （书名、强调、引文都会用），默认列出来只会把列表淹掉，所以在设置里单独开关。
 */
export const NOTE_KINDS_DEFAULT: FormatKind[] = ["highlight", "underline"];

/** 设置里的两个开关 → 标记列表要收哪几种格式 */
export function noteKinds(bold: boolean, strike: boolean): ReadonlySet<FormatKind> {
  const set = new Set<FormatKind>(NOTE_KINDS_DEFAULT);
  if (bold) set.add("bold");
  if (strike) set.add("strike");
  return set;
}

export interface WrapResult {
  ok: boolean;
  /** 失败原因，直接拿去提示用户 */
  reason?: string;
  /** 改好的整篇原文 */
  text?: string;
  /** 原文本来就带着同样的标记，这次是把它去掉 */
  removed?: boolean;
  /** 命中的原文起止下标（测试/排查用） */
  start?: number;
  end?: number;
  /** 同一段文字在原文里出现了几次（用于提示「按位置取了最近的一处」） */
  matches?: number;
}

interface PlainIndex {
  /** 去掉标记后的纯文本，空白统一折成单个空格 */
  plain: string;
  /** plain 里每个字符对应的原文下标 */
  map: number[];
}

/**
 * 选区锚点：同一段文字在原文里出现多次时，光靠「相对高度」猜会猜错。
 * 优先用阅读区 DOM 里这段文字是第几次出现（ordinal），
 * renderedMatches 是 DOM 里总共几次；和 plain 里的次数一致才敢用 ordinal。
 */
export interface WrapAnchor {
  ratio?: number;
  ordinal?: number;
  renderedMatches?: number;
}

/** 行首块标记：标题井号、引用、列表符号、有序序号、任务列表 */
const LINE_PREFIX_RE = /^(?:[ \t\u3000]+|#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+)/;
/** 行内成对标记与代码反引号：出现在哪都跳过（只用于对齐，不追求解析器的完备） */
const INLINE_MARK_RE = /^(\*\*|__|~~|==|`)/;
/** 斜体用的单个星号/下划线 */
const ITALIC_MARK_RE = /^[*_]/;
/** 转义字符：保留被转义的那个字，反斜杠本身不进 plain */
const ESCAPE_RE = /^\\([\\`*_{}[\]()#+\-.!>~|])/;
/** 行内链接 / 图片：[文字](地址) 只收文字，图片整段跳过 */
const LINK_RE = /^(!?)\[([^\]]*)\]\([^)]*\)/;
/** 双链：[[目标|别名]] 优先收别名 */
const WIKI_RE = /^(!?)\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/;
/** 行内 HTML 标签（`<br>`、`<sup>` 之类）不产生可见文字 */
const TAG_RE = /^<[^/!?][^>]*>/;
const CLOSE_TAG_RE = /^<\/[^>]+>/;

function buildPlainIndex(src: string): PlainIndex {
  const chars: string[] = [];
  const map: number[] = [];
  let i = 0;
  let lineStart = true;

  const push = (ch: string, at: number) => {
    if (!ch) return;
    if (/\s/.test(ch)) {
      // 原文的换行在渲染后是一个空格：统一折成单个空格，选择跨段也能对上
      if (!chars.length) return;
      if (chars[chars.length - 1] === " ") return;
      chars.push(" ");
      map.push(at);
      return;
    }
    chars.push(ch);
    map.push(at);
  };

  while (i < src.length) {
    if (lineStart) {
      const p = LINE_PREFIX_RE.exec(src.slice(i));
      if (p && p[0]) {
        i += p[0].length;
        continue;
      }
      lineStart = false;
      continue;
    }

    const rest = src.slice(i);

    const esc = ESCAPE_RE.exec(rest);
    if (esc) {
      push(esc[1], i + 1);
      i += 2;
      continue;
    }

    const link = LINK_RE.exec(rest);
    if (link) {
      // 图片（!开头）不出现在正文文字里；链接只收标签文字
      if (!link[1]) {
        const labelStart = i + link[0].indexOf("[") + 1;
        for (let k = 0; k < link[2].length; k++) push(link[2][k], labelStart + k);
      }
      i += link[0].length;
      continue;
    }

    const wiki = WIKI_RE.exec(rest);
    if (wiki) {
      if (!wiki[1]) {
        const label = wiki[3] ?? wiki[2];
        const labelStart = i + (wiki[3] !== undefined ? wiki[0].indexOf("|") + 1 : 2);
        for (let k = 0; k < label.length; k++) push(label[k], labelStart + k);
      }
      i += wiki[0].length;
      continue;
    }

    if (TAG_RE.test(rest) || CLOSE_TAG_RE.test(rest)) {
      const tag = (TAG_RE.exec(rest) ?? CLOSE_TAG_RE.exec(rest))!;
      i += tag[0].length;
      continue;
    }

    const inline = INLINE_MARK_RE.exec(rest);
    if (inline) {
      i += inline[1].length;
      continue;
    }
    if (ITALIC_MARK_RE.test(rest)) {
      i += 1;
      continue;
    }

    const ch = src[i];
    push(ch, i);
    i += 1;
    if (ch === "\n") lineStart = true;
  }

  // 去掉尾部空格（原文段落末尾的换行不该进 plain）
  while (chars.length && chars[chars.length - 1] === " ") {
    chars.pop();
    map.pop();
  }

  return { plain: chars.join(""), map };
}

/** 选中文字也做同样的空白折叠，两端空白去掉 */
function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** 同一段文字出现多次时，按阅读位置取最近的一处 */
function pickNearest(positions: number[], ratio: number, total: number): number {
  const want = Math.min(1, Math.max(0, ratio)) * total;
  let best = positions[0];
  let bestDiff = Infinity;
  for (const pos of positions) {
    const diff = Math.abs(pos - want);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = pos;
    }
  }
  return best;
}

/** 行首块标记（列表符号 / 标题井号 / 引用）：包标记时要留在外面 */
const BLOCK_PREFIX_RE =
  /^([ \t\u3000]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+))/;

/** 包一段纯文字：首尾空白留在标记外面 */
function wrapCore(text: string, mark: FormatMark): string {
  const leading = /^\s*/.exec(text)?.[0] ?? "";
  const rest = text.slice(leading.length);
  const trailing = /\s*$/.exec(rest)?.[0] ?? "";
  const core = rest.slice(0, rest.length - trailing.length);
  if (!core) return text;
  return leading + mark.open + core + mark.close + trailing;
}

/** 一段（不含空行的）原文包标记；里面若起了列表/标题，逐行包，别把 `- ` 圈进标记 */
function wrapPiece(piece: string, mark: FormatMark): string {
  const lines = piece.split("\n");
  if (lines.length > 1 && lines.slice(1).some((line) => BLOCK_PREFIX_RE.test(line))) {
    return lines
      .map((line) => {
        const prefix = BLOCK_PREFIX_RE.exec(line)?.[1] ?? "";
        return prefix + wrapCore(line.slice(prefix.length), mark);
      })
      .join("\n");
  }
  return wrapCore(piece, mark);
}

/**
 * 跨段选择时逐段包标记：Markdown 的强调 / 高亮不能跨空行，
 * 一条 `**甲\n\n乙**` 渲染出来只有一半生效，所以按空行切开分别加。
 */
function wrapSlice(slice: string, mark: FormatMark): string {
  const parts: string[] = [];
  let last = 0;
  const re = /\n[ \t\u3000]*\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(slice))) {
    parts.push(wrapPiece(slice.slice(last, m.index), mark));
    parts.push(m[0]);
    last = m.index + m[0].length;
  }
  parts.push(wrapPiece(slice.slice(last), mark));
  return parts.join("");
}

/** 去掉范围内同类的行内标记：选中的原文里已经有 `**甲**乙` 时，再套一层会渲染成断开的 */
function stripMarker(slice: string, mark: FormatMark): string {
  let out = slice.split(mark.open).join("");
  if (mark.close !== mark.open) out = out.split(mark.close).join("");
  return out;
}

/**
 * 找「把选区整段包住、剥掉内层标记后正好是选中文字」的最内层同类标记。
 *
 * 只看紧贴选区的标记不够：先高亮再设 `**==甲==**` 时，紧挨着「甲」两侧的是 `==`，
 * 再加粗会变成 `****==甲==****`。这类嵌套里要取消加粗，就得认出外面那对 `**`。
 */
function enclosingMark(
  raw: string,
  spans: FormatSpan[],
  kind: FormatKind,
  start: number,
  end: number,
  target: string
): FormatSpan | null {
  let best: FormatSpan | null = null;
  for (const sp of spans) {
    if (sp.kind !== kind) continue;
    if (sp.open[1] > start || sp.close[0] < end) continue;
    if (normalize(stripInlineMarks(raw.slice(sp.open[1], sp.close[0]))) !== target) continue;
    if (!best || (sp.open[1] > best.open[1] && sp.close[0] < best.close[0])) best = sp;
  }
  return best;
}

/** 标记配对表：由内向外一层层剥时按「哪一种格式」识别 */
const PAIRS: Array<{ kind: FormatKind; open: string; close: string }> = (
  Object.keys(FORMAT_MARK) as FormatKind[]
).map((kind) => ({ kind, open: FORMAT_MARK[kind].open, close: FORMAT_MARK[kind].close }));

/** 紧贴文字左侧的开标记（`**`、`~~`、`==`、`<u>`） */
function openAt(tail: string): { kind: FormatKind; len: number } | null {
  for (const p of PAIRS) if (tail.endsWith(p.open)) return { kind: p.kind, len: p.open.length };
  return null;
}

/** 紧贴文字右侧的闭标记（`**`、`~~`、`==`、`</u>`） */
function closeAt(head: string): { kind: FormatKind; len: number } | null {
  for (const p of PAIRS) if (head.startsWith(p.close)) return { kind: p.kind, len: p.close.length };
  return null;
}

export interface RemoveResult {
  /** 只删掉那一对标记后的整篇原文（里面的字、内层标记都留着） */
  text: string;
  /** 被删掉的片段位置：左开标记一处、右闭标记一处 */
  cuts: Array<{ start: number; end: number }>;
}

/**
 * 从「渲染出来的那一段文字」反查原文，去掉它外围指定类型的那一对标记。
 *
 * 与 wrapSelection 的区别：那边是按选区加 / 减，这边是「标记管理」里点名要求删掉某一层。
 * 难点是嵌套：`**==甲==**` 里要取消加粗，得先跨过高亮那一对再往外看，
 * 所以按「由内向外逐层剥」的方式走，遇到同类型的那层才动手。
 * 注意只能删标记本身：外层标记把内层整段包在里面，整段砍掉会把内层的格式一起带走。
 *
 * @param raw 文件原文
 * @param kind 要取消的格式
 * @param text 阅读视图里那一截渲染后的文字
 * @param anchorRatio 它在正文里的相对位置，同一段文字出现多次时用来挑最近的一处
 */
export function removeFormatAt(
  raw: string,
  kind: FormatKind,
  text: string,
  anchorRatio = 0
): RemoveResult | null {
  const target = normalize(text);
  if (!target) return null;

  const index = buildPlainIndex(raw);
  const positions: number[] = [];
  for (let at = index.plain.indexOf(target); at >= 0; at = index.plain.indexOf(target, at + 1)) {
    positions.push(at);
  }
  if (!positions.length) return null;

  // 同一段文字可能有好几处，只有其中一处带着这个标记：按离阅读位置由近到远逐个试
  const want = Math.min(1, Math.max(0, anchorRatio)) * index.plain.length;
  positions.sort((a, b) => Math.abs(a - want) - Math.abs(b - want));

  for (const pos of positions) {
    const start = index.map[pos];
    const end = index.map[pos + target.length - 1] + 1;
    if (start === undefined || end === undefined) continue;
    let s = start;
    let e = end;
    // 最多剥 6 层，防止病态文档把循环拖长
    for (let depth = 0; depth < 6; depth++) {
      const left = openAt(raw.slice(Math.max(0, s - 4), s));
      const right = closeAt(raw.slice(e, e + 5));
      if (!left || !right || left.kind !== right.kind) break;
      const cutL = { start: s - left.len, end: s };
      const cutR = { start: e, end: e + right.len };
      if (left.kind === kind) {
        return {
          text: raw.slice(0, cutL.start) + raw.slice(cutL.end, cutR.start) + raw.slice(cutR.end),
          cuts: [cutL, cutR],
        };
      }
      s = cutL.start;
      e = cutR.end;
    }
  }
  return null;
}

/** 侧栏「标记」页要用的一处标记：位置是精确的，删除时直接按它切 */export interface FormatSpan {
  kind: FormatKind;
  /** 标记里的可见文字（内层标记已去掉） */
  text: string;
  /** 开标记在原文里的范围 */
  open: [number, number];
  /** 闭标记在原文里的范围 */
  close: [number, number];
  /** 所在行号（0 基） */
  line: number;
}

/** 扫的时候只认这三种，顺序无所谓（各自的开标记互不为前缀）。下划线单独扫，见 scanUnderlines */
const SCAN_TOKENS: Array<{ open: string; close: string; kind: FormatKind }> = [
  { open: "==", close: "==", kind: "highlight" },
  { open: "~~", close: "~~", kind: "strike" },
  { open: "**", close: "**", kind: "bold" },
];

/** 显示用的纯文字：把内层标记一并去掉 */
function stripInlineMarks(text: string): string {
  return text
    .replace(/\*\*|~~|==|<\/?u>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 在一行（或一段内层内容）里找标记，允许嵌套：`**==甲==**` 两条都收 */
function scanRange(
  raw: string,
  from: number,
  to: number,
  line: number,
  out: FormatSpan[]
): void {
  let i = from;
  while (i < to) {
    // 行内代码里的符号是字面量，不算标记
    if (raw[i] === "`") {
      const end = raw.indexOf("`", i + 1);
      i = end < 0 || end >= to ? i + 1 : end + 1;
      continue;
    }
    let hit: (typeof SCAN_TOKENS)[number] | null = null;
    for (const t of SCAN_TOKENS) {
      if (raw.startsWith(t.open, i)) {
        hit = t;
        break;
      }
    }
    if (!hit) {
      i++;
      continue;
    }
    const closeAt = raw.indexOf(hit.close, i + hit.open.length);
    if (closeAt < 0 || closeAt + hit.close.length > to) {
      i += hit.open.length;
      continue;
    }
    const innerFrom = i + hit.open.length;
    if (!raw.slice(innerFrom, closeAt).trim()) {
      // `****` 之类空标记直接跳过，别在列表里占一行
      i = closeAt + hit.close.length;
      continue;
    }
    out.push({
      kind: hit.kind,
      text: stripInlineMarks(raw.slice(innerFrom, closeAt)),
      open: [i, innerFrom],
      close: [closeAt, closeAt + hit.close.length],
      line,
    });
    scanRange(raw, innerFrom, closeAt, line, out);
    i = closeAt + hit.close.length;
  }
}

/**
 * 下划线单独扫一遍。
 *
 * `<u>` 是 HTML 标签，优先级本来就高于 `==` / `**` 这些行内标记。原文里要是出现
 * `<u>==甲</u>`（`==` 只开了没闭）这种混排，`==` 的配对会一路跨过 `<u>` 把整段吞进高亮，
 * 剩下的 `</u>` 就再也找不到开标记——下划线整段消失，而阅读视图（按渲染后的 DOM 收）
 * 因为有 HTML 容错反而看得见，两边就对不上了。
 */
function scanUnderlines(raw: string, from: number, to: number, line: number, out: FormatSpan[]): void {
  let i = from;
  while (i < to) {
    // 行内代码里的 `<u>` 是字面量
    if (raw[i] === "`") {
      const end = raw.indexOf("`", i + 1);
      i = end < 0 || end >= to ? i + 1 : end + 1;
      continue;
    }
    if (!raw.startsWith("<u>", i)) {
      i++;
      continue;
    }
    const innerFrom = i + 3;
    const closeAt = raw.indexOf("</u>", innerFrom);
    if (closeAt < 0 || closeAt + 4 > to) {
      i = innerFrom;
      continue;
    }
    const text = stripInlineMarks(raw.slice(innerFrom, closeAt));
    if (text) {
      out.push({
        kind: "underline",
        text,
        open: [i, innerFrom],
        close: [closeAt, closeAt + 4],
        line,
      });
    }
    i = closeAt + 4;
  }
}

/**
 * 扫一篇原文里的全部标记（高亮 / 加粗 / 删除线 / 下划线）。
 * 只做行内匹配，不追求解析器完备：代码块整段跳过，行内代码也跳过。
 */
export function scanFormats(raw: string): FormatSpan[] {
  const out: FormatSpan[] = [];
  if (!raw) return out;
  // 不折 CRLF：位置要能直接拿去切原文，折过就写回不了原来的换行
  const lines = raw.split("\n");
  let off = 0;
  let fence = "";
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    const trimmed = line.trim();
    const mark = /^(```|~~~)/.exec(trimmed)?.[1] ?? "";
    if (fence) {
      // 只有同种围栏才算收尾
      if (mark === fence) fence = "";
      off += line.length + 1;
      continue;
    }
    if (mark) {
      fence = mark;
      off += line.length + 1;
      continue;
    }
    // 一行里两种扫法各自收集，再按出现位置排好——列表要按原文顺序列
    const lineOut: FormatSpan[] = [];
    scanUnderlines(raw, off, off + line.length, n, lineOut);
    scanRange(raw, off, off + line.length, n, lineOut);
    lineOut.sort((a, b) => a.open[0] - b.open[0]);
    for (const s of lineOut) out.push(s);
    off += line.length + 1;
  }
  return out;
}

/**
 * 在原文里找到选中文字，加 / 去行内标记。
 * @param raw 文件原文
 * @param selected 阅读视图里选中的文字（`selection.toString()`）
 * @param kind 要加的格式
 * @param anchor 选中位置锚点：传数字=相对高度（兼容旧调用）；传对象优先按 DOM 里第几次出现定位
 */
export function wrapSelection(
  raw: string,
  selected: string,
  kind: FormatKind,
  anchor: number | WrapAnchor = 0
): WrapResult {
  const mark = FORMAT_MARK[kind];
  const target = normalize(selected);
  if (!target) return { ok: false, reason: "没有选中文字" };

  const index = buildPlainIndex(raw);
  const positions: number[] = [];
  for (let at = index.plain.indexOf(target); at >= 0; at = index.plain.indexOf(target, at + 1)) {
    positions.push(at);
  }
  if (!positions.length) {
    return {
      ok: false,
      reason: "这段文字在原文里对不上（可能跨了格式或图片），暂时没法直接改",
    };
  }

  const a: WrapAnchor = typeof anchor === "number" ? { ratio: anchor } : anchor ?? {};
  const useOrdinal =
    typeof a.ordinal === "number" &&
    Number.isFinite(a.ordinal) &&
    a.ordinal >= 0 &&
    (typeof a.renderedMatches !== "number" || a.renderedMatches === positions.length);
  const pos = useOrdinal
    ? positions[Math.min(a.ordinal as number, positions.length - 1)]
    : pickNearest(positions, a.ratio ?? 0, index.plain.length);
  const start = index.map[pos];
  const end = index.map[pos + target.length - 1] + 1;
  const single = !/\n[ \t\u3000]*\n/.test(raw.slice(start, end));

  const spans = scanFormats(raw);

  // 已经带着同样的标记：这次当成取消（只处理单段，跨段的标记是逐段加的，不好一次拆）
  if (
    single &&
    start >= mark.open.length &&
    raw.slice(start - mark.open.length, start) === mark.open &&
    raw.slice(end, end + mark.close.length) === mark.close
  ) {
    const text =
      raw.slice(0, start - mark.open.length) + raw.slice(start, end) + raw.slice(end + mark.close.length);
    return { ok: true, text, removed: true, start, end, matches: positions.length };
  }

  // 同型标记包在外面、里面还嵌着别的格式（`**==甲==**`）：再点一次仍该取消，
  // 只拆这一对，内层格式原样留着。
  if (single) {
    const outer = enclosingMark(raw, spans, kind, start, end, target);
    if (outer) {
      const text =
        raw.slice(0, outer.open[0]) + raw.slice(outer.open[1], outer.close[0]) + raw.slice(outer.close[1]);
      return { ok: true, text, removed: true, start, end, matches: positions.length };
    }
  }

  // 按选区与已有标记的关系决定切口：
  // - 完全在标记内部：只动选中的字，外层标记留在原处（`<u>画线文字</u>` 里只加粗「画线」）；
  //   若点和这层同型的格式，说明用户想取消整对。
  // - 正好盖住整段可见文字：把整对标记一起圈进来，原有格式不丢。
  // - 只切到标记的一部分：加新标记会让两对标记交叉、正文再也选不回来，
  //   所以直接拒绝并说明原因，不写盘。
  let s = start;
  let e = end;
  let crossing: FormatKind | null = null;
  for (const sp of spans) {
    if (sp.open[0] >= end || sp.close[1] <= start) continue;
    const io = sp.open[1];
    const ic = sp.close[0];
    if (start >= io && end <= ic) {
      if (sp.kind === kind && (start > io || end < ic)) {
        // 只圈到同型标记的一部分：整对取消，正文一字不动
        const text =
          raw.slice(0, sp.open[0]) + stripMarker(raw.slice(io, ic), mark) + raw.slice(sp.close[1]);
        return {
          ok: true,
          text,
          removed: true,
          start: sp.open[0],
          end: sp.close[1],
          matches: positions.length,
        };
      }
      continue;
    }
    if (start <= io && end >= ic) {
      s = Math.min(s, sp.open[0]);
      e = Math.max(e, sp.close[1]);
      continue;
    }
    crossing = sp.kind;
  }
  if (crossing) {
    const oldLabel = FORMAT_LABEL[crossing];
    const newLabel = FORMAT_LABEL[kind];
    return {
      ok: false,
      reason: `选区跨过了已有的「${oldLabel}」标记，添加「${newLabel}」会让两对标记交叉；请先取消「${oldLabel}」或重新选择文字`,
    };
  }

  // 同类标记先清掉再加（`**甲**乙**` 这种嵌套本来就没意义）
  return {
    ok: true,
    text: raw.slice(0, s) + wrapSlice(stripMarker(raw.slice(s, e), mark), mark) + raw.slice(e),
    start: s,
    end: e,
    matches: positions.length,
  };
}

/**
 * 「跳到某一处标记」的目标，要在视图 state 里传，所以压成一个字符串。
 * nth 是同一种格式、同一段文字在这篇里第几次出现（0 基）：
 * 同一句出现多次时，光靠文字会跳到第一处。
 */
export interface MarkTarget {
  kind: FormatKind;
  text: string;
  nth?: number;
}

/** state 里用不可见字符分隔，正文里不会出现，不会被误拆 */
const MARK_SEP = "\u0001";

export function encodeMarkTarget(target: MarkTarget): string {
  return [target.kind, target.text, String(target.nth ?? 0)].join(MARK_SEP);
}

export function decodeMarkTarget(raw: string): MarkTarget | null {
  if (!raw) return null;
  const [kind, text, nth] = raw.split(MARK_SEP);
  if (!kind || !text || !(kind in FORMAT_MARK)) return null;
  return { kind: kind as FormatKind, text, nth: Number(nth) || 0 };
}
