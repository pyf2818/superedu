<!-- 管理端治理看板：真实数字 + 模块成熟度，不写「建设中」的假进度 -->
<template>
  <AppPage title="管理端治理看板" description="组织与策略、审计合规、成本配额的统一入口。四个数字来自后端真实记录，接口不可用时如实显示为 0 并给出原因。">
    <template #actions>
      <AppTag tone="success">治理模块 6 / 6 已接入</AppTag>
    </template>

    <p v-if="error" class="banner">{{ error }}</p>

    <div class="metrics">
      <AppCard title="任务数"><p class="num">{{ usage.tasks.total }}</p><p class="hint">近 {{ usage.windowDays }} 天</p></AppCard>
      <AppCard title="工具调用"><p class="num">{{ usage.tools.calls }}</p><p class="hint">失败 {{ usage.tools.failed }} 次</p></AppCard>
      <AppCard title="审计记录"><p class="num">{{ stats.total }}</p><p class="hint">近 {{ stats.days }} 天</p></AppCard>
      <AppCard title="被拒绝操作"><p class="num">{{ stats.denied }}</p><p class="hint">含未获确认的高风险动作</p></AppCard>
    </div>

    <div class="links">
      <RouterLink class="link" to="/audit">审计与合规查询 →</RouterLink>
      <RouterLink class="link" to="/usage">成本与用量看板 →</RouterLink>
      <RouterLink class="link" to="/org">组织与成员 →</RouterLink>
      <RouterLink class="link" to="/safety">内容安全 →</RouterLink>
    </div>

    <div class="grid">
      <AppCard v-for="m in modules" :key="m.name" :title="m.name" :description="m.plan">
        <AppTag :tone="m.ready ? 'success' : 'neutral'">{{ m.ready ? '已可用' : '待建设' }}</AppTag>
      </AppCard>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { AppCard, AppPage, AppTag } from '@superedu/ui';
import {
  fetchAudit, fetchUsage,
  type AuditStats, type UsageReport,
} from '../../app/api-client.ts';

const emptyUsage: UsageReport = {
  generatedAt: Date.now(), windowDays: 14,
  tasks: { total: 0, byPlatform: [] }, output: { chars: 0 },
  tools: { calls: 0, failed: 0, avgLatencyMs: 0, byTool: [] },
  daily: [], notes: [],
};
const emptyStats: AuditStats = { total: 0, days: 7, byAction: [], byOutcome: [], denied: 0 };

const usage = ref<UsageReport>(emptyUsage);
const stats = ref<AuditStats>(emptyStats);
const error = ref('');

const modules = [
  { name: '组织与成员', plan: '院系/专业/班级维护、成员角色与停用留痕', ready: true },
  { name: 'Agent 策略中心', plan: '沙箱模式、审批策略、站点与应用白名单、危险命令规则', ready: true },
  { name: '模型与算力', plan: '能力位映射、本地模型接入、配额与降级策略', ready: true },
  { name: '审计与合规', plan: '审计查询、拒绝动作追踪、日志保留期', ready: true },
  { name: '内容安全', plan: '词库两级规则、观察词阈值、人工复核队列', ready: true },
  { name: '成本看板', plan: '按机构/平台/用户分摊与账单导出', ready: true },
];

async function load(): Promise<void> {
  try {
    const [u, a] = await Promise.all([fetchUsage(14), fetchAudit(7)]);
    usage.value = u;
    stats.value = a.stats;
  } catch (err) {
    error.value = '治理数据读取失败：' + (err instanceof Error ? err.message : String(err)) + '（需要 org_admin 或 auditor 角色）';
  }
}

onMounted(() => { void load(); });
</script>

<style scoped>
.metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--space-4); }
.num { margin: 0; font-size: 1.7rem; font-weight: 600; }
.hint { margin: var(--space-1) 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.links { display: flex; gap: var(--space-4); margin: var(--space-4) 0; flex-wrap: wrap; }
.link { font-size: var(--font-size-sm); color: var(--color-primary); text-decoration: none; }
.link:hover { text-decoration: underline; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--space-4); }
.banner { padding: var(--space-3); border-radius: var(--radius-sm); background: var(--color-code-bg);
  color: var(--color-danger); font-size: var(--font-size-sm); margin-bottom: var(--space-4); }
</style>
