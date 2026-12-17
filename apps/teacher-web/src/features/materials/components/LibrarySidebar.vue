<!-- 资料库左栏：归属筛选 + 分区导航 + 分组 + 回收站。只发事件，不自己取数 -->
<template>
  <aside class="side">
    <p class="side__local"><AppIcon name="monitor" :size="14" /> 本机</p>
    <div class="side__tabs" role="tablist" aria-label="归属范围">
      <button
        v-for="tab in scopes" :key="tab.value" role="tab" type="button"
        class="side__tab" :class="{ 'side__tab--on': scope === tab.value }"
        :aria-selected="scope === tab.value" @click="emit('scope', tab.value)"
      >{{ tab.label }}</button>
    </div>

    <nav class="side__nav">
      <button
        v-for="row in sections" :key="row.key" type="button" class="row"
        :class="{ 'row--on': section === row.key && !group }" @click="emit('section', row.key)"
      >
        <AppIcon :name="row.icon" :size="16" />
        <span class="row__label">{{ row.label }}</span>
        <span class="row__count">{{ row.count }}</span>
      </button>
    </nav>

    <div class="side__grouphead">
      <span>分组</span>
      <button type="button" class="add" title="新建分组" @click="emit('create-group')"><AppIcon name="plus" :size="14" /></button>
    </div>
    <ul v-if="groups.length" class="groups">
      <li v-for="g in groups" :key="g.name" class="groups__item" :class="{ 'groups__item--on': section === 'group' && group === g.name }">
        <button type="button" class="groups__pick" @click="emit('group', g.name)">
          <AppIcon name="folder" :size="15" />
          <span class="row__label">{{ g.name }}</span>
          <span class="row__count">{{ g.count }}</span>
        </button>
        <button type="button" class="groups__del" title="删除分组（文件不删）" @click="emit('delete-group', g.name)"><AppIcon name="close" :size="12" /></button>
      </li>
    </ul>
    <p v-else class="side__hint">还没有分组。建一个，把同一次课的素材放一起。</p>

    <nav class="side__foot">
      <button type="button" class="row" :class="{ 'row--on': section === 'trash' }" @click="emit('section', 'trash')">
        <AppIcon name="trash" :size="16" />
        <span class="row__label">回收站</span>
        <span class="row__count">{{ counts.trash }}</span>
      </button>
    </nav>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { AppIcon } from '@superedu/ui';
import type { LibraryScope, LibrarySection } from '../useLibrary.ts';

const props = defineProps<{
  section: LibrarySection;
  group: string;
  scope: LibraryScope;
  counts: { all: number; artifacts: number; docs: number; uploads: number; favorite: number; links: number; trash: number };
  groups: Array<{ name: string; count: number }>;
}>();

const emit = defineEmits<{
  section: [section: LibrarySection];
  group: [name: string];
  scope: [scope: LibraryScope];
  'create-group': [];
  'delete-group': [name: string];
}>();

const scopes = [
  { value: 'mine' as LibraryScope, label: '我创建的' },
  { value: 'joined' as LibraryScope, label: '我参与的' },
  { value: 'all' as LibraryScope, label: '全部' },
];

const sections = computed(() => [
  { key: 'recent' as LibrarySection, label: '最近', icon: 'history' as const, count: props.counts.all },
  { key: 'favorite' as LibrarySection, label: '收藏', icon: 'star' as const, count: props.counts.favorite },
  { key: 'artifacts' as LibrarySection, label: '产物', icon: 'nib' as const, count: props.counts.artifacts },
  { key: 'docs' as LibrarySection, label: '文档', icon: 'doc' as const, count: props.counts.docs },
  { key: 'links' as LibrarySection, label: '对外链接', icon: 'link' as const, count: props.counts.links },
]);
</script>

<style scoped>
.side { display: flex; flex-direction: column; gap: var(--space-3); width: 216px; flex: 0 0 216px; padding: var(--space-3) var(--space-2); border-right: 1px solid var(--color-border); min-height: 0; overflow: auto; }
.side__local { display: flex; align-items: center; gap: 6px; margin: 0 var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.side__tabs { display: flex; gap: 2px; padding: 2px; border-radius: var(--radius-sm); background: var(--color-surface-2, rgba(0, 0, 0, 0.04)); }
.side__tab { flex: 1; padding: 4px 2px; font-size: var(--font-size-xs); color: var(--color-text-secondary); background: transparent; border: 0; border-radius: calc(var(--radius-sm) - 2px); cursor: pointer; }
.side__tab--on { background: var(--color-surface); color: var(--color-text-primary); font-weight: var(--font-weight-semibold); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08); }
.side__nav, .side__foot { display: grid; gap: 1px; }
.side__foot { margin-top: auto; padding-top: var(--space-2); border-top: 1px solid var(--color-border); }
.row { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px; font-size: var(--font-size-sm); color: var(--color-text-secondary); background: transparent; border: 0; border-radius: var(--radius-sm); cursor: pointer; text-align: left; }
.row:hover { background: var(--color-surface-2, rgba(0, 0, 0, 0.04)); }
.row--on { background: var(--color-surface-2, rgba(0, 0, 0, 0.06)); color: var(--color-text-primary); font-weight: var(--font-weight-semibold); }
.row__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row__count { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.side__grouphead { display: flex; align-items: center; justify-content: space-between; margin: var(--space-2) var(--space-2) 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.add { display: inline-flex; padding: 2px; color: var(--color-text-tertiary); background: transparent; border: 0; border-radius: 4px; cursor: pointer; }
.add:hover { background: var(--color-surface-2, rgba(0, 0, 0, 0.06)); color: var(--color-text-primary); }
.groups { display: grid; gap: 1px; margin: 0; padding: 0; list-style: none; }
.groups__item { display: flex; align-items: center; border-radius: var(--radius-sm); }
.groups__item--on { background: var(--color-surface-2, rgba(0, 0, 0, 0.06)); }
.groups__pick { display: flex; flex: 1; align-items: center; gap: 8px; min-width: 0; padding: 6px 8px; font-size: var(--font-size-sm); color: var(--color-text-secondary); background: transparent; border: 0; cursor: pointer; text-align: left; }
.groups__del { padding: 4px; color: var(--color-text-tertiary); background: transparent; border: 0; border-radius: 4px; cursor: pointer; opacity: 0; }
.groups__item:hover .groups__del { opacity: 1; }
.side__hint { margin: 0 var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-tertiary); line-height: 1.5; }
/* 窄屏不能把分区藏起来：改成横向可滑的一条，最近/收藏/产物…仍然点得到 */
@media (max-width: 900px) {
  .side { flex: 0 0 auto; flex-direction: row; align-items: center; width: 100%; gap: var(--space-2); padding: 8px var(--space-3); border-right: 0; border-bottom: 1px solid var(--color-border); overflow-x: auto; }
  .side__local, .side__grouphead, .side__hint { display: none; }
  .side__tabs { flex: 0 0 auto; }
  .side__tab { flex: 0 0 auto; white-space: nowrap; padding: 4px 8px; }
  .side__nav, .side__foot { display: flex; gap: 2px; }
  .side__foot { margin-top: 0; padding-top: 0; border-top: 0; border-left: 1px solid var(--color-border); padding-left: 4px; }
  .row { width: auto; white-space: nowrap; }
  .groups { display: flex; gap: 2px; }
}
</style>