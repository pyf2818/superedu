<template>
  <div class="home">
    <GreetingHero />
    <ModeChips v-model="mode" :items="modes" class="home__modes" />
    <ComposerBox v-model="draft" class="home__composer" @submit="onSubmit">
      <template #left>
        <AppIconButton name="plus" label="添加附件" />
        <AppButton size="sm" icon="nib" variant="soft">自动执行</AppButton>
        <AppButton size="sm" icon="book">知识库检索</AppButton>
        <AppButton size="sm" icon="globe">连接器</AppButton>
      </template>
      <template #footer>
        <span>工作目录：../superedu-workspace</span>
        <span>当前内容由 AI 生成，请核对后使用</span>
      </template>
    </ComposerBox>
    <div class="home__grid">
      <AppCard v-for="c in quickStarts" :key="c.title" :title="c.title" :description="c.desc">
        <AppTag tone="primary">{{ c.badge }}</AppTag>
      </AppCard>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { AppButton, AppCard, AppIconButton, AppTag, ComposerBox, ModeChips } from '@superedu/ui';
import GreetingHero from './components/GreetingHero.vue';

const mode = ref('teaching');
const draft = ref('');
const router = useRouter();

const MODE_PATHS: Record<string, string> = {
  teaching: '/teaching',
  office: '/office',
  competition: '/competition',
  general: '/',
};

const modes = [
  { key: 'teaching', label: '备课', icon: 'book' },
  { key: 'office', label: '办公', icon: 'clipboard' },
  { key: 'competition', label: '竞赛', icon: 'trophy' },
  { key: 'general', label: '通用', icon: 'nib' },
] as const;

const quickStarts = [
  { title: '按 BOPPPS 设计一节新课', desc: '读取课程大纲与教材章节，生成含评价点的教案骨架', badge: '教学' },
  { title: '把本章知识点做成动画网页', desc: '生成可交互、可翻页的单文件 HTML 课件', badge: '课件' },
  { title: '汇总三份报名表并核对差异', desc: '表格清洗、合并、差异清单与图表输出', badge: '办公' },
  { title: '查看本专业对口赛项时间线', desc: '按赛道聚合赛程节点与规程文件，支持订阅提醒', badge: '竞赛' },
];

function onSubmit(value: string): void {
  const path = MODE_PATHS[mode.value] ?? '/teaching';
  void router.push({ path, query: { prompt: value } });
}
</script>

<style scoped>
.home { max-width: var(--layout-content-max); margin: 0 auto; padding: var(--space-12) var(--space-6) var(--space-10); }
.home__modes { margin: var(--space-6) 0 var(--space-4); }
.home__composer { margin-bottom: var(--space-8); }
.home__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: var(--space-4); }
</style>
