<!-- 系统自检：逐项列出「通没通」与下一步，不做美化也不写空话 -->
<template>
  <div class="diag">
    <div class="diag-acts">
      <AppButton size="sm" :disabled="ctx.diagnosing" @click="emit('diagnose')">
        {{ ctx.diagnosing ? '自检中…' : '开始自检' }}
      </AppButton>
      <span v-if="ctx.diagnostics" class="diag-verdict" :class="'is-' + ctx.diagnostics.verdict">
        {{ VERDICT[ctx.diagnostics.verdict] }}
      </span>
    </div>

    <p v-if="!ctx.diagnostics" class="set-note">
      自检只读：不改配置、不发业务请求。逐项检查模型档案、密钥、生图、壁纸、能力位路由、本机代理与工作区。
    </p>

    <ul v-else class="diag-list">
      <li v-for="item in ctx.diagnostics.checks" :key="item.id" class="diag-item">
        <span class="diag-badge" :class="'is-' + item.status">{{ STATUS[item.status] }}</span>
        <div class="diag-body">
          <p class="diag-label">{{ item.label }}</p>
          <p class="diag-detail">{{ item.detail }}</p>
          <p v-if="item.fix" class="diag-fix">下一步：{{ item.fix }}</p>
        </div>
      </li>
    </ul>

    <p v-if="ctx.diagnostics" class="set-note">
      统计：正常 {{ ctx.diagnostics.summary.ok }} · 提醒 {{ ctx.diagnostics.summary.warn }} ·
      异常 {{ ctx.diagnostics.summary.error }} · 跳过 {{ ctx.diagnostics.summary.skipped }}（{{ ctx.diagnostics.ranAt }}）
    </p>
  </div>
</template>

<script setup lang="ts">
import AppButton from '../../primitives/AppButton.vue';
import type { SettingsContext } from '../types.ts';

defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{ diagnose: [] }>();

const STATUS: Record<string, string> = { ok: '正常', warn: '提醒', error: '异常', skipped: '跳过' };
const VERDICT: Record<string, string> = {
  healthy: '整体正常',
  degraded: '有提醒项，不影响主流程',
  broken: '存在异常项，按下面的提示先处理',
};
</script>

<style scoped>
.diag { display: grid; gap: var(--space-2); }
.diag-acts { display: flex; align-items: center; gap: var(--space-2); }
.diag-verdict { font-size: var(--font-size-xs); }
.diag-verdict.is-healthy { color: var(--color-success); }
.diag-verdict.is-degraded { color: var(--color-warning); }
.diag-verdict.is-broken { color: var(--color-danger); }
.diag-list { display: grid; gap: var(--space-2); }
.diag-item { display: grid; grid-template-columns: 48px minmax(0, 1fr); gap: var(--space-2); align-items: start; }
.diag-badge { justify-self: start; padding: 2px 8px; border-radius: var(--radius-full, 999px);
  font-size: 10px; text-align: center; border: 1px solid var(--color-border); color: var(--color-text-secondary); }
.diag-badge.is-ok { color: var(--color-success); border-color: var(--color-success); }
.diag-badge.is-warn { color: var(--color-warning); border-color: var(--color-warning); }
.diag-badge.is-error { color: var(--color-danger); border-color: var(--color-danger); }
.diag-body { display: grid; gap: 2px; }
.diag-label { margin: 0; font-size: var(--font-size-sm); color: var(--color-text-primary); }
.diag-detail { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.diag-fix { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
