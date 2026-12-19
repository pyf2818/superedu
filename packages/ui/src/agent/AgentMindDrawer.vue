<!-- Agent 档案：灵魂设定 / 技能 / 工作流 / 记忆地图，四块都按 agentId 分开存 -->
<template>
  <div v-if="agentId" class="mind" role="dialog" aria-label="Agent 档案">
    <div class="mind__scrim" @click="closeMind()" />
    <aside class="mind__panel" :style="{ width: 'min(' + panelPx + 'px, 94vw)' }">
      <PaneResizeHandle v-model:width="panelPx" class="mind__handle"
        storage-key="superedu:agent-mind-width" :min="360" :max="760" :initial="460"
        edge="left" label="调整 Agent 档案宽度" />
      <header class="mind__head">
        <div>
          <strong class="mind__title">{{ MIND_AGENT_NAMES[agentId] }}</strong>
          <span class="mind__sub">灵魂设定 · 工作经验 · 记忆 · 技能</span>
        </div>
        <button type="button" class="mind__x" title="关闭" @click="closeMind()">×</button>
      </header>

      <nav class="mind__tabs">
        <button v-for="t in TABS" :key="t.key" type="button" class="mind__tab" :class="{ 'is-on': tab === t.key }" @click="tab = t.key">{{ t.label }}</button>
      </nav>

      <div v-if="tab === 'soul'" class="mind__body">
        <label class="mind__f"><span><input v-model="soulForm.enabled" type="checkbox" /> 注入这个 Agent 的灵魂设定</span></label>
        <label class="mind__f"><span>角色定位</span><textarea v-model="soulForm.role" class="mind__area" rows="3" /></label>
        <label class="mind__f"><span>适用范围（管什么、转给谁）</span><textarea v-model="soulForm.scope" class="mind__area" rows="3" /></label>
        <label class="mind__f"><span>能力清单（能用哪些手段、出什么产物）</span><textarea v-model="soulForm.abilities" class="mind__area" rows="3" /></label>
        <label class="mind__f"><span>说话风格</span><textarea v-model="soulForm.style" class="mind__area" rows="2" /></label>
        <label class="mind__f"><span>边界（不做什么）</span><textarea v-model="soulForm.boundary" class="mind__area" rows="2" /></label>
        <button type="button" class="mind__btn mind__btn--primary" @click="saveSoul">保存灵魂设定</button>
        <p v-if="notice" class="mind__note">{{ notice }}</p>
      </div>

      <div v-else-if="tab === 'experiences'" class="mind__body">
        <div class="mind__bar"><span>工作经验 · {{ mind.experiences.length }} 条</span></div>
        <article v-for="item in mind.experiences" :key="item.id" class="mind__card"><p>{{ item.text }}</p><small>可靠度 {{ Math.round(item.strength * 100) }}% · {{ new Date(item.at).toLocaleString() }}</small></article>
        <p v-if="!mind.experiences.length" class="mind__note">同类任务完成两次后才会形成经验，避免一次偶然结果被当成规律。</p>
      </div>

      <div v-else-if="tab === 'memories'" class="mind__body">
        <div class="mind__bar"><span>真实记忆 · {{ mind.memories.length }} 条</span><button class="mind__btn" type="button" @click="loadContext">查看实际注入</button></div>
        <pre v-if="contextText" class="mind__context">{{ contextText }}</pre>
        <article v-for="memory in mind.memories" :key="memory.id" class="mind__card"><strong>{{ memory.title }}</strong><p>{{ memory.summary }}</p><button v-if="!memory.id.startsWith('lesson-')" class="mind__btn mind__btn--sm" type="button" @click="removeMemory(memory.id)">删除</button></article>
        <p v-if="mindError" class="mind__note">{{ mindError }}</p>
      </div>

      <div v-else-if="tab === 'skills'" class="mind__body">
        <div class="mind__bar">
          <span>技能库 · {{ mind.skills.length }} 个</span>
          <button type="button" class="mind__btn" @click="startBuilder('skill')">+ 新技能</button>
        </div>
        <article v-for="s in mind.skills" :key="s.id" class="mind__card">
          <div class="mind__cardTop"><strong>{{ s.name }}</strong><em v-if="s.builtin">内置</em></div>
          <p>{{ s.desc }}</p>
          <div class="mind__cardFoot">
            <button type="button" class="mind__btn mind__btn--sm" @click="useSkill(s)">插入输入框</button>
            <button v-if="!s.builtin" type="button" class="mind__btn mind__btn--sm" @click="removeSkill(agentId, s.id)">删除</button>
          </div>
        </article>
      </div>

      <div v-else-if="tab === 'workflows'" class="mind__body">
        <div class="mind__bar">
          <span>工作流 · {{ mind.workflows.length }} 个</span>
          <button type="button" class="mind__btn" @click="startBuilder('workflow')">+ 新工作流</button>
        </div>
        <article v-for="w in mind.workflows" :key="w.id" class="mind__card">
          <div class="mind__cardTop"><strong>{{ w.name }}</strong><em v-if="w.builtin">内置</em></div>
          <p>{{ w.goal }}</p>
          <ol><li v-for="(step, i) in w.steps" :key="i">{{ step }}</li></ol>
          <div class="mind__cardFoot">
            <button type="button" class="mind__btn mind__btn--sm" @click="useWorkflow(w)">插入输入框</button>
            <button v-if="!w.builtin" type="button" class="mind__btn mind__btn--sm" @click="removeWorkflow(agentId, w.id)">删除</button>
          </div>
        </article>
        <p v-if="!mind.workflows.length" class="mind__note">还没有工作流，点右上角新建一个。</p>
      </div>

      <ExpertTeamPanel v-else-if="tab === 'team'" :platform="agentId ? platformOf(agentId) : 'general'" class="mind__body" />

      <div v-else class="mind__body mind__body--map">
        <div class="mind__bar"><span>记忆地图 · {{ mind.memories.length }} 条记忆</span></div>
        <canvas ref="cvs" class="mind__map" @click="onMapClick" />
        <p v-if="picked" class="mind__pick"><strong>{{ picked }}</strong></p>
        <p v-if="!mind.memories.length" class="mind__note">还没有沉淀下来的记忆。每跑完一次对话，这里会长出一颗新节点。</p>
      </div>
    </aside>
  </div>

</template>

<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue';
import PaneResizeHandle from '../layout/PaneResizeHandle.vue';
import ExpertTeamPanel from './ExpertTeamPanel.vue';
import {
  customExperts, loadExperts,
} from './expert-team.ts';
import {
  platformOf, MIND_AGENT_NAMES, closeMind, ensureMind, mindOpen, mindError, openBuilder, removeSkill, removeWorkflow, setSoul, forgetMemory, type AgentMind,
} from './agent-mind.ts';

import { agentMinds, type MindPlatform } from '@superedu/sdk';
const TABS = [
  { key: 'soul', label: '灵魂设定' },
  { key: 'team', label: '专家团' },
  { key: 'skills', label: '技能' },
  { key: 'workflows', label: '工作流' },
  { key: 'experiences', label: '工作经验' },
  { key: 'memories', label: '记忆管理' },
  { key: 'memory', label: '记忆地图' },
] as const;

const agentId = computed(() => mindOpen.value);
const tab = ref<(typeof TABS)[number]['key']>('soul');
/** 档案抽屉宽度：记忆地图与长技能列表都吃宽度，可拖并记住 */
const panelPx = ref(460);
const notice = ref('');
const EMPTY: AgentMind = { soul: { enabled: true, role: '', scope: '', abilities: '', style: '', boundary: '' }, skills: [], workflows: [], memories: [], experiences: [] };
const mind = computed<AgentMind>(() => (agentId.value ? ensureMind(agentId.value) : EMPTY));
const soulForm = reactive({ enabled: true, role: '', scope: '', abilities: '', style: '', boundary: '' });
watch([agentId, tab], () => {
  Object.assign(soulForm, mind.value.soul);
  if (tab.value === 'memory') void startMap();
}, { immediate: true });
async function saveSoul(): Promise<void> { if (agentId.value) { try { await setSoul(agentId.value, { ...soulForm }); notice.value = '已保存，后续任务将按新设定运行'; } catch { notice.value = mindError.value; } } }
const contextText = ref('');
async function loadContext(): Promise<void> {
  if (!agentId.value) return;
  try {
    contextText.value = (await agentMinds.context((agentId.value === 'student' ? 'study' : agentId.value) as MindPlatform)).text || '（当前没有注入内容）';
  } catch (err) { mindError.value = err instanceof Error ? err.message : String(err); }
}
async function removeMemory(id: string): Promise<void> {
  if (!agentId.value) return;
  try { await forgetMemory(agentId.value, id); } catch (err) { mindError.value = err instanceof Error ? err.message : String(err); }
}
function useSkill(s: { prompt: string }): void { window.dispatchEvent(new CustomEvent('superedu:fill-prompt', { detail: s.prompt })); notice.value = '已填入输入框，可直接发送'; }
function useWorkflow(w: { name: string; steps: string[] }): void {
  window.dispatchEvent(new CustomEvent('superedu:fill-prompt', { detail: '按工作流「' + w.name + '」一步步来：\n' + w.steps.map((s, i) => (i + 1) + '. ' + s).join('\n') }));
  notice.value = '已填入输入框，可直接发送';
}
function startBuilder(mode: 'skill' | 'workflow'): void { if (agentId.value) openBuilder(agentId.value, mode); }

// ── 专家团：新建 / 修改 / 删除，整表写回服务端 ──
watch(tab, (t) => { if (t === 'team' && !customExperts.value.length) void loadExperts(); });

// ── 记忆地图：中心是灵魂，外圈是技能/工作流/记忆，连线上跑粒子 ──
const cvs = ref<HTMLCanvasElement | null>(null);
const picked = ref('');
interface MapNode { x: number; y: number; r: number; label: string; kind: string; phase: number }
let nodes: MapNode[] = [];
let raf = 0;
let tick = 0;
let stopMap: (() => void) | null = null;

function buildNodes(w: number, h: number): void {
  const list: MapNode[] = [{ x: w / 2, y: h / 2, r: 13, label: '灵魂', kind: 'soul', phase: 0 }];
  const push = (kind: string, items: { text: string }[], radius: number, size: number): void => {
    items.forEach((item, i) => {
      const a = (i / Math.max(1, items.length)) * Math.PI * 2;
      list.push({ x: w / 2 + Math.cos(a) * radius, y: h / 2 + Math.sin(a) * radius, r: size, label: item.text, kind, phase: i });
    });
  };
  const m = mind.value;
  push('skill', m.skills.map((s) => ({ text: s.name })), Math.min(w, h) * 0.24, 6);
  push('workflow', m.workflows.map((s) => ({ text: s.name })), Math.min(w, h) * 0.36, 6);
  push('memory', m.memories.slice(0, 16).map((s) => ({ text: s.title })), Math.min(w, h) * 0.46, 4);
  nodes = list;
}

function paint(): void {
  const el = cvs.value;
  if (!el) return;
  const ctx = el.getContext('2d');
  if (!ctx) return;
  const w = el.width;
  const h = el.height;
  ctx.clearRect(0, 0, w, h);
  const center = nodes[0];
  if (!center) return;
  ctx.strokeStyle = 'rgba(120,170,255,.22)';
  ctx.lineWidth = 1;
  for (const n of nodes.slice(1)) {
    ctx.beginPath();
    ctx.moveTo(center.x, center.y);
    ctx.lineTo(n.x, n.y);
    ctx.stroke();
    const t = ((tick * 0.006 + n.phase * 0.13) % 1);
    ctx.beginPath();
    ctx.arc(center.x + (n.x - center.x) * t, center.y + (n.y - center.y) * t, 1.4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(150,200,255,.85)';
    ctx.fill();
  }
  for (const n of nodes) {
    const pulse = n.kind === 'memory' ? 0.6 + 0.4 * Math.sin(tick * 0.05 + n.phase) : 1;
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r * pulse, 0, Math.PI * 2);
    ctx.fillStyle = n.kind === 'soul' ? '#7c9cff' : n.kind === 'skill' ? '#6ec7a8' : n.kind === 'workflow' ? '#e0b25c' : '#9aa9c6';
    ctx.fill();
  }
  tick += 1;
  raf = requestAnimationFrame(paint);
}

function startMap(): void {
  stopMap?.();
  void nextTick(() => {
    const el = cvs.value;
    if (!el) return;
    const box = el.parentElement?.getBoundingClientRect();
    el.width = Math.max(240, Math.floor((box?.width ?? 360) - 32));
    el.height = 300;
    buildNodes(el.width, el.height);
    raf = requestAnimationFrame(paint);
    stopMap = (): void => { cancelAnimationFrame(raf); };
  });
}

function onMapClick(ev: MouseEvent): void {
  const el = cvs.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const x = ev.clientX - rect.left;
  const y = ev.clientY - rect.top;
  let best: MapNode | null = null;
  for (const n of nodes) {
    if (Math.hypot(n.x - x, n.y - y) <= n.r + 10 && (!best || n.r < best.r)) best = n;
  }
  picked.value = best ? best.label : '';
}

watch(tab, (next) => { if (next !== 'memory') { stopMap?.(); stopMap = null; } });
watch(agentId, (next) => { if (!next) { stopMap?.(); stopMap = null; } });
</script>

<style scoped>
.mind { position: fixed; inset: 0; z-index: 92; }
.mind__scrim { position: absolute; inset: 0; background: var(--color-mask); }
.mind__panel {
  position: absolute; top: 0; right: 0; bottom: 0;
  display: flex; flex-direction: column; gap: 8px; padding: 14px 16px;
  background: var(--color-bg-elevated); border-left: 1px solid var(--color-border); box-shadow: var(--shadow-pop);
}
.mind__handle { z-index: 3; }
.mind__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.mind__title { display: block; font-size: var(--font-size-sm); }
.mind__sub { font-size: 11px; color: var(--color-text-tertiary); }
.mind__x { padding: 0 6px; font-size: 18px; line-height: 1; color: var(--color-text-tertiary); background: transparent; border: 0; cursor: pointer; }
.mind__tabs { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid var(--color-border); padding-bottom: 6px; }
.mind__tab { padding: 4px 8px; font-size: var(--font-size-xs); color: var(--color-text-secondary); background: transparent; border: 1px solid transparent; border-radius: var(--radius-sm); cursor: pointer; }
.mind__tab.is-on { color: var(--color-text-primary); background: var(--color-surface-hover); border-color: var(--color-border); }
.mind__body { flex: 1 1 auto; min-height: 0; overflow: auto; display: grid; gap: 8px; align-content: start; }
.mind__f { display: grid; gap: 4px; font-size: 11px; color: var(--color-text-tertiary); }
.mind__area { width: 100%; padding: 7px 9px; font: inherit; font-size: var(--font-size-xs); line-height: 1.6; color: var(--color-text-primary); background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--radius-sm); resize: vertical; }
.mind__bar { display: flex; align-items: center; justify-content: space-between; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.mind__btn { padding: 5px 10px; font-size: 11px; color: var(--color-text-primary); background: var(--color-surface-hover); border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer; }
.mind__btn--sm { padding: 3px 8px; }
.mind__btn--primary { background: var(--color-primary); border-color: var(--color-primary); color: #fff; }
.mind__card { display: grid; gap: 4px; padding: 8px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-bg); }
.mind__context { margin: 0; padding: 8px; max-height: 240px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 11px; line-height: 1.6; color: var(--color-text-secondary); background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.mind__cardTop { display: flex; align-items: center; gap: 6px; font-size: var(--font-size-xs); }
.mind__cardTop em { font-style: normal; font-size: 10px; padding: 1px 5px; border-radius: var(--radius-full); border: 1px solid var(--color-border); color: var(--color-text-tertiary); }
.mind__card p { margin: 0; font-size: 11px; line-height: 1.55; color: var(--color-text-secondary); }
.mind__card ol { margin: 0; padding-left: 16px; font-size: 11px; line-height: 1.6; color: var(--color-text-secondary); }
.mind__cardFoot { display: flex; gap: 6px; }
.mind__tools { font-size: 10px; color: var(--color-text-tertiary); }
.mind__note { margin: 0; font-size: 11px; color: var(--color-text-tertiary); }
.mind__body--map { align-content: start; }
.mind__map { width: 100%; height: 300px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-bg); cursor: pointer; }
.mind__pick { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-primary); }
</style>