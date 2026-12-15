/** 标题栏同文件夹上一本 / 下一本的切换顺序测试（纯 jsdom） */
import { ReaderView } from "../src/views/reader";
import type { BookMeta } from "../src/types";

let fails = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log(`PASS  ${name}${detail ? "  " + detail : ""}`);
  else {
    fails++;
    console.log(`FAIL  ${name}${detail ? "  " + detail : ""}`);
  }
}

function book(path: string): BookMeta {
  return {
    path,
    rel: path.replace(/^书库\//, ""),
    cat: "书库",
    group: "",
    title: path.split("/").pop()?.replace(/\.md$/i, "") ?? "",
    size: 0,
    mtime: 0,
  };
}

function viewAt(current: string, paths: string[]) {
  const plugin = {
    library: { books: paths.map(book) },
    activateReader: (b: BookMeta) => { plugin.activated = b.path; },
    activated: "",
  };
  const view: any = new ReaderView({ app: {} } as any, plugin as any);
  view.currentBook = book(current);
  return { view, plugin };
}

function main() {
  const dir = "书库/生命读经";
  const paths = [
    `${dir}/第1045天-2026年12月14日.md`,
    `${dir}/第1046天-2026年12月15日.md`,
    `${dir}/第1047天-2026年12月16日.md`,
    `${dir}/第9天-2026年1月1日.md`,
    "书库/别的目录/第1046天-别处.md",
  ];

  // 按书名自然序：9 < 1045 < 1046 < 1047，不会把 1045 排到 9 前面
  {
    const { view } = viewAt(`${dir}/第1046天-2026年12月15日.md`, paths);
    const list = view.siblingBooks().map((b: BookMeta) => b.title);
    check("同文件夹筛选 + 自然序", list.join("|") ===
      "第9天-2026年1月1日|第1045天-2026年12月14日|第1046天-2026年12月15日|第1047天-2026年12月16日",
      list.join("|"));
    check("左按钮取上一本 1045", view.siblingBook(-1)?.title.startsWith("第1045天"));
    check("右按钮取下一本 1047", view.siblingBook(1)?.title.startsWith("第1047天"));
  }

  // 点击真的调用切书入口，而不是只改标题
  {
    const { view, plugin } = viewAt(`${dir}/第1046天-2026年12月15日.md`, paths);
    view.goSiblingBook(-1);
    check("左按钮切换书籍", plugin.activated.startsWith(`${dir}/第1045天`), plugin.activated);
    view.goSiblingBook(1);
    check("右按钮切换书籍", plugin.activated.startsWith(`${dir}/第1047天`), plugin.activated);
  }

  // 同目录只有一本时两边都没有目标
  {
    const { view } = viewAt(`${dir}/第1046天-2026年12月15日.md`, [
      `${dir}/第1046天-2026年12月15日.md`,
    ]);
    check("只有一本时左右都为空", view.siblingBook(-1) === null && view.siblingBook(1) === null);
  }

  console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`);
  process.exit(fails === 0 ? 0 : 1);
}

main();
