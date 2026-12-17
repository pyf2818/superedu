<!--
  三栏工作台：左栏是全局导航（AppShell 的侧边栏），这里管「中栏主体 + 右栏上下文」。
  右栏放产物、采集结果、说明这类不看也能操作、但少了就得来回切页的东西；
  两栏各自独立滚动，长列表不会把整页顶长。
-->
<template>
  <div class="wb" :class="{ 'wb--closed': !asideOpen }">
    <section class="wb__main">
      <slot name="main" />
    </section>
    <aside class="wb__aside" :style="{ width: asideOpen ? asideWidth : '' }">
      <header class="wb__head">
        <span class="wb__title">{{ asideTitle }}</span>
        <button class="wb__btn" type="button" title="收起右栏" @click="asideOpen = false">›</button>
      </header>
      <div class="wb__body"><slot name="aside" /></div>
    </aside>
    <button v-if="!asideOpen" class="wb__reopen" type="button" :title="'展开' + asideTitle" @click="asideOpen = true">
      ‹
    </button>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';

withDefaults(defineProps<{ asideTitle?: string; asideWidth?: string }>(), {
  asideTitle: '产物与说明',
  asideWidth: 'var(--layout-context-panel)',
});

const asideOpen = ref(true);
</script>

<style scoped>
.wb {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  /* 背景交给外壳的粒子层，这里不铺底色 */
  background: transparent;
}
.wb__main { min-width: 0; padding: var(--space-6) var(--space-6) var(--space-12, 48px); }
.wb__aside {
  display: flex; flex-direction: column; width: var(--layout-context-panel);
  border-left: 1px solid var(--color-border); background: var(--color-bg-elevated);
  /* 主体纵向滚动时右栏跟着悬停：滚到时间轴下半段，产物和失败原因仍在原处 */
  position: sticky; top: 0; max-height: 100vh; overflow-y: auto;
  transition: width 160ms ease;
}
.wb--closed .wb__aside { width: 0; border-left: none; overflow: hidden; }
.wb__head {
  display: flex; align-items: center; justify-content: space-between; gap: var(--space-2);
  padding: var(--space-3) var(--space-4); border-bottom: 1px solid var(--color-border);
  font-size: var(--font-size-xs); color: var(--color-text-tertiary);
}
.wb__title { letter-spacing: 0.04em; text-transform: uppercase; }
.wb__btn {
  border: 1px solid var(--color-border); border-radius: var(--radius-full); width: 22px; height: 22px;
  background: var(--color-surface); color: var(--color-text-secondary); cursor: pointer; line-height: 1;
}
.wb__btn:hover { border-color: var(--color-primary); color: var(--color-primary); }
.wb__body { min-height: 0; overflow-y: auto; padding: var(--space-3) var(--space-3) var(--space-8, 32px); display: grid; gap: var(--space-3); align-content: start; }
.wb__reopen {
  position: sticky; top: var(--space-4); align-self: start; margin: var(--space-4) 0 0;
  width: 22px; height: 44px; border: 1px solid var(--color-border); border-right: none;
  border-radius: var(--radius-sm) 0 0 var(--radius-sm); background: var(--color-bg-elevated);
  color: var(--color-text-tertiary); cursor: pointer;
}
.wb__reopen:hover { color: var(--color-primary); border-color: var(--color-primary); }

/* 窄屏（投影、平板）不并排：右栏落到主体下方，避免主体被压成一条缝；
   1024 起就并排——再窄下去中栏不足 480px，卡片会挤成一列文字 */
@media (max-width: 1024px) {
  .wb { grid-template-columns: minmax(0, 1fr); }
  .wb__aside, .wb--closed .wb__aside {
    width: auto; border-left: none; border-top: 1px solid var(--color-border);
    position: static; max-height: none;
  }
  .wb--closed .wb__aside { display: none; }
  .wb__reopen { display: none; }
}
</style>