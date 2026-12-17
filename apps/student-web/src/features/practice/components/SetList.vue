<!-- 题目集列表：题数、最好成绩、未订正错题一眼可见；不显示任何「预测分」之类无据指标 -->
<template>
  <AppCard title="可选练习" description="由课程题库提供；提交后由服务端判定并记录错题">
    <div class="row">
      <input v-model="keyword" class="field" placeholder="搜索课程或题目集" />
      <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('refresh')">刷新</AppButton>
    </div>
    <ul class="list">
      <li v-for="set in shown" :key="set.id" class="item" :class="{ 'item--on': set.id === activeId }">
        <button class="item__main" type="button" @click="emit('pick', set.id)">
          <span class="item__top">
            <span class="item__title">{{ set.title }}</span>
            <AppTag :tone="set.openWrong ? 'warning' : set.attempted ? 'success' : 'neutral'">
              {{ set.openWrong ? set.openWrong + ' 道待订正' : set.attempted ? '已练过' : '未开始' }}
            </AppTag>
          </span>
          <span class="item__meta">
            {{ set.course }} · {{ set.questionCount }} 题
            <template v-if="set.bestScore !== null"> · 最好成绩 {{ set.bestScore }} 分</template>
            <template v-if="set.lastAt"> · 最近 {{ date(set.lastAt) }}</template>
          </span>
          <span class="item__source">来源：{{ set.source }}</span>
        </button>
      </li>
    </ul>
    <p v-if="!sets.length" class="hint">还没有可选练习：请老师先在课程题库中发布题目集。</p>
    <p v-else-if="!shown.length" class="hint">没有匹配「{{ keyword }}」的题目集。</p>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { AppButton, AppCard, AppTag } from '@superedu/ui';
import type { PracticeSetSummary } from '@superedu/sdk';

const props = defineProps<{ sets: PracticeSetSummary[]; activeId: string; busy: boolean }>();
const emit = defineEmits<{ pick: [setId: string]; refresh: [] }>();

const keyword = ref('');
const shown = computed(() => {
  const key = keyword.value.trim();
  if (!key) return props.sets;
  return props.sets.filter((s) => s.title.includes(key) || s.course.includes(key));
});

function date(ts: number): string {
  return new Date(ts).toLocaleDateString();
}
</script>

<style scoped>
.row { display: flex; gap: var(--space-2); align-items: center; margin-bottom: var(--space-3); }
.field { flex: 1; min-width: 140px; padding: var(--space-2); font-size: var(--font-size-sm);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); }
.list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.item { border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.item--on { border-color: var(--color-primary); }
.item__main { width: 100%; display: grid; gap: 3px; padding: var(--space-3); text-align: left; background: none; border: 0; cursor: pointer; color: inherit; }
.item__top { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.item__title { font-size: var(--font-size-sm); font-weight: var(--font-weight-semibold); }
.item__meta { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.item__source { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>