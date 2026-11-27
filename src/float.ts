/** 浮层与视口边缘的最小距离 */
const EDGE = 8;
/** 浮层与按钮之间的间隔 */
const GAP = 4;

export interface FloatOptions {
  /** 贴着哪个元素弹出（通常是打开它的那个按钮） */
  anchor: HTMLElement;
  /** 浮层主体的 class，会自动追加 `ls-float` */
  cls: string;
  /** 无障碍名称 */
  label?: string;
  /** 期望宽度，窄视口会自动收紧 */
  width?: number;
  /** 贴着按钮时的最高高度 */
  maxHeight?: number;
  /** 上下可用高度都低于它时，改成撑满窗口的形态 */
  minHeight?: number;
  /** 这些节点也算「浮层内部」（例如挂到 body 上的补全列表，点它不该关面板） */
  inside?: () => (Element | null | undefined)[];
  onClose?: () => void;
}

export interface FloatPanel {
  el: HTMLElement;
  /** 内容填好后调一次：按真实内容再贴一次位置 */
  reposition: () => void;
  close: () => void;
}

/**
 * 挂到 body 上的浮层：侧栏再矮再窄也挤不掉它，也不会被侧栏的 overflow 裁掉。
 * 定位三档：按钮下方够高就贴下面 → 不够就翻到上面 → 上下都不够就撑满窗口。
 * 高度严格不超过视口，内容区自己滚，页脚永远在框内。
 */
export function openFloat(opts: FloatOptions): FloatPanel {
  const doc = activeDocument;
  const el = doc.body.createDiv({ cls: `ls-float ${opts.cls}` });
  if (opts.label) {
    el.setAttr("role", "dialog");
    el.setAttr("aria-label", opts.label);
  }
  let closed = false;
  let guards: {
    out: (ev: Event) => void;
    key: (ev: KeyboardEvent) => void;
    move: () => void;
  } | null = null;

  const position = () => {
    const anchor = opts.anchor;
    if (closed || !anchor.isConnected) return;
    const vw = doc.documentElement.clientWidth || window.innerWidth;
    const vh = doc.documentElement.clientHeight || window.innerHeight;
    const r = anchor.getBoundingClientRect();
    const maxHeight = opts.maxHeight ?? 520;
    const min = opts.minHeight ?? 200;
    // 侧栏很窄时也别贴着边：宽度按视口收
    const width = Math.min(opts.width ?? 316, Math.max(200, vw - 16));
    // 真正可用的高度（已扣掉贴边与间隔），不设「至少多少」的下限
    const below = vh - r.bottom - GAP - EDGE;
    const above = r.top - GAP - EDGE;
    const sheet = below < min && above < min;
    const openUp = !sheet && below < min && above > below;

    const left = Math.max(EDGE, Math.min(r.right - width, vw - width - EDGE));
    const room = Math.max(0, vh - EDGE * 2);

    let height: number;
    let top = "";
    let bottom = "";
    if (sheet) {
      // 上下都放不下：撑满窗口，头脚固定、内容自己滚，物理上不可能越出屏幕
      height = room;
      top = `${EDGE}px`;
    } else if (openUp) {
      height = Math.min(above, maxHeight);
      bottom = `${Math.round(Math.max(EDGE, vh - r.top + GAP))}px`;
    } else {
      height = Math.min(below, maxHeight);
      top = `${Math.round(Math.max(EDGE, r.bottom + GAP))}px`;
    }
    // 直接写 style：setCssProps 只保证自定义属性（--xx），camelCase 会被丢掉
    el.style.width = `${Math.round(width)}px`;
    el.style.left = `${Math.round(left)}px`;
    el.style.maxHeight = `${Math.round(Math.max(0, height))}px`;
    el.style.top = top;
    el.style.bottom = bottom;
    el.toggleClass("is-sheet", sheet);

    // 兜底：主题字号/行高会把真实高度算歪，量到越界就按实际溢出的量再削一次
    const box = el.getBoundingClientRect();
    if (box.height <= 0) return;
    const over = box.bottom - (vh - GAP);
    if (over > 1) {
      el.style.maxHeight = `${Math.round(Math.max(0, box.height - over))}px`;
    } else if (box.top < GAP) {
      el.style.top = `${GAP}px`;
      el.style.maxHeight = `${Math.round(Math.max(0, vh - GAP * 2))}px`;
    }
  };

  const isInside = (node: Node | null) => {
    if (!node) return false;
    if (el.contains(node)) return true;
    // 按钮自己负责开关，别在它身上先关一次再开一次
    if (opts.anchor.contains(node)) return true;
    for (const extra of opts.inside?.() ?? []) {
      if (extra && extra.contains(node)) return true;
    }
    return false;
  };

  const out = (ev: Event) => {
    if (isInside(ev.target as Node | null)) return;
    close();
  };
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    ev.stopPropagation();
    close();
  };
  const move = () => {
    const anchor = opts.anchor;
    const r = anchor.isConnected ? anchor.getBoundingClientRect() : null;
    const vw = doc.documentElement.clientWidth || window.innerWidth;
    const vh = doc.documentElement.clientHeight || window.innerHeight;
    // 按钮滚出视口（或被重绘掉）就收起，别留个悬空的框
    if (!r || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) {
      close();
      return;
    }
    position();
  };

  function close() {
    if (closed) return;
    closed = true;
    if (guards) {
      doc.removeEventListener("pointerdown", guards.out, true);
      doc.removeEventListener("keydown", guards.key, true);
      window.removeEventListener("resize", guards.move);
      window.removeEventListener("scroll", guards.move, true);
      guards = null;
    }
    el.remove();
    opts.onClose?.();
  }

  position();
  // 打开它的这次点击还在路上：等这一拍过去再挂「点外面关闭」
  window.setTimeout(() => {
    if (closed) return;
    guards = { out, key, move };
    doc.addEventListener("pointerdown", out, true);
    doc.addEventListener("keydown", key, true);
    window.addEventListener("resize", move);
    window.addEventListener("scroll", move, true);
  }, 0);

  return { el, reposition: position, close };
}
