<!-- 审计表：只展示已发生的事实（谁、何时、对什么、结果），不解释成结论 -->
<template>
  <div class="wrap">
    <table class="table">
      <thead>
        <tr>
          <th>时间</th>
          <th>操作者</th>
          <th>动作</th>
          <th>对象</th>
          <th>结果</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(item, index) in items" :key="index">
          <td class="mono">{{ formatTime(item.at) }}</td>
          <td>{{ item.actor.name || item.actor.id }}<span class="role">{{ item.actor.role }}</span></td>
          <td class="mono">{{ item.action }}</td>
          <td class="mono">{{ item.target || '—' }}</td>
          <td><AppTag :tone="toneOf(item.outcome)">{{ item.outcome }}</AppTag></td>
        </tr>
      </tbody>
    </table>
    <p v-if="!items.length" class="empty">该条件下没有审计记录。</p>
  </div>
</template>

<script setup lang="ts">
import { AppTag } from '@superedu/ui';
import type { AuditItem } from '../../../app/api-client.ts';

defineProps<{ items: AuditItem[] }>();

function toneOf(outcome: string): 'success' | 'danger' | 'warning' {
  if (outcome === 'ok') return 'success';
  if (outcome === 'denied') return 'warning';
  return 'danger';
}

function formatTime(at: number): string {
  const d = new Date(at);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
</script>

<style scoped>
.wrap { overflow-x: auto; }
.table { width: 100%; border-collapse: collapse; font-size: var(--font-size-sm); }
.table th { text-align: left; padding: var(--space-2); color: var(--color-text-tertiary); font-weight: 500;
  border-bottom: 1px solid var(--color-border); white-space: nowrap; }
.table td { padding: var(--space-2); border-bottom: 1px solid var(--color-border); color: var(--color-text-secondary); }
.mono { font-family: var(--font-mono); font-size: var(--font-size-xs); }
.role { margin-left: 6px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.empty { padding: var(--space-3); font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
</style>
