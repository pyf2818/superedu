<!-- 右侧可视化台：把最新的网页产物直接嵌进来现场看，3D 课件可转、可点热点，不用下载再开 -->
<template>
  <section class="vs">
    <header class="vs__head">
      <h3 class="vs__title">可视化台</h3>
      <button type="button" class="vs__link" :disabled="!current" @click="openTab">新窗口打开</button>
    </header>

    <div v-if="current" class="vs__stage">
      <iframe :key="current.fileName" class="vs__frame" :src="urlOf(current)" :title="current.title" loading="lazy" />
    </div>
    <p v-else class="vs__empty">
      还没有网页类产物。让 Agent 生成一版 3D 互动课件后，这里会直接嵌进来预览（可拖动旋转、点热点看要点）。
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
import { computed } from 'vue';
import type { ArtifactRef } from '@superedu/sdk';
import { artifactUrl } from '../../../app/api-client.ts';

const props = defineProps<{ artifacts: ArtifactRef[]; busy?: boolean }>();
const emit = defineEmits<{ ask: [prompt: string] }>();

/** 只嵌网页类产物：文档类在下面的产物面板里看，硬塞进 iframe 只会白屏 */
const pages = computed(() => props.artifacts.filter((item) => (item.fileName ?? '').toLowerCase().endsWith('.html')));
const current = computed<ArtifactRef | null>(() => pages.value[pages.value.length - 1] ?? null);
const others = computed(() => pages.value.slice(0, -1).reverse().slice(0, 4));

function urlOf(artifact: ArtifactRef): string {
  return artifact.fileName ? artifactUrl(artifact.fileName) : '';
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
.vs__head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.vs__title { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.vs__link { border: 0; background: transparent; color: var(--color-accent); font-size: var(--font-size-xs); cursor: pointer; }
.vs__link:disabled { color: var(--color-text-tertiary); cursor: not-allowed; }
.vs__stage { position: relative; border: 1px solid var(--color-border); border-radius: 10px; overflow: hidden; background: #0b1220; }
.vs__frame { display: block; width: 100%; height: 260px; border: 0; }
.vs__empty { margin: 0 0 8px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); line-height: 1.7; }
.vs__acts { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
.vs__btn { border: 1px solid var(--color-accent); color: var(--color-accent); background: transparent; border-radius: 8px; padding: 4px 10px; font-size: var(--font-size-xs); cursor: pointer; }
.vs__btn--ghost { border-color: var(--color-border); color: var(--color-text-secondary); }
.vs__list { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 4px; }
.vs__item { border: 0; background: transparent; color: var(--color-text-tertiary); font-size: var(--font-size-xs); cursor: pointer; text-align: left; padding: 0; }
.vs__item:hover { color: var(--color-accent); }
</style>