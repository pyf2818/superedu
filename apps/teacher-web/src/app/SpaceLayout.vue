<!-- 统一教学空间：将原本平铺在侧栏的 专业课程 / 知识库 / 资料库 / 产物 / 题库 收归为一处标签页工作区 -->
<template>
  <div class="space">
    <nav class="space__tabs" aria-label="教学空间分区">
      <RouterLink v-for="tab in TABS" :key="tab.to" :to="tab.to" class="space__tab">
        <AppIcon :name="tab.icon" :size="14" />
        <span>{{ tab.label }}</span>
      </RouterLink>
    </nav>
    <div class="space__body">
      <RouterView />
    </div>
  </div>
</template>

<script setup lang="ts">
import { RouterLink, RouterView } from 'vue-router';
import { AppIcon, type IconName } from '@superedu/ui';

const TABS: Array<{ label: string; to: string; icon: IconName }> = [
  { label: '专业与课程', to: '/space/curriculum', icon: 'book' },
  { label: '我的知识库', to: '/space/knowledge', icon: 'folder' },
  { label: '资料库', to: '/space/materials', icon: 'doc' },
  { label: '产物中心', to: '/space/artifacts', icon: 'grid' },
  { label: '练习与题库', to: '/space/practice', icon: 'clipboard' },
];
</script>

<style scoped>
.space { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.space__tabs {
  display: flex; align-items: center; gap: 6px; padding: 10px var(--space-6) 0;
  border-bottom: 1px solid var(--color-border); background: var(--color-bg-elevated); overflow-x: auto; flex: none;
}
.space__tab {
  display: inline-flex; align-items: center; gap: 6px; padding: 8px 12px; margin-bottom: -1px;
  border-bottom: 2px solid transparent; font-size: var(--font-size-xs); color: var(--color-text-secondary); white-space: nowrap;
}
.space__tab:hover { color: var(--color-text-primary); }
.space__tab.router-link-active { border-bottom-color: var(--color-primary); color: var(--color-primary); font-weight: var(--font-weight-medium); }
.space__body { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
</style>
