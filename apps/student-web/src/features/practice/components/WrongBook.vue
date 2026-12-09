<!-- 错题本：只显示真实错题记录（出现次数与最近时间都来自作答历史），订正后可从列表移除 -->
<template>
  <AppCard title="错题本" description="答错的题会自动进来；重练同题答对后自动销账">
    <div class="row">
      <label class="switch">
        <input type="checkbox" :checked="includeResolved" @change="emit('toggleResolved', ($event.target as HTMLInputElement).checked)" />
        连已订正的一起看
      </label>
      <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('refresh')">刷新</AppButton>
    </div>
    <ul class="list">
      <li v-for="item in items" :key="item.questionId" class="item">
        <header class="item__head">
          <AppTag :tone="item.resolved ? 'success' : 'warning'">{{ item.resolved ? '已订正' : '待订正' }}</AppTag>
          <AppTag tone="neutral">{{ item.knowledgePoint || '未标注知识点' }}</AppTag>
          <span class="item__meta">错 {{ item.occurrences }} 次 · 最近 {{ date(item.lastAt) }}</span>
        </header>
        <p class="item__stem">{{ item.stem }}</p>
        <p class="item__line">
          你选过：<strong>{{ item.lastChosen.join('、') || '未作答' }}</strong>
          · 正确答案：<strong>{{ item.answer.join('、') }}</strong>
        </p>
        <p class="item__exp">解析：{{ item.explanation }}</p>
        <p class="item__reason">错因：{{ item.reason ?? '题目未标注错因' }}</p>
        <div class="item__acts">
          <AppButton size="sm" variant="soft" :disabled="busy" @click="emit('variants', item.questionId)">
            做同类题（{{ item.knowledgePoint || '未标注' }}）
          </AppButton>
          <AppButton size="sm" variant="ghost" :disabled="busy || !item.setId" @click="emit('retrySet', item.setId)">
            重练整卷
          </AppButton>
          <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('resolve', item.questionId, !item.resolved)">
            {{ item.resolved ? '重新标记为待订正' : '标记为已订正' }}
          </AppButton>
        </div>
      </li>
    </ul>
    <p v-if="!items.length" class="hint">
      {{ includeResolved ? '还没有任何错题记录。' : '当前没有待订正的错题：做一次练习，答错的题会自动进来。' }}
    </p>
  </AppCard>
</template>

<script setup lang="ts">
import { AppButton, AppCard, AppTag } from '@superedu/ui';
import type { WrongItem } from '@superedu/sdk';

defineProps<{ items: WrongItem[]; busy: boolean; includeResolved: boolean }>();
const emit = defineEmits<{
  resolve: [questionId: string, resolved: boolean];
  retrySet: [setId: string];
  variants: [questionId: string];
  refresh: [];
  toggleResolved: [value: boolean];
}>();

function date(ts: number): string {
  return new Date(ts).toLocaleDateString();
}
</script>

<style scoped>
.row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); margin-bottom: var(--space-3); flex-wrap: wrap; }
.switch { display: inline-flex; align-items: center; gap: var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.list { display: grid; gap: var(--space-3); margin: 0; padding: 0; list-style: none; }
.item { display: grid; gap: var(--space-1); padding: var(--space-3); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.item__head { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.item__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.item__stem { font-size: var(--font-size-sm); white-space: pre-wrap; }
.item__line { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.item__exp { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.item__reason { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.item__acts { display: flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-1); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>