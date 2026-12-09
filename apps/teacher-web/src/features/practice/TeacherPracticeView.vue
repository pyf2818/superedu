<!-- 练习与题库（教师端）：出题 → 发布 → 以学生视角核对题面；删除有作答记录的题目集会被服务端拒绝 -->
<template>
  <AppPage title="练习与题库" description="出题并发布给学生；题目答案与解析只留在服务端，学生端取题拿不到">
    <p v-if="message" class="hint">{{ message }}</p>

    <div class="grid">
      <SetSummaryList
        :sets="sets"
        :active-id="activeId"
        :busy="busy"
        @pick="openSet"
        @remove="removeSet"
        @create="creating = true"
        @refresh="loadSets"
      />

      <SetEditor
        v-if="creating"
        :key="editorKey"
        :busy="busy"
        @submit="createSet"
        @cancel="creating = false"
      />

      <AppCard v-else title="学生视角预览" :description="preview ? preview.set.title + ' · ' + preview.set.course : '在左侧选择一个题目集'">
        <template v-if="preview">
          <p class="hint">以下内容就是学生进入练习时看到的：只有题干与选项，没有答案与解析。</p>
          <ol class="qs">
            <li v-for="q in preview.questions" :key="q.id" class="q">
              <span class="q__stem">{{ q.order }}. {{ q.stem }}</span>
              <span class="q__opts">{{ q.options.map((o) => o.id + '. ' + o.text).join('\u3000') }}</span>
              <span class="q__kp">{{ q.knowledgePoint }} · {{ q.type }} · {{ q.difficulty }}</span>
            </li>
          </ol>
        </template>
        <p v-else class="hint">左侧列表里点一个题目集，这里显示学生看到的题面。</p>
      </AppCard>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { AppCard, AppPage } from '@superedu/ui';
import {
  createPracticeSet, fetchPracticeSet, fetchPracticeSets, removePracticeSet,
  type PracticeQuestionView, type PracticeSetCreateInput, type PracticeSetSummary,
} from '@superedu/sdk';
import SetEditor from './components/SetEditor.vue';
import SetSummaryList from './components/SetSummaryList.vue';

/** 预览：题目视图本身不含答案与解析，教师预览与学生会话拿到的题目口径一致 */

const sets = ref<PracticeSetSummary[]>([]);
const activeId = ref('');
const preview = ref<{ set: PracticeSetSummary; questions: PracticeQuestionView[] } | null>(null);
const creating = ref(false);
const editorKey = ref(0);
const busy = ref(false);
const message = ref('');

function fail(scope: string, err: unknown): void {
  message.value = scope + '失败：' + (err instanceof Error ? err.message : String(err));
}

async function loadSets(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchPracticeSets();
    sets.value = data.items;
    message.value = '共 ' + data.items.length + ' 个题目集';
  } catch (err) {
    fail('读取题库', err);
  } finally {
    busy.value = false;
  }
}

async function openSet(setId: string): Promise<void> {
  creating.value = false;
  activeId.value = setId;
  busy.value = true;
  try {
    preview.value = await fetchPracticeSet(setId);
  } catch (err) {
    fail('读取题目', err);
  } finally {
    busy.value = false;
  }
}

async function createSet(input: Omit<PracticeSetCreateInput, 'role'>): Promise<void> {
  busy.value = true;
  try {
    const data = await createPracticeSet({ ...input });
    message.value = '已发布：' + data.set.title + '（' + data.set.questionCount + ' 题）';
    creating.value = false;
    editorKey.value += 1;
    await loadSets();
    await openSet(data.set.id);
  } catch (err) {
    fail('发布题目集', err);
  } finally {
    busy.value = false;
  }
}

async function removeSet(setId: string): Promise<void> {
  busy.value = true;
  try {
    await removePracticeSet(setId);
    message.value = '已删除题目集';
    if (activeId.value === setId) {
      activeId.value = '';
      preview.value = null;
    }
    await loadSets();
  } catch (err) {
    // 服务端对「已有作答记录」的拒绝要原样告诉老师，不能只说一句失败
    message.value = '删除被拒绝：' + (err instanceof Error ? err.message : String(err))
      + '（已有学生作答记录的题目集不能删除，否则练习报告与错题本会对不上）';
  } finally {
    busy.value = false;
  }
}

onMounted(() => {
  loadSets().catch(() => undefined);
});
</script>

<style scoped>
.grid { display: grid; grid-template-columns: minmax(280px, 1fr) minmax(320px, 1.4fr); gap: var(--space-4); align-items: start; }
@media (max-width: 1080px) { .grid { grid-template-columns: 1fr; } }
.qs { display: grid; gap: var(--space-3); margin: 0; padding: 0; list-style: none; }
.q { display: grid; gap: 2px; padding-bottom: var(--space-2); border-bottom: 1px solid var(--color-border); }
.q:last-child { border-bottom: 0; }
.q__stem { font-size: var(--font-size-sm); white-space: pre-wrap; }
.q__opts { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.q__kp { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-bottom: var(--space-2); }
</style>