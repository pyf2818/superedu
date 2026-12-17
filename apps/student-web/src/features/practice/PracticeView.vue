<!-- 练习与错题：题目集 → 作答 → 服务端判定 → 错题本。判分只在服务端做，前端不持有答案 -->
<template>
  <AppPage title="练习与错题" description="按课程知识点自测；答错的题自动进错题本，重练答对后自动销账">
    <p v-if="message" class="hint">{{ message }}</p>

    <div class="tabs">
      <button v-for="t in TABS" :key="t.key" type="button" class="tab" :class="{ 'tab--on': tab === t.key }" @click="switchTab(t.key)">
        {{ t.label }}
        <span v-if="t.key === 'wrong' && openWrongCount" class="tab__badge">{{ openWrongCount }}</span>
      </button>
    </div>

    <template v-if="tab === 'sets'">
      <ResultPanel v-if="result" :result="result" :busy="busy" @retry="retry" @to-wrong="toWrong" />
      <template v-else-if="variants && variantSet">
        <p class="note">{{ variants.note }}</p>
        <QuizRunner :set="variantSet" :questions="variants.questions" :busy="busy" @submit="submit" @back="closeVariants" />
      </template>
      <QuizRunner
        v-else-if="activeSet && questions.length"
        :set="activeSet"
        :questions="questions"
        :busy="busy"
        @submit="submit"
        @back="closeSet"
      />
      <SetList v-else :sets="sets" :active-id="activeSet?.id ?? ''" :busy="busy" @pick="openSet" @refresh="loadSets" />
    </template>

    <WrongBook
      v-else
      :items="wrongs"
      :busy="busy"
      :include-resolved="includeResolved"
      @resolve="resolve"
      @retry-set="retrySet"
      @variants="openVariants"
      @refresh="loadWrongs"
      @toggle-resolved="toggleResolved"
    />
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppPage } from '@superedu/ui';
import {
  fetchPracticeSet, fetchPracticeSets, fetchPracticeVariants, fetchWrongBook, resolveWrongItem, submitPracticeAttempt,
  type AttemptResult, type PracticeQuestionView, type PracticeSetSummary, type PracticeVariants, type WrongItem,
} from '@superedu/sdk';
import SetList from './components/SetList.vue';
import QuizRunner from './components/QuizRunner.vue';
import ResultPanel from './components/ResultPanel.vue';
import WrongBook from './components/WrongBook.vue';

const TABS = [
  { key: 'sets' as const, label: '练习' },
  { key: 'wrong' as const, label: '错题本' },
];

const tab = ref<'sets' | 'wrong'>('sets');
const sets = ref<PracticeSetSummary[]>([]);
const activeSet = ref<PracticeSetSummary | null>(null);
const questions = ref<PracticeQuestionView[]>([]);
const result = ref<AttemptResult | null>(null);
const wrongs = ref<WrongItem[]>([]);
const includeResolved = ref(false);
const busy = ref(false);
const message = ref('');

const openWrongCount = computed(() => sets.value.reduce((sum, s) => sum + s.openWrong, 0));

/** 变式训练：题目来自题库同知识点，题目集与计分范围都由服务端给定 */
const variants = ref<PracticeVariants | null>(null);
const variantSet = computed<PracticeSetSummary | null>(() => {
  const v = variants.value;
  if (!v) return null;
  return {
    id: v.setId,
    course: v.setTitle,
    title: '变式训练 · ' + v.knowledgePoint,
    source: '题库同类题（同题目集 / 同知识点）',
    questionCount: v.questions.length,
    knowledgePoints: [v.knowledgePoint],
    attempted: 0,
    bestScore: null,
    lastAt: null,
    openWrong: 0,
  };
});

async function openVariants(questionId: string): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchPracticeVariants(questionId);
    message.value = data.note;
    if (!data.questions.length) {
      variants.value = null;
      return;
    }
    tab.value = 'sets';
    result.value = null;
    activeSet.value = null;
    questions.value = [];
    variants.value = data;
  } catch (err) {
    fail('读取同类题', err);
  } finally {
    busy.value = false;
  }
}

function closeVariants(): void {
  variants.value = null;
}
const lastVariantQuestionId = ref('');

function fail(scope: string, err: unknown): void {
  message.value = scope + '失败：' + (err instanceof Error ? err.message : String(err));
}

async function loadSets(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchPracticeSets();
    sets.value = data.items;
    message.value = data.items.length ? '共 ' + data.items.length + ' 个题目集' : '还没有题目集';
  } catch (err) {
    fail('读取题目集', err);
  } finally {
    busy.value = false;
  }
}

async function loadWrongs(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchWrongBook(includeResolved.value);
    wrongs.value = data.items;
    message.value = data.items.length ? '错题 ' + data.items.length + ' 道' : '当前没有错题记录';
  } catch (err) {
    fail('读取错题本', err);
  } finally {
    busy.value = false;
  }
}

async function openSet(setId: string): Promise<void> {
  busy.value = true;
  try {
    const detail = await fetchPracticeSet(setId);
    activeSet.value = detail.set;
    questions.value = detail.questions;
    result.value = null;
    variants.value = null;
    message.value = detail.questions.length ? '' : '这个题目集还没有题目';
  } catch (err) {
    fail('打开题目集', err);
  } finally {
    busy.value = false;
  }
}

function closeSet(): void {
  activeSet.value = null;
  questions.value = [];
  result.value = null;
  variants.value = null;
}

async function submit(answers: { questionId: string; choice: string[] }[], elapsedMs: number): Promise<void> {
  const current = variants.value;
  const setId = current?.setId ?? activeSet.value?.id;
  if (!setId) return;
  busy.value = true;
  try {
    const data = await submitPracticeAttempt({
      setId,
      answers,
      elapsedMs,
      ...(current ? { questionIds: current.questions.map((q) => q.id) } : {}),
    });
    result.value = data.result;
    if (current) lastVariantQuestionId.value = current.questionId;
    variants.value = null;
    message.value = '已提交：' + data.result.score + ' 分（' + data.result.correctCount + '/' + data.result.total + '）'
      + (current ? ' · 本次只计这组同类题' : '');
    // 练习后题目集的「最好成绩 / 待订正」会变，顺手刷新列表，避免回到列表时看到旧数字
    sets.value = (await fetchPracticeSets()).items;
  } catch (err) {
    fail('提交作答', err);
  } finally {
    busy.value = false;
  }
}

async function retry(): Promise<void> {
  const questionId = lastVariantQuestionId.value;
  const set = activeSet.value;
  result.value = null;
  if (!set && questionId) {
    await openVariants(questionId);
    return;
  }
  if (!set) return;
  await openSet(set.id);
}

async function resolve(questionId: string, resolved: boolean): Promise<void> {
  busy.value = true;
  try {
    await resolveWrongItem(questionId, resolved);
    await loadWrongs();
    sets.value = (await fetchPracticeSets()).items;
  } catch (err) {
    fail('更新错题状态', err);
  } finally {
    busy.value = false;
  }
}

async function toggleResolved(value: boolean): Promise<void> {
  includeResolved.value = value;
  await loadWrongs();
}

async function retrySet(setId: string): Promise<void> {
  if (!setId) return;
  tab.value = 'sets';
  await openSet(setId);
}

async function toWrong(): Promise<void> {
  tab.value = 'wrong';
  await loadWrongs();
}

async function switchTab(key: 'sets' | 'wrong'): Promise<void> {
  tab.value = key;
  if (key === 'wrong') await loadWrongs();
}

onMounted(() => {
  loadSets().catch(() => undefined);
});
</script>

<style scoped>
.tabs { display: flex; gap: var(--space-2); }
.tab { display: inline-flex; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-3);
  font-size: var(--font-size-sm); color: var(--color-text-secondary); background: none; border: 1px solid transparent;
  border-radius: var(--radius-sm); cursor: pointer; }
.tab:hover { background: var(--color-surface-hover); }
.tab--on { color: var(--color-text-primary); border-color: var(--color-border); background: var(--color-surface); }
.tab__badge { min-width: 18px; padding: 0 5px; border-radius: 9px; font-size: var(--font-size-xs);
  line-height: 18px; text-align: center; color: var(--color-warning); background: var(--color-code-bg); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>