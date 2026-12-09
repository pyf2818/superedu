<template>
  <div class="home">
    <h1 class="home__title">今天想学什么？</h1>
    <p class="home__sub">可以问课程里的知识、上传资料让我讲解，也可以让我做成动画演示。</p>
    <ComposerBox v-model="draft" class="home__composer" placeholder="例如：老师讲的二叉树遍历我没懂，帮我用动画讲一遍" @submit="onSubmit">
      <template #left>
        <AppButton size="sm" variant="soft" icon="plus" @click="go('/materials')">上传资料</AppButton>
        <AppButton size="sm" icon="book" @click="go('/classroom')">我的课程</AppButton>
        <AppButton size="sm" icon="lightbulb" @click="askGuide">引导我学</AppButton>
      </template>
      <template #footer>
        <span>仅检索你已选课程的公开资料与本人上传资料</span>
        <span>AI 会引导你思考，不代写作业</span>
      </template>
    </ComposerBox>
    <h2 class="home__h2">我的课程</h2>
    <div class="home__grid">
      <AppCard v-for="c in myCourses" :key="c.id" :title="c.name" :description="c.teacher">
        <AppTag tone="primary">{{ c.updated }}</AppTag>
      </AppCard>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { AppButton, AppCard, AppTag, ComposerBox } from '@superedu/ui';
import { myCourses } from '../../app/session.ts';

const router = useRouter();
const draft = ref('');

function onSubmit(value: string): void {
  const text = value.trim();
  if (!text) return;
  void router.push({ path: '/tutor', query: { prompt: text } });
}

function askGuide(): void {
  draft.value = '引导我学：从今天的课程里挑一个我可能没弄懂的点开始';
}

function go(path: string): void {
  void router.push(path);
}
</script>

<style scoped>
.home { max-width: var(--layout-content-max); margin: 0 auto; padding: var(--space-12) var(--space-6) var(--space-10); }
.home__title { font-size: var(--font-size-3xl); font-weight: var(--font-weight-bold); }
.home__sub { margin-top: var(--space-3); color: var(--color-text-secondary); font-size: var(--font-size-lg); }
.home__composer { margin: var(--space-6) 0 var(--space-8); }
.home__h2 { font-size: var(--font-size-lg); font-weight: var(--font-weight-semibold); margin-bottom: var(--space-3); }
.home__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: var(--space-4); }
</style>
