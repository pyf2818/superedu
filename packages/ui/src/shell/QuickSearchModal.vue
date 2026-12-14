<!--
  全局搜索弹窗（Ctrl+Shift+K）：三端共用。
  条目由各端自己给（功能入口 + 历史任务），本组件只负责过滤与跳转。
-->
<template>
  <div v-if="open" class="mask" @click.self="emit('close')">
    <div class="box" role="dialog" aria-label="全局搜索">
      <div class="box__head">
        <AppIcon name="search" :size="16" />
        <input
          ref="inputEl"
          v-model="query"
          class="box__input"
          :placeholder="placeholder"
          @keydown.esc="emit('close')"
        />
        <button type="button" class="box__close" @click="emit('close')"><AppIcon name="close" :size="14" /></button>
      </div>
      <ul class="box__list">
        <li v-for="hit in hits" :key="hit.key">
          <button type="button" class="hit" @click="go(hit.to)">
            <span class="hit__kind">{{ hit.kind }}</span>
            <span class="hit__title">{{ hit.title }}</span>
            <span class="hit__sub">{{ hit.sub }}</span>
          </button>
        </li>
        <li v-if="!hits.length" class="box__empty">未找到匹配项</li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon from '../primitives/AppIcon.vue';

export interface SearchEntry { key: string; kind: string; title: string; sub: string; to: string }

const props = withDefaults(defineProps<{ open: boolean; entries: SearchEntry[]; placeholder?: string }>(), {
  placeholder: '搜索功能入口、工作台或历史任务…（Esc 关闭）',
});
const emit = defineEmits<{ close: [] }>();
const router = useRouter();
const query = ref('');
const inputEl = ref<HTMLInputElement | null>(null);

watch(() => props.open, async (v) => {
  if (v) {
    query.value = '';
    await nextTick();
    inputEl.value?.focus();
  }
});

const hits = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return props.entries.slice(0, 8);
  return props.entries.filter((e) => e.title.toLowerCase().includes(q) || e.sub.toLowerCase().includes(q)).slice(0, 10);
});

function go(to: string): void {
  emit('close');
  void router.push(to);
}
</script>

<style scoped>
.mask { position: fixed; inset: 0; z-index: 60; display: grid; place-items: start center; padding-top: 12vh; background: var(--color-mask); }
.box {
  width: min(560px, 92vw); border-radius: var(--radius-lg);
  border: 1px solid var(--color-border-strong); background: var(--color-bg-elevated); box-shadow: var(--shadow-pop); overflow: hidden;
}
.box__head { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--color-border); color: var(--color-text-secondary); }
.box__input { flex: 1; border: 0; outline: 0; background: transparent; color: var(--color-text-primary); font-size: var(--font-size-sm); }
.box__close { border: 0; background: transparent; color: var(--color-text-tertiary); cursor: pointer; }
.box__list { max-height: 50vh; overflow-y: auto; padding: 6px; margin: 0; list-style: none; display: grid; gap: 2px; }
.hit {
  width: 100%; display: grid; grid-template-columns: 56px minmax(0, 1fr) auto; align-items: center; gap: 8px;
  padding: 8px 10px; border: 0; border-radius: var(--radius-sm); background: transparent; cursor: pointer; text-align: left;
}
.hit:hover { background: var(--color-surface-hover); }
.hit__kind { font-size: 11px; color: var(--color-primary); background: var(--color-primary-soft); padding: 1px 6px; border-radius: var(--radius-full); text-align: center; }
.hit__title { font-size: var(--font-size-sm); color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hit__sub { font-size: 11px; color: var(--color-text-tertiary); }
.box__empty { padding: 16px; text-align: center; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
