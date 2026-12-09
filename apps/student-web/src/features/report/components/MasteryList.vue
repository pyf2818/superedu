<!-- 知识点掌握度：条形长度=真实正确率，无数据不画条（避免 0% 被误读成「掌握度为 0」） -->
<template>
  <AppCard title="知识点掌握度" :description="'按作答记录统计正确率，共 ' + items.length + ' 个知识点'">
    <ul v-if="items.length" class="list">
      <li v-for="k in items" :key="k.point" class="row">
        <span class="point">{{ k.point }}</span>
        <span class="bar"><span class="fill" :class="tone(k.accuracy)" :style="{ width: k.accuracy + '%' }" /></span>
        <span class="num">{{ k.correct }}/{{ k.total }} · {{ k.accuracy }}%</span>
      </li>
    </ul>
    <p v-else class="hint">还没有作答记录：做一次练习后，这里会按知识点显示正确率。</p>
  </AppCard>
</template>

<script setup lang="ts">
import { AppCard } from '@superedu/ui';

defineProps<{ items: { point: string; total: number; correct: number; accuracy: number }[] }>();

function tone(accuracy: number): string {
  if (accuracy >= 80) return 'fill--good';
  if (accuracy >= 60) return 'fill--mid';
  return 'fill--low';
}
</script>

<style scoped>
.list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.row { display: grid; grid-template-columns: minmax(96px, 1.2fr) 1fr auto; gap: var(--space-2); align-items: center; }
.point { font-size: var(--font-size-xs); min-width: 0; }
.bar { height: 8px; border-radius: 4px; background: var(--color-code-bg); overflow: hidden; }
.fill { display: block; height: 100%; background: var(--color-primary); }
.fill--good { background: var(--color-success, var(--color-primary)); }
.fill--mid { background: var(--color-primary); }
.fill--low { background: var(--color-warning, var(--color-primary)); }
.num { font-size: var(--font-size-xs); color: var(--color-text-tertiary); white-space: nowrap; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>