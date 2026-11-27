/**
 * 极简 zip 打包（store，不压缩）。
 * 不引第三方库：几百 KB 的 md 用「只存储」打包，体积和压缩差不多，代码却只有几十行。
 * 生成的是标准 zip，Windows 资源管理器、macOS 归档工具、微信都能直接打开。
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  /** 包内路径（用 / 分隔，UTF-8 编码） */
  name: string;
  data: Uint8Array;
}

/** DOS 时间/日期：zip 头里只有这两个 16 位字段 */
function dosTime(d: Date): { time: number; date: number } {
  const time = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() / 2) & 0x1f);
  const date =
    (((Math.max(1980, d.getFullYear()) - 1980) & 0x7f) << 9) |
    (((d.getMonth() + 1) & 0x0f) << 5) |
    (d.getDate() & 0x1f);
  return { time, date };
}

export function zipStore(entries: ZipEntry[], now: Date = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const { time, date } = dosTime(now);
  const names = entries.map((e) => enc.encode(e.name));
  const crcs = entries.map((e) => crc32(e.data));

  let size = 22; // end of central directory
  for (let i = 0; i < entries.length; i++) {
    size += 30 + names[i].length + entries[i].data.length; // local header + data
    size += 46 + names[i].length; // central directory record
  }

  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let pos = 0;
  const offsets: number[] = [];

  const u16 = (v: number) => {
    view.setUint16(pos, v, true);
    pos += 2;
  };
  const u32 = (v: number) => {
    view.setUint32(pos, v >>> 0, true);
    pos += 4;
  };
  const bytes = (b: Uint8Array) => {
    out.set(b, pos);
    pos += b.length;
  };

  for (let i = 0; i < entries.length; i++) {
    offsets[i] = pos;
    u32(0x04034b50); // local file header
    u16(20); // version needed
    u16(0x0800); // flags: 文件名 UTF-8
    u16(0); // method: store
    u16(time);
    u16(date);
    u32(crcs[i]);
    u32(entries[i].data.length);
    u32(entries[i].data.length);
    u16(names[i].length);
    u16(0); // extra len
    bytes(names[i]);
    bytes(entries[i].data);
  }

  const cdStart = pos;
  for (let i = 0; i < entries.length; i++) {
    u32(0x02014b50); // central directory header
    u16(20); // version made by
    u16(20); // version needed
    u16(0x0800);
    u16(0);
    u16(time);
    u16(date);
    u32(crcs[i]);
    u32(entries[i].data.length);
    u32(entries[i].data.length);
    u16(names[i].length);
    u16(0); // extra
    u16(0); // comment
    u16(0); // disk number
    u16(0); // internal attrs
    u32(0); // external attrs
    u32(offsets[i]);
    bytes(names[i]);
  }
  const cdSize = pos - cdStart;

  u32(0x06054b50); // end of central directory
  u16(0);
  u16(0);
  u16(entries.length);
  u16(entries.length);
  u32(cdSize);
  u32(cdStart);
  u16(0); // comment len

  return out;
}
