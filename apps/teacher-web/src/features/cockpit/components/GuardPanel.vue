<!-- 边界面板：先把「能碰什么、不能碰什么」说清楚，再谈能力 -->
<template>
  <AppCard title="能力边界" description="白名单与禁止项来自内核策略，不由提示词决定">
    <p class="channel" :class="{ channel__warn: config.channel !== 'connected' }">
      桌面通道状态：{{ config.channel === 'connected' ? '已接入' : '未接入 · 只生成演示清单' }}
    </p>
    <div class="levels">
      <div v-for="l in config.levels" :key="l.level" class="levels__row">
        <AppTag :tone="toneOf(l.level)">{{ l.level }}</AppTag>
        <span class="levels__label">{{ l.label }}</span>
        <AppTag :tone="l.confirm ? 'warning' : 'neutral'">{{ l.confirm ? '需人工确认' : '自动放行' }}</AppTag>
      </div>
    </div>
    <h4 class="title">允许的应用</h4>
    <ul class="list">
      <li v-for="item in config.apps" :key="item.id">
        <span class="list__name">{{ item.label }}</span>
        <span class="list__note">{{ item.note }}</span>
      </li>
    </ul>
    <h4 class="title">允许的站点</h4>
    <ul class="list">
      <li v-for="item in config.sites" :key="item.id">
        <span class="list__name">{{ item.label }}</span>
        <span class="list__note">{{ item.note }}</span>
      </li>
    </ul>
    <h4 class="title">永久禁止（无确认通道）</h4>
    <div class="blocked">
      <AppTag v-for="item in config.blocked" :key="item" tone="danger">{{ item }}</AppTag>
    </div>
    <p class="note">{{ config.note }}</p>
  </AppCard>
</template>

<script setup lang="ts">
import { AppCard, AppTag } from '@superedu/ui';
import type { CockpitConfig } from '../../../app/api-client.ts';

defineProps<{ config: CockpitConfig }>();

function toneOf(level: string): 'neutral' | 'primary' | 'success' | 'warning' | 'danger' {
  if (level === 'L0') return 'success';
  if (level === 'L1' || level === 'L2') return 'primary';
  if (level === 'L3') return 'warning';
  return 'danger';
}
</script>

<style scoped>
.channel { margin-bottom: var(--space-3); font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.channel__warn { color: var(--color-warning); }
.levels { display: grid; gap: var(--space-2); margin-bottom: var(--space-3); }
.levels__row { display: flex; align-items: center; gap: var(--space-2); }
.levels__label { flex: 1; font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.title { margin: var(--space-3) 0 var(--space-1); font-size: var(--font-size-sm); color: var(--color-text); }
.list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.list__name { font-size: var(--font-size-sm); color: var(--color-text); }
.list__note { margin-left: var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.blocked { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.note { margin-top: var(--space-3); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
