<template>
  <AppPage :title="PAGE_TITLE" :description="PAGE_DESC">
    <template #actions><AppTag tone="warning">{{ MILESTONE }} 起建设</AppTag></template>
    <div class="grid">
      <AppCard v-for="m in modules" :key="m.name" :title="m.name" :description="m.plan">
        <AppTag tone="neutral">交付里程碑 {{ m.milestone }}</AppTag>
      </AppCard>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { AppCard, AppPage, AppTag } from '@superedu/ui';

const PAGE_TITLE = '比赛信息';
const PAGE_DESC = '浏览公开的赛事时间线、赛程与规程文件，关注后可收到关键节点提醒。';
const MILESTONE = 'M5';

const modules = [
  { name: '时间线与赛程', plan: '赛事层级、报名与比赛节点一目了然', milestone: 'M5' },
  { name: '文件预览下载', plan: '规程与方案在线预览、按需下载', milestone: 'M5' },
  { name: '关注与提醒', plan: '关注赛道与赛项，节点变更及时通知', milestone: 'M5' },
];
</script>

<style scoped>
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--space-4); }
</style>
