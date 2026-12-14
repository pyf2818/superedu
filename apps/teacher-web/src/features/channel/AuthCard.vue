<template>
  <article class="rc-card">
    <h3>授权卡片 · {{ describeAction(pending.action) }}</h3>
    <dl>
      <div><dt>目标窗口</dt><dd>{{ pending.expectTitle || '不校验（按当前前台执行）' }}</dd></div>
      <div><dt>指纹</dt><dd class="rc-mono">{{ pending.fingerprint.slice(0, 16) }}…</dd></div>
      <div><dt>有效期</dt><dd>{{ expiresText }}</dd></div>
    </dl>
    <p class="rc-warn">确认后只会执行这一个动作，且只能用一次；改坐标或窗口需要重新授权。</p>
    <div class="rc-actions">
      <AppButton variant="primary" size="sm" :disabled="busy" @click="emit('confirm')">确认执行</AppButton>
      <AppButton variant="ghost" size="sm" :disabled="busy" @click="emit('drop')">放弃</AppButton>
    </div>
  </article>
</template>

<script setup lang="ts">
import { AppButton } from '@superedu/ui';
import type { ComputerPendingAction } from '@superedu/sdk';
import { describeAction } from './format.ts';

defineProps<{ pending: ComputerPendingAction; expiresText: string; busy: boolean }>();
const emit = defineEmits<{ confirm: []; drop: [] }>();
</script>

<style scoped>
.rc-card { border: 1px solid var(--color-border, #e3e6ea); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.rc-card h3 { margin: 0; font-size: 13px; }
.rc-card dl { margin: 0; display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.rc-card dl div { display: flex; gap: 8px; }
.rc-card dt { width: 64px; flex: none; color: var(--color-text-tertiary, #6b7280); }
.rc-card dd { margin: 0; color: var(--color-text-primary, #1f2430); word-break: break-all; }
.rc-mono { font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 11px; }
.rc-warn { margin: 0; font-size: 11px; color: var(--color-warning, #b54708); }
.rc-actions { display: flex; gap: 8px; }
</style>