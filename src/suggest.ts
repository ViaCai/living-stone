import { naturalCompare } from "./library";
import { setPluginIcon } from "./icons";

export interface DirItem {
  path: string;
  count: number;
}

/**
 * 从库里的文件列表汇总出目录清单（含每个目录下的篇数）。
 * mdOnly 时只数 Markdown —— 书库只认 md，给「添加书库」补全时用这个口径，
 * 数字才对得上侧栏里的「3298 篇」。
 */
export function foldersFromFiles(
  files: { path: string; extension?: string }[],
  mdOnly = false
): DirItem[] {
  const map = new Map<string, number>();
  for (const f of files) {
    if (!f || typeof f.path !== "string") continue;
    if (mdOnly && f.extension !== "md") continue;
    const parts = f.path.split("/");
    parts.pop();
    let cur = "";
    for (const seg of parts) {
      cur = cur ? cur + "/" + seg : seg;
      map.set(cur, (map.get(cur) ?? 0) + 1);
    }
  }
  return Array.from(map.entries())
    .map(([path, count]) => ({ path, count }))
    .sort((a, b) => naturalCompare(a.path, b.path));
}

export interface PathSuggestOptions {
  /** 选中后回调。不传就派发一次 change，交给输入框原有的提交逻辑 */
  onPick?: (path: string) => void;
  /** 一个屏幕里最多列几条，默认 40 */
  max?: number;
  /**
   * 列表挂到 body 上、按输入框位置 fixed 定位。
   * 输入框所在容器有 max-height + overflow 时（侧栏的书库面板）必须开，
   * 否则列表会被裁掉；设置页那种能自然撑高的用默认就地定位就行。
   */
  floating?: boolean;
}

/**
 * 给路径输入框挂一份就地补全：聚焦即列出目录，输入即过滤；
 * ↑↓ 选中、Enter / Tab 或点条目填入。
 */
export interface PathSuggestHandle {
  hide: () => void;
  /** 输入框所在面板关闭/重绘时调用，把浮层与全局监听一起撤掉 */
  destroy: () => void;
}

export function attachPathSuggest(
  input: HTMLInputElement,
  host: HTMLElement,
  dirs: DirItem[],
  configured: string[] = [],
  opts: PathSuggestOptions = {}
): PathSuggestHandle {
  const max = opts.max ?? 40;
  const floating = opts.floating === true;
  const box = (floating ? activeDocument.body : host).createDiv({
    cls: "ls-path-ac lsr-hidden" + (floating ? " is-floating" : ""),
    attr: { role: "listbox" },
  });
  let items: DirItem[] = [];
  let active = -1;
  let guarded = false;

  const onScrollAway = (ev: Event) => {
    // scroll 事件在部分环境（含 jsdom）里的 target 是 window，不是 Node；
    // 直接给 contains 会抛 TypeError，先按 nodeType 确认是节点再判断
    const target = ev.target as Node | null;
    if (target && typeof target.nodeType === "number" && box.contains(target)) return;
    hide();
  };

  const dropGuards = () => {
    if (!guarded) return;
    guarded = false;
    window.removeEventListener("scroll", onScrollAway, true);
    window.removeEventListener("resize", onScrollAway);
  };

  const hide = () => {
    box.addClass("lsr-hidden");
    active = -1;
    dropGuards();
  };

  const pick = (path: string) => {
    input.value = path;
    hide();
    if (opts.onPick) opts.onPick(path);
    else input.dispatchEvent(new window.Event("change", { bubbles: true }));
  };

  /** 命中越靠前越优先：目录名开头 > 目录名包含 > 整条路径包含；已添加的书库排到最后 */
  const filter = (): DirItem[] => {
    const added = (d: DirItem) => (configured.includes(d.path) ? 1 : 0);
    const q = input.value.trim().toLowerCase();
    if (!q) {
      return dirs
        .slice()
        .sort((a, b) => added(a) - added(b) || naturalCompare(a.path, b.path))
        .slice(0, max);
    }
    const hit: { item: DirItem; rank: number }[] = [];
    for (const d of dirs) {
      const p = d.path.toLowerCase();
      const seg = p.slice(p.lastIndexOf("/") + 1);
      const rank = seg.startsWith(q) ? 0 : seg.includes(q) ? 1 : p.includes(q) ? 2 : -1;
      if (rank >= 0) hit.push({ item: d, rank });
    }
    hit.sort(
      (a, b) =>
        a.rank - b.rank ||
        added(a.item) - added(b.item) ||
        naturalCompare(a.item.path, b.item.path)
    );
    return hit.slice(0, max).map((x) => x.item);
  };

  const markActive = () => {
    Array.from(box.children).forEach((el, i) => {
      const on = i === active;
      el.toggleClass("is-active", on);
      el.setAttr("aria-selected", on ? "true" : "false");
    });
    const cur = box.children[active] as HTMLElement | undefined;
    if (cur && typeof cur.scrollIntoView === "function") cur.scrollIntoView({ block: "nearest" });
  };

  /** floating 模式：贴着输入框上沿弹出，上面放不下就翻到下面，左右夹回视口 */
  const place = () => {
    if (!floating) return;
    const r = input.getBoundingClientRect();
    const h = box.getBoundingClientRect().height;
    const vw = activeDocument.documentElement.clientWidth || window.innerWidth;
    const vh = activeDocument.documentElement.clientHeight || window.innerHeight;
    const w = Math.max(180, Math.min(r.width, vw - 16));
    let top = r.top - h - 6;
    if (top < 6) top = Math.min(r.bottom + 4, vh - h - 6);
    box.style.width = `${Math.round(w)}px`;
    box.style.left = `${Math.round(Math.max(6, Math.min(r.left, vw - w - 6)))}px`;
    box.style.top = `${Math.round(Math.max(6, top))}px`;
  };

  const render = () => {
    items = filter();
    box.empty();
    if (!items.length) {
      hide();
      return;
    }
    if (active >= items.length) active = items.length - 1;
    items.forEach((d, i) => {
      const done = configured.includes(d.path);
      const row = box.createDiv({
        cls: "ls-path-ac-item" + (i === active ? " is-active" : "") + (done ? " is-configured" : ""),
        attr: {
          role: "option",
          "aria-selected": i === active ? "true" : "false",
          title: d.path,
        },
      });
      setPluginIcon(row.createSpan({ cls: "ls-path-ac-ic" }), "folder", "▸");
      row.createSpan({ cls: "ls-path-ac-path", text: d.path });
      row.createSpan({ cls: "ls-path-ac-count", text: done ? "已添加" : `${d.count} 篇` });
      const take = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        // 触屏上 mousedown 之后还会补一次 click：选中即收起，收起后就别再选一遍
        if (box.classList.contains("lsr-hidden")) return;
        pick(d.path);
      };
      row.addEventListener("mousedown", take);
      row.addEventListener("click", take);
    });
    box.removeClass("lsr-hidden");
    place();
    if (floating && !guarded) {
      guarded = true;
      window.addEventListener("scroll", onScrollAway, true);
      window.addEventListener("resize", onScrollAway);
    }
  };

  input.addEventListener("focus", render);
  input.addEventListener("input", () => {
    active = -1;
    render();
  });
  input.addEventListener("blur", () => window.setTimeout(hide, 140));
  input.addEventListener("keydown", (e: KeyboardEvent) => {
    const open = !box.classList.contains("lsr-hidden");
    if (!open) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        render();
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopImmediatePropagation();
      const step = e.key === "ArrowDown" ? 1 : -1;
      active = (active + step + items.length) % items.length;
      markActive();
    } else if (e.key === "Enter" || e.key === "Tab") {
      if (active < 0) {
        // 没选中的条目就让输入框自己的 Enter「添加」继续走
        hide();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      pick(items[active].path);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      hide();
    }
  });

  return {
    hide,
    /** 输入框所在的面板被关掉/重绘时调用：把浮层和监听一起撤掉，别留在 body 上 */
    destroy: () => {
      hide();
      box.remove();
    },
  };
}
