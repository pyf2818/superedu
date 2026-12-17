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
        <span class="vs__url" :title="urlOf(current)">{{ prettyUrl(current) }}</span>
        <button type="button" class="vs__tool" title="刷新预览" @click="tick += 1">⟳</button>
        <button type="button" class="vs__tool" title="在新窗口打开" @click="openTab">↗</button>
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
    <p v-else class="vs__empty">
      还没有网页类产物。让 Agent 生成一版 3D 互动课件或教学网页后，这里会像浏览器一样直接打开看效果（可拖动旋转、点热点看要点）。
    </p>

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
.vs__title { margin: 0; font-size: var(--font-size-xs); font-weight: 600; color: var(--color-text-secondary); }
.vs__devices { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--color-border); border-radius: var(--radius-full); }
.vs__dev { border: none; background: transparent; padding: 1px 8px; border-radius: var(--radius-full); font-size: 10px; color: var(--color-text-tertiary); cursor: pointer; }
.vs__dev:hover { color: var(--color-text-secondary); }
.vs__dev--on { background: var(--color-primary-soft); color: var(--color-primary); }

.vs__browser { border: 1px solid var(--color-border); border-radius: 12px; overflow: hidden; background: #0b1220; box-shadow: var(--shadow-card); }
.vs__chrome { display: flex; align-items: center; gap: 8px; padding: 6px 10px; background: #e9ecf0; border-bottom: 1px solid #d3d8de; }
.vs__dots { display: inline-flex; gap: 4px; flex: none; }
.vs__dots i { width: 8px; height: 8px; border-radius: 50%; background: #f87171; }
.vs__dots i:nth-child(2) { background: #fbbf24; }
.vs__dots i:nth-child(3) { background: #34d399; }
.vs__url {
  flex: 1; min-width: 0; height: 22px; line-height: 22px; padding: 0 10px; border-radius: var(--radius-full);
  background: #fff; color: #475569; font-family: var(--font-family-mono); font-size: 10px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.vs__tool { flex: none; width: 22px; height: 22px; border: none; border-radius: 6px; background: transparent; color: #475569; font-size: 13px; cursor: pointer; }
.vs__tool:hover { background: #d7dce2; color: #0f172a; }
.vs__viewport { display: flex; justify-content: center; background: #0b1220; }
.vs__frame { display: block; width: 100%; min-height: 360px; height: 360px; border: 0; background: #fff; transition: width 160ms ease; }
.vs__viewport--tablet .vs__frame { width: 78%; min-width: 300px; }
.vs__viewport--phone .vs__frame { width: 320px; max-width: 100%; }

.vs__empty { margin: 0 0 8px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); line-height: 1.7; }
.vs__acts { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
.vs__btn { border: 1px solid var(--color-accent); color: var(--color-accent); background: transparent; border-radius: 8px; padding: 4px 10px; font-size: var(--font-size-xs); cursor: pointer; }
.vs__btn--ghost { border-color: var(--color-border); color: var(--color-text-secondary); }
.vs__list { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 4px; }
.vs__item { border: 0; background: transparent; color: var(--color-text-tertiary); font-size: var(--font-size-xs); cursor: pointer; text-align: left; padding: 0; }
.vs__item:hover { color: var(--color-accent); }
</style>
