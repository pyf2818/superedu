/**
 * 知识图谱布局：一次算好静态锚点，之后每个节点按自己的相位缓慢漂移；
 * 关键词节点绕所属资料公转 —— 球会动，但不会像之前那样被力推着抖。
 */
import type { GraphGroup, GraphLink, GraphNode } from './graph-data.ts';

export type GraphMode = 'star' | 'cluster';

export interface ViewNode {
  id: string;
  label: string;
  kind: 'doc' | 'tag';
  group: GraphGroup;
  refId: string;
  weight: number;
  r: number;
  /** 静态锚点：漂移围绕它发生 */
  x: number;
  y: number;
  hx: number;
  hy: number;
  /** 漂移参数：绕锚点的缓慢摆动 */
  drift: { amp: number; freq: number; phase: number };
  /** 关键词节点：绕父资料公转 */
  orbit?: { parent: number; radius: number; angle: number; speed: number };
}

export interface ViewLink { a: number; b: number; flow: number; bend: number }

export interface GraphModel {
  nodes: ViewNode[];
  links: ViewLink[];
  neighbors: Map<number, Set<number>>;
}

export interface Point { x: number; y: number }

const PAD = 26;
const RELAX_STEPS = 36;

/** 字符串 → 稳定的 0~1 随机数：同一份图每次打开抖动一致，不闪来闪去 */
function hash01(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

/** 文档节点排布：关联星图铺成一圈；主题簇按网格分格，每份资料自带一簇 */
function docPositions(count: number, w: number, h: number, mode: GraphMode): Point[] {
  const out: Point[] = [];
  if (mode === 'cluster') {
    const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
    const rows = Math.max(1, Math.ceil(count / cols));
    for (let i = 0; i < count; i += 1) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      out.push({ x: ((col + 0.5) / cols) * (w - PAD * 2) + PAD, y: ((row + 0.5) / rows) * (h - PAD * 2 - 10) + PAD + 6 });
    }
    return out;
  }
  if (count === 1) return [{ x: w / 2, y: h / 2 }];
  const big = count > 24;
  const radius = Math.max(70, Math.min(w, h) * (big ? 0.46 : 0.34));
  for (let i = 0; i < count; i += 1) {
    // 多文件时拆两圈同心环：单圈 40+ 个球会挤成一坨
    const ring = big ? i % 2 : 0;
    const total = big ? Math.ceil(count / 2) : count;
    const at = big ? Math.floor(i / 2) : i;
    const angle = (Math.PI * 2 * at) / Math.max(1, total) - Math.PI / 2 + ring * 0.05;
    const rr = ring ? radius * 0.66 : radius;
    out.push({ x: w / 2 + Math.cos(angle) * rr, y: h / 2 + Math.sin(angle) * rr });
  }
  return out;
}

function makeNode(node: GraphNode, x: number, y: number): ViewNode {
  const r = node.kind === 'doc'
    ? 6 + Math.min(5, node.weight * 2)
    : 3.5 + Math.min(2.5, node.weight);
  const seed = hash01(node.id);
  return {
    id: node.id,
    label: node.label,
    kind: node.kind,
    group: node.group,
    refId: node.refId,
    weight: node.weight,
    r,
    x,
    y,
    hx: x,
    hy: y,
    // 幅度 4~11px、周期 12~26s：慢到像呼吸，快到一眼能看出在动
    drift: { amp: 4 + seed * 7, freq: 0.24 + seed * 0.3, phase: seed * Math.PI * 2 },
  };
}

/** 关键词：放在父资料周围，记下轨道参数，之后绕着转 */
function placeTags(
  tags: GraphNode[],
  parent: ViewNode | undefined,
  parentIndex: number,
  view: ViewNode[],
  w: number,
  h: number,
  mode: GraphMode,
): void {
  const px = parent?.x ?? w / 2;
  const py = parent?.y ?? h / 2;
  const baseAngle = parent ? Math.atan2(parent.y - h / 2, parent.x - w / 2) : 0;
  tags.forEach((tag, i) => {
    const angle = baseAngle + (Math.PI * 2 * i) / Math.max(1, tags.length);
    const radius = (mode === 'cluster' ? 30 : 42) + (i % 2) * 18 + (i % 3) * 5;
    const x = Math.min(w - PAD, Math.max(PAD, px + Math.cos(angle) * radius));
    const y = Math.min(h - PAD, Math.max(PAD, py + Math.sin(angle) * radius));
    const node = makeNode(tag, x, y);
    const seed = hash01(tag.id);
    node.orbit = {
      parent: parentIndex,
      radius,
      angle,
      // 一半顺时针一半逆时针，避免整圈同向转显得机械
      speed: (0.16 + seed * 0.22) * (i % 2 === 0 ? 1 : -1),
    };
    view.push(node);
  });
}

/** 轻度径向松弛：只解决节点重叠，不引入任何持续的外力 */
function relax(view: ViewNode[], w: number, h: number): void {
  for (let step = 0; step < RELAX_STEPS; step += 1) {
    for (let i = 0; i < view.length; i += 1) {
      const a = view[i];
      if (!a) continue;
      for (let j = i + 1; j < view.length; j += 1) {
        const b = view[j];
        if (!b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        const min = a.r + b.r + 14;
        if (dist >= min) continue;
        const push = ((min - dist) / dist) * 0.5;
        a.x -= dx * push;
        a.y -= dy * push;
        b.x += dx * push;
        b.y += dy * push;
      }
    }
    for (const node of view) {
      node.x += (node.hx - node.x) * 0.04;
      node.y += (node.hy - node.y) * 0.04;
      node.x = Math.min(w - PAD, Math.max(PAD, node.x));
      node.y = Math.min(h - PAD, Math.max(PAD, node.y));
    }
  }
  for (const node of view) {
    node.hx = node.x;
    node.hy = node.y;
  }
}

export function layoutGraph(nodes: GraphNode[], links: GraphLink[], width: number, height: number, mode: GraphMode): GraphModel {
  const w = Math.max(240, width);
  const h = Math.max(220, height);
  const docs = nodes.filter((n) => n.kind === 'doc');
  const spots = docPositions(docs.length, w, h, mode);
  const view: ViewNode[] = [];
  const indexOf = new Map<string, ViewNode>();
  docs.forEach((doc, i) => {
    const spot = spots[i] ?? { x: w / 2, y: h / 2 };
    const node = makeNode(doc, spot.x, spot.y);
    indexOf.set(doc.id, node);
    view.push(node);
  });
  const byParent = new Map<string, GraphNode[]>();
  for (const tag of nodes.filter((n) => n.kind === 'tag')) {
    const list = byParent.get(tag.refId) ?? [];
    list.push(tag);
    byParent.set(tag.refId, list);
  }
  byParent.forEach((tags, refId) => {
    const parent = indexOf.get('doc:' + refId);
    const parentIndex = parent ? view.indexOf(parent) : -1;
    if (parentIndex < 0) return;
    placeTags(tags, parent, parentIndex, view, w, h, mode);
  });
  relax(view, w, h);

  const indexById = new Map<string, number>();
  view.forEach((node, i) => indexById.set(node.id, i));
  const neighbors = new Map<number, Set<number>>();
  const viewLinks: ViewLink[] = [];
  links.forEach((link, i) => {
    const ai = indexById.get(link.a) ?? indexById.get('doc:' + link.a);
    const bi = indexById.get(link.b) ?? indexById.get('doc:' + link.b);
    if (ai === undefined || bi === undefined) return;
    // 弧度：每条连线微微拱起，交替方向，图看起来有层次而不是一堆直棍
    const bend = (i % 2 === 0 ? 1 : -1) * 0.14;
    viewLinks.push({ a: ai, b: bi, flow: (ai * 37 + bi * 19) % 100 / 100, bend });
    const sa = neighbors.get(ai) ?? new Set<number>();
    sa.add(bi);
    neighbors.set(ai, sa);
    const sb = neighbors.get(bi) ?? new Set<number>();
    sb.add(ai);
    neighbors.set(bi, sb);
  });
  return { nodes: view, links: viewLinks, neighbors };
}

/**
 * 某一时刻所有节点的位置：绘制、连线流动、鼠标命中都用这一份，
 * 三者对不上就会出现「点在球上却没反应」。
 */
export function positionsAt(model: GraphModel, tSec: number): Point[] {
  const out: Point[] = new Array(model.nodes.length);
  for (let i = 0; i < model.nodes.length; i += 1) {
    const node = model.nodes[i];
    if (!node) continue;
    const d = node.drift;
    if (node.orbit) {
      const parent = out[node.orbit.parent];
      if (parent) {
        const a = node.orbit.angle + tSec * node.orbit.speed;
        out[i] = { x: parent.x + Math.cos(a) * node.orbit.radius, y: parent.y + Math.sin(a) * node.orbit.radius };
        continue;
      }
    }
    out[i] = {
      x: node.hx + Math.sin(tSec * d.freq + d.phase) * d.amp,
      y: node.hy + Math.cos(tSec * d.freq * 0.83 + d.phase * 1.7) * d.amp * 0.8,
    };
  }
  return out;
}
