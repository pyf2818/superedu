<template>
  <AppPage :title="PAGE_TITLE" :description="PAGE_DESC">
    <template #actions>
      <AppTag :tone="active ? 'primary' : 'neutral'">{{ active ? '生成中' : (task.state.artifacts.length ? '可播放' : '待生成') }}</AppTag>
    </template>
    <p v-if="task.state.error" class="banner">{{ task.state.error }}</p>
    <div class="layout">
      <div class="layout__main">
        <ComposerBox v-model="draft" :placeholder="PLACEHOLDER" @submit="explain">
          <template #left>
            <AppButton v-for="c in CONCEPTS" :key="c" size="sm" variant="ghost" @click="explain('用动画讲解：' + c)">{{ c }}</AppButton>
          </template>
          <template #footer>
            <span>产出：分步动画 + 进度条 + 自检问题，可离线打开</span>
            <span>结论都带引用，可回到课程资料核对</span>
          </template>
        </ComposerBox>
        <section class="stage-wrap">
          <header class="stage-head">
            <h3>讲解动画</h3>
            <a v-if="previewUrl" class="stage-link" :href="previewUrl" target="_blank" rel="noreferrer">新窗口打开</a>
          </header>
          <iframe v-if="previewUrl" class="stage-frame" :src="previewUrl" sandbox="allow-scripts" title="讲解动画" />
          <p v-else class="stage-empty">还没有动画：先给一个想弄懂的概念，例如「关系的三种范式」。生成后可以在这里点击播放。</p>
        </section>
        <AgentPlanPanel v-if="task.state.plan.length" :steps="task.state.plan" title="讲解计划" />
        <AgentActivityFeed :events="task.state.events" title="执行轨迹" />
      </div>
      <aside class="layout__side">
        <AppCard title="本次产出">
          <ul class="list">
            <li v-for="item in task.state.artifacts" :key="item.id">
              <span class="list__title">{{ item.title }}</span>
              <span class="list__meta">{{ item.type }} · v{{ item.version }} · {{ item.status }}</span>
              <AppButton v-if="item.fileName" size="sm" variant="soft" @click="previewUrl = artifactUrl(item.fileName)">播放</AppButton>
            </li>
          </ul>
          <p v-if="!task.state.artifacts.length" class="list__empty">讲解稿与动画会出现在这里。</p>
        </AppCard>
        <AppCard title="引用来源">
          <p class="evidence">{{ citationText }}</p>
        </AppCard>
      </aside>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { AgentActivityFeed, AgentPlanPanel, AppButton, AppCard, AppPage, AppTag, ComposerBox } from '@superedu/ui';
import { artifactUrl } from '../../app/api-client.ts';
import { useAgentTask } from '../../app/useAgentTask.ts';

const PAGE_TITLE = '可视化讲解';
const PAGE_DESC = '把概念渲染成可播放的分步动画：先看整体结构，再逐步展开，最后用自检问题收口。';
const PLACEHOLDER = '例如：用动画讲解：二叉树的前序遍历为什么是「根左右」？';
const CONCEPTS = ['二分查找', '参数传递', '二叉树遍历'];

const task = useAgentTask();
const draft = ref('');
const previewUrl = ref('');
const active = computed(() => task.active.value);

// 新产物出现时自动挂到播放区：动画类优先，避免学生再点一次
watch(() => task.state.artifacts.length, () => {
  const list = task.state.artifacts;
  const picked = list.find((item) => item.type === 'animation' && item.fileName) ?? list.find((item) => item.fileName);
  if (picked && picked.fileName) previewUrl.value = artifactUrl(picked.fileName);
});

const citationText = computed(() => {
  if (!task.state.citations.length) return '本次讲解未使用课程资料，请以教材为准。';
  return task.state.citations.map((item, index) => '[' + (index + 1) + '] ' + item.docTitle).join('\n');
});

function explain(value: string): void {
  const text = value.trim();
  if (!text) return;
  draft.value = '';
  previewUrl.value = '';
  void task.start({ platform: 'study', prompt: text, kbBaseIds: [], sandbox: 'read-only' });
}

onBeforeUnmount(() => task.dispose());
</script>

<style scoped>
.layout { display: grid; grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr); gap: var(--space-6); align-items: start; }
@media (max-width: 1080px) { .layout { grid-template-columns: minmax(0, 1fr); } }
.layout__main { display: grid; gap: var(--space-4); min-width: 0; }
.layout__side { display: grid; gap: var(--space-4); min-width: 0; }
.stage-wrap { display: grid; gap: var(--space-2); }
.stage-head { display: flex; align-items: baseline; justify-content: space-between; }
.stage-head h3 { font-size: var(--font-size-base); font-weight: var(--font-weight-semibold); }
.stage-link { font-size: var(--font-size-xs); color: var(--color-primary); }
.stage-frame { width: 100%; height: 560px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface); }
.stage-empty { padding: var(--space-4); border: 1px dashed var(--color-border); border-radius: var(--radius-md);
  color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
.list { display: grid; gap: var(--space-3); }
.list li { display: grid; gap: 2px; justify-items: start; }
.list__title { font-size: var(--font-size-sm); }
.list__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.list__empty { font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.evidence { font-size: var(--font-size-sm); color: var(--color-text-secondary); white-space: pre-wrap; }
.banner { padding: var(--space-3); border-radius: var(--radius-sm); background: var(--color-code-bg);
  color: var(--color-danger); font-size: var(--font-size-sm); }
</style>
