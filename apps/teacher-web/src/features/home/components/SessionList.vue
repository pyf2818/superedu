<template>
  <div class="sessions">
    <div class="sessions__head">
      <span>{{ pinnedOnly ? '置顶任务' : '最近任务' }}</span>
      <button type="button" class="sessions__filter" @click="pinnedOnly = !pinnedOnly">{{ pinnedOnly ? '全部' : '只看置顶' }}</button>
    </div>
    <p v-if="!shown.length" class="sessions__empty">{{ pinnedOnly ? '还没有置顶任务' : '暂无任务记录' }}</p>
    <div v-for="item in shown" :key="item.id" class="session">
      <RouterLink class="session__link" :to="item.to">
        <span class="session__title">{{ item.title }}</span>
        <span class="session__meta">{{ item.platformLabel }} · {{ item.time }}</span>
      </RouterLink>
      <button type="button" class="session__pin" :class="{ 'is-on': pinned.has(item.id) }" title="置顶/取消置顶" @click="togglePin(item.id)">
        <AppIcon name="pin" :size="12" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { AppIcon } from '@superedu/ui';
import type { RecentSession } from '../../../app/session.ts';

const props = defineProps<{ items: RecentSession[] }>();

const PIN_KEY = 'superedu-pinned-sessions';
const pinned = ref<Set<string>>(loadPinned());
const pinnedOnly = ref(false);

function loadPinned(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(PIN_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? new Set(raw.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function togglePin(id: string): void {
  const next = new Set(pinned.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  pinned.value = next;
  try { localStorage.setItem(PIN_KEY, JSON.stringify([...next])); } catch { /* noop */ }
}

const shown = computed(() => {
  const list = [...props.items].sort((a, b) => Number(pinned.value.has(b.id)) - Number(pinned.value.has(a.id)));
  return pinnedOnly.value ? list.filter((i) => pinned.value.has(i.id)) : list;
});
</script>

<style scoped>
.sessions { display: grid; gap: 2px; }
.sessions__head { display: flex; align-items: center; justify-content: space-between; padding: 0 var(--space-3) 4px; font-size: 11px; color: var(--color-text-tertiary); }
.sessions__filter { border: 0; background: transparent; color: var(--color-text-tertiary); font-size: 11px; cursor: pointer; }
.sessions__filter:hover { color: var(--color-primary); }
.sessions__empty { margin: 4px var(--space-3); font-size: 11px; color: var(--color-text-tertiary); }
.session { display: flex; align-items: center; gap: 4px; padding: 5px 8px 5px var(--space-3); border-radius: var(--radius-sm); }
.session:hover { background: var(--color-sidebar-hover); }
.session__link { display: grid; min-width: 0; flex: 1; }
.session__title { font-size: var(--font-size-xs); color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.session__meta { font-size: 11px; color: var(--color-text-tertiary); }
.session__pin { opacity: 0; border: 0; background: transparent; color: var(--color-text-tertiary); cursor: pointer; padding: 2px; }
.session:hover .session__pin, .session__pin.is-on { opacity: 1; }
.session__pin.is-on { color: var(--color-accent); }
</style>
