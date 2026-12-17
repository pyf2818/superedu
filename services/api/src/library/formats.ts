/**
 * 资料格式支持：上传不再只认纯文本。
 * 分三档，界限写在返回值里，不假装统一：
 *  - text：md/txt/csv/tsv/json/html/xml 等，直接按 UTF-8 解码，可检索；
 *  - extracted：docx/xlsx/pptx 是 zip 容器，解包读 XML 去标签，可检索；
 *  - unsupported：pdf、图片、压缩包等只存原件、可预览元信息与导出，正文不抽取（如实告知）。
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { absOf, idOf, MAX_UPLOAD, readAll, uniqueName, type LibraryItem } from './items.ts';
import { mutateIndex } from './store.ts';
import type { Owner } from './actions.ts';

export type ExtractStatus = 'text' | 'extracted' | 'unsupported';

export interface ExtractResult {
  status: ExtractStatus;
  /** 抽出来的正文（unsupported 时为空串） */
  text: string;
  note: string;
}

const TEXT_EXT = new Set(['.md', '.markdown', '.txt', '.csv', '.tsv', '.json', '.html', '.htm', '.xml', '.yaml', '.yml', '.log', '.srt', '.vtt']);
const ZIP_DOC_EXT = new Set(['.docx', '.xlsx', '.pptx']);
const BINARY_EXT = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.zip', '.mp3', '.wav', '.mp4']);
export const ALLOWED_EXT = new Set([...TEXT_EXT, ...ZIP_DOC_EXT, ...BINARY_EXT]);

export const MAX_BINARY_UPLOAD = 20 * 1024 * 1024;

const MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml',
  '.zip': 'application/zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4',
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};

export function mimeOf(name: string): string {
  return MIME[extname(name).toLowerCase()] ?? 'text/plain; charset=utf-8';
}

export function extOf(name: string): string {
  return extname(name).toLowerCase();
}

export function isAllowedExt(name: string): boolean {
  return ALLOWED_EXT.has(extOf(name));
}

/** 文件名：不含路径分隔符、不含跳转，字符集沿用现有白名单（比纯文本版更宽松，允许方括号与空格） */
export function safeFileName(rawName: string): string | null {
  const raw = String(rawName ?? '').trim();
  const name = basename(raw);
  if (!name || raw !== name || /[\\/:]/.test(raw)) return null;
  if (!/^[\w\u4e00-\u9fa5.\-（）()[\] ]+$/.test(name)) return null;
  return isAllowedExt(name) ? name : null;
}

/* ---------------- zip 容器读取（docx/xlsx/pptx） ---------------- */

interface ZipEntry {
  method: number;
  compressedSize: number;
  offset: number;
}

/** 只读中央目录，不求完整实现：够把 Office 的 XML 成员取出来即可 */
function readZipDirectory(buf: Buffer): Map<string, ZipEntry> {
  const out = new Map<string, ZipEntry>();
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return out;
  const count = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count && ptr + 46 <= buf.length; i += 1) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const compressedSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const offset = buf.readUInt32LE(ptr + 42);
    const name = buf.slice(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    out.set(name, { method, compressedSize, offset });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function readZipEntry(buf: Buffer, entry: ZipEntry): Buffer | null {
  const head = entry.offset;
  if (head + 30 > buf.length || buf.readUInt32LE(head) !== 0x04034b50) return null;
  const nameLen = buf.readUInt16LE(head + 26);
  const extraLen = buf.readUInt16LE(head + 28);
  const start = head + 30 + nameLen + extraLen;
  const end = start + entry.compressedSize;
  if (end > buf.length) return null;
  const data = buf.slice(start, end);
  if (entry.method === 0) return data;
  try {
    return inflateRawSync(data);
  } catch {
    return null;
  }
}

/** 去标签：Office 的正文都在 XML 文本节点里，压成纯文本已经够检索用 */
function stripXml(xml: string): string {
  return xml
    .replace(/<w:p[ >]/g, '\n<w:p ')
    .replace(/<a:p>/g, '\n<a:p>')
    .replace(/<\/si>/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 按扩展名挑出要读的 XML 成员，避免把整包都解压。
 * 成员名统一按正斜杠比对：Windows 上用资源管理器/Compress-Archive 打的包会写成反斜杠（word\document.xml），
 * 真实 Word 导出的是正斜杠，两种都得认。
 */
function pickMembers(ext: string, rawNames: string[]): string[] {
  const pairs = rawNames.map((raw) => ({ raw, norm: raw.replace(/\\/g, '/') }));
  const pick = (test: (n: string) => boolean) => pairs.filter((p) => test(p.norm)).sort((a, b) => a.norm.localeCompare(b.norm)).map((p) => p.raw);
  if (ext === '.docx') return pick((n) => n === 'word/document.xml');
  if (ext === '.pptx') return pick((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  if (ext === '.xlsx') {
    return [
      ...pick((n) => n === 'xl/sharedStrings.xml'),
      ...pick((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)),
    ];
  }
  return [];
}

function extractOffice(abs: string, ext: string): ExtractResult {
  const buf = readFileSync(abs);
  const dir = readZipDirectory(buf);
  const members = pickMembers(ext, [...dir.keys()]);
  if (!members.length) return { status: 'unsupported', text: '', note: '这个文件里没有找到可读正文，已保存原件' };
  const parts: string[] = [];
  for (const name of members) {
    const entry = dir.get(name);
    if (!entry) continue;
    const raw = readZipEntry(buf, entry);
    if (!raw) continue;
    const text = stripXml(raw.toString('utf8'));
    if (text) parts.push(text);
  }
  const text = parts.join('\n\n').trim();
  if (!text) return { status: 'unsupported', text: '', note: '这个文件里没有找到可读正文，已保存原件' };
  return { status: 'extracted', text, note: ext === '.xlsx' ? '已抽取表格文本（单元格值，含共享字符串）' : '已抽取文档正文' };
}

/** 统一入口：给定绝对路径与后缀，返回可检索正文 */
export function extractText(abs: string, name = abs): ExtractResult {
  const ext = extOf(name);
  if (TEXT_EXT.has(ext)) {
    const size = statSync(abs).size;
    const text = readFileSync(abs, 'utf8');
    return {
      status: 'text',
      text,
      note: size > MAX_UPLOAD ? '文件较大，仅前 ' + Math.round(MAX_UPLOAD / 1024) + 'KB 参与检索' : '纯文本，可直接检索',
    };
  }
  if (ZIP_DOC_EXT.has(ext)) return extractOffice(abs, ext);
  if (ext === '.pdf') return { status: 'unsupported', text: '', note: 'PDF 只保存原件：正文抽取需要 PDF 解析器，当前未启用，不会假装索引成功' };
  return { status: 'unsupported', text: '', note: '该格式只保存原件，可用于预览与导出，正文不参与检索' };
}

/* ---------------- 写入与读取 ---------------- */

export interface SaveBinaryResult {
  item: LibraryItem;
  overwritten: boolean;
  extract: ExtractResult;
}

/** 二进制/多格式上传：原字节落盘，随后按格式抽取正文（抽不到不影响保存） */
export function saveUploadBinary(root: string, rawName: string, bytes: Uint8Array, owner: Owner): { error: string; code?: string } | SaveBinaryResult {
  const name = safeFileName(rawName);
  if (!name) {
    return { error: '文件名或后缀不被支持：可用 ' + [...ALLOWED_EXT].join(' / '), code: 'bad_name' };
  }
  if (!bytes.length) return { error: '文件内容为空', code: 'empty_content' };
  if (bytes.length > MAX_BINARY_UPLOAD) {
    return { error: '单文件上限 ' + Math.round(MAX_BINARY_UPLOAD / 1024 / 1024) + 'MB', code: 'too_large' };
  }
  const dir = 'uploads' as const;
  mkdirSync(join(root, dir), { recursive: true });
  const exists = existsSync(absOf(root, dir, name));
  // 同名不覆盖：加 -2 后缀，避免把别人的文件顶掉
  const finalName = exists ? uniqueName(root, dir, name) : name;
  const abs = absOf(root, dir, finalName);
  writeFileSync(abs, bytes);
  const at = Date.now();
  mutateIndex(root, (index) => {
    const key = idOf(dir, finalName);
    index.items[key] = { ...(index.items[key] ?? {}), ownerId: owner.id, ownerName: owner.name, createdAt: index.items[key]?.createdAt ?? at, openedAt: at };
  });
  const item = readAll(root).find((i) => i.id === idOf(dir, finalName));
  if (!item) return { error: '保存后未能读回，请刷新重试' };
  const extract = extractText(abs, finalName);
  return { item, overwritten: false, extract };
}

/** 导出：把原件按下载的方式交回去，不转码、不改名 */
export function exportPayload(root: string, id: string): { name: string; bytes: Buffer; mime: string } | { error: string } {
  const at = id.indexOf(':');
  if (at < 0) return { error: '缺少资料 id' };
  const dir = id.slice(0, at);
  const name = id.slice(at + 1);
  if (!['artifacts', 'uploads', 'trash'].includes(dir) || !name) return { error: '资料 id 不合法' };
  const abs = absOf(root, dir as 'artifacts' | 'uploads' | 'trash', name);
  if (!existsSync(abs)) return { error: '文件不存在或已被删除：' + name };
  return { name, bytes: readFileSync(abs), mime: mimeOf(name) };
}

/** 检索用正文：抽不到就返回空串并说明原因，让上层如实提示 */
export function readSearchableText(root: string, id: string): { name: string; extract: ExtractResult } | { error: string } {
  const at = id.indexOf(':');
  if (at < 0) return { error: '缺少资料 id' };
  const dir = id.slice(0, at);
  const name = id.slice(at + 1);
  if (!['artifacts', 'uploads'].includes(dir) || !name) return { error: '资料 id 不合法' };
  const abs = absOf(root, dir as 'artifacts' | 'uploads', name);
  if (!existsSync(abs)) return { error: '文件不存在或已被删除：' + name };
  return { name, extract: extractText(abs, name) };
}