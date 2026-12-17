<!-- 用量看板：先给口径，再给数字 -->
<template>
  <AppPage title="成本与用量" description="统计真实产生的任务、工具调用与输出规模，用于观察资源消耗；没有账单数据就不折算金额。">
    <template #actions>
      <select v-model.number="days" class="selector" @change="refresh">
        <option :value="7">近 7 天</option>
        <option :value="14">近 14 天</option>
        <option :value="30">近 30 天</option>
      </select>
      <AppButton size="sm" variant="outline" :disabled="loading" @click="refresh">刷新</AppButton>
    </template>

    <p v-if="error" class="banner">{{ error }}</p>
    <UsageCards :report="report" />

    <AppCard title="按日明细" description="窗口内每天的任务数、工具调用与输出字符数">
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>日期</th><th>任务</th><th>工具调用</th><th>输出字符</th></tr></thead>
          <tbody>
            <tr v-for="row in report.daily" :key="row.date">
              <td class="mono">{{ row.date }}</td>
              <td>{{ row.tasks }}</td>
              <td>{{ row.toolCalls }}</td>
              <td>{{ row.outputChars }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </AppCard>
  </AppPage>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { AppButton, AppCard, AppPage } from '@superedu/ui';
import { fetchUsage, type UsageReport } from '../../app/api-client.ts';
import UsageCards from './components/UsageCards.vue';

function emptyReport(windowDays: number): UsageReport {
  return {
    generatedAt: Date.now(),
    windowDays,
    tasks: { total: 0, byPlatform: [] },
    output: { chars: 0 },
    tools: { calls: 0, failed: 0, avgLatencyMs: 0, byTool: [] },
    daily: [],
    notes: ['尚未读取到用量数据。'],
  };
}

const report = ref<UsageReport>(emptyReport(14));
const days = ref(14);
const loading = ref(false);
const error = ref('');

async function refresh(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    report.value = await fetchUsage(days.value);
  } catch (err) {
    error.value = '读取用量失败：' + (err instanceof Error ? err.message : String(err)) + '（需要 org_admin 或 auditor 角色）';
    report.value = emptyReport(days.value);
  } finally {
    loading.value = false;
  }
}

onMounted(() => { void refresh(); });
</script>

<style scoped>
.selector { padding: 4px var(--space-2); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-surface); color: var(--color-text-primary); font-size: var(--font-size-sm); }
.banner { padding: var(--space-3); border-radius: var(--radius-sm); background: var(--color-code-bg);
  color: var(--color-danger); font-size: var(--font-size-sm); margin-bottom: var(--space-4); }
.table-wrap { overflow-x: auto; }
.table { width: 100%; border-collapse: collapse; font-size: var(--font-size-sm); }
.table th { text-align: left; padding: var(--space-2); color: var(--color-text-tertiary); font-weight: 500;
  border-bottom: 1px solid var(--color-border); }
.table td { padding: var(--space-2); border-bottom: 1px solid var(--color-border); color: var(--color-text-secondary); }
.mono { font-family: var(--font-mono); font-size: var(--font-size-xs); }
</style>
