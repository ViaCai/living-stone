/**
 * 划词加格式：把阅读视图里选中的文字对回 Markdown 原文，在原文上插入 / 移除行内标记。
 *
 * 阅读区是 MarkdownRenderer 渲染出来的只读 DOM，选中的是「渲染后的文字」，
 * 而 `**`、`[]()` 这些标记在 DOM 里根本不存在。所以这里做一张
 * 「纯文本 → 原文下标」的对照表：把原文里的行内标记与行首块标记跳过，
 * 其余字符按顺序收进 plain，同时记住每个字符来自原文的哪个下标。
 * 选中文字在 plain 里找到之后，就能拿到原文里的起止位置。
 */

export type FormatKind = "bold" | "strike" | "highlight";

export const FORMAT_MARKER: Record<FormatKind, string> = {
  bold: "**",
  strike: "~~",
  highlight: "==",
};

export const FORMAT_LABEL: Record<FormatKind, string> = {
  bold: "加粗",
  strike: "删除线",
  highlight: "高亮",
};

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
function wrapCore(text: string, marker: string): string {
  const leading = /^\s*/.exec(text)?.[0] ?? "";
  const rest = text.slice(leading.length);
  const trailing = /\s*$/.exec(rest)?.[0] ?? "";
  const core = rest.slice(0, rest.length - trailing.length);
  if (!core) return text;
  return leading + marker + core + marker + trailing;
}

/** 一段（不含空行的）原文包标记；里面若起了列表/标题，逐行包，别把 `- ` 圈进标记 */
function wrapPiece(piece: string, marker: string): string {
  const lines = piece.split("\n");
  if (lines.length > 1 && lines.slice(1).some((line) => BLOCK_PREFIX_RE.test(line))) {
    return lines
      .map((line) => {
        const prefix = BLOCK_PREFIX_RE.exec(line)?.[1] ?? "";
        return prefix + wrapCore(line.slice(prefix.length), marker);
      })
      .join("\n");
  }
  return wrapCore(piece, marker);
}

/**
 * 跨段选择时逐段包标记：Markdown 的强调 / 高亮不能跨空行，
 * 一条 `**甲\n\n乙**` 渲染出来只有一半生效，所以按空行切开分别加。
 */
function wrapSlice(slice: string, marker: string): string {
  const parts: string[] = [];
  let last = 0;
  const re = /\n[ \t\u3000]*\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(slice))) {
    parts.push(wrapPiece(slice.slice(last, m.index), marker));
    parts.push(m[0]);
    last = m.index + m[0].length;
  }
  parts.push(wrapPiece(slice.slice(last), marker));
  return parts.join("");
}

/** 选区紧邻的成对标记（`**`、`~~`、`==`、`__`）*/
const MARK_RUN_TAIL_RE = /(\*{2,}|~{2,}|={2,}|_{2,})$/;
const MARK_RUN_HEAD_RE = /^(\*{2,}|~{2,}|={2,}|_{2,})/;

/**
 * 把范围向外扩到「标记完整」的位置。
 * 选中的文字若正好横跨半截 `**爱**`，直接包标记会得到 `**神就是**爱**` 这种断开的结果；
 * 把首尾紧邻的标记一起圈进来（`**神就是**爱**`）才是成对的。
 */
function balanceRange(raw: string, start: number, end: number): { start: number; end: number } {
  let s = start;
  let e = end;
  const before = MARK_RUN_TAIL_RE.exec(raw.slice(0, s));
  if (before) s -= before[1].length;
  const after = MARK_RUN_HEAD_RE.exec(raw.slice(e));
  if (after) e += after[1].length;
  return { start: s, end: e };
}

/** 去掉范围内同类的行内标记：选中的原文里已经有 `**甲**乙` 时，再套一层会渲染成断开的 */
function stripMarker(slice: string, marker: string): string {
  return slice.split(marker).join("");
}

/**
 * 在原文里找到选中文字，加 / 去行内标记。
 *
 * @param raw 文件原文
 * @param selected 阅读视图里选中的文字（`selection.toString()`）
 * @param kind 要加的格式
 * @param anchorRatio 选中位置在正文里的相对位置（0~1），同一段文字出现多次时用来取最近的一处
 */
export function wrapSelection(
  raw: string,
  selected: string,
  kind: FormatKind,
  anchorRatio = 0
): WrapResult {
  const marker = FORMAT_MARKER[kind];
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

  const pos = pickNearest(positions, anchorRatio, index.plain.length);
  const start = index.map[pos];
  const end = index.map[pos + target.length - 1] + 1;
  const single = !/\n[ \t\u3000]*\n/.test(raw.slice(start, end));

  // 已经带着同样的标记：这次当成取消（只处理单段，跨段的标记是逐段加的，不好一次拆）
  if (
    single &&
    start >= marker.length &&
    raw.slice(start - marker.length, start) === marker &&
    raw.slice(end, end + marker.length) === marker
  ) {
    const text = raw.slice(0, start - marker.length) + raw.slice(start, end) + raw.slice(end + marker.length);
    return { ok: true, text, removed: true, start, end, matches: positions.length };
  }

  // 把首尾紧邻的标记圈进来，再清掉同类内层标记（`**甲**乙**` 这种嵌套本来就没意义）
  const balanced = balanceRange(raw, start, end);
  return {
    ok: true,
    text:
      raw.slice(0, balanced.start) +
      wrapSlice(stripMarker(raw.slice(balanced.start, balanced.end), marker), marker) +
      raw.slice(balanced.end),
    start: balanced.start,
    end: balanced.end,
    matches: positions.length,
  };
}
