/**
 * 知识图谱绘制：静态层（连线 + 发光节点 + 胶囊标签）只在悬停/筛选变化时重画；
 * 每帧只往主画布上叠一层沿连线流动的光点，节点本身完全静止。
 */
import type { GraphGroup } from './graph-data.ts';
import type { GraphModel, ViewNode } from './graph-layout.ts';

export const GROUP_META: Record<GraphGroup, { label: string; color: string }> = {
  material: { label: '素材', color: '#4c8dff' },
  article: { label: '文章', color: '#9b7bff' },
  news: { label: '资讯', color: '#ff9f43' },
  file: { label: '本地文件', color: '#2dd4bf' },
  tag: { label: '标签', color: '#94a3b8' },
};

export interface SceneSize { w: number; h: number; dpr: number }

export interface SceneFocus {
  /** 亮起的节点下标；null = 全部正常亮度 */
  lit: Set<number> | null;
  hoverIndex: number;
}

const LINK_COLOR = '#5b7cff';
const FLOW_COLOR = '#8fb4ff';
const LABEL_BG = 'rgba(8, 13, 28, 0.82)';
const LABEL_BORDER = 'rgba(120, 150, 255, 0.28)';
const LABEL_TEXT = '#dbe4ff';

function isLit(focus: SceneFocus, index: number): boolean {
  return focus.lit === null || focus.lit.has(index);
}

function linkAlpha(focus: SceneFocus, a: number, b: number): number {
  if (focus.lit === null) return 0.26;
  return focus.lit.has(a) && focus.lit.has(b) ? 0.62 : 0.07;
}

function pillText(node: ViewNode): string {
  const raw = node.kind === 'tag' ? '#' + node.label : node.label;
  return raw.length > 18 ? raw.slice(0, 18) + '…' : raw;
}

function drawLabel(ctx: CanvasRenderingContext2D, node: ViewNode, hovered: boolean, left: boolean): void {
  const text = pillText(node);
  ctx.font = (node.kind === 'doc' || hovered ? '600 11px ' : '11px ') + 'system-ui, sans-serif';
  const tw = ctx.measureText(text).width;
  const w = tw + 10;
  const x = left ? node.x - node.r - 6 - w : node.x + node.r + 6;
  const y = node.y - 9;
  ctx.beginPath();
  ctx.roundRect(x, y, w, 18, 9);
  ctx.fillStyle = hovered ? 'rgba(40, 70, 150, 0.92)' : LABEL_BG;
  ctx.fill();
  ctx.strokeStyle = LABEL_BORDER;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = hovered ? '#ffffff' : LABEL_TEXT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 5, y + 9.5);
}

function drawNode(ctx: CanvasRenderingContext2D, node: ViewNode, alpha: number, hovered: boolean): void {
  const meta = GROUP_META[node.group];
  ctx.globalAlpha = alpha;
  ctx.shadowColor = meta.color;
  ctx.shadowBlur = hovered ? 22 : node.kind === 'doc' ? 14 : 8;
  ctx.fillStyle = meta.color;
  ctx.beginPath();
  ctx.arc(node.x, node.y, node.r + (hovered ? 2 : 0), 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  if (hovered) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(node.x, node.y, node.r + 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** 画静态层：连线、节点、标签 */
export function paintScene(ctx: CanvasRenderingContext2D, model: GraphModel, size: SceneSize, focus: SceneFocus): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, Math.round(size.w * size.dpr), Math.round(size.h * size.dpr));
  ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
  for (const link of model.links) {
    const a = model.nodes[link.a];
    const b = model.nodes[link.b];
    if (!a || !b) continue;
    ctx.strokeStyle = LINK_COLOR;
    ctx.globalAlpha = linkAlpha(focus, link.a, link.b);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  model.nodes.forEach((node, i) => {
    const alpha = isLit(focus, i) ? 1 : 0.16;
    drawNode(ctx, node, alpha, i === focus.hoverIndex);
    // 标签朝画布外侧摆：节点在左半边就往左伸，减少中心区标签互相压住
    if (isLit(focus, i)) drawLabel(ctx, node, i === focus.hoverIndex, node.x > size.w / 2);
  });
  ctx.globalAlpha = 1;
}

/** 画动态层：沿关联流动的光点（不改变任何节点位置） */
export function paintFlow(ctx: CanvasRenderingContext2D, model: GraphModel, size: SceneSize, focus: SceneFocus, timeMs: number): void {
  ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
  const speed = 0.00016;
  for (const link of model.links) {
    const a = model.nodes[link.a];
    const b = model.nodes[link.b];
    if (!a || !b) continue;
    const t = (link.flow + timeMs * speed) % 1;
    if (linkAlpha(focus, link.a, link.b) < 0.2) continue;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    ctx.globalAlpha = 0.95;
    ctx.shadowColor = FLOW_COLOR;
    ctx.shadowBlur = 8;
    ctx.fillStyle = FLOW_COLOR;
    ctx.beginPath();
    ctx.arc(x, y, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}
