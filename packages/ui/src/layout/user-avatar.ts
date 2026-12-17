/**
 * 用户头像：支持自选图片（本机保存），并提供默认的渐变首字头像。
 * 说明：图片压到 192×192 再存，避免把几 MB 的相机原图塞进 localStorage。
 */
import { ref } from 'vue';

const STORAGE_KEY = 'superedu-avatar';
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

export const avatarUrl = ref('');

export function initAvatar(): void {
  if (typeof window === 'undefined') return;
  try { avatarUrl.value = localStorage.getItem(STORAGE_KEY) ?? ''; } catch { /* 隐私模式忽略 */ }
}

export function setAvatar(dataUrl: string): void {
  avatarUrl.value = dataUrl;
  try { localStorage.setItem(STORAGE_KEY, dataUrl); } catch { /* 配额不足时仅本次会话生效 */ }
}

export function clearAvatar(): void {
  avatarUrl.value = '';
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* noop */ }
}

/** 读图 + 居中裁成方形 + 缩放到 192，输出 PNG（保留透明底） */
export async function readAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
  if (file.size > MAX_AVATAR_BYTES) throw new Error('图片建议小于 2MB');
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片无法解析'));
    img.src = dataUrl;
  });
  const side = Math.min(image.width, image.height);
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
  return canvas.toDataURL('image/png');
}

/** 首字：中文取第一个字，英文取首字母大写 */
export function initialOf(name: string): string {
  const text = (name || '').trim();
  if (!text) return '?';
  const first = text.charAt(0);
  return /[a-z]/i.test(first) ? first.toUpperCase() : (first || '?');
}

const TONES = [
  ['#3f7f5f', '#2b5f80'],
  ['#8a5a2b', '#b4713a'],
  ['#4a5c8a', '#6b4a8a'],
  ['#7a4a4a', '#a65d4a'],
  ['#3f6b7f', '#4a8a7f'],
  ['#5f4a7a', '#8a4a6b'],
];

/** 头像底色按名字稳定散列，同一个人每次都是同一套色，不闪 */
export function toneOf(name: string): string {
  let hash = 0;
  for (const ch of name || '?') hash = (hash * 31 + ch.charCodeAt(0)) % 9973;
  const pair = TONES[hash % TONES.length] ?? ['#3f7f5f', '#2b5f80'];
  return 'linear-gradient(135deg, ' + pair[0] + ', ' + pair[1] + ')';
}