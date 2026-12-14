<!--
  选择题卡片：模型在 AskUserQuestion 上挂起时，把问题摊在对话流里，点选项即作答。
  自足组件——直接调 SDK 回填答案，父组件不用再接一遍回调（三端 Agent 页共用同一套对话流）。
-->
<template>
  <section class="q">
    <article v-for="q in questions" :key="q.id" class="q__item">
      <p v-if="q.header" class="q__head">{{ q.header }}</p>
      <p class="q__text">{{ q.question }}</p>
      <div class="q__opts">
        <button
          v-for="opt in q.options"
          :key="opt.label"
          type="button"
          class="q__opt"
          :disabled="picked[q.id] !== undefined"
          @click="pick(q.id, opt.label)"
        >
          <span class="q__label">{{ opt.label }}</span>
          <span v-if="opt.description" class="q__desc">{{ opt.description }}</span>
        </button>
      </div>
      <p v-if="picked[q.id]" class="q__done">已作答：{{ picked[q.id] }}</p>
    </article>
    <p v-if="failed" class="q__err">{{ failed }}</p>
  </section>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import { answerQuestion, type AgentQuestion } from '@superedu/sdk';

const props = defineProps<{ taskId: string; questions: AgentQuestion[] }>();

const picked = reactive<Record<string, string>>({});
const failed = ref('');

async function pick(questionId: string, label: string): Promise<void> {
  if (picked[questionId] !== undefined) return;
  failed.value = '';
  try {
    await answerQuestion(props.taskId, questionId, label);
    picked[questionId] = label;
  } catch (err) {
    // 失败要如实说：可能是问题已超时，或任务已经不在了
    failed.value = '作答提交失败：' + (err instanceof Error ? err.message : String(err));
  }
}
</script>

<style scoped>
.q { display: grid; gap: var(--space-3); padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-primary); border-radius: var(--radius-md); background: var(--color-surface); }
.q__item { display: grid; gap: var(--space-2); }
.q__head { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.q__text { margin: 0; font-size: var(--font-size-sm); color: var(--color-text-primary); line-height: 1.6; }
.q__opts { display: grid; gap: 6px; }
.q__opt {
  display: grid; gap: 2px; padding: 8px 12px; text-align: left;
  border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-bg-elevated); color: var(--color-text-secondary); cursor: pointer;
}
.q__opt:hover:not(:disabled) { border-color: var(--color-primary); color: var(--color-text-primary); }
.q__opt:disabled { cursor: default; opacity: .55; }
.q__label { font-size: var(--font-size-sm); }
.q__desc { font-size: 11px; color: var(--color-text-tertiary); }
.q__done { margin: 0; font-size: var(--font-size-xs); color: var(--color-success); }
.q__err { margin: 0; font-size: var(--font-size-xs); color: var(--color-danger); }
</style>
