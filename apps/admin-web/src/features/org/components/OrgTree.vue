<!-- 组织树：固定三层（院系→专业→班级），只负责展示，权限判断在服务端 -->
<template>
  <div class="tree">
    <div v-for="college in colleges" :key="college.id" class="group">
      <div class="row row--top">
        <span class="row__name">{{ college.name }}</span>
        <AppTag tone="neutral">院系</AppTag>
      </div>
      <div v-for="major in childrenOf(college.id)" :key="major.id" class="group group--sub">
        <div class="row">
          <span class="row__name">{{ major.name }}</span>
          <AppTag tone="primary">专业</AppTag>
        </div>
        <div v-for="klass in childrenOf(major.id)" :key="klass.id" class="row row--leaf">
          <span class="row__name">{{ klass.name }}</span>
          <span class="row__hint">{{ countOf(klass.id) }} 人</span>
        </div>
      </div>
    </div>
    <p v-if="!colleges.length" class="empty">还没有组织节点。</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { AppTag } from '@superedu/ui';
import type { OrgUnit } from '../../../app/api-client.ts';

const props = defineProps<{ units: OrgUnit[]; counts: Record<string, number> }>();

const colleges = computed(() => props.units.filter((u) => u.kind === 'college'));

function childrenOf(id: string): OrgUnit[] {
  return props.units.filter((u) => u.parentId === id);
}

function countOf(id: string): number {
  return props.counts[id] ?? 0;
}
</script>

<style scoped>
.tree { display: grid; gap: var(--space-2); }
.group { display: grid; gap: var(--space-1, 4px); }
.group--sub { margin-left: var(--space-3); }
.row { display: flex; align-items: center; gap: var(--space-2); padding: 2px 0; min-width: 0; }
.row--top { font-weight: 600; }
.row--leaf { margin-left: var(--space-3); color: var(--color-text-secondary); font-size: var(--font-size-sm); }
.row__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row__hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.empty { font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
</style>
