<template>
  <section class="hero">
    <div class="hero__text">
      <h1 class="hero__title">你好，今天想完成什么？</h1>
      <p class="hero__sub">备课、办公、竞赛信息与学生辅导，都可以从这里开始。</p>
    </div>
    <div class="hero__art" aria-hidden="true">
      <div class="hero__blob"><AppIcon name="nib" :size="34" /></div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { AppIcon } from '@superedu/ui';
</script>

<style scoped>
.hero { display: flex; align-items: center; justify-content: space-between; gap: var(--space-8); }
.hero__title { font-size: var(--font-size-3xl); font-weight: var(--font-weight-bold); line-height: var(--line-height-tight); }
.hero__sub { margin-top: var(--space-3); color: var(--color-text-secondary); font-size: var(--font-size-lg); }
.hero__blob {
  display: grid; place-items: center; width: 104px; height: 104px;
  border-radius: 40% 60% 55% 45%; background: var(--color-primary-soft);
  color: var(--color-primary);
}
@media (max-width: 720px) { .hero__art { display: none; } }
</style>
