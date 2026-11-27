import { Notice, Platform } from "obsidian";
import { zipStore } from "./zip";

/** 要分享出去的一个文件：md 用文本，打包后的 zip 用字节 */
export interface ShareFile {
  name: string;
  data: string | Uint8Array;
  mime: string;
}

export type ShareResult =
  | "shared"
  | "clipboard-file"
  | "clipboard-path"
  | "clipboard-text"
  | "saved-to-vault"
  | "failed";

/**
 * 移动端的兜底：Obsidian 的 WebView 里基本拿不到 navigator.share（Android WebView 不支持
 * Web Share API，iOS 的 WKWebView 也不保证有），打包出来的 zip 没法直接交给系统。
 * 这时把文件写进库里，让用户去系统的「文件」里分享。
 * 返回库内路径，写不进去就返回 null。
 */
export interface ShareHooks {
  saveToVault?: (file: ShareFile) => Promise<string | null>;
}

/** 文件名清洗：去掉各平台不认的字符（含控制字符），太长也截断 */
export function safeName(name: string, fallback = "未命名"): string {
  const cleaned = (name || "")
    .split("")
    .filter((ch) => {
      if (ch.charCodeAt(0) < 32) return false;
      return !'\\/:*?"<>|'.includes(ch);
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, 80) || fallback;
}

export function textBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** 打包：包内保留各自的文件名；只有一份时就不用打 zip 了 */
export function packZip(files: ShareFile[], name: string): ShareFile {
  const entries = files.map((f) => ({
    name: f.name,
    data: typeof f.data === "string" ? textBytes(f.data) : f.data,
  }));
  return { name, data: zipStore(entries), mime: "application/zip" };
}

interface NodeFs {
  writeFileSync?: (path: string, data: Uint8Array) => void;
  mkdirSync?: (path: string, opts: { recursive: boolean }) => void;
}
interface NodeOs {
  tmpdir?: () => string;
}
interface ElectronApi {
  clipboard?: { writeBuffer?: (format: string, buffer: Uint8Array) => void };
  shell?: { showItemInFolder?: (path: string) => void };
}

/** 桌面版能拿到 Node/Electron，移动端拿不到：拿不到就返回 null，交给上层兜底 */
function nodeModule<T>(name: string): T | null {
  const w = window as unknown as { require?: (mod: string) => unknown };
  if (typeof w.require !== "function") return null;
  try {
    return (w.require(name) as T) ?? null;
  } catch {
    return null;
  }
}

/** UTF-16LE + 结尾双零字节：Windows 剪贴板的 FileNameW 要的正是这个形状 */
function utf16z(text: string): Uint8Array {
  const out = new Uint8Array((text.length + 1) * 2);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[i * 2] = code & 0xff;
    out[i * 2 + 1] = code >> 8;
  }
  return out;
}

function winPath(path: string): string {
  return /^[A-Za-z]:/.test(path) ? path.replace(/\//g, "\\") : path;
}

/** File/Blob 只认 ArrayBuffer：Uint8Array 先复制一份干净的 ArrayBuffer 再交给它 */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.length);
  new Uint8Array(out).set(bytes);
  return out;
}

/** 移动端：走系统分享面板（微信、文件、隔空投送都在里面） */
async function shareNative(files: ShareFile[], title: string): Promise<boolean> {
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (typeof nav.share !== "function") return false;
  let payload: File[];
  try {
    payload = files.map((f) => {
      const part: BlobPart = typeof f.data === "string" ? f.data : toArrayBuffer(f.data);
      return new File([part], f.name, { type: f.mime });
    });
  } catch {
    return false;
  }
  const data: ShareData = { title, files: payload };
  if (typeof nav.canShare === "function" && !nav.canShare(data)) return false;
  try {
    await nav.share(data);
    return true;
  } catch (e) {
    // 用户自己取消不算失败，别再弹「已复制」打扰他
    return e instanceof Error && e.name === "AbortError";
  }
}

/** 桌面版：先落到系统临时目录，再把文件塞进剪贴板（Windows 可直接粘到微信/资源管理器） */
function shareDesktop(files: ShareFile[]): ShareResult | null {
  const fs = nodeModule<NodeFs>("fs");
  const os = nodeModule<NodeOs>("os");
  if (!fs?.writeFileSync || !os?.tmpdir) return null;

  const base = os.tmpdir().replace(/[\\/]+$/, "");
  const dir = `${base}/living-stone-share`;
  try {
    fs.mkdirSync?.(dir, { recursive: true });
  } catch {
    /* 目录已存在 */
  }
  const wrote: string[] = [];
  for (const f of files) {
    const path = `${dir}/${f.name}`;
    try {
      fs.writeFileSync(path, typeof f.data === "string" ? textBytes(f.data) : f.data);
      wrote.push(path);
    } catch {
      /* 单个写不了就跳过 */
    }
  }
  if (!wrote.length) return null;

  const electron = nodeModule<ElectronApi>("electron");
  if (Platform.isWin && electron?.clipboard?.writeBuffer) {
    try {
      electron.clipboard.writeBuffer("FileNameW", utf16z(winPath(wrote[0])));
      new Notice(`已复制「${files[0].name}」，可直接粘贴到微信或文件夹。`);
      return "clipboard-file";
    } catch {
      /* 落到「复制路径」 */
    }
  }
  electron?.shell?.showItemInFolder?.(wrote[0]);
  void copyText(wrote[0], `文件已放到 ${dir}，路径已复制，可粘贴到微信或文件夹。`);
  return "clipboard-path";
}

async function copyText(text: string, tip: string, failTip = "复制失败，请手动选中复制。"): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    new Notice(tip);
    return true;
  } catch {
    new Notice(failTip);
    return false;
  }
}

/**
 * 把文件交给系统：
 * 移动端 → 系统分享面板；没有分享面板时单本复制正文、整包落进库里；
 * 桌面端 → 复制文件本身；都不行时退回复制正文。
 */
export async function deliverFiles(
  files: ShareFile[],
  title: string,
  hooks: ShareHooks = {}
): Promise<ShareResult> {
  if (!files.length) return "failed";

  const first = files[0];

  if (Platform.isMobile) {
    if (await shareNative(files, title)) return "shared";
    // 单本 md 复制正文最省事，直接粘到微信/备忘录
    if (typeof first.data === "string") {
      const ok = await copyText(
        first.data,
        `已复制「${first.name}」的正文，可粘贴到任何地方。`
      );
      return ok ? "clipboard-text" : "failed";
    }
    // 打包的 zip 没法塞剪贴板：写进库里，用户能在系统「文件」里找到再分享
    if (hooks.saveToVault) {
      const path = await hooks.saveToVault(first);
      if (path) {
        new Notice(`已保存到库内「${path}」，可在系统「文件」里找到并分享。`, 8000);
        return "saved-to-vault";
      }
    }
    new Notice("当前设备无法直接分享文件：请在电脑上分享，或在手机「文件」里操作。");
    return "failed";
  }

  const desktop = shareDesktop(files);
  if (desktop) return desktop;

  if (typeof first.data !== "string") {
    new Notice("分享失败：当前环境不支持发送文件，可在桌面版或手机上重试。");
    return "failed";
  }
  const ok = await copyText(first.data, `已复制「${first.name}」的正文，可粘贴到任何地方。`);
  return ok ? "clipboard-text" : "failed";
}
