<!--
  办公输入框的「数据与资料」选择器：源表（工作区表格）、知识库（检索范围）、资料（知识库文件与资料库文件夹）。
  三样都真的进任务：源表走 attachments，知识库走 kbBaseIds，资料正文随任务提交。
-->
<template>
  <div class="picker">
    <input :value="keyword" class="picker__search" placeholder="搜索表格、知识库或资料…" @input="emit('update:keyword', ($event.target as HTMLInputElement).value)" />

    <section class="picker__sec">
      <header class="picker__head">源表 · 工作区表格<span>{{ tables.length }}</span></header>
      <button
        v-for="file in tables"
        :key="file.name"
        type="button"
        class="picker__row"
        :class="{ 'picker__row--on': file.name === table }"
        @click="emit('update:table', file.name)"
      >
        <AppIcon name="folder" :size="13" />
        <span class="picker__name">{{ file.name }}</span>
        <span class="picker__meta">{{ file.rows }} 行</span>
      </button>
      <p v-if="!tables.length" class="picker__empty">工作区 uploads/ 下还没有表格：把 CSV 放进工作区，或到「知识库」页上传。</p>
    </section>

    <section class="picker__sec">
      <header class="picker__head">
        知识库 · 检索范围<span>{{ baseIds.length ? '已选 ' + baseIds.length : '默认全部可见' }}</span>
      </header>
      <label v-for="base in bases" :key="base.id" class="picker__check">
        <input type="checkbox" :checked="baseIds.includes(base.id)" @change="emit('toggle-base', base.id)" />
        <span class="picker__name">{{ base.name }}</span>
        <span class="picker__meta">{{ base.visibility === 'private' ? '私有' : '公开' }}</span>
      </label>
      <p v-if="!bases.length" class="picker__empty">还没有知识库：到「知识库」页上传教材或课程标准。</p>
    </section>

    <section class="picker__sec">
      <header class="picker__head">资料 · 知识库文件与资料库文件夹<span>已选 {{ materialIds.length }}</span></header>
      <label v-for="doc in docs" :key="doc.id" class="picker__check">
        <input type="checkbox" :checked="materialIds.includes('kb:' + doc.id)" @change="emit('toggle-material', 'kb:' + doc.id)" />
        <AppIcon name="book" :size="12" />
        <span class="picker__name">{{ doc.title }}</span>
      </label>
      <div v-for="group in groups" :key="group.name" class="picker__group">
        <header class="picker__ghead">
          <AppIcon name="folder" :size="12" />
          <span class="picker__gname">{{ group.name }}</span>
          <button type="button" class="picker__link" @click="emit('toggle-group', group.items)">整组选取</button>
        </header>
        <label v-for="item in group.items" :key="item.id" class="picker__check">
          <input type="checkbox" :checked="materialIds.includes('lib:' + item.id)" @change="emit('toggle-material', 'lib:' + item.id)" />
          <span class="picker__name">{{ item.name }}</span>
        </label>
      </div>
      <p v-if="!docs.length && !groups.length" class="picker__empty">还没有可关联的资料：到「知识库」页上传教材，或先让 Agent 产出文件。</p>
    </section>

    <p v-if="note" class="picker__warn">{{ note }}</p>
  </div>
</template>

<script setup lang="ts">
import { AppIcon } from '@superedu/ui';
import type { KbBase, KbDocSummary } from '@superedu/sdk';
import type { InputFile } from '../../../app/api-client.ts';
import type { LibraryItem } from '../../../app/api-library.ts';
import type { SourceGroup } from '../composables/useOfficeSources.ts';

defineProps<{
  tables: InputFile[];
  bases: KbBase[];
  docs: KbDocSummary[];
  groups: SourceGroup[];
  table: string;
  baseIds: string[];
  materialIds: string[];
  keyword: string;
  note: string;
}>();

const emit = defineEmits<{
  'update:table': [value: string];
  'update:keyword': [value: string];
  'toggle-base': [id: string];
  'toggle-material': [id: string];
  'toggle-group': [items: LibraryItem[]];
}>();
</script>

<style scoped>
.picker { display: grid; gap: 10px; max-height: min(60vh, 440px); overflow-y: auto; }
.picker__search {
  width: 100%; height: 26px; padding: 0 8px; font-size: var(--font-size-xs);
  color: var(--color-text-primary); background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
}
.picker__sec { display: grid; gap: 2px; }
.picker__head {
  display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 2px;
  font-size: var(--font-size-xs); color: var(--color-text-tertiary);
}
.picker__row {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 8px; border: 1px solid transparent; border-radius: var(--radius-sm);
  background: transparent; color: var(--color-text-secondary); font-size: var(--font-size-xs); cursor: pointer; text-align: left;
}
.picker__row:hover { background: var(--color-surface-hover); }
.picker__row--on { border-color: var(--color-accent); color: var(--color-text-primary); }
.picker__check {
  display: flex; align-items: center; gap: 8px; padding: 4px 8px; border-radius: var(--radius-sm);
  font-size: var(--font-size-xs); color: var(--color-text-secondary); cursor: pointer;
}
.picker__check:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.picker__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.picker__meta { flex: none; font-size: 10px; color: var(--color-text-tertiary); }
.picker__group { display: grid; gap: 1px; margin-top: 4px; padding-top: 4px; border-top: 1px dashed var(--color-border); }
.picker__ghead { display: flex; align-items: center; gap: 6px; padding: 2px 8px; color: var(--color-text-tertiary); }
.picker__gname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
.picker__link { border: none; background: transparent; color: var(--color-text-secondary); font-size: 10px; cursor: pointer; padding: 0 2px; }
.picker__link:hover { color: var(--color-primary); }
.picker__empty { margin: 4px 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.picker__warn { margin: 0; font-size: 11px; color: var(--color-warning); }
</style>
