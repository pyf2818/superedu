/** 粒子渲染：纯函数，只吃状态、不持有生命周期；引擎负责给它喂数据 */

export interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 半径（CSS 像素） */
  r: number;
  /** 基础不透明度 */
  base: number;
  /** 呼吸相位与角速度 */
  phase: number;
  rate: number;
  /** 带光晕的大颗粒 */
  glow: boolean;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface FieldState {
  width: number;
  height: number;
  /** 主题色自带的 alpha，用来标定整体浓淡 */
  paletteAlpha: number;
  /** 整体强度（--particles-opacity）：0 表示高对比度下关闭 */
  dim: number;
  linkDistance: number;
  rgb: Rgb;
  sprite: HTMLCanvasElement | null;
  motes: Mote[];
}

export function parseColor(raw: string): { r: number; g: number; b: number; a: number } {
  const text = raw.trim();
  const rgba = text.match(/rgba?\(([^)]+)\)/i);
  if (rgba) {
    const parts = (rgba[1] ?? '').split(',').map((piece) => Number.parseFloat(piece.trim()));
    return {
      r: Number.isFinite(parts[0]) ? (parts[0] as number) : 120,
      g: Number.isFinite(parts[1]) ? (parts[1] as number) : 96,
      b: Number.isFinite(parts[2]) ? (parts[2] as number) : 62,
      a: Number.isFinite(parts[3]) ? (parts[3] as number) : 0.3,
    };
  }
  const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const value = hex[1] as string;
    const full = value.length === 3 ? value.split('').map((ch) => ch + ch).join('') : value;
    return {
      r: Number.parseInt(full.slice(0, 2), 16),
      g: Number.parseInt(full.slice(2, 4), 16),
      b: Number.parseInt(full.slice(4, 6), 16),
      a: 0.3,
    };
  }
  return { r: 120, g: 96, b: 62, a: 0.3 };
}

/** 不透明度整体标定：浅色主题 0.3、深色 0.2，都换算到同一观感区间 */
export function levelOf(paletteAlpha: number): number {
  return Math.min(1, Math.max(0.42, paletteAlpha * 2.8));
}

function rgba(rgb: Rgb, alpha: number): string {
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha.toFixed(3)})`;
}

/** 光斑精灵：按当前主题色预渲染一次，逐帧只做 drawImage，避免每帧建渐变 */
export function buildSprite(rgb: Rgb): HTMLCanvasElement {
  const size = 72;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return canvas;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.85)`);
  grad.addColorStop(0.28, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.28)`);
  grad.addColorStop(0.62, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.07)`);
  grad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return canvas;
}

/** 远景光雾：两三团极大的柔光缓慢游动，负责氛围，不抢主视觉 */
function drawHaze(ctx: CanvasRenderingContext2D, state: FieldState, time: number, sx: number, sy: number): void {
  if (!state.sprite) return;
  const base = Math.min(state.width, state.height);
  const level = levelOf(state.paletteAlpha) * state.dim;
  const spots = [
    { x: 0.24 + Math.sin(time * 0.000042) * 0.06, y: 0.28 + Math.cos(time * 0.000051) * 0.05, scale: 1.25, alpha: 0.09 },
    { x: 0.74 + Math.cos(time * 0.000036) * 0.07, y: 0.68 + Math.sin(time * 0.000047) * 0.06, scale: 1, alpha: 0.07 },
    { x: 0.52 + Math.sin(time * 0.000029 + 2) * 0.09, y: 0.92 + Math.cos(time * 0.000033 + 1) * 0.04, scale: 0.8, alpha: 0.05 },
  ];
  for (const spot of spots) {
    const size = base * spot.scale;
    ctx.globalAlpha = spot.alpha * level;
    ctx.drawImage(state.sprite, spot.x * state.width + sx * 2 - size / 2, spot.y * state.height + sy * 2 - size / 2, size, size);
  }
  ctx.globalAlpha = 1;
}

/** 近邻连线：越近越亮，整体压得很淡，只当织物纹理 */
function drawLinks(ctx: CanvasRenderingContext2D, state: FieldState, sx: number, sy: number): void {
  const linkSq = state.linkDistance * state.linkDistance;
  ctx.lineWidth = 0.5;
  for (let i = 0; i < state.motes.length; i += 1) {
    const a = state.motes[i];
    if (!a) continue;
    const ax = a.x + sx;
    const ay = a.y + sy;
    for (let j = i + 1; j < state.motes.length; j += 1) {
      const b = state.motes[j];
      if (!b) continue;
      const dx = ax - (b.x + sx);
      const dy = ay - (b.y + sy);
      const distSq = dx * dx + dy * dy;
      if (distSq > linkSq) continue;
      const ratio = 1 - distSq / linkSq;
      ctx.strokeStyle = rgba(state.rgb, Math.min(0.11, state.paletteAlpha * ratio * 0.34 * state.dim));
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(b.x + sx, b.y + sy);
      ctx.stroke();
    }
  }
}

/** 颗粒本体：先漂移再落笔，带呼吸明暗；大颗粒额外叠一层光斑 */
function drawMotes(ctx: CanvasRenderingContext2D, state: FieldState, time: number, step: number, sx: number, sy: number): void {
  const cap = levelOf(state.paletteAlpha) * state.dim;
  for (const mote of state.motes) {
    mote.x += mote.vx * step;
    mote.y += mote.vy * step;
    // 环绕出界，避免边界堆积
    if (mote.x < -20) mote.x = state.width + 20;
    if (mote.x > state.width + 20) mote.x = -20;
    if (mote.y < -20) mote.y = state.height + 20;
    if (mote.y > state.height + 20) mote.y = -20;

    const breath = 0.68 + 0.32 * Math.sin(time * mote.rate + mote.phase);
    const alpha = mote.base * breath * cap;
    const x = mote.x + sx;
    const y = mote.y + sy;

    if (mote.glow && state.sprite) {
      const size = mote.r * 24;
      ctx.globalAlpha = Math.min(0.45, alpha * 0.6);
      ctx.drawImage(state.sprite, x - size / 2, y - size / 2, size, size);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = rgba(state.rgb, Math.min(0.8, alpha));
    ctx.beginPath();
    ctx.arc(x, y, mote.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** 单帧：清屏 → 光雾 → 连线 → 颗粒；dt 为毫秒增量，sx/sy 是视差偏移 */
export function drawFrame(ctx: CanvasRenderingContext2D, state: FieldState, time: number, dt: number, sx: number, sy: number): void {
  const step = Math.min(48, Math.max(0, dt));
  ctx.clearRect(0, 0, state.width, state.height);
  if (state.dim <= 0) return;
  drawHaze(ctx, state, time, sx, sy);
  drawLinks(ctx, state, sx, sy);
  drawMotes(ctx, state, time, step, sx, sy);
}