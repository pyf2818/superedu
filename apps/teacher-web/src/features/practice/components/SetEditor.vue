<!-- 题目集编辑器：本地预检只拦结构性问题，最终以服务端校验为准（服务端返回的错误原样展示） -->
<template>
  <AppCard title="新建题目集" description="题目入库后学生端即可练习；答案与解析只留在服务端，取题接口不下发">
    <div class="meta">
      <input v-model="course" class="field" placeholder="课程，例如 数据结构与算法" />
      <input v-model="title" class="field" placeholder="题目集标题，例如 第 6 章 · 树与二叉树 · 基础自测" />
      <input v-model="source" class="field" placeholder="来源（可留空，默认「教师自编题」）" />
    </div>

    <div class="qs">
      <QuestionDraftCard
        v-for="(d, i) in drafts"
        :key="i"
        :draft="d"
        :index="i"
        @update:draft="replaceDraft(i, $event)"
        @remove="removeQuestion(i)"
      />
    </div>

    <div class="acts">
      <AppButton size="sm" variant="soft" @click="addQuestion">新增一题</AppButton>
      <AppButton size="sm" variant="primary" :disabled="busy || issues.length > 0" @click="submit">保存并发布</AppButton>
      <AppButton size="sm" variant="ghost" :disabled="busy" @click="emit('cancel')">放弃</AppButton>
      <span class="hint">{{ drafts.length }} 道题 · {{ totalPoints }} 个知识点</span>
    </div>

    <ul v-if="issues.length" class="issues">
      <li v-for="issue in issues.slice(0, 8)" :key="issue">{{ issue }}</li>
      <li v-if="issues.length > 8" class="issues__more">还有 {{ issues.length - 8 }} 条…</li>
    </ul>
    <p v-else class="ok">预检通过：可以保存</p>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { AppButton, AppCard } from '@superedu/ui';
import type { PracticeSetCreateInput } from '@superedu/sdk';
import QuestionDraftCard from './QuestionDraftCard.vue';
import { emptyQuestion, precheck, toPayload, type QuestionDraft } from '../draft.ts';

defineProps<{ busy: boolean }>();
const emit = defineEmits<{ submit: [input: Omit<PracticeSetCreateInput, 'role'>]; cancel: [] }>();

const course = ref('');
const title = ref('');
const source = ref('');
const drafts = ref<QuestionDraft[]>([emptyQuestion(), emptyQuestion(), emptyQuestion()]);

const issues = computed(() => precheck(drafts.value, { course: course.value, title: title.value }));
const totalPoints = computed(() => new Set(drafts.value.map((d) => d.knowledgePoint.trim()).filter(Boolean)).size);

function addQuestion(): void {
  drafts.value.push(emptyQuestion());
}

function removeQuestion(index: number): void {
  drafts.value.splice(index, 1);
}

/** 子组件整体回写草稿时替换该项；字段级编辑走同一对象的就地修改（父子共享草稿） */
function replaceDraft(index: number, next: QuestionDraft): void {
  drafts.value[index] = next;
}

function submit(): void {
  emit('submit', {
    course: course.value.trim(),
    title: title.value.trim(),
    source: source.value.trim(),
    questions: toPayload(drafts.value),
  });
}
</script>

<style scoped>
.meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--space-2); margin-bottom: var(--space-3); }
.qs { display: grid; gap: var(--space-3); }
.acts { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-3); }
.field { padding: var(--space-2); font-size: var(--font-size-sm); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); min-width: 0; }
.issues { margin: var(--space-3) 0 0; padding-left: var(--space-4); font-size: var(--font-size-xs); color: var(--color-danger); display: grid; gap: 2px; }
.issues__more { color: var(--color-text-tertiary); }
.ok { margin-top: var(--space-3); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>