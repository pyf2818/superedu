<!-- 作答器：只收集选项，不在前端判分；题目里没有答案字段 -->
<template>
  <AppCard :title="set.title" :description="set.course + ' · 共 ' + questions.length + ' 题 · 来源：' + set.source">
    <template #actions>
      <AppButton size="sm" variant="ghost" :disabled="busy" @click="emit('back')">返回列表</AppButton>
    </template>
    <ol class="qs">
      <li v-for="q in questions" :key="q.id" class="q">
        <header class="q__head">
          <span class="q__no">第 {{ q.order }} 题</span>
          <AppTag tone="neutral">{{ typeLabel(q.type) }}</AppTag>
          <AppTag tone="neutral">{{ q.knowledgePoint }}</AppTag>
          <AppTag :tone="q.difficulty === 'basic' ? 'neutral' : q.difficulty === 'medium' ? 'primary' : 'warning'">
            {{ diffLabel(q.difficulty) }}
          </AppTag>
        </header>
        <p class="q__stem">{{ q.stem }}</p>
        <div class="opts">
          <button
            v-for="o in q.options"
            :key="o.id"
            type="button"
            class="opt"
            :class="{ 'opt--on': (chosen[q.id] ?? []).includes(o.id) }"
            @click="toggle(q.id, o.id, q.type)"
          >
            <span class="opt__id">{{ o.id }}</span>
            <span class="opt__text">{{ o.text }}</span>
          </button>
        </div>
      </li>
    </ol>
    <footer class="foot">
      <span class="hint">
        {{ answeredCount }} / {{ questions.length }} 已作答
        <template v-if="answeredCount < questions.length"> · 未作答的题按错处理</template>
      </span>
      <AppButton size="sm" variant="primary" :disabled="busy || !answeredCount" @click="submit">提交并判定</AppButton>
    </footer>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue';
import { AppButton, AppCard, AppTag } from '@superedu/ui';
import type { PracticeQuestionView, PracticeSetSummary, QuestionDifficulty, QuestionType } from '@superedu/sdk';

const props = defineProps<{ set: PracticeSetSummary; questions: PracticeQuestionView[]; busy: boolean }>();
const emit = defineEmits<{ submit: [answers: { questionId: string; choice: string[] }[], elapsedMs: number]; back: [] }>();

const startedAt = Date.now();
const chosen = reactive<Record<string, string[]>>({});

const answeredCount = computed(() => Object.values(chosen).filter((v) => v.length > 0).length);

function toggle(questionId: string, optionId: string, type: QuestionType): void {
  const current = chosen[questionId] ?? [];
  if (type === 'multiple') {
    chosen[questionId] = current.includes(optionId) ? current.filter((id) => id !== optionId) : [...current, optionId].sort();
    return;
  }
  // 单选/判断题：再点一次取消选择，避免误点后无法回到未作答
  chosen[questionId] = current.includes(optionId) ? [] : [optionId];
}

function typeLabel(type: QuestionType): string {
  return type === 'single' ? '单选' : type === 'multiple' ? '多选' : '判断';
}

function diffLabel(level: QuestionDifficulty): string {
  return level === 'basic' ? '基础' : level === 'medium' ? '进阶' : '挑战';
}

function submit(): void {
  const answers = props.questions
    .map((q) => ({ questionId: q.id, choice: chosen[q.id] ?? [] }))
    .filter((a) => a.choice.length > 0);
  emit('submit', answers, Date.now() - startedAt);
}
</script>

<style scoped>
.qs { display: grid; gap: var(--space-4); margin: 0; padding: 0; list-style: none; }
.q { display: grid; gap: var(--space-2); padding-bottom: var(--space-3); border-bottom: 1px solid var(--color-border); }
.q:last-child { border-bottom: 0; padding-bottom: 0; }
.q__head { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.q__no { font-size: var(--font-size-sm); font-weight: var(--font-weight-semibold); }
.q__stem { font-size: var(--font-size-sm); line-height: 1.6; white-space: pre-wrap; }
.opts { display: grid; gap: var(--space-2); }
.opt { display: flex; gap: var(--space-2); align-items: flex-start; padding: var(--space-2) var(--space-3);
  text-align: left; border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-surface); color: var(--color-text-primary); font-size: var(--font-size-sm); cursor: pointer; }
.opt:hover { background: var(--color-surface-hover); }
.opt--on { border-color: var(--color-primary); background: var(--color-primary-soft); }
.opt__id { flex: none; font-weight: var(--font-weight-semibold); color: var(--color-text-secondary); }
.opt__text { flex: 1; min-width: 0; white-space: pre-wrap; }
.foot { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); margin-top: var(--space-3); flex-wrap: wrap; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>