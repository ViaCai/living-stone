/**
 * 「正在阅读」书架的封面：
 * 书里带图就用图，没有图就拿正文开头几行当封面预览（像一本摊开的书）。
 */

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i;

/** 从 md 原文里找封面图：优先 frontmatter 的 cover / 封面，其次正文第一张图 */
export function coverLink(raw: string): string | null {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (fm) {
    const hit = /^\s*(?:cover|封面)\s*:\s*(.+)$/im.exec(fm[1]);
    if (hit) {
      const value = hit[1].trim().replace(/^["']|["']$/g, "").trim();
      const wiki = /^\[\[(.+?)\]\]$/.exec(value);
      const link = (wiki ? wiki[1] : value).split("|")[0].trim();
      if (link) return link;
    }
  }
  const md = /!\[[^\]]*\]\(\s*<?([^)>"\s]+)>?[^)]*\)/.exec(raw);
  if (md && IMAGE_EXT.test(md[1])) return md[1];
  const wiki = /!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/.exec(raw);
  if (wiki && IMAGE_EXT.test(wiki[1].trim())) return wiki[1].trim();
  return null;
}

/** 正文开头几行去掉 markdown 记号，当封面上的小字 */
export function plainPreview(raw: string, max = 140): string {
  const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  const out: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    const text = line
      .replace(/^#{1,6}\s+/, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/!\[\[[^\]]*\]\]/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, "$2")
      .replace(/[*_`~>]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    // 全横线、分隔线、纯数字页码这类行对预览没意义
    if (!text || /^[-=—–·\s]+$/.test(text)) continue;
    out.push(text);
    if (out.join(" ").length >= max) break;
  }
  return out.join(" ").slice(0, max).trim();
}
