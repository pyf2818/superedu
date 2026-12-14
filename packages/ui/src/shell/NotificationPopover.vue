<!--
  顶栏通知气泡：三端共用。
  条目由各端自己算（待配置模型、赛程提醒、审批待办），本组件只负责呈现与跳转。
-->
<template>
  <div v-if="open" class="pop" role="region" aria-label="通知中心">
    <header class="pop__head">
      <strong>{{ title }}</strong>
      <button type="button" class="pop__close" @click="emit('close')"><AppIcon name="close" :size="13" /></button>
    </header>
    <ul class="pop__list">
      <li v-for="item in items" :key="item.id" class="pop__item">
        <button type="button" class="pop__btn" @click="go(item.to)">
          <span class="pop__badge" :data-tone="item.tone">{{ item.tag }}</span>
          <span class="pop__text">
            <strong>{{ item.title }}</strong>
            <small>{{ item.detail }}</small>
          </span>
        </button>
      </li>
      <li v-if="!items.length" class="pop__empty">{{ emptyText }}</li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';
import AppIcon from '../primitives/AppIcon.vue';

export interface NoticeEntry { id: string; tag: string; tone: 'info' | 'warn' | 'ok'; title: string; detail: string; to: string }

withDefaults(defineProps<{ open: boolean; items: NoticeEntry[]; title?: string; emptyText?: string }>(), {
  title: '工作台通知',
  emptyText: '暂无待处理通知',
});
const emit = defineEmits<{ close: [] }>();
const router = useRouter();

function go(to: string): void {
  emit('close');
  void router.push(to);
}
</script>

<style scoped>
.pop {
  position: fixed; top: 54px; right: 16px; z-index: 55; width: min(360px, 92vw);
  border-radius: var(--radius-md); border: 1px solid var(--color-border-strong);
  background: var(--color-glass-surface); backdrop-filter: blur(18px); box-shadow: var(--shadow-pop);
}
.pop__head { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border-bottom: 1px solid var(--color-border); font-size: var(--font-size-xs); }
.pop__close { border: 0; background: transparent; color: var(--color-text-tertiary); cursor: pointer; }
.pop__list { max-height: 55vh; overflow-y: auto; padding: 6px; margin: 0; list-style: none; display: grid; gap: 4px; }
.pop__btn {
  width: 100%; display: flex; align-items: flex-start; gap: 8px; padding: 8px; border: 0; border-radius: var(--radius-sm);
  background: transparent; cursor: pointer; text-align: left;
}
.pop__btn:hover { background: var(--color-surface-hover); }
.pop__badge { flex: none; font-size: 10px; padding: 2px 6px; border-radius: var(--radius-full); background: var(--color-primary-soft); color: var(--color-primary); }
.pop__badge[data-tone="warn"] { background: var(--color-accent-soft); color: var(--color-accent); }
.pop__text { display: grid; gap: 2px; min-width: 0; }
.pop__text strong { font-size: var(--font-size-xs); color: var(--color-text-primary); }
.pop__text small { font-size: 11px; color: var(--color-text-tertiary); }
.pop__empty { padding: 18px; text-align: center; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
