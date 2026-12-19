/**
 * 知识图谱绘制：每帧按当前时间算节点位置，画弧线连接 + 发光球体 + 标签，
 * 再叠一层沿连线流动的光点。球体用离屏精灵一次画好再贴图，60fps 也不掉帧。
 */
import type { GraphGroup } from './graph-data.ts';
import type { GraphModel, Point, ViewNode } from './graph-layout.ts';

export const GROUP_META: Record<GraphGroup, { label: string; color: string }> = {
  material: { label: '素材', color: '#5b8cff' },
  article: { label: '文章', color: '#a78bfa' },
  news: { label: '资讯', color: '#fb923c' },
  file: { label: '本地文件', color: '#2dd4bf' },
  tag: { label: '标签', color: '#93a7cc' },
};

export interface SceneSize { w: number; h: number; dpr: number }

export interface SceneFocus {
  /** 亮起的节点下标；null = 全部正常亮度 */
  lit: Set<number> | null;
  hoverIndex: number;
}

const LINK_COLOR = '#6d8dff';
const FLOW_COLOR = '#a8c6ff';
const LABEL_BG = 'rgba(9, 14, 30, 0.86)';
const LABEL_BORDER = 'rgba(125, 155, 255, 0.26)';
const LABEL_TEXT = '#d7e2ff';

/* ---------------------------------------------------------------- 球体精灵 */

const SPRITE_SIZE = 64;
const SPRITE_CORE = 13;
const sprites = new Map<string, HTMLCanvasElement>();

function rgba(hex: string, alpha: number): string {
  const v = hex.replace('#', '');
  const r = parseInt(v.slice(0, 2), 16);
  const g = parseInt(v.slice(2, 4), 16);
  const b = parseInt(v.slice(4, 6), 16);
  return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
}

function shade(hex: string, amount: number): string {
  const v = hex.replace('#', '');
  const ch = (i: number): number => {
    const c = parseInt(v.slice(i * 2, i * 2 + 2), 16);
    return Math.max(0, Math.min(255, Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount)));
  };
  return 'rgb(' + ch(0) + ',' + ch(1) + ',' + ch(2) + ')';
}

/** 一次画好「光晕 + 球体 + 高光」，之后每帧只贴图 */
function ballSprite(color: string): HTMLCanvasElement {
  const hit = sprites.get(color);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = SPRITE_SIZE;
  cv.height = SPRITE_SIZE;
  const ctx = cv.getContext('2d');
  if (ctx) {
    const mid = SPRITE_SIZE / 2;
    const halo = ctx.createRadialGradient(mid, mid, SPRITE_CORE * 0.6, mid, mid, mid);
    halo.addColorStop(0, rgba(color, 0.5));
    halo.addColorStop(0.42, rgba(color, 0.13));
    halo.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

    const body = ctx.createRadialGradient(mid - SPRITE_CORE * 0.34, mid - SPRITE_CORE * 0.4, SPRITE_CORE * 0.1, mid, mid, SPRITE_CORE);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.28, shade(color, 0.35));
    body.addColorStop(0.72, color);
    body.addColorStop(1, shade(color, -0.45));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(mid, mid, SPRITE_CORE, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.ellipse(mid - SPRITE_CORE * 0.34, mid - SPRITE_CORE * 0.44, SPRITE_CORE * 0.3, SPRITE_CORE * 0.2, -0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  sprites.set(color, cv);
  return cv;
}

/* ---------------------------------------------------------------- 背景星点 */

interface Star { x: number; y: number; r: number; phase: number; speed: number }
let stars: Star[] = [];
let starKey = '';

/** 背景星点：位置固定，只有亮度在呼吸，让画面有纵深 */
function starsOf(w: number, h: number): Star[] {
  const key = w + 'x' + h;
  if (key === starKey) return stars;
  const out: Star[] = [];
  let seed = 20261218;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const count = Math.round((w * h) / 9000);
  for (let i = 0; i < count; i += 1) {
    out.push({ x: rand() * w, y: rand() * h, r: 0.5 + rand() * 0.9, phase: rand() * Math.PI * 2, speed: 0.4 + rand() * 1.1 });
  }
  stars = out;
  starKey = key;
  return out;
}

/* ---------------------------------------------------------------- 连线几何 */

/** 二次贝塞尔上的点：连线是微微拱起的弧，光点沿同一条弧走 */
function curvePoint(a: Point, b: Point, bend: number, t: number): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const cx = (a.x + b.x) / 2 - (dy / len) * len * bend;
  const cy = (a.y + b.y) / 2 + (dx / len) * len * bend;
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * cx + t * t * b.x,
    y: u * u * a.y + 2 * u * t * cy + t * t * b.y,
  };
}

function isLit(focus: SceneFocus, index: number): boolean {
  return focus.lit === null || focus.lit.has(index);
}

function linkAlpha(focus: SceneFocus, a: number, b: number): number {
  if (focus.lit === null) return 0.3;
  if (focus.lit.has(a) && focus.lit.has(b)) return 0.66;
  return 0.06;
}

/* ---------------------------------------------------------------- 绘制 */

function pillText(node: ViewNode): string {
  const raw = node.kind === 'tag' ? '#' + node.label : node.label;
  return raw.length > 16 ? raw.slice(0, 16) + '…' : raw;
}

function drawLabel(ctx: CanvasRenderingContext2D, node: ViewNode, pos: Point, hovered: boolean, width: number): void {
  const text = pillText(node);
  ctx.font = (hovered ? '600 11px ' : '11px ') + 'system-ui, sans-serif';
  const w = ctx.measureText(text).width + 12;
  const left = pos.x > width / 2;
  const x = left ? pos.x - node.r - 6 - w : pos.x + node.r + 6;
  const y = pos.y - 9;
  ctx.beginPath();
  ctx.roundRect(x, y, w, 18, 9);
  ctx.fillStyle = hovered ? 'rgba(46, 74, 150, 0.94)' : LABEL_BG;
  ctx.fill();
  ctx.strokeStyle = hovered ? 'rgba(150, 180, 255, 0.55)' : LABEL_BORDER;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = hovered ? '#ffffff' : LABEL_TEXT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 6, y + 9.5);
}

function drawNode(ctx: CanvasRenderingContext2D, node: ViewNode, pos: Point, alpha: number, hovered: boolean): void {
  const meta = GROUP_META[node.group];
  const scale = node.r / SPRITE_CORE;
  const size = SPRITE_SIZE * scale * (hovered ? 1.12 : 1);
  ctx.globalAlpha = alpha;
  ctx.drawImage(ballSprite(meta.color), pos.x - size / 2, pos.y - size / 2, size, size);
  if (hovered) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, node.r + 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** 画整幅场景：背景星点 → 连线 → 球体 → 标签 */
export function paintScene(
  ctx: CanvasRenderingContext2D,
  model: GraphModel,
  size: SceneSize,
  focus: SceneFocus,
  points: Point[],
  timeMs: number,
): void {
  ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
  ctx.clearRect(0, 0, size.w, size.h);

  // 背景星点
  const t = timeMs / 1000;
  ctx.fillStyle = '#ffffff';
  for (const star of starsOf(size.w, size.h)) {
    ctx.globalAlpha = 0.06 + 0.16 * (0.5 + 0.5 * Math.sin(t * star.speed + star.phase));
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 连线
  for (const link of model.links) {
    const a = points[link.a];
    const b = points[link.b];
    if (!a || !b) continue;
    ctx.strokeStyle = LINK_COLOR;
    ctx.globalAlpha = linkAlpha(focus, link.a, link.b);
    ctx.lineWidth = focus.lit !== null && focus.lit.has(link.a) && focus.lit.has(link.b) ? 1.4 : 1;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    const mid = curvePoint(a, b, link.bend, 0.5);
    ctx.quadraticCurveTo(mid.x, mid.y, b.x, b.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 球体：资料节点带光环描边，关键词节点更小更暗
  model.nodes.forEach((node, i) => {
    const pos = points[i];
    if (!pos) return;
    const lit = isLit(focus, i);
    const hovered = i === focus.hoverIndex;
    drawNode(ctx, node, pos, lit ? (hovered ? 1 : 0.92) : 0.13, hovered);
    if (node.kind === 'doc' && lit) {
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, node.r + 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  });

  // 标签：资料节点常驻，关键词节点悬停才出（避免画面被标签淹没）；
  // 资料一多时只给前 10 个出标签，剩下的悬停才显示，避免满屏黑字叠字
  const docIdx = model.nodes.map((n, i) => (n.kind === 'doc' ? i : -1)).filter((i) => i >= 0);
  const labelSet = new Set(docIdx.slice(0, Math.min(docIdx.length, 10)));
  model.nodes.forEach((node, i) => {
    const pos = points[i];
    if (!pos) return;
    const hovered = i === focus.hoverIndex;
    if (!isLit(focus, i)) return;
    if (hovered || labelSet.has(i)) drawLabel(ctx, node, pos, hovered, size.w);
  });
}

/** 画动态层：沿关联流动的光点（带一点拖尾） */
export function paintFlow(
  ctx: CanvasRenderingContext2D,
  model: GraphModel,
  size: SceneSize,
  focus: SceneFocus,
  points: Point[],
  timeMs: number,
): void {
  ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
  const speed = 0.00013;
  for (const link of model.links) {
    const a = points[link.a];
    const b = points[link.b];
    if (!a || !b) continue;
    if (linkAlpha(focus, link.a, link.b) < 0.2) continue;
    const head = (link.flow + timeMs * speed) % 1;
    for (let k = 0; k < 3; k += 1) {
      const t = (head - k * 0.06 + 1) % 1;
      const p = curvePoint(a, b, link.bend, t);
      ctx.globalAlpha = 0.9 - k * 0.28;
      ctx.fillStyle = FLOW_COLOR;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2 - k * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}
