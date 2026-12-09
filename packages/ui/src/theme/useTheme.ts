/**
 * 主题：三态（system / light / dark）。
 * 实现要点：只切 <html data-theme>，样式由 CSS 变量重算，不触发组件重渲染；
 * 首帧防闪由 index.html 中的内联脚本（themeBootSnippet）在样式表之前同步写入。
 */
import { ref, readonly } from 'vue';

export type ThemeMode = 'system' | 'light' | 'dark';
export const themeModes: ThemeMode[] = ['light', 'dark', 'system'];
export const THEME_STORAGE_KEY = 'superedu-theme';

const mode = ref<ThemeMode>('system');
const resolved = ref<'light' | 'dark'>('light');
let initialized = false;

function prefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function paint(): void {
  const isDark = mode.value === 'dark' || (mode.value === 'system' && prefersDark());
  resolved.value = isDark ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', resolved.value);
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
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (mode.value === 'system') paint();
  });
}

export function useTheme() {
  return { mode: readonly(mode), resolved: readonly(resolved), setMode };
}

/** 供 index.html <head> 直接内联使用，保证首帧不闪白 */
export const themeBootSnippet = 'see index.html inline script';
