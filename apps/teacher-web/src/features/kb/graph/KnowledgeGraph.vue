<!--
  知识图谱：关联星图 / 主题簇两态 + 类型筛选 + 搜索高亮。
   - 节点持续缓慢漂移，关键词绕所属资料公转：球会动，但位置算得准、点得中；
   - 悬停高亮邻居，其余压暗；点击节点把资料抛给右侧抽屉看全文。
-->
<template>
  <div class="kg">
    <div class="kg__top">
      <span class="kg__stats">{{ stats }}{{ loading ? ' · 正在抽取…' : '' }}</span>
      <div class="kg__seg" role="tablist" aria-label="图谱视图">
        <button type="button" role="tab" class="kg__segbtn" :class="{ 'is-on': mode === 'star' }" :aria-selected="mode === 'star'" @click="mode = 'star'">关联星图</button>
        <button type="button" role="tab" class="kg__segbtn" :class="{ 'is-on': mode === 'cluster' }" :aria-selected="mode === 'cluster'" @click="mode = 'cluster'">主题簇</button>
      </div>
      <input v-model="query" class="kg__search" placeholder="搜索节点，命中的会亮起来…" />
      <button type="button" class="kg__reload" :disabled="loading" @click="emit('reload')">重新布局</button>
    </div>

    <div class="kg__chips">
      <button type="button" class="kg__chip" :class="{ 'is-on': group === 'all' }" @click="group = 'all'">全部类型</button>
      <button v-for="g in presentGroups" :key="g.key" type="button" class="kg__chip" :class="{ 'is-on': group === g.key }" @click="group = g.key">
        {{ g.label }} {{ g.count }}
      </button>
    </div>

    <div ref="stage" class="kg__stage">
      <canvas ref="canvas" class="kg__canvas" @click="onClick" @mousemove="onMove" @mouseleave="hover = null" />
      <div class="kg__legend">
        <span v-for="g in presentGroups" :key="g.key"><i class="kg__dot" :style="{ background: g.color }" />{{ g.label }}</span>
        <span class="kg__hint">球体缓慢漂移，关键词绕资料公转；悬停高亮邻居，点击看详情</span>
      </div>
      <p v-if="hoverTip" class="kg__tip" :style="{ left: hoverTip.x + 'px', top: hoverTip.y + 'px' }">{{ hoverTip.label }}</p>
      <div v-if="!nodes.length" class="kg__empty">还没有可成图的知识点：先「加入检索」几份资料，这里会按关键词连成一张图。</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { GraphGroup, GraphLink, GraphNode } from './graph-data.ts';
import { layoutGraph, positionsAt, type GraphModel, type GraphMode, type Point } from './graph-layout.ts';
import { GROUP_META, paintFlow, paintScene, type SceneSize } from './graph-paint.ts';

const props = withDefaults(defineProps<{ nodes: GraphNode[]; links: GraphLink[]; loading?: boolean }>(), { loading: false });
const emit = defineEmits<{ pick: [node: GraphNode]; reload: [] }>();

const stage = ref<HTMLDivElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const mode = ref<GraphMode>('star');
const group = ref<GraphGroup | 'all'>('all');
const query = ref('');
const hover = ref<{ index: number; x: number; y: number } | null>(null);
const modelRef = shallowRef<GraphModel>({ nodes: [], links: [], neighbors: new Map() });

let ctx: CanvasRenderingContext2D | null = null;
let size: SceneSize = { w: 0, h: 0, dpr: 1 };
let raf = 0;
/** 最近一帧的节点位置：鼠标命中要跟画出来的一致 */
let framePoints: Point[] = [];

const stats = computed(() => modelRef.value.nodes.length + ' 个节点 · ' + modelRef.value.links.length + ' 条关联');

/** 当前数据里实际出现的节点类型（带数量），图例与筛选共用同一份 */
const presentGroups = computed(() => {
  const counts = new Map<GraphGroup, number>();
  for (const node of props.nodes) counts.set(node.group, (counts.get(node.group) ?? 0) + 1);
  return [...counts.entries()].map(([key, count]) => ({ key, count, ...GROUP_META[key] }));
});

/** 提示贴在鼠标旁边：节点一直在动，标签跟着球走反而晃眼 */
const hoverTip = computed(() => {
  const h = hover.value;
  const node = h ? modelRef.value.nodes[h.index] : undefined;
  return node && h ? { label: node.kind === 'tag' ? '#' + node.label : node.label, x: h.x, y: h.y - 16 } : null;
});

/** 亮起集合：悬停优先（节点 + 邻居）；否则按类型筛选与搜索取交集；都没有就全亮 */
const focus = computed<Set<number> | null>(() => {
  const h = hover.value;
  if (h) {
    const set = new Set<number>([h.index]);
    for (const n of modelRef.value.neighbors.get(h.index) ?? []) set.add(n);
    return set;
  }
  const q = query.value.trim().toLowerCase();
  if (group.value === 'all' && !q) return null;
  const set = new Set<number>();
  modelRef.value.nodes.forEach((node, i) => {
    if (group.value !== 'all' && node.group !== group.value) return;
    if (q && !node.label.toLowerCase().includes(q)) return;
    set.add(i);
  });
  return set;
});

const focusState = computed(() => ({ lit: focus.value, hoverIndex: hover.value?.index ?? -1 }));

function build(): void {
  const box = stage.value;
  const cv = canvas.value;
  if (!box || !cv) return;
  const { width, height } = box.getBoundingClientRect();
  if (width < 10 || height < 10) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  size = { w: width, h: height, dpr };
  cv.width = Math.round(width * dpr);
  cv.height = Math.round(height * dpr);
  cv.style.width = width + 'px';
  cv.style.height = height + 'px';
  ctx = cv.getContext('2d');
  modelRef.value = layoutGraph(props.nodes, props.links, width, height, mode.value);
}

function frame(now: number): void {
  const cv = canvas.value;
  if (ctx && cv) {
    const model = modelRef.value;
    framePoints = positionsAt(model, now / 1000);
    paintScene(ctx, model, size, focusState.value, framePoints, now);
    paintFlow(ctx, model, size, focusState.value, framePoints, now);
  }
  raf = requestAnimationFrame(frame);
}

/** 命中判定用最近一帧的位置：球在动，判定必须跟着动 */
function near(event: MouseEvent): number {
  const cv = canvas.value;
  if (!cv) return -1;
  const rect = cv.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  let best = -1;
  let bestDist = Infinity;
  modelRef.value.nodes.forEach((node, i) => {
    const pos = framePoints[i];
    if (!pos) return;
    const d = Math.hypot(pos.x - x, pos.y - y);
    if (d <= node.r + 10 && d < bestDist) { best = i; bestDist = d; }
  });
  return best;
}

function onMove(event: MouseEvent): void {
  const index = near(event);
  if (index < 0) { hover.value = null; return; }
  const rect = canvas.value?.getBoundingClientRect();
  hover.value = rect ? { index, x: event.clientX - rect.left, y: event.clientY - rect.top } : { index, x: 0, y: 0 };
}

function onClick(event: MouseEvent): void {
  const node = modelRef.value.nodes[near(event)];
  if (!node) return;
  emit('pick', { id: node.id, label: node.label, kind: node.kind, group: node.group, refId: node.refId, weight: 1 });
}

let observed: ResizeObserver | null = null;

onMounted(() => {
  build();
  raf = requestAnimationFrame(frame);
  observed = new ResizeObserver(() => build());
  if (stage.value) observed.observe(stage.value);
});

watch(() => [props.nodes, props.links, mode.value], () => build());

onBeforeUnmount(() => {
  cancelAnimationFrame(raf);
  observed?.disconnect();
});
</script>

<style scoped>
/* 画布固定深色底：与参考设计一致，节点发光在深色上更清晰，也不随浅色主题变浑浊 */
.kg { display: flex; flex-direction: column; gap: 8px; width: 100%; flex: 1 1 0; min-height: 360px; }
.kg__top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.kg__stats { font-size: var(--font-size-xs); color: var(--color-text-secondary); white-space: nowrap; }
.kg__seg { display: inline-flex; padding: 2px; border: 1px solid var(--color-border); border-radius: var(--radius-full); background: var(--color-bg-elevated); }
.kg__segbtn { height: 24px; padding: 0 12px; border: 0; border-radius: var(--radius-full); background: transparent; color: var(--color-text-tertiary); font-size: var(--font-size-xs); cursor: pointer; }
.kg__segbtn.is-on { background: #2a3556; color: #dbe4ff; font-weight: var(--font-weight-medium); }
.kg__search { flex: 1 1 180px; min-width: 120px; height: 28px; padding: 0 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-bg-elevated); color: var(--color-text-primary); font-size: var(--font-size-xs); }
.kg__search:focus { outline: none; border-color: var(--color-primary); }
.kg__reload { height: 28px; padding: 0 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-bg); color: var(--color-text-secondary); font-size: var(--font-size-xs); cursor: pointer; white-space: nowrap; }
.kg__reload:hover:not(:disabled) { border-color: var(--color-primary); color: var(--color-primary); }
.kg__reload:disabled { opacity: .5; cursor: not-allowed; }
.kg__chips { display: flex; flex-wrap: wrap; gap: 6px; }
.kg__chip { height: 24px; padding: 0 10px; border: 1px solid var(--color-border); border-radius: var(--radius-full); background: var(--color-bg-elevated); color: var(--color-text-secondary); font-size: 11px; cursor: pointer; }
.kg__chip:hover { border-color: var(--color-border-strong); color: var(--color-text-primary); }
.kg__chip.is-on { border-color: var(--color-primary); background: var(--color-primary-soft); color: var(--color-primary); font-weight: var(--font-weight-medium); }
.kg__stage {
  position: relative; flex: 1 1 auto; min-height: 300px; overflow: hidden;
  border: 1px solid #1e2a4a; border-radius: var(--radius-md);
  background:
    radial-gradient(80% 60% at 22% 18%, rgba(64, 104, 220, .16) 0%, rgba(10, 17, 36, 0) 60%),
    radial-gradient(70% 55% at 82% 78%, rgba(150, 90, 220, .12) 0%, rgba(10, 17, 36, 0) 62%),
    radial-gradient(120% 90% at 50% 40%, #101a33 0%, #0a1124 55%, #070c1a 100%);
  box-shadow: inset 0 0 60px rgba(6, 11, 26, .9);
}
.kg__canvas { display: block; width: 100%; height: 100%; cursor: pointer; }
.kg__legend { position: absolute; left: 12px; bottom: 10px; right: 12px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; font-size: 11px; color: #a9b8dd; pointer-events: none; }
.kg__dot { display: inline-block; width: 8px; height: 8px; margin-right: 4px; border-radius: 50%; }
.kg__hint { margin-left: auto; color: #7f8db3; }
.kg__tip { position: absolute; padding: 2px 7px; font-size: 11px; color: #ffffff; background: rgba(20, 32, 66, 0.95); border: 1px solid rgba(120, 150, 255, 0.4); border-radius: var(--radius-xs); transform: translate(-50%, -100%); pointer-events: none; white-space: nowrap; }
.kg__empty { position: absolute; inset: 0; display: grid; place-items: center; padding: 20px; font-size: var(--font-size-sm); color: #8fa0c8; text-align: center; }
</style>
