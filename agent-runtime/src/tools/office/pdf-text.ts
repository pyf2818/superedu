/**
 * PDF 文本抽取（尽力而为、如实报告）：
 * - 支持经典 xref 表 + FlateDecode 内容流；借用字体自带的 ToUnicode CMap 还原中文；
 * - 解不出来的字符按 unmapped 计数并写进 note，不用乱码冒充正文；
 * - 不支持 PDF 1.5+ 的对象流（ObjStm）与扫描版图片 PDF——这两类会明确报「抽不到文本」。
 */
import { inflateRawSync, inflateSync } from 'node:zlib';

interface PdfObject { num: number; dict: string; decoded: string | undefined }

type Cmap = Map<string, string>;

function utf16be(hex: string): string {
  const bytes = Buffer.from(hex, 'hex');
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const left = bytes[i]!;
    bytes[i] = bytes[i + 1]!;
    bytes[i + 1] = left;
  }
  return bytes.toString('utf16le');
}

function padCode(code: number, hexLength: number): string {
  return code.toString(16).padStart(hexLength, '0').toLowerCase();
}

/** 解析 ToUnicode CMap：bfchar 逐项、bfrange 区间与数组三种写法都要认 */
export function parseCmap(text: string): Cmap {
  const map: Cmap = new Map();
  for (const section of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of (section[1] ?? '').matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      map.set((pair[1] ?? '').toLowerCase(), utf16be(pair[2] ?? ''));
    }
  }
  for (const section of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const body = section[1] ?? '';
    for (const hit of body.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([\s\S]*?)\])/g)) {
      const lo = parseInt(hit[1] ?? '0', 16);
      const hi = parseInt(hit[2] ?? '0', 16);
      const width = (hit[1] ?? '').length;
      const list = hit[4];
      if (list !== undefined) {
        const items = [...list.matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => x[1] ?? '');
        items.forEach((item, index) => {
          const code = lo + index;
          if (code <= hi) map.set(padCode(code, width), utf16be(item));
        });
        continue;
      }
      const base = parseInt(hit[3] ?? '0', 16);
      const span = Math.min(hi - lo, 4096);
      for (let offset = 0; offset <= span; offset += 1) {
        map.set(padCode(lo + offset, width), utf16be(padCode(base + offset, (hit[3] ?? '').length)));
      }
    }
  }
  return map;
}

/** PDF 的 FlateDecode 按规范是 zlib 包裹；个别工具会写成 raw deflate，两种都试 */
function inflatePdfStream(stream: Buffer): Buffer {
  try {
    return inflateSync(stream);
  } catch {
    return inflateRawSync(stream);
  }
}

function collectObjects(bytes: Uint8Array): PdfObject[] {
  const raw = Buffer.from(bytes).toString('latin1');
  const entries: PdfObject[] = [];
  for (const head of raw.matchAll(/(\d+)\s+0\s+obj/g)) {
    const start = head.index ?? 0;
    const bodyStart = start + (head[0]?.length ?? 0);
    const bodyEnd = raw.indexOf('endobj', bodyStart);
    const body = raw.slice(bodyStart, bodyEnd < 0 ? raw.length : bodyEnd);
    const streamAt = body.indexOf('stream');
    if (streamAt < 0) { entries.push({ num: Number(head[1]), dict: body, decoded: undefined }); continue; }
    const dict = body.slice(0, streamAt);
    let dataStart = bodyStart + streamAt + 'stream'.length;
    if (raw[dataStart] === '\r') dataStart += 1;
    if (raw[dataStart] === '\n') dataStart += 1;
    let dataEnd = raw.indexOf('endstream', dataStart);
    if (dataEnd < 0) dataEnd = raw.length;
    while (dataEnd > dataStart && (raw[dataEnd - 1] === '\n' || raw[dataEnd - 1] === '\r')) dataEnd -= 1;
    let decoded: string | undefined;
    try {
      const stream = bytes.subarray(dataStart, dataEnd);
      decoded = /\/FlateDecode/.test(dict)
        ? Buffer.from(inflatePdfStream(Buffer.from(stream))).toString('latin1')
        : Buffer.from(stream).toString('latin1');
    } catch {
      decoded = undefined;
    }
    entries.push({ num: Number(head[1]), dict, decoded });
  }
  return entries;
}

/** 从一个对象里收集「资源名 → 字体对象号」，/Font 字典可能出现在页面对象或内容流资源里 */
function collectFontRefs(entry: PdfObject, objToCmap: Map<number, Cmap>, byName: Map<string, Cmap>): void {
  for (const source of [entry.decoded, entry.dict]) {
    if (!source) continue;
    for (const fonts of source.matchAll(/\/Font\s*<<([\s\S]*?)>>/g)) {
      for (const pair of (fonts[1] ?? '').matchAll(/\/([A-Za-z0-9#]+)\s+(\d+)\s+0\s+R/g)) {
        const cmap = objToCmap.get(Number(pair[2]));
        if (cmap) byName.set(pair[1] ?? '', cmap);
      }
    }
  }
}

/** 字体资源名（/F1）→ 该字体的 ToUnicode 映射；另给一份合并表兜底 */
function buildFontMaps(entries: PdfObject[]): { byName: Map<string, Cmap>; merged: Cmap; fonts: number } {
  const objToCmap = new Map<number, Cmap>();
  for (const entry of entries) {
    const ref = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(entry.dict);
    if (!ref) continue;
    const target = entries.find((o) => o.num === Number(ref[1]));
    if (!target?.decoded) continue;
    objToCmap.set(entry.num, parseCmap(target.decoded));
  }
  const merged: Cmap = new Map();
  for (const cmap of objToCmap.values()) for (const [k, v] of cmap) if (!merged.has(k)) merged.set(k, v);
  const byName = new Map<string, Cmap>();
  for (const entry of entries) collectFontRefs(entry, objToCmap, byName);
  return { byName, merged, fonts: objToCmap.size };
}

function isTwoByte(cmap: Cmap | undefined, merged: Cmap): boolean {
  const source = cmap ?? merged;
  for (const key of source.keys()) if (key.length >= 4) return true;
  return source.size > 0 && [...source.keys()].every((k) => k.length >= 4);
}function literalToBytes(literal: string): Uint8Array {
  const body = literal.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i]!;
    if (ch !== '\\') { bytes.push(ch.charCodeAt(0)); continue; }
    const next = body[i + 1] ?? '';
    i += 1;
    if (next === 'n') bytes.push(10);
    else if (next === 'r') bytes.push(13);
    else if (next === 't') bytes.push(9);
    else if (next === 'b') bytes.push(8);
    else if (next === 'f') bytes.push(12);
    else if (next >= '0' && next <= '7') {
      let octal = next;
      while (octal.length < 3 && (body[i + 1] ?? '') >= '0' && (body[i + 1] ?? '') <= '7') { octal += body[i + 1]!; i += 1; }
      bytes.push(parseInt(octal, 8));
    } else bytes.push(next.charCodeAt(0));
  }
  return new Uint8Array(bytes);
}

function decodeBytes(bytes: Uint8Array, cmap: Cmap | undefined, merged: Cmap, twoByte: boolean): { text: string; decoded: number; unmapped: number } {
  const look = (key: string): string | undefined => cmap?.get(key) ?? merged.get(key);
  let text = '';
  let decoded = 0;
  let unmapped = 0;
  if (twoByte) {
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const hit = look(padCode((bytes[i]! << 8) | bytes[i + 1]!, 4));
      if (hit !== undefined) { text += hit; decoded += 1; } else unmapped += 1;
    }
    return { text, decoded, unmapped };
  }
  for (const byte of bytes) {
    const hit = look(padCode(byte, 2));
    if (hit !== undefined) { text += hit; decoded += 1; continue; }
    if (byte >= 32 && byte < 127) { text += String.fromCharCode(byte); decoded += 1; continue; }
    if (byte === 10 || byte === 13) { text += '\n'; continue; }
    unmapped += 1;
  }
  return { text, decoded, unmapped };
}

const TOKEN = /\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>|[-+]\d+(?:\.\d+)?|\d+(?:\.\d+)?|[/][A-Za-z0-9#]+|[A-Za-z*'"]+/g;
const MOVES = new Set(['Td', 'TD', 'T*', 'ET', 'BT', "'", '"']);
/** TJ 里字间空档的经验阈值（PDF 文本空间按 em/1000 计，一个空格约 250） */
const SPACE_ADJUST = -200;

/** 按操作符走内容流：Tf 切字体，字符串操作输出文本，定位操作换行，TJ 里的大负值补空格 */
function parseContent(content: string, byName: Map<string, Cmap>, merged: Cmap): { text: string; decoded: number; unmapped: number } {
  let lastName = '';
  let current: Cmap | undefined;
  let twoByte = false;
  let inArray = false;
  let decoded = 0;
  let unmapped = 0;
  const parts: string[] = [];
  const recent: number[] = [];

  for (const match of content.matchAll(TOKEN)) {
    const token = match[0];
    if (token.startsWith('/')) { lastName = token.slice(1); continue; }
    if (token.startsWith('(') || token.startsWith('<')) {
      const bytes = token.startsWith('(') ? literalToBytes(token) : new Uint8Array(Buffer.from(token.slice(1, -1).replace(/[\s]/g, ''), 'hex'));
      const result = decodeBytes(bytes, current, merged, twoByte);
      parts.push(result.text);
      decoded += result.decoded;
      unmapped += result.unmapped;
      continue;
    }
    if (token === '[') { inArray = true; recent.length = 0; continue; }
    if (token === ']') { inArray = false; continue; }
    if (/^\d/.test(token) || /^[-+]/.test(token)) {
      // 前几个数值留给后面的 Td/Tm 判断用（它们是「移到某处」的坐标）
      recent.push(Number(token));
      if (recent.length > 6) recent.shift();
      // TJ 数组里的负值代表字间空档：按经验阈值补空格（空格本身通常另有字形，这里只兜底）
      if (inArray && Number(token) <= SPACE_ADJUST) parts.push(' ');
      continue;
    }
    if (token === 'Tf') {
      current = byName.get(lastName);
      twoByte = isTwoByte(current, merged);
      continue;
    }
    if (token === 'Tj' || token === 'TJ') continue;
    if (token === 'Td' || token === 'TD') {
      // 只有纵向位移才算换行；同一行内的横向微调是逐字形定位，不能当成空格/换行
      if (Math.abs(recent[recent.length - 1] ?? 0) > 0.5) parts.push('\n');
      recent.length = 0;
      continue;
    }
    if (MOVES.has(token)) { parts.push('\n'); recent.length = 0; }
  }
  return { text: parts.join(''), decoded, unmapped };
}

/**
 * 是不是「正文内容流」：排除图片/字体程序/元数据等对象——字体程序里也会偶然出现 Tj 字节，
 * 误当成正文会凭空产生几万条「无法映射的字符」，把解析质量说成比实际更差。
 */
function isContentStream(entry: PdfObject): boolean {
  if (!entry.decoded) return false;
  if (/\/Type\s*\/(XObject|Font|Metadata|ObjStm)|\/FontFile|\/Length1\b/.test(entry.dict)) return false;
  return /\bBT\b/.test(entry.decoded) && (entry.decoded.includes('Tj') || entry.decoded.includes('TJ'));
}

export interface PdfTextResult {
  text: string;
  pages: number;
  fonts: number;
  decoded: number;
  unmapped: number;
  note: string;
}

/** 抽取 PDF 正文：解不出的字符如实计数，正文为空时直接说明原因而不是返回空字符串了事 */
export function readPdfText(bytes: Uint8Array): PdfTextResult {
  const entries = collectObjects(bytes);
  const { byName, merged, fonts } = buildFontMaps(entries);
  const contents = entries.filter((entry) => isContentStream(entry));
  let text = '';
  let decoded = 0;
  let unmapped = 0;
  for (const entry of contents) {
    const result = parseContent(entry.decoded ?? '', byName, merged);
    text += result.text + '\n';
    decoded += result.decoded;
    unmapped += result.unmapped;
  }
  // NFKC：把字体里出现的康熙部首等兼容字形（如 ⽂）归一成常规汉字，避免抽出「看起来像错字」的文本
  const clean = text.replaceAll('\u0000', '').normalize('NFKC').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const pages = (Buffer.from(bytes).toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  const note = clean
    ? '抽取自 ' + contents.length + ' 个内容流，解析 ' + decoded + ' 个字符' + (unmapped ? '（' + unmapped + ' 个字符缺少 ToUnicode 映射，未输出）' : '')
    : '抽不到文本：可能是扫描版图片 PDF、PDF 1.5+ 对象流（ObjStm）或字体未嵌入 ToUnicode 映射，需要改用 OCR 或原件人工阅读。';
  return { text: clean, pages, fonts, decoded, unmapped, note };
}