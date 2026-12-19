<!--
  右侧模拟浏览器：把最新的网页产物嵌进带地址栏的浏览器窗口里现场看效果，
  可切桌面/平板/手机、刷新、新窗口打开；3D 课件可转、可点热点，不用下载再开。
-->
<template>
  <section class="vs">
    <header class="vs__head">
      <h3 class="vs__title">预览窗口</h3>
      <div v-if="current" class="vs__devices">
        <button
          v-for="d in DEVICES"
          :key="d.id"
          type="button"
          class="vs__dev"
          :class="{ 'vs__dev--on': device === d.id }"
          :title="d.label"
          @click="device = d.id"
        >{{ d.short }}</button>
      </div>
    </header>

    <div v-if="current" class="vs__browser">
      <div class="vs__chrome">
        <span class="vs__dots" aria-hidden="true"><i /><i /><i /></span>
        <span class="vs__url" :title="urlOf(current)">
          <svg class="vs__lock" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2.5" /><path d="M8 10V7a4 4 0 1 1 8 0v3" /></svg>
          {{ prettyUrl(current) }}
        </span>
        <button type="button" class="vs__tool" title="刷新预览" @click="tick += 1">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 3v4h-4" /></svg>
        </button>
        <button type="button" class="vs__tool" title="在新窗口打开" @click="openTab">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M14 4h6v6" /><path d="M20 4 9 15" /><path d="M17 13v7H4V6h7" /></svg>
        </button>
      </div>
      <div class="vs__viewport" :class="'vs__viewport--' + device">
        <iframe sandbox="allow-scripts"
          :key="current.fileName + ':' + tick"
          class="vs__frame"
          :src="urlOf(current) + (tick ? '?t=' + tick : '')"
          :title="current.title"
          loading="lazy"
        />
      </div>
    </div>
    <div v-else class="vs__empty">
      <svg class="vs__empty-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="14" rx="2.5" /><path d="M3 8.5h18" /><path d="m10 13 2.2 2.2L17 10.5" />
      </svg>
      <p class="vs__empty-text">还没有网页类产物。让 Agent 生成一版 3D 互动课件或教学网页后，这里会像浏览器一样直接打开看效果（可拖动旋转、点热点看要点）。</p>
    </div>

    <div class="vs__acts">
      <button type="button" class="vs__btn" @click="ask('把本节知识点做成三维互动网页课件，带热点标注、章节联动和 1 道自测题')">
        生成 3D 互动课件
      </button>
      <button type="button" class="vs__btn vs__btn--ghost" @click="ask('把刚才生成的 3D 课件补上课堂提问页与小结页，保持同一套视觉风格')">
        补提问与小结
      </button>
    </div>

    <ul v-if="others.length" class="vs__list">
      <li v-for="item in others" :key="item.id">
        <button type="button" class="vs__item" @click="open(item)">{{ item.title }} · {{ item.fileName }}</button>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ArtifactRef } from '@superedu/sdk';
import { artifactUrl } from '../../../app/api-client.ts';

const props = defineProps<{ artifacts: ArtifactRef[]; busy?: boolean }>();
const emit = defineEmits<{ ask: [prompt: string] }>();

/** 只嵌网页类产物：文档类在下面的产物面板里看，硬塞进 iframe 只会白屏 */
const pages = computed(() => props.artifacts.filter((item) => (item.fileName ?? '').toLowerCase().endsWith('.html')));
const current = computed<ArtifactRef | null>(() => pages.value[pages.value.length - 1] ?? null);
const others = computed(() => pages.value.slice(0, -1).reverse().slice(0, 4));

type DeviceId = 'desktop' | 'tablet' | 'phone';
const DEVICES: Array<{ id: DeviceId; label: string; short: string }> = [
  { id: 'desktop', label: '桌面宽度', short: '桌面' },
  { id: 'tablet', label: '平板宽度', short: '平板' },
  { id: 'phone', label: '手机宽度', short: '手机' },
];
const device = ref<DeviceId>('desktop');
const tick = ref(0);

function urlOf(artifact: ArtifactRef): string {
  return artifact.fileName ? artifactUrl(artifact.fileName) : '';
}

/** 地址栏展示成「产物文件」的样子，不暴露本机绝对路径 */
function prettyUrl(artifact: ArtifactRef): string {
  return 'artifact://' + (artifact.fileName ?? '');
}

function open(artifact: ArtifactRef): void {
  if (artifact.fileName) window.open(artifactUrl(artifact.fileName), '_blank', 'noopener');
}

function openTab(): void {
  if (current.value) open(current.value);
}

function ask(prompt: string): void {
  emit('ask', prompt);
}
</script>

<style scoped>
.vs { border-bottom: 1px solid var(--color-border); padding-bottom: var(--space-3); margin-bottom: var(--space-3); }
.vs__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.vs__title { margin: 0; font-size: var(--font-size-xs); font-weight: var(--font-weight-semibold); letter-spacing: .02em; color: var(--color-text-secondary); }
.vs__devices { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--color-border); border-radius: var(--radius-full); background: var(--color-bg-elevated); }
.vs__dev { border: none; background: transparent; padding: 2px 10px; border-radius: var(--radius-full); font-size: 10px; color: var(--color-text-tertiary); cursor: pointer; transition: background 120ms ease, color 120ms ease; }
.vs__dev:hover { color: var(--color-text-secondary); }
.vs__dev--on { background: var(--color-primary-soft); color: var(--color-primary); font-weight: var(--font-weight-medium); }

/* 浏览器窗口：渐变 chrome + 三圆点 + 胶囊地址栏，窗口带软投影 */
.vs__browser { border: 1px solid var(--color-border); border-radius: 12px; overflow: hidden; background: var(--color-code-bg); box-shadow: var(--shadow-card); }
.vs__chrome {
  display: flex; align-items: center; gap: 8px; padding: 7px 10px;
  background: linear-gradient(180deg, var(--color-surface-hover), var(--color-bg-elevated));
  border-bottom: 1px solid var(--color-border);
}
.vs__dots { display: inline-flex; gap: 5px; flex: none; }
.vs__dots i { width: 9px; height: 9px; border-radius: 50%; background: var(--color-danger); box-shadow: inset 0 -1px 1px rgba(0,0,0,.15); }
.vs__dots i:nth-child(2) { background: var(--color-warning); }
.vs__dots i:nth-child(3) { background: var(--color-success); }
.vs__url {
  flex: 1; min-width: 0; height: 24px; display: inline-flex; align-items: center; gap: 5px;
  padding: 0 12px; border-radius: var(--radius-full);
  background: var(--color-bg); border: 1px solid var(--color-border);
  color: var(--color-text-secondary); font-family: var(--font-family-mono); font-size: 10px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.vs__lock { flex: none; color: var(--color-success); }
.vs__tool {
  flex: none; width: 24px; height: 24px; display: grid; place-items: center;
  border: none; border-radius: var(--radius-full); background: transparent;
  color: var(--color-text-secondary); cursor: pointer; transition: background 120ms ease;
}
.vs__tool:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.vs__viewport { display: flex; justify-content: center; padding: 14px; background: radial-gradient(120% 80% at 50% 0%, rgba(255,255,255,.06), transparent 60%), var(--color-code-bg); }
.vs__frame {
  display: block; width: 100%; min-height: 360px; height: 360px; border: 0; background: #fff;
  border-radius: 8px; box-shadow: 0 8px 28px rgba(0,0,0,.35); transition: width 160ms ease;
}
.vs__viewport--tablet .vs__frame { width: 78%; min-width: 300px; }
.vs__viewport--phone .vs__frame { width: 320px; max-width: 100%; }

/* 空态：图标 + 说明居中成卡，不再干巴巴一行 */
.vs__empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 34px 16px; margin: 0; border: 1px dashed var(--color-border); border-radius: 12px; background: var(--color-bg-elevated); }
.vs__empty-icon { color: var(--color-text-tertiary); }
.vs__empty-text { margin: 0; max-width: 420px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); line-height: 1.8; text-align: center; }
.vs__acts { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
.vs__btn {
  border: 1px solid var(--color-accent); color: var(--color-accent); background: transparent;
  border-radius: var(--radius-md); padding: 5px 12px; font-size: var(--font-size-xs); cursor: pointer;
  transition: background 120ms ease, box-shadow 120ms ease;
}
.vs__btn:hover { background: var(--color-primary-soft); box-shadow: var(--shadow-focus); }
.vs__btn--ghost { border-color: var(--color-border); color: var(--color-text-secondary); }
.vs__btn--ghost:hover { background: var(--color-surface-hover); box-shadow: none; color: var(--color-text-primary); }
.vs__list { list-style: none; margin: 10px 0 0; padding: 0; display: grid; gap: 3px; }
.vs__item {
  border: 0; background: transparent; color: var(--color-text-tertiary); font-size: var(--font-size-xs);
  cursor: pointer; text-align: left; padding: 3px 8px; border-radius: var(--radius-xs); width: 100%;
}
.vs__item:hover { color: var(--color-accent); background: var(--color-primary-soft); }
</style>
