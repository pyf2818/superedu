/**
 * 知识图谱布局：一次性算出节点的最终位置（确定性排布 + 少量松弛），之后不再逐帧挪动节点。
 * 之前节点每帧都被相位力推着走、阻尼又小，看起来一直在抖；现在只有连线上的光点在动。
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
  x: number;
  y: number;
  /** 松弛的锚点：节点被邻居推开后会被轻轻拉回原位 */
  hx: number;
  hy: number;
}

export interface ViewLink { a: number; b: number; flow: number }

export interface GraphModel {
  nodes: ViewNode[];
  links: ViewLink[];
  neighbors: Map<number, Set<number>>;
}

interface Point { x: number; y: number }

const PAD = 26;
const RELAX_STEPS = 36;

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
  const radius = Math.max(70, Math.min(w, h) * 0.34);
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / Math.max(1, count) - Math.PI / 2;
    out.push({ x: w / 2 + Math.cos(angle) * radius, y: h / 2 + Math.sin(angle) * radius });
  }
  return out;
}

function makeNode(node: GraphNode, x: number, y: number): ViewNode {
  const r = node.kind === 'doc'
    ? 6 + Math.min(5, node.weight * 2)
    : 3.5 + Math.min(2.5, node.weight);
  return { id: node.id, label: node.label, kind: node.kind, group: node.group, refId: node.refId, weight: node.weight, r, x, y, hx: x, hy: y };
}

function placeTags(tags: GraphNode[], parent: ViewNode | undefined, view: ViewNode[], w: number, h: number, mode: GraphMode): void {
  const px = parent?.x ?? w / 2;
  const py = parent?.y ?? h / 2;
  const baseAngle = parent ? Math.atan2(parent.y - h / 2, parent.x - w / 2) : 0;
  tags.forEach((tag, i) => {
    const angle = baseAngle + (Math.PI * 2 * i) / Math.max(1, tags.length);
    const dist = (mode === 'cluster' ? 30 : 40) + (i % 2) * 16 + (i % 3) * 4;
    const x = Math.min(w - PAD, Math.max(PAD, px + Math.cos(angle) * dist));
    const y = Math.min(h - PAD, Math.max(PAD, py + Math.sin(angle) * dist));
    view.push(makeNode(tag, x, y));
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
  for (const [refId, tags] of byParent) placeTags(tags, indexOf.get('doc:' + refId), view, w, h, mode);
  relax(view, w, h);

  const indexById = new Map<string, number>();
  view.forEach((node, i) => indexById.set(node.id, i));
  const neighbors = new Map<number, Set<number>>();
  const viewLinks: ViewLink[] = [];
  for (const link of links) {
    const ai = indexById.get(link.a) ?? indexById.get('doc:' + link.a);
    const bi = indexById.get(link.b) ?? indexById.get('doc:' + link.b);
    if (ai === undefined || bi === undefined) continue;
    viewLinks.push({ a: ai, b: bi, flow: (ai * 37 + bi * 19) % 100 / 100 });
    const sa = neighbors.get(ai) ?? new Set<number>();
    sa.add(bi);
    neighbors.set(ai, sa);
    const sb = neighbors.get(bi) ?? new Set<number>();
    sb.add(ai);
    neighbors.set(bi, sb);
  }
  return { nodes: view, links: viewLinks, neighbors };
}
