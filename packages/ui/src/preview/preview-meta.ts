/** 预览壳共用的小工具：扩展名 / 体积 / 时间的人类可读化，与各端零依赖共享 */

/** 从文件名取大写扩展名，如 `课件.HTML` → `HTML`；无扩展名给空串 */
export function extOf(fileName?: string | null): string {
  if (!fileName) return '';
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 && dot < fileName.length - 1 ? fileName.slice(dot + 1).toUpperCase() : '';
}

/** 字节数 → `820 B / 12.4 KB / 3.2 MB`，负数与非法值按 0 处理 */
export function formatBytes(bytes?: number | null): string {
  const safe = typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return safe + ' B';
  if (safe < 1024 * 1024) return (safe / 1024).toFixed(1) + ' KB';
  return (safe / 1024 / 1024).toFixed(1) + ' MB';
}

/** 毫秒时间戳 → `2026-12-18 09:30`；空值给空串，不显示 Invalid Date */
export function formatStamp(ms?: number | null): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

/** 浏览器能直接内嵌渲染的扩展名（iframe/img 走内嵌，其余给下载引导） */
const INLINE_EXTS = ['HTML', 'HTM', 'PDF', 'MD', 'MARKDOWN', 'TXT', 'CSV', 'TSV', 'JSON', 'PNG', 'JPG', 'JPEG', 'SVG', 'WEBP', 'GIF'];

export function isInlineExt(fileName?: string | null): boolean {
  return INLINE_EXTS.includes(extOf(fileName));
}

export function isImageExt(fileName?: string | null): boolean {
  return ['PNG', 'JPG', 'JPEG', 'SVG', 'WEBP', 'GIF'].includes(extOf(fileName));
}

export function isTableExt(fileName?: string | null): boolean {
  return ['CSV', 'TSV'].includes(extOf(fileName));
}

/** 三档视口预览：宽度驱动 iframe，不引第三方库 */
export type PreviewDevice = 'desktop' | 'tablet' | 'phone';

export interface PreviewDeviceOption {
  id: PreviewDevice;
  label: string;
  /** iframe 宽度：`null` = 随容器 100% */
  width: number | null;
}

export const PREVIEW_DEVICES: readonly PreviewDeviceOption[] = [
  { id: 'desktop', label: '桌面', width: null },
  { id: 'tablet', label: '平板', width: 820 },
  { id: 'phone', label: '手机', width: 390 },
];

/** 设备档位 → iframe 宽度样式值 */
export function deviceWidth(device: PreviewDevice): string {
  const found = PREVIEW_DEVICES.find((item) => item.id === device);
  if (!found || found.width === null) return '100%';
  return 'min(' + found.width + 'px, 100%)';
}

/** 与 SheetPreview 同一套朴素表格解析：逗号/制表符分列、去引号；供预览层复用 */
export interface SimpleTable {
  header: string[];
  rows: string[][];
}

export function parseSimpleTable(text: string, maxRows = 100): SimpleTable {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const first = lines[0] ?? '';
  const delimiter = first.includes('\t') ? '\t' : ',';
  const cells = (line: string): string[] => line.split(delimiter).map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
  return { header: first ? cells(first) : [], rows: lines.slice(1, maxRows + 1).map(cells) };
}

/** 预览地址 → 末段文件名（解码一次）：给只有 URL 的调用方补头信息 */
export function fileNameFromUrl(url?: string | null): string {
  if (!url) return '';
  try {
    const decoded = decodeURIComponent(url.split('?')[0] ?? url);
    const seg = decoded.split('#')[0]?.split('/').filter(Boolean) ?? [];
    return seg.length ? seg[seg.length - 1] ?? '' : '';
  } catch {
    return '';
  }
}

/** 同源才能做 fetch 预检：跨源地址直接进 iframe，不做误报 */
export function isSameOriginUrl(url: string): boolean {
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

export interface PreviewMeta {
  /** 字节数；拿不到为 0 */
  size: number;
  /** 最后修改时间戳（ms）；拿不到为 0 */
  updatedAt: number;
}

/**
 * 取「真实」的体积与更新时间：走服务端响应头，不硬编码假数据。
 * 拿不到（跨源 / 接口不返回头）就返回 0，界面上不显示这一段，不造假。
 */
export async function fetchPreviewMeta(url?: string | null): Promise<PreviewMeta> {
  const empty: PreviewMeta = { size: 0, updatedAt: 0 };
  if (!url || !isSameOriginUrl(url)) return empty;
  try {
    const res = await fetch(url, { method: 'HEAD', credentials: 'same-origin' });
    if (!res.ok) return empty;
    const size = Number(res.headers.get('content-length')) || 0;
    const modified = res.headers.get('last-modified') ?? res.headers.get('x-mtime');
    const updatedAt = modified ? Date.parse(modified) : 0;
    return { size, updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0 };
  } catch {
    return empty;
  }
}
