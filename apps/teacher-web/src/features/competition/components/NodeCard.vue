<!-- 赛事节点卡片：日期块 + 类别 + 标题 + 来源与原文证据；缺日期的一律标「待核对」，不替官方补 -->
<template>
  <article class="card" :class="'card--' + tone">
    <div class="card__date">
      <span v-if="node.date" class="card__month">{{ month }}</span>
      <span v-if="node.date" class="card__day">{{ day }}</span>
      <span v-else class="card__tbd">待核对</span>
    </div>
    <div class="card__body">
      <div class="card__top">
        <span class="card__cat">{{ node.category }}</span>
        <span class="card__conf" :title="confTitle">{{ confText }}</span>
      </div>
      <h3 class="card__title">{{ node.title }}</h3>
      <p v-if="showEvidence" class="card__evidence">{{ node.evidence }}</p>
      <div class="card__foot">
        <span class="card__src">来源：{{ node.sourceName }}</span>
        <span v-if="!node.date" class="card__raw">原文日期：{{ node.dateText }}</span>
        <a v-if="node.sourceUrl" class="card__link" :href="node.sourceUrl" target="_blank" rel="noreferrer">打开来源 ↗</a>
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { CompNode } from '../../../app/api-client.ts';

const props = defineProps<{ node: CompNode }>();

const month = computed(() => (props.node.date ?? '').slice(5, 7) + ' 月');
const day = computed(() => (props.node.date ?? '').slice(8, 10));

/** 色带只在「日期完整 / 需核对 / 信息不足」三档之间变，不按类别上色：类别太多会变成调色板 */
const tone = computed(() => (props.node.date ? (props.node.confidence === 'high' ? 'ok' : 'soft') : 'warn'));

const confText = computed(() => (props.node.confidence === 'high' ? '日期完整' : props.node.confidence === 'medium' ? '缺年份' : '信息不足'));
const confTitle = computed(() => '抽自原文的日期精度：' + confText.value + '；发布前请以官方文件为准');

/** 抽取器常常把整行原文同时当标题和证据，重复展示只是噪音，去掉证据那一行 */
const showEvidence = computed(() => {
  const norm = (v: string): string => v.replace(/\s+/g, '').replace(/[0-9]{4}-[0-9]{2}-[0-9]{2}/g, '');
  return norm(props.node.evidence) !== norm(props.node.title);
});
</script>

<style scoped>
.card {
  display: grid; grid-template-columns: 56px minmax(0, 1fr); gap: var(--space-3);
  padding: var(--space-3); border: 1px solid var(--color-border); border-left: 3px solid var(--color-border-strong);
  border-radius: var(--radius-md); background: var(--color-surface);
}
.card--ok { border-left-color: var(--color-primary); }
.card--soft { border-left-color: var(--color-info, var(--color-border-strong)); }
.card--warn { border-left-color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 5%, var(--color-surface)); }
.card__date { display: grid; align-content: start; justify-items: center; gap: 2px; padding-top: 2px; }
.card__month { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.card__day { font-size: var(--font-size-xl); font-weight: var(--font-weight-bold); line-height: 1; }
.card__tbd { font-size: var(--font-size-xs); color: var(--color-warning); text-align: center; line-height: 1.2; }
.card__body { display: grid; gap: 4px; min-width: 0; }
.card__top { display: flex; align-items: center; gap: var(--space-2); }
.card__cat {
  padding: 1px var(--space-2); border-radius: var(--radius-full); background: var(--color-primary-soft);
  color: var(--color-primary); font-size: var(--font-size-xs);
}
.card__conf { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.card__title { font-size: var(--font-size-base); font-weight: var(--font-weight-medium); line-height: 1.35; }
.card__evidence {
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  font-size: var(--font-size-xs); color: var(--color-text-secondary);
}
.card__foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.card__raw { color: var(--color-warning); }
.card__link { color: var(--color-primary); }
</style>