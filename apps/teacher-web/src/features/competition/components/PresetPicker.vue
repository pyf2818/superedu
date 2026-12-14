<!--
  预设信息源目录：按层级分组勾选，一次铺开采集面。
  两个诚实提示写在界面上：地址标「待核对」的必须先人工打开确认；已登记的源自动置灰，避免重复采集同一页面。
-->
<template>
  <AppCard title="官方入口目录">
    <p class="hint">按赛事层级收的公开官方入口。勾选后一次登记，再统一采集；地址标「待核对」的，导入后请先打开确认栏目再采。</p>

    <div class="scopes">
      <button v-for="scope in scopes" :key="scope" type="button" class="scopes__btn"
        :class="{ 'scopes__btn--on': activeScope === scope }" @click="activeScope = scope">
        {{ scope }}<span class="scopes__n">{{ countIn(scope) }}</span>
      </button>
    </div>

    <ul class="list">
      <li v-for="item in visible" :key="item.id" class="list__item" :class="{ 'list__item--off': item.imported }">
        <label class="list__pick">
          <input type="checkbox" :disabled="item.imported" :checked="picked.includes(item.id)" @change="toggle(item.id)" />
        </label>
        <div class="list__body">
          <span class="list__name">
            {{ item.name }}
            <span v-if="!item.verified" class="list__flag">待核对</span>
            <span v-if="item.imported" class="list__flag list__flag--done">已登记</span>
          </span>
          <span class="list__note">{{ item.note }}</span>
          <a class="list__url" :href="item.url" target="_blank" rel="noreferrer">{{ item.url }}</a>
        </div>
      </li>
    </ul>

    <div class="acts">
      <AppButton size="sm" :disabled="busy || !picked.length" @click="submit">导入 {{ picked.length }} 个信息源</AppButton>
      <button type="button" class="acts__all" @click="pickVisible">全选当前分组</button>
      <span v-if="message" class="acts__msg">{{ message }}</span>
    </div>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { AppButton, AppCard } from '@superedu/ui';
import type { CompPreset } from '../../../app/api-client.ts';

const props = defineProps<{ presets: CompPreset[]; scopes: string[]; busy: boolean; message: string }>();
const emit = defineEmits<{ import: [ids: string[]] }>();

const activeScope = ref(props.scopes[0] ?? '国家级');
const picked = ref<string[]>([]);

const visible = computed(() => props.presets.filter((p) => p.scope === activeScope.value));
const countIn = (scope: string): number => props.presets.filter((p) => p.scope === scope).length;

function toggle(id: string): void {
  picked.value = picked.value.includes(id) ? picked.value.filter((v) => v !== id) : [...picked.value, id];
}

function pickVisible(): void {
  const ids = visible.value.filter((p) => !p.imported).map((p) => p.id);
  picked.value = Array.from(new Set([...picked.value, ...ids]));
}

function submit(): void {
  emit('import', [...picked.value]);
  picked.value = [];
}
</script>

<style scoped>
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.scopes { display: flex; flex-wrap: wrap; gap: var(--space-2); margin: var(--space-3) 0; }
.scopes__btn {
  display: inline-flex; align-items: center; gap: 4px; padding: 3px var(--space-3);
  border: 1px solid var(--color-border); border-radius: var(--radius-full); background: var(--color-surface);
  color: var(--color-text-secondary); font-size: var(--font-size-xs); cursor: pointer;
}
.scopes__btn--on { border-color: var(--color-primary); color: var(--color-primary); background: var(--color-primary-soft); }
.scopes__n { color: var(--color-text-tertiary); }
.list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.list__item { display: flex; gap: var(--space-2); padding: var(--space-2); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.list__item--off { opacity: 0.55; }
.list__pick { padding-top: 2px; }
.list__body { display: grid; gap: 2px; min-width: 0; }
.list__name { display: flex; align-items: center; gap: var(--space-2); font-size: var(--font-size-sm); }
.list__flag { padding: 0 6px; border-radius: var(--radius-full); background: var(--color-warning-soft, #fff4e5); color: var(--color-warning); font-size: var(--font-size-xs); }
.list__flag--done { background: var(--color-primary-soft); color: var(--color-primary); }
.list__note { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.list__url { font-size: var(--font-size-xs); color: var(--color-primary); word-break: break-all; }
.acts { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); margin-top: var(--space-3); }
.acts__all { border: none; background: none; color: var(--color-primary); font-size: var(--font-size-xs); cursor: pointer; }
.acts__msg { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>