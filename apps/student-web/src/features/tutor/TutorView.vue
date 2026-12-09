<template>
  <AppPage :title="PAGE_TITLE" :description="PAGE_DESC">
    <template #actions>
      <AppTag :tone="statusTone">{{ statusLabel }}</AppTag>
      <AppButton v-if="active" size="sm" variant="outline" @click="task.cancel()">停止</AppButton>
    </template>
    <p v-if="task.state.error" class="banner">{{ task.state.error }}</p>
    <div class="layout">
      <div class="layout__main">
        <ComposerBox v-model="draft" :placeholder="PLACEHOLDER" @submit="ask">
          <template #left>
            <AppButton v-for="q in QUICK" :key="q" size="sm" variant="ghost" @click="ask(q)">{{ q }}</AppButton>
          </template>
          <template #footer>
            <span>只检索你可见的课程资料与本人上传资料</span>
            <span>AI 引导你思考，不代写作业</span>
          </template>
        </ComposerBox>
        <AnswerThread :question="question" :answer="task.state.output" :citations="task.state.citations" :live="active" />
        <AgentPlanPanel v-if="task.state.plan.length" :steps="task.state.plan" title="讲解计划" />
        <AgentApprovalCard v-if="task.state.approval" :approval="task.state.approval" @decide="task.decide($event)" />
        <AgentActivityFeed :events="task.state.events" title="执行轨迹" />
      </div>
      <aside class="layout__side">
        <section class="panel">
          <header class="panel__head"><h3>讲解产物</h3><span class="panel__hint">{{ task.state.artifacts.length }} 个</span></header>
          <AgentArtifactCard
            v-for="item in task.state.artifacts"
            :key="item.id"
            :artifact="item"
            :url="item.fileName ? artifactUrl(item.fileName) : undefined"
            @preview="previewUrl = $event"
          />
          <p v-if="!task.state.artifacts.length" class="panel__empty">讲解稿与可视化动画会出现在这里。</p>
        </section>
        <div v-if="previewUrl" class="preview">
          <header class="preview__head">
            <span class="preview__url">{{ previewUrl }}</span>
            <AppButton size="sm" variant="ghost" @click="previewUrl = ''">关闭预览</AppButton>
          </header>
          <iframe class="preview__frame" :src="previewUrl" sandbox="allow-scripts" title="讲解预览" />
        </div>
        <AppCard title="下一步可以">
          <div class="next">
            <AppButton size="sm" variant="soft" @click="go('/visual')">做成动画讲解</AppButton>
            <AppButton size="sm" variant="outline" @click="go('/materials')">上传我的资料</AppButton>
          </div>
        </AppCard>
        <AppCard title="这条讲解依据什么">
          <p class="evidence">{{ citationText }}</p>
        </AppCard>
      </aside>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { AgentActivityFeed, AgentApprovalCard, AgentArtifactCard, AgentPlanPanel, AppButton, AppCard, AppPage, AppTag, ComposerBox } from '@superedu/ui';
import { artifactUrl } from '../../app/api-client.ts';
import { useAgentTask } from '../../app/useAgentTask.ts';
import AnswerThread from './components/AnswerThread.vue';

const PAGE_TITLE = '学习对话';
const PAGE_DESC = '基于课程资料的引用式答疑：先定位卡点，再分步引导，出口是你能自己讲一遍。';
const PLACEHOLDER = '例如：老师讲的参数传递我没懂，列表传进函数为什么会被改掉？';
const QUICK = ['引导我学：从问题开始', '换一种讲法', '帮我做一份复习提纲'];

const route = useRoute();
const router = useRouter();
const task = useAgentTask();
const draft = ref('');
const question = ref('');
const previewUrl = ref('');

const initialPrompt = computed(() => (typeof route.query.prompt === 'string' ? route.query.prompt : ''));

const active = computed(() => task.active.value);

const statusLabel = computed(() => {
  const map: Record<string, string> = {
    created: '待提问', running: '讲解中', awaiting_approval: '等待确认', paused: '已暂停',
    completed: '已结束', failed: '失败',
  };
  return map[task.state.status] ?? task.state.status;
});

const statusTone = computed<'neutral' | 'primary' | 'success' | 'warning' | 'danger'>(() => {
  if (task.state.status === 'failed') return 'danger';
  if (task.state.status === 'running') return 'primary';
  if (task.state.status === 'awaiting_approval') return 'warning';
  return 'neutral';
});

const citationText = computed(() => {
  if (!task.state.citations.length) return '本次讲解尚未检索到课程资料：可以先把讲义上传到「我的资料」。';
  return task.state.citations.map((item, index) => '[' + (index + 1) + '] ' + item.docTitle).join('\n');
});

function ask(value: string): void {
  const text = value.trim();
  if (!text) return;
  question.value = text;
  draft.value = '';
  void task.start({ platform: 'study', prompt: text, kbBaseIds: [], sandbox: 'read-only' });
}

function go(path: string): void {
  void router.push(path);
}

// 首页输入框跳转过来时直接开讲：学生已经表达过问题了，不该再让他点一次
if (initialPrompt.value) {
  ask(initialPrompt.value);
}

onBeforeUnmount(() => task.dispose());
</script>

<style scoped>
.layout { display: grid; grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr); gap: var(--space-6); align-items: start; }
@media (max-width: 1080px) { .layout { grid-template-columns: minmax(0, 1fr); } }
.layout__main { display: grid; gap: var(--space-4); min-width: 0; }
.layout__side { display: grid; gap: var(--space-4); min-width: 0; position: sticky; top: var(--space-4); }
.panel { display: grid; gap: var(--space-3); align-content: start; }
.panel__head { display: flex; justify-content: space-between; align-items: baseline; }
.panel__head h3 { font-size: var(--font-size-base); font-weight: var(--font-weight-semibold); }
.panel__hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.panel__empty { font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.preview { display: grid; gap: var(--space-2); }
.preview__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); min-width: 0; }
.preview__url { flex: 1; min-width: 0; text-align: left; font-size: var(--font-size-xs); color: var(--color-text-tertiary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.preview__frame { width: 100%; height: 420px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface); }
.next { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.evidence { font-size: var(--font-size-sm); color: var(--color-text-secondary); white-space: pre-wrap; }
.banner { padding: var(--space-3); border-radius: var(--radius-sm); background: var(--color-code-bg);
  color: var(--color-danger); font-size: var(--font-size-sm); }
</style>
