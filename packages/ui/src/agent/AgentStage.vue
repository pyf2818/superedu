<!--
  融合空态启动台（对齐图 2 清爽居中欢迎 + 图 1 磨砂卡片质感）：
  支持可选 #modes 插槽放置工作模式切换胶囊，下方提供可点选的 2 列起手卡片。
-->
<template>
  <section class="stage">
    <div class="stage__hero">
      <div class="stage__badge">
        <span class="stage__mark">{{ initial }}</span>
        <span class="stage__name">{{ name }}</span>
      </div>
      <h2 class="stage__hi">你好，今天想完成什么？</h2>
      <p class="stage__tagline">{{ tagline }}</p>
      <div v-if="$slots.modes" class="stage__modes"><slot name="modes" /></div>
    </div>

    <div v-if="suggestions.length" class="cards">
      <button
        v-for="(item, index) in suggestions"
        :key="item.label"
        type="button"
        class="card"
        @click="emit('pick', item.prompt)"
      >
        <span v-if="item.icon" class="card__icon"><AppIcon :name="item.icon" :size="14" /></span>
        <span v-else class="card__no">{{ String(index + 1).padStart(2, '0') }}</span>
        <span class="card__label">{{ item.label }}</span>
        <span class="card__go" aria-hidden="true">→</span>
      </button>
    </div>

    <p class="stage__note">{{ note }}</p>
  </section>
</template>

<script setup lang="ts">
import type { StageSuggestion } from './types.ts';
import AppIcon from '../primitives/AppIcon.vue';

withDefaults(defineProps<{
  name: string;
  initial: string;
  tagline: string;
  suggestions?: StageSuggestion[];
  note?: string;
}>(), {
  suggestions: () => [],
  note: '工作区文件可读写；浏览器填报与桌面控制等高危操作必须人工确认后执行。',
});

const emit = defineEmits<{ pick: [prompt: string] }>();
</script>

<style scoped>
.stage { width: 100%; max-width: 760px; margin: var(--space-8) auto 0; padding: 0 var(--space-2) var(--space-6); }
.stage__hero { text-align: center; display: grid; justify-items: center; gap: var(--space-2); }
.stage__badge {
  display: inline-flex; align-items: center; gap: 8px; padding: 4px 12px 4px 5px;
  border-radius: var(--radius-full); border: 1px solid var(--color-glass-border);
  background: var(--color-glass-surface); backdrop-filter: blur(12px);
}
.stage__mark {
  display: grid; place-items: center; width: 22px; height: 22px; border-radius: var(--radius-full);
  background: transparent; color: var(--color-text-primary); border: 1px solid var(--color-border-strong);
  font-size: 11px; font-weight: 600;
}
.stage__name { font-size: var(--font-size-xs); color: var(--color-text-secondary); font-weight: var(--font-weight-medium); }
.stage__hi { margin: var(--space-2) 0 0; font-size: var(--font-size-2xl); line-height: 1.3; font-weight: var(--font-weight-semibold); color: var(--color-text-primary); }
.stage__tagline { margin: 0; max-width: 38em; font-size: var(--font-size-sm); line-height: 1.7; color: var(--color-text-secondary); }
.stage__modes { margin-top: var(--space-2); }

.cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: var(--space-6); }
.card {
  display: grid; grid-template-columns: 24px minmax(0, 1fr) 16px; align-items: center; gap: 8px;
  padding: 12px 14px; border-radius: var(--radius-md);
  border: 1px solid var(--color-glass-border); background: var(--color-glass-surface);
  backdrop-filter: blur(14px); cursor: pointer; text-align: left;
  transition: border-color 140ms ease, transform 140ms ease;
}
.card:hover { border-color: var(--color-primary); transform: translateY(-1px); }
.card__no { font-family: var(--font-family-mono); font-size: 11px; color: var(--color-accent); }
.card__icon { display: grid; place-items: center; width: 22px; height: 22px; border-radius: var(--radius-xs); background: var(--color-code-bg); color: var(--color-primary); }
.card__label { font-size: var(--font-size-sm); color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.card__go { color: var(--color-text-tertiary); opacity: 0; transition: opacity 140ms ease; }
.card:hover .card__go { opacity: 1; color: var(--color-primary); }
.stage__note { margin: var(--space-4) 0 0; text-align: center; font-size: 11px; color: var(--color-text-tertiary); }

@media (max-width: 680px) { .cards { grid-template-columns: 1fr; } }
@media (max-height: 760px) {
  .stage { margin-top: var(--space-4); }
  .stage__hi { font-size: var(--font-size-xl); }
}
</style>
