<!-- 判定结果：分数、逐题对错、解析与错因；错因来自题目干扰项标注，没有标注就显示「本题未标注错因」 -->
<template>
  <AppCard :title="'本次判定 · ' + result.setTitle" :description="'提交于 ' + time(result.createdAt) + ' · 用时 ' + seconds(result.elapsedMs)">
    <template #actions>
      <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('retry')">再练一次</AppButton>
      <AppButton size="sm" variant="ghost" :disabled="busy" @click="emit('toWrong')">去错题本</AppButton>
    </template>

    <div class="score">
      <span class="score__num">{{ result.score }}</span>
      <span class="score__unit">分</span>
      <span class="score__meta">答对 {{ result.correctCount }} / {{ result.total }} 题</span>
    </div>

    <ul class="items">
      <li v-for="item in result.items" :key="item.questionId" class="item">
        <header class="item__head">
          <AppTag :tone="item.correct ? 'success' : 'danger'">{{ item.correct ? '答对' : '答错' }}</AppTag>
          <AppTag tone="neutral">{{ item.knowledgePoint }}</AppTag>
        </header>
        <p class="item__stem">{{ item.stem }}</p>
        <p class="item__line">
          你的选择：<strong>{{ item.chosen.length ? item.chosen.join('、') : '未作答' }}</strong>
          · 正确答案：<strong>{{ item.answer.join('、') }}</strong>
        </p>
        <p class="item__exp">解析：{{ item.explanation }}</p>
        <p class="item__reason">错因：{{ item.reason ?? '本题未标注错因，请对照解析自查' }}</p>
      </li>
    </ul>

    <section class="kp">
      <h4 class="kp__title">按知识点看这次表现</h4>
      <ul class="kp__list">
        <li v-for="k in sortedKnowledge" :key="k.point" class="kp__row">
          <span class="kp__point">{{ k.point }}</span>
          <span class="kp__bar"><span class="kp__fill" :style="{ width: pct(k) + '%' }" /></span>
          <span class="kp__num">{{ k.correct }}/{{ k.total }}</span>
        </li>
      </ul>
      <p class="hint">低于半数的知识点会被记入错题本，可在错题本中订正或重练。</p>
    </section>
  </AppCard>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { AppButton, AppCard, AppTag } from '@superedu/ui';
import type { AttemptResult } from '@superedu/sdk';

const props = defineProps<{ result: AttemptResult; busy: boolean }>();
const emit = defineEmits<{ retry: []; toWrong: [] }>();

const sortedKnowledge = computed(() =>
  [...props.result.knowledge].sort((a, b) => a.correct / a.total - b.correct / b.total || a.point.localeCompare(b.point)),
);

function pct(k: { correct: number; total: number }): number {
  return k.total ? Math.round((k.correct / k.total) * 100) : 0;
}

function time(ts: number): string {
  return new Date(ts).toLocaleString();
}

function seconds(ms: number): string {
  return Math.round(ms / 1000) + ' 秒';
}
</script>

<style scoped>
.score { display: flex; align-items: baseline; gap: var(--space-2); margin-bottom: var(--space-3); }
.score__num { font-size: var(--font-size-2xl); font-weight: var(--font-weight-bold); }
.score__unit { font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.score__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.items { display: grid; gap: var(--space-3); margin: 0; padding: 0; list-style: none; }
.item { display: grid; gap: var(--space-1); padding: var(--space-3); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.item__head { display: flex; gap: var(--space-2); flex-wrap: wrap; }
.item__stem { font-size: var(--font-size-sm); white-space: pre-wrap; }
.item__line { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.item__exp { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.item__reason { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.kp { margin-top: var(--space-4); }
.kp__title { font-size: var(--font-size-base); margin-bottom: var(--space-2); }
.kp__list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.kp__row { display: grid; grid-template-columns: minmax(96px, 1.2fr) 1fr auto; gap: var(--space-2); align-items: center; }
.kp__point { font-size: var(--font-size-xs); min-width: 0; }
.kp__bar { height: 6px; border-radius: 3px; background: var(--color-code-bg); overflow: hidden; }
.kp__fill { display: block; height: 100%; background: var(--color-primary); }
.kp__num { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.hint { margin-top: var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>