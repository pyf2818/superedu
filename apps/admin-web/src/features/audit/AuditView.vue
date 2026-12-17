<!-- 审计与合规：只读查询已发生的事实；拒绝与失败要能被一眼看到 -->
<template>
  <AppPage title="审计与合规" description="谁在什么时候对什么做了什么、结果如何。数据来自服务端审计日志（appends-only），管理端只读。">
    <template #actions>
      <AppButton size="sm" variant="outline" :disabled="loading" @click="refresh">刷新</AppButton>
    </template>

    <p v-if="error" class="banner">{{ error }}</p>

    <div class="cards">
      <AppCard title="窗口内记录">
        <p class="num">{{ stats.total }}</p>
        <p class="hint">最近 {{ stats.days }} 天</p>
      </AppCard>
      <AppCard title="被拒绝的操作">
        <p class="num">{{ stats.denied }}</p>
        <p class="hint">outcome=denied，含未获确认的高风险动作</p>
      </AppCard>
      <AppCard title="动作分布">
        <ul class="list">
          <li v-for="row in stats.byAction.slice(0, 5)" :key="row.action">
            <span class="mono">{{ row.action }}</span><span class="count">{{ row.count }}</span>
          </li>
          <li v-if="!stats.byAction.length" class="hint">窗口内没有记录。</li>
        </ul>
      </AppCard>
      <AppCard title="结果分布">
        <ul class="list">
          <li v-for="row in stats.byOutcome" :key="row.outcome">
            <span class="mono">{{ row.outcome }}</span><span class="count">{{ row.count }}</span>
          </li>
          <li v-if="!stats.byOutcome.length" class="hint">窗口内没有记录。</li>
        </ul>
      </AppCard>
    </div>

    <AppCard title="审计明细" description="按时间倒序，单页最多 200 条">
      <div class="filters">
        <label class="field">天数
          <select v-model.number="days">
            <option :value="7">7 天</option>
            <option :value="14">14 天</option>
            <option :value="30">30 天</option>
          </select>
        </label>
        <label class="field">结果
          <select v-model="outcome">
            <option value="">全部</option>
            <option value="ok">ok</option>
            <option value="denied">denied</option>
            <option value="error">error</option>
          </select>
        </label>
        <AppButton size="sm" :disabled="loading" @click="refresh">查询</AppButton>
      </div>
      <AuditTable :items="items" />
    </AppCard>
</AppPage>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { AppButton, AppCard, AppPage } from '@superedu/ui';
import { fetchAudit, type AuditItem, type AuditStats } from '../../app/api-client.ts';
import AuditTable from './components/AuditTable.vue';

const EMPTY_STATS: AuditStats = { total: 0, days: 7, byAction: [], byOutcome: [], denied: 0 };
const items = ref<AuditItem[]>([]);
const stats = ref<AuditStats>(EMPTY_STATS);
const days = ref(7);
const outcome = ref('');
const loading = ref(false);
const error = ref('');

async function refresh(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const res = await fetchAudit(days.value, '', outcome.value);
    items.value = res.items;
    stats.value = res.stats;
  } catch (err) {
    error.value = '读取审计失败：' + (err instanceof Error ? err.message : String(err)) + '（需要 org_admin 或 auditor 角色）';
    items.value = [];
    stats.value = EMPTY_STATS;
  } finally {
    loading.value = false;
  }
}

onMounted(() => { void refresh(); });
</script>

<style scoped>
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: var(--space-4); margin-bottom: var(--space-4); }
.num { margin: 0; font-size: 1.6rem; font-weight: 600; }
.hint { margin: var(--space-1) 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.list li { display: flex; justify-content: space-between; font-size: var(--font-size-sm); }
.mono { font-family: var(--font-mono); font-size: var(--font-size-xs); }
.count { color: var(--color-text-secondary); }
.filters { display: flex; align-items: flex-end; gap: var(--space-3); margin-bottom: var(--space-3); flex-wrap: wrap; }
.field { display: grid; gap: 4px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.field select { padding: 4px var(--space-2); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-surface); color: var(--color-text-primary); }
.banner { padding: var(--space-3); border-radius: var(--radius-sm); background: var(--color-code-bg);
  color: var(--color-danger); font-size: var(--font-size-sm); margin-bottom: var(--space-4); }
</style>
