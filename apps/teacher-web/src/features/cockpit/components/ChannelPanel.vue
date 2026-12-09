<!-- 真实浏览器通道面板：白名单 → 填报 → 回读 → 人工确认 → 提交 → 回执校验，全部以真实结果为准 -->
<template>
  <AppCard title="真实浏览器通道" description="真浏览器、真站点、真回执；提交属 L3，必须先确认计划指纹">
    <div class="row">
      <AppTag :tone="ready ? 'success' : 'warning'">{{ ready ? '通道就绪' : '浏览器不可用' }}</AppTag>
      <span class="mono">{{ status.browser || '未检测到浏览器' }}</span>
    </div>
    <p class="hint">{{ status.note }}</p>

    <details class="box">
      <summary>站点白名单 {{ sites.length }} 条 · 禁止代填 {{ status.redlines.length }} 类</summary>
      <ul class="list">
        <li v-for="site in sites" :key="site.id" class="item">
          <span class="item__name">{{ site.label }}</span>
          <span class="mono">{{ site.host }}{{ site.port ? ':' + site.port : '' }}{{ site.pathPrefix || '' }}</span>
          <span class="tag">{{ site.source === 'builtin' ? '内置' : '学校' }}</span>
        </li>
      </ul>
      <p class="hint">禁止代填：{{ status.redlines.map((r) => r.reason).join('；') }}</p>
    </details>

    <div class="form">
      <input v-model="url" class="field" placeholder="目标页面地址（必须命中白名单，如 http://127.0.0.1:8080/enroll）" />
      <input v-model="goal" class="field" placeholder="这次填报要达成什么" />
      <div v-for="(row, index) in rows" :key="index" class="row">
        <input v-model="row.name" class="field field--sm" placeholder="字段名 name" />
        <input v-model="row.value" class="field field--sm" placeholder="要填的值" />
      </div>
      <div class="acts">
        <AppButton size="sm" variant="outline" :disabled="busy || rows.length >= 6" @click="addRow">加一行</AppButton>
        <AppButton size="sm" variant="outline" :disabled="busy || !canRun" @click="makePlan">① 生成计划</AppButton>
        <AppButton size="sm" :disabled="busy || !canRun" @click="run(false)">② 只填报（不提交）</AppButton>
        <AppButton size="sm" :disabled="busy || !plan" @click="run(true)">③ 确认并提交</AppButton>
      </div>
      <p v-if="plan" class="hint">计划 {{ plan.planId }} · 指纹 {{ plan.planHash.slice(0, 12) }}… · 提交前请逐项核对</p>
      <p v-if="error" class="banner">{{ error }}</p>
    </div>

    <div v-if="report" class="result">
      <AppTag :tone="report.receipt?.verified ? 'success' : 'warning'">{{ headline }}</AppTag>
      <p class="mono">{{ report.runId }} · {{ report.url }}</p>
      <ul class="list">
        <li v-for="field in report.fields" :key="field.name" class="item">
          <span class="item__name">{{ field.name }}</span>
          <span class="mono">{{ field.value || '（空）' }}</span>
          <span class="tag">{{ field.filled ? '已填' : (field.skipped || '未填') }}</span>
        </li>
      </ul>
      <template v-if="report.receipt">
        <p class="mono">受理号 {{ report.receipt.code || '未解析到' }} · 页面哈希 {{ report.receipt.pageHash.slice(0, 16) }}…</p>
        <ul class="list">
          <li v-for="check in report.receipt.checks" :key="check.name" class="item">
            <span class="item__name">{{ check.ok ? '✓' : '✗' }} {{ check.name }}</span>
            <span class="mono">{{ check.detail }}</span>
          </li>
        </ul>
      </template>
      <a v-if="shot" :href="shotUrl" target="_blank" rel="noreferrer">查看截图证据（sha256 {{ shot.sha256.slice(0, 12) }}…）</a>
    </div>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppButton, AppCard, AppTag } from '@superedu/ui';
import type { BrowserChannelStatus, BrowserFillPlan, BrowserRunReport } from '@superedu/sdk';
import { browserEvidenceUrl, createBrowserPlan, fetchChannelStatus, runBrowser } from '../channel-api.ts';

const EMPTY: BrowserChannelStatus = {
  state: 'browser_missing', backend: 'local-cdp', browser: '', engine: 'none',
  profile: '', evidenceDir: '', sites: [], redlines: [], note: '正在探测本机浏览器…',
};

const status = ref<BrowserChannelStatus>(EMPTY);
const url = ref('http://127.0.0.1:8080/enroll');
const goal = ref('把学生报名信息填报到白名单站点');
const rows = ref([
  { name: 'name', value: '' }, { name: 'cls', value: '' }, { name: 'phone', value: '' },
]);
const plan = ref<BrowserFillPlan | null>(null);
const report = ref<BrowserRunReport | null>(null);
const error = ref('');
const busy = ref(false);

const sites = computed(() => status.value.sites);
const ready = computed(() => status.value.state === 'ready');
const fields = computed(() => rows.value.filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), value: r.value, source: '面板输入' })));
const canRun = computed(() => ready.value && url.value.trim().length > 10 && fields.value.length > 0);
const shot = computed(() => report.value?.evidence.find((e) => e.kind === 'screenshot') ?? null);
const shotUrl = computed(() => (shot.value ? browserEvidenceUrl(shot.value.file) : ''));
const headline = computed(() => {
  if (!report.value) return '';
  if (!report.value.submitted) return '已填报，未提交';
  return report.value.receipt?.verified ? '已提交并校验通过' : '已提交但回执校验未通过';
});

async function load(): Promise<void> {
  try {
    status.value = await fetchChannelStatus();
  } catch (err) {
    error.value = '读取通道状态失败：' + (err instanceof Error ? err.message : String(err));
  }
}

function addRow(): void {
  if (rows.value.length < 6) rows.value.push({ name: '', value: '' });
}

async function makePlan(): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    const res = await createBrowserPlan({ url: url.value.trim(), goal: goal.value, fields: fields.value });
    plan.value = res.plan;
  } catch (err) {
    error.value = '生成填报计划失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    busy.value = false;
  }
}

async function run(submit: boolean): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    const res = await runBrowser({
      url: url.value.trim(), goal: goal.value, fields: fields.value, submit,
      planId: submit ? plan.value?.planId : undefined,
      planHash: submit ? plan.value?.planHash : undefined,
    });
    report.value = res.report;
    error.value = res.ok ? '' : res.message;
  } catch (err) {
    error.value = '执行失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    busy.value = false;
  }
}

onMounted(() => { void load(); });
</script>

<style scoped>
.row { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.row .field { flex: 1 1 160px; }
.field { width: 100%; padding: var(--space-2); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-surface); color: var(--color-text); font-size: var(--font-size-sm); }
.field--sm { flex: 1 1 120px; }
.acts { display: flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-2); }
.form { display: grid; gap: var(--space-2); margin-top: var(--space-3); }
.box { margin-top: var(--space-2); }
.list { list-style: none; display: grid; gap: var(--space-1); padding: 0; margin: var(--space-2) 0 0; }
.item { display: grid; grid-template-columns: 1.2fr 1.6fr auto; gap: var(--space-2); align-items: center;
  padding: var(--space-1) 0; border-bottom: 1px dashed var(--color-border); font-size: var(--font-size-sm); }
.item__name { font-weight: 600; }
.tag { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.mono { font-family: var(--font-mono); font-size: var(--font-size-xs); color: var(--color-text-secondary); word-break: break-all; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.banner { padding: var(--space-2); border-radius: var(--radius-sm); background: var(--color-code-bg);
  color: var(--color-danger); font-size: var(--font-size-sm); }
.result { display: grid; gap: var(--space-2); margin-top: var(--space-4); padding-top: var(--space-3);
  border-top: 1px solid var(--color-border); }
.result a { font-size: var(--font-size-sm); color: var(--color-primary); }
</style>