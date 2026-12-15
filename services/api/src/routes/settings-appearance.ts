/**
 * 壁纸偏好：预设渐变（服务端与前端共用一份定义）+ 自定义图片。
 * 安全口径：预设的 CSS 是写死的常量，自定义只收 http/https 与 data:image，
 * 不接受任意 CSS 字符串——否则壁纸就成了注入通道。
 */
import {
  WALLPAPER_PRESETS, defaultWallpaperPref, isAllowedWallpaperUrl, wallpaperCss,
  type AppearancePref, type WallpaperPref,
} from '../../../../packages/sdk/src/index.ts';

const PRESET_IDS = WALLPAPER_PRESETS.map((p) => p.id);

export function defaultWallpaper(): WallpaperPref {
  return defaultWallpaperPref();
}

export function defaultAppearance(): AppearancePref {
  return { wallpaper: defaultWallpaper() };
}

export { isAllowedWallpaperUrl, wallpaperCss };

/** 合并壁纸 patch：不认识的值回落当前值，不静默写入脏数据 */
export function mergeAppearance(current: AppearancePref, patch: Partial<AppearancePref> | undefined): AppearancePref {
  const incoming = patch?.wallpaper;
  if (!incoming) return current;
  const wall = current.wallpaper;
  const mode = incoming.mode === 'preset' || incoming.mode === 'custom' || incoming.mode === 'none'
    ? incoming.mode
    : wall.mode;
  const preset = PRESET_IDS.includes(String(incoming.preset)) ? String(incoming.preset) : wall.preset;
  const url = incoming.url === undefined ? wall.url : String(incoming.url).trim();
  const dim = incoming.dim === undefined
    ? wall.dim
    : Math.max(0, Math.min(100, Math.round(Number(incoming.dim) || 0)));
  return { wallpaper: { mode, preset, url, dim } };
}
