<!-- 单题草稿卡片：草稿对象由父组件持有，子组件用 v-model:draft 拿到可写引用（defineModel），不改 props -->
<template>
  <section class="card">
    <header class="card__head">
      <span class="card__no">第 {{ index + 1 }} 题</span>
      <select class="field field--type" :value="draft.type" @change="changeType(($event.target as HTMLSelectElement).value)">
        <option value="single">单选</option>
        <option value="multiple">多选</option>
        <option value="judge">判断</option>
      </select>
      <select class="field field--type" :value="draft.difficulty" @change="changeDifficulty(($event.target as HTMLSelectElement).value)">
        <option value="basic">基础</option>
        <option value="medium">进阶</option>
        <option value="hard">挑战</option>
      </select>
      <AppButton size="sm" variant="ghost" @click="emit('remove')">删除该题</AppButton>
    </header>

    <textarea v-model="draft.stem" class="field field--area" rows="2" placeholder="题干。可换行，例如代码片段。" />

    <ul class="opts">
      <li v-for="(opt, oi) in draft.options" :key="oi" class="opt">
        <input v-model="opt.id" class="field field--id" maxlength="2" placeholder="A" />
        <input v-model="opt.text" class="field field--text" placeholder="选项文字" />
        <input v-model="opt.reason" class="field field--reason" placeholder="选它时的错因（可留空）" />
        <AppButton size="sm" variant="ghost" :disabled="draft.options.length <= 2" @click="removeOption(oi)">×</AppButton>
      </li>
    </ul>
    <div class="row">
      <AppButton size="sm" variant="ghost" @click="addOption">添加选项</AppButton>
      <span class="hint">答案：</span>
      <label v-for="opt in draft.options" :key="'a' + opt.id" class="answ">
        <input
          :type="draft.type === 'multiple' ? 'checkbox' : 'radio'"
          :name="'answer-' + index"
          :checked="draft.answer.includes(opt.id)"
          @change="toggleAnswer(opt.id)"
        />
        {{ opt.id || '?' }}
      </label>
    </div>

    <div class="grid2">
      <input v-model="draft.knowledgePoint" class="field" placeholder="知识点，例如 栈与队列的基本特性" />
      <input v-model="draft.explanation" class="field" placeholder="解析：为什么是这个答案" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { AppButton } from '@superedu/ui';
import type { QuestionDraft } from '../draft.ts';

/** 草稿是父子共同编辑的同一份数据：用 model 表达「可写引用」，而不是在子组件里改 props */
const draft = defineModel<QuestionDraft>('draft', { required: true });
defineProps<{ index: number }>();
const emit = defineEmits<{ remove: [] }>();

function changeType(type: string): void {
  const d = draft.value;
  d.type = type as QuestionDraft['type'];
  if (type === 'judge') {
    // 判断题固定两个选项，避免老师手填出「对/不对/不一定」这种不可判分的结构
    d.options = [{ id: 'A', text: '正确', reason: '' }, { id: 'B', text: '错误', reason: '' }];
    d.answer = d.answer.filter((id) => id === 'A' || id === 'B');
    return;
  }
  if (type === 'single' && d.answer.length > 1) d.answer = d.answer.slice(0, 1);
}

function changeDifficulty(value: string): void {
  draft.value.difficulty = value as QuestionDraft['difficulty'];
}

function addOption(): void {
  const d = draft.value;
  const next = String.fromCharCode(65 + d.options.length);
  d.options.push({ id: next, text: '', reason: '' });
}

function removeOption(index: number): void {
  const d = draft.value;
  const removed = d.options[index];
  d.options.splice(index, 1);
  if (removed) d.answer = d.answer.filter((id) => id !== removed.id);
}

function toggleAnswer(id: string): void {
  const d = draft.value;
  const has = d.answer.includes(id);
  if (d.type === 'multiple') {
    d.answer = has ? d.answer.filter((a) => a !== id) : [...d.answer, id].sort();
    return;
  }
  d.answer = has ? [] : [id];
}
</script>

<style scoped>
.card { display: grid; gap: var(--space-2); padding: var(--space-3); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.card__head { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.card__no { font-size: var(--font-size-sm); font-weight: var(--font-weight-semibold); }
.opts { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.opt { display: grid; grid-template-columns: 44px 1fr 1fr auto; gap: var(--space-2); align-items: center; }
.row { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.answ { display: inline-flex; align-items: center; gap: 4px; font-size: var(--font-size-xs); }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.field { padding: var(--space-2); font-size: var(--font-size-sm); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); min-width: 0; }
.field--type { flex: none; }
.field--id { text-align: center; }
.field--area { resize: vertical; font-family: var(--font-family-mono); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
@media (max-width: 900px) { .opt { grid-template-columns: 44px 1fr; } .grid2 { grid-template-columns: 1fr; } }
</style>