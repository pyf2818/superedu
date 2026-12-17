<!-- 词表面板：规则公开、变更留理由；拦截与复核两级语义写在界面上 -->
<template>
  <AppCard title="词表与阈值" :description="note">
    <div class="threshold">
      <span class="label">观察词命中达到阈值即进入复核队列（当前 {{ threshold }} 个）</span>
      <select class="field" :value="threshold" :disabled="busy" @change="emit('threshold', Number(($event.target as HTMLSelectElement).value))">
        <option v-for="n in 5" :key="n" :value="n">{{ n }}</option>
      </select>
    </div>
    <ul class="rules">
      <li v-for="rule in rules" :key="rule.word" class="rule">
        <AppTag :tone="rule.level === 'block' ? 'danger' : 'warning'">{{ rule.level === 'block' ? '拦截' : '复核' }}</AppTag>
        <span class="rule__word">{{ rule.word }}</span>
        <span class="rule__reason">{{ rule.reason }}</span>
        <AppButton size="sm" variant="ghost" :disabled="busy" @click="emit('remove', rule.word)">删除</AppButton>
      </li>
    </ul>
    <div class="add">
      <input v-model="word" class="field" placeholder="新增词条" />
      <input v-model="reason" class="field" placeholder="理由（写入审计）" />
      <select v-model="level" class="field">
        <option value="block">拦截</option>
        <option value="watch">复核</option>
      </select>
      <AppButton size="sm" :disabled="!word.trim() || busy" @click="add">加入词表</AppButton>
    </div>
  </AppCard>
</template><script setup lang="ts">
import { ref } from 'vue';
import { AppButton, AppCard, AppTag } from '@superedu/ui';
import type { LexiconRuleView } from '../../../app/api-client.ts';

defineProps<{ rules: LexiconRuleView[]; threshold: number; note: string; busy: boolean }>();

const emit = defineEmits<{
  add: [payload: { word: string; level: 'block' | 'watch'; reason: string }];
  remove: [word: string];
  threshold: [value: number];
}>();

const word = ref('');
const reason = ref('');
const level = ref<'block' | 'watch'>('watch');

function add(): void {
  emit('add', { word: word.value.trim(), level: level.value, reason: reason.value.trim() || '管理员新增' });
  word.value = '';
  reason.value = '';
}
</script><style scoped>
.threshold { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; margin-bottom: var(--space-2); }
.label { font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.rules { display: grid; gap: var(--space-1, 4px); margin: 0; padding: 0; list-style: none; }
.rule { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.rule__word { font-weight: 600; }
.rule__reason { flex: 1; min-width: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.add { display: flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-3); }
.field { padding: 4px var(--space-2); font-size: var(--font-size-xs); border: 1px solid var(--color-border);
  border-radius: var(--radius-xs); background: var(--color-surface); color: var(--color-text-primary); min-width: 0; }
</style>