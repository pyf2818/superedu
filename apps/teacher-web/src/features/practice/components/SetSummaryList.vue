<!-- 题库列表：来源与知识点一眼可见；删除要走两步确认，避免误删已发布内容 -->
<template>
  <AppCard title="我的题库" :description="'共 ' + sets.length + ' 个题目集'">
    <div class="row">
      <input v-model="keyword" class="field" placeholder="搜索课程 / 标题 / 知识点" />
      <AppButton size="sm" variant="primary" :disabled="busy" @click="emit('create')">新建题目集</AppButton>
      <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('refresh')">刷新</AppButton>
    </div>
    <ul class="list">
      <li v-for="set in shown" :key="set.id" class="item" :class="{ 'item--on': set.id === activeId }">
        <button class="item__main" type="button" @click="pick(set.id)">
          <span class="item__title">{{ set.title }}</span>
          <span class="item__meta">{{ set.course }} · {{ set.questionCount }} 题 · 来源：{{ set.source }}</span>
          <span class="item__kp">{{ set.knowledgePoints.join(' / ') || '未标注知识点' }}</span>
        </button>
        <div class="item__acts">
          <AppButton size="sm" variant="ghost" :disabled="busy" @click="askRemove(set)">
            {{ pendingId === set.id ? '确认删除' : '删除' }}
          </AppButton>
        </div>
      </li>
    </ul>
    <p v-if="!sets.length" class="hint">还没有题目集：点右上「新建题目集」，或在学生端练习前先在这里出题。</p>
    <p v-else-if="!shown.length" class="hint">没有匹配「{{ keyword }}」的题目集。</p>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { AppButton, AppCard } from '@superedu/ui';
import type { PracticeSetSummary } from '@superedu/sdk';

const props = defineProps<{ sets: PracticeSetSummary[]; activeId: string; busy: boolean }>();
const emit = defineEmits<{ pick: [setId: string]; remove: [setId: string]; create: []; refresh: [] }>();

const keyword = ref('');
const pendingId = ref('');

const shown = computed(() => {
  const key = keyword.value.trim();
  if (!key) return props.sets;
  return props.sets.filter((s) =>
    s.title.includes(key) || s.course.includes(key) || s.knowledgePoints.some((k) => k.includes(key)));
});

function pick(setId: string): void {
  pendingId.value = '';
  emit('pick', setId);
}

/** 两步删除：第一次点只是「确认删除」，再点才真的删；切换选择会重置 */
function askRemove(set: PracticeSetSummary): void {
  if (pendingId.value !== set.id) {
    pendingId.value = set.id;
    return;
  }
  pendingId.value = '';
  emit('remove', set.id);
}
</script>

<style scoped>
.row { display: flex; gap: var(--space-2); align-items: center; margin-bottom: var(--space-3); flex-wrap: wrap; }
.field { flex: 1; min-width: 140px; padding: var(--space-2); font-size: var(--font-size-sm);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); }
.list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; max-height: 420px; overflow: auto; }
.item { display: flex; align-items: center; gap: var(--space-2); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.item--on { border-color: var(--color-primary); }
.item__main { flex: 1; min-width: 0; display: grid; gap: 2px; padding: var(--space-3); text-align: left;
  background: none; border: 0; cursor: pointer; color: inherit; }
.item__title { font-size: var(--font-size-sm); font-weight: var(--font-weight-semibold); }
.item__meta { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.item__kp { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.item__acts { flex: none; padding-right: var(--space-2); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>