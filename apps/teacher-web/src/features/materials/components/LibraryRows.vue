<!-- 资料列表：列表/网格两态共用一套动作。回收站里换成还原+彻底删除 -->
<template>
  <div>
    <ul v-if="mode === 'list'" class="rows">
      <li v-for="item in items" :key="item.id" class="rows__item">
        <button type="button" class="rows__main" @click="emit('open', item)">
          <span class="ico" :class="'ico--' + item.kind"><AppIcon :name="iconOf(item)" :size="16" /></span>
          <span class="rows__text">
            <span class="rows__name">{{ item.name }}<AppIcon v-if="item.favorite" name="star" :size="12" class="rows__star" /></span>
            <span class="rows__meta">{{ subtitle(item) }}</span>
          </span>
          <span class="rows__time">{{ time(item) }}</span>
        </button>
        <div class="acts">
          <template v-if="section === 'trash'">
            <button type="button" class="act" title="还原" @click="emit('restore', item)"><AppIcon name="history" :size="14" /></button>
            <button type="button" class="act act--danger" title="彻底删除" @click="emit('purge', item)"><AppIcon name="close" :size="14" /></button>
          </template>
          <template v-else>
            <button type="button" class="act" :class="{ 'act--on': item.favorite }" :title="item.favorite ? '取消收藏' : '收藏'" @click="emit('favorite', item)"><AppIcon name="star" :size="14" /></button>
            <label class="act act--group" title="归入分组">
              <AppIcon name="folder" :size="14" />
              <select :value="item.group" @change="emit('group', item, ($event.target as HTMLSelectElement).value)">
                <option value="">未分组</option>
                <option v-for="g in groups" :key="g.name" :value="g.name">{{ g.name }}</option>
              </select>
            </label>
            <button type="button" class="act" title="生成只读链接" @click="emit('share', item)"><AppIcon name="link" :size="14" /></button>
            <button type="button" class="act" title="移入回收站" @click="emit('trash', item)"><AppIcon name="trash" :size="14" /></button>
          </template>
        </div>
      </li>
    </ul>

    <div v-else class="cards">
      <article v-for="item in items" :key="item.id" class="card">
        <button type="button" class="card__main" @click="emit('open', item)">
          <span class="ico" :class="'ico--' + item.kind"><AppIcon :name="iconOf(item)" :size="18" /></span>
          <span class="card__name">{{ item.name }}</span>
          <span class="rows__meta">{{ subtitle(item) }}</span>
        </button>
        <div class="acts acts--card">
          <button type="button" class="act" :class="{ 'act--on': item.favorite }" title="收藏" @click="emit('favorite', item)"><AppIcon name="star" :size="14" /></button>
          <button v-if="section !== 'trash'" type="button" class="act" title="移入回收站" @click="emit('trash', item)"><AppIcon name="trash" :size="14" /></button>
          <button v-else type="button" class="act" title="还原" @click="emit('restore', item)"><AppIcon name="history" :size="14" /></button>
          <span class="rows__time">{{ time(item) }}</span>
        </div>
      </article>
    </div>
  </div>
</template>

<script setup lang="ts">
import { AppIcon } from '@superedu/ui';
import type { LibraryItem, LibrarySection } from '../useLibrary.ts';

const props = defineProps<{
  items: LibraryItem[];
  mode: 'list' | 'grid';
  section: LibrarySection;
  groups: Array<{ name: string; count: number }>;
}>();

const emit = defineEmits<{
  open: [item: LibraryItem];
  favorite: [item: LibraryItem];
  group: [item: LibraryItem, name: string];
  share: [item: LibraryItem];
  trash: [item: LibraryItem];
  restore: [item: LibraryItem];
  purge: [item: LibraryItem];
}>();

const LABEL: Record<string, string> = { doc: '文档', sheet: '表格', text: '文本', html: '网页', binary: '其他' };

const iconOf = (item: LibraryItem): 'doc' | 'sheet' | 'globe' | 'clipboard' =>
  item.kind === 'sheet' ? 'sheet' : item.kind === 'doc' ? 'doc' : item.kind === 'html' ? 'globe' : 'clipboard';

function sizeOf(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

function subtitle(item: LibraryItem): string {
  const bits = [LABEL[item.kind] ?? '文件', sizeOf(item.size)];
  if (item.group) bits.push('分组：' + item.group);
  if (item.shares > 0) bits.push(item.shares + ' 个链接');
  if (item.excerpt) bits.push(item.excerpt);
  return bits.join(' · ');
}

function time(item: LibraryItem): string {
  const at = item.openedAt || item.updatedAt || item.createdAt;
  if (!at) return '';
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  if (sameDay) return '今天 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  if (d.getFullYear() === today.getFullYear()) return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

void props;
</script>

<style scoped>
.rows { display: grid; gap: 1px; margin: 0; padding: 0; list-style: none; }
.rows__item { display: flex; align-items: center; gap: var(--space-2); border-radius: var(--radius-sm); }
.rows__item:hover { background: var(--color-surface-2, rgba(0, 0, 0, 0.04)); }
.rows__main { display: flex; flex: 1; align-items: center; gap: var(--space-2); min-width: 0; padding: 8px; text-align: left; background: transparent; border: 0; cursor: pointer; }
.rows__text { display: grid; gap: 2px; min-width: 0; flex: 1; }
.rows__name { display: flex; align-items: center; gap: 4px; font-size: var(--font-size-sm); color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rows__star { color: #d99b06; }
.rows__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rows__time { flex: 0 0 auto; font-size: var(--font-size-xs); color: var(--color-text-tertiary); font-variant-numeric: tabular-nums; }
.ico { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; flex: 0 0 28px; border-radius: 6px; }
.ico--doc { color: #2f6fed; background: rgba(47, 111, 237, 0.12); }
.ico--sheet { color: #12864a; background: rgba(18, 134, 74, 0.12); }
.ico--text { color: #6b5bd2; background: rgba(107, 91, 210, 0.12); }
.ico--html { color: #b1541a; background: rgba(177, 84, 26, 0.12); }
.ico--binary { color: var(--color-text-secondary); background: var(--color-surface-2, rgba(0, 0, 0, 0.06)); }
.acts { display: flex; align-items: center; gap: 1px; padding-right: 6px; opacity: 0; }
.rows__item:hover .acts { opacity: 1; }
.acts--card { opacity: 1; padding: 0 8px 8px; justify-content: flex-end; }
.act { display: inline-flex; align-items: center; gap: 2px; padding: 4px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); background: transparent; border: 0; border-radius: 4px; cursor: pointer; }
.act:hover { background: var(--color-surface-2, rgba(0, 0, 0, 0.08)); color: var(--color-text-primary); }
.act--on { color: #d99b06; }
.act--danger:hover { color: #c62828; }
.act--group select { max-width: 74px; font-size: var(--font-size-xs); color: inherit; background: transparent; border: 0; outline: none; cursor: pointer; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: var(--space-2); }
.card { display: grid; padding-top: 8px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-md, var(--radius-sm)); }
.card:hover { border-color: var(--color-accent, #2f6fed); }
.card__main { display: grid; gap: 4px; padding: 0 8px; text-align: left; background: transparent; border: 0; cursor: pointer; }
.card__name { font-size: var(--font-size-sm); color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>