/**
 * 主题：三态（system / light / dark）。
 * 实现要点：只切 <html data-theme>，样式由 CSS 变量重算，不触发组件重渲染；
 * 首帧防闪由 index.html 中的内联脚本（themeBootSnippet）在样式表之前同步写入。
 */
import { ref, readonly } from 'vue';

export type ThemeMode = 'system' | 'light' | 'dark';
/** 对比度：normal 常规；high 为弱视与强光环境准备，文字与边框拉到 AA 以上 */
export type ContrastMode = 'normal' | 'high';
export const themeModes: ThemeMode[] = ['light', 'dark', 'system'];
export const THEME_STORAGE_KEY = 'superedu-theme';
export const CONTRAST_STORAGE_KEY = 'superedu-contrast';

const mode = ref<ThemeMode>('system');
const resolved = ref<'light' | 'dark'>('light');
const contrast = ref<ContrastMode>('normal');
let initialized = false;

/** 最近一次应用的壁纸：主题切换时要重算遮罩颜色，所以要留着 */
let lastWallpaper: { css: string; dim: number } = { css: '', dim: 0 };

function prefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function paint(): void {
  const isDark = mode.value === 'dark' || (mode.value === 'system' && prefersDark());
  resolved.value = isDark ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', resolved.value);
  // 遮罩颜色跟着主题走：浅色主题用白纱、深色主题用黑纱，保证前景文字始终可读
  paintWallpaperVeil();
}

/**
 * 应用壁纸：只写两个 CSS 变量，具体渲染交给样式表。
 * 不直接操作 DOM 结构，也不允许任意 CSS 字符串进来——这里只接受已经过白名单校验的结果。
 */
export function applyWallpaper(input: { css: string; dim: number }): void {
  lastWallpaper = { css: input.css || '', dim: Math.max(0, Math.min(100, Math.round(input.dim || 0))) };
  paintWallpaperVeil();
}

function paintWallpaperVeil(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--app-wallpaper', lastWallpaper.css || 'none');
  const alpha = lastWallpaper.dim / 100;
  const rgb = resolved.value === 'dark' ? '8, 11, 18' : '255, 255, 255';
  root.style.setProperty('--app-wallpaper-veil', alpha > 0 ? 'rgba(' + rgb + ', ' + alpha + ')' : 'transparent');
}

function setMode(next: ThemeMode): void {
  mode.value = next;
  paint();
  try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch { /* 隐私模式忽略 */ }
}

export function initTheme(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  let saved: ThemeMode = 'system';
  try { saved = (localStorage.getItem(THEME_STORAGE_KEY) as ThemeMode) ?? 'system'; } catch { /* noop */ }
  mode.value = themeModes.includes(saved) ? saved : 'system';
  paint();
  try {
    const savedContrast = localStorage.getItem(CONTRAST_STORAGE_KEY);
    contrast.value = savedContrast === 'high' ? 'high' : 'normal';
  } catch { /* noop */ }
  paintContrast();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (mode.value === 'system') paint();
  });
}

/** 高对比度只切 html 上的一个属性，样式由 CSS 变量覆盖，不重渲染组件 */
export function setContrast(next: ContrastMode): void {
  contrast.value = next;
  paintContrast();
  try { localStorage.setItem(CONTRAST_STORAGE_KEY, next); } catch { /* 隐私模式忽略 */ }
}

function paintContrast(): void {
  if (typeof document === 'undefined') return;
  if (contrast.value === 'high') document.documentElement.setAttribute('data-contrast', 'high');
  else document.documentElement.removeAttribute('data-contrast');
}

export function useTheme() {
  return { mode: readonly(mode), resolved: readonly(resolved), contrast: readonly(contrast), setMode, setContrast };
}
/** 供 index.html <head> 直接内联使用，保证首帧不闪白 */
export const themeBootSnippet = 'see index.html inline script';
