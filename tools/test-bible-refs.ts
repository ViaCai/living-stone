/** 经文引用"只看哪里标哪里"的衔接测试（纯 jsdom） */
import { applyBibleRefs, cacheableHtml, focusBibleRefs } from "../src/bible-refs";

let fails = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log(`PASS  ${name}${detail ? "  " + detail : ""}`);
  else {
    fails++;
    console.log(`FAIL  ${name}${detail ? "  " + detail : ""}`);
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function bodyWithRef() {
  const root = document.createElement("div");
  root.innerHTML = '<p>见<span class="bible-inline-ref" data-book-id="罗">罗三24</span>与下文。</p>';
  return root;
}

function mkRoot(paragraphs = 1) {
  const root = document.createElement("div");
  for (let i = 0; i < paragraphs; i++) {
    const p = document.createElement("p");
    p.textContent = `正文${i}`;
    p.dataset.lsrLine = String(i);
    root.appendChild(p);
  }
  document.body.appendChild(root); // 真实场景里正文一定挂在文档上
  return root;
}

function fakeApp(overrides: Record<string, unknown> = {}) {
  const p: any = {
    allItems: [{}],
    allBookNames: ["罗马书"],
    refCtxReset: () => {},
    buildVerseIndex: () => {},
    highlightBibleReferences: (block: HTMLElement) => {
      const span = block.ownerDocument.createElement("span");
      span.className = "bible-inline-ref";
      span.textContent = "罗三24";
      span.addEventListener("click", () => {
        span.dataset.clicked = "1";
      });
      block.appendChild(span);
    },
    ...overrides,
  };
  return { app: { plugins: { plugins: { "bible-search-reader": p } } } as any, plugin: p };
}

async function main() {
  // ① 缓存副本不能把没有回调的 span 存进去，但屏幕上的正文要保持原样
  const live = bodyWithRef();
  const cached = cacheableHtml(live);
  check("缓存副本剥掉引用 span", !cached.includes("bible-inline-ref") && cached.includes("罗三24"), cached);
  check("屏幕正文不受影响", !!live.querySelector(".bible-inline-ref"));

  // ② 数据已加载：第一屏立即可点
  {
    const { app, plugin } = fakeApp();
    let resetArgs = "";
    plugin.refCtxReset = (path: string, line: number) => { resetArgs = `${path}:${line}`; };
    const root = mkRoot();
    applyBibleRefs(app, root, "书.md");
    const span = root.querySelector<HTMLElement>(".bible-inline-ref");
    span?.click();
    check("补挂引用 span 且点击有回调", span?.dataset.clicked === "1");
    check("每次聚焦重置引用上下文", resetArgs === "书.md:-1", resetArgs);
    root.remove();
  }

  // ③ 首次加载：等圣经插件把数据读完后才补标记
  {
    let loaded = false;
    const { app } = fakeApp({
      allItems: [],
      loadBibleData: async () => { await tick(); loaded = true; },
    });
    const root = mkRoot();
    applyBibleRefs(app, root, "书.md");
    check("数据未加载时不提前标记", !root.querySelector(".bible-inline-ref"));
    await tick();
    await tick();
    check("数据加载完成后补上标记", loaded && !!root.querySelector(".bible-inline-ref"));
    root.remove();
  }

  // ④ 长书只标当前视野，不把全书都标上
  {
    const { app } = fakeApp();
    const root = mkRoot(25);
    applyBibleRefs(app, root, "书.md");
    const spans = root.querySelectorAll(".bible-inline-ref").length;
    check("只标开头一屏", spans > 0 && spans < 25, `spans=${spans}`);
    check("后面的块仍是纯文本", !root.querySelectorAll("p")[24].querySelector(".bible-inline-ref"));
    root.remove();
  }

  // ⑤ 跳到后面的块：目标立即标记，离开视野的旧标记被撤掉
  {
    const { app } = fakeApp();
    const root = mkRoot(25);
    applyBibleRefs(app, root, "书.md");
    const paras = root.querySelectorAll("p");
    const target = paras[20];
    focusBibleRefs(root, target);
    check("跳转目标立即被标记", !!target.querySelector(".bible-inline-ref"));
    check("离开视野的标记已清理", !paras[0].querySelector(".bible-inline-ref"));
    const spans = root.querySelectorAll(".bible-inline-ref").length;
    check("标记总数始终只有一屏", spans <= 13, `spans=${spans}`);
    root.remove();
  }

  // ⑥ 没装圣经插件时静默跳过
  {
    const root = mkRoot();
    applyBibleRefs({ plugins: { plugins: {} } } as any, root, "书.md");
    check("插件缺席不报错", !root.querySelector(".bible-inline-ref"));
    root.remove();
  }

  console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`);
  process.exit(fails === 0 ? 0 : 1);
}

void main();
