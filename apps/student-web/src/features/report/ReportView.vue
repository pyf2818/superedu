<!-- 学习报告：所有数字都来自真实记录（练习作答 + 后端任务日志），没有数据就显示「—」 -->
<template>
  <AppPage title="学习报告" description="练习与对话的真实记录汇总；无数据的指标显示为 —，不做估算">
    <template #actions>
      <AppTag tone="neutral">{{ generatedLabel }}</AppTag>
      <AppButton size="sm" variant="outline" :disabled="busy" @click="load">刷新</AppButton>
    </template>
    <p v-if="message" class="hint">{{ message }}</p>

    <AppCard title="练习概览">
      <div class="stats">
        <div v-for="s in stats" :key="s.label" class="stat">
          <span class="stat__value">{{ s.value }}</span>
          <span class="stat__label">{{ s.label }}</span>
          <span class="stat__note">{{ s.note }}</span>
        </div>
      </div>
    </AppCard>

    <MasteryList :items="report?.knowledge ?? []" />

    <div class="grid">
      <ActivityChart :activity="report?.activity ?? []" :tutor-days="report?.tutor.days ?? []" />
      <AppCard title="待订正错题分布" :description="'共 ' + (report?.wrong.open ?? 0) + ' 道待订正'">
        <ul v-if="report?.wrong.byPoint.length" class="wrong">
          <li v-for="w in report.wrong.byPoint" :key="w.point" class="wrong__row">
            <span class="wrong__point">{{ w.point }}</span>
            <span class="wrong__count">{{ w.count }} 道</span>
          </li>
        </ul>
        <p v-else class="hint">当前没有待订正的错题。</p>
        <AppButton size="sm" variant="soft" class="go" @click="goPractice">去练习与错题</AppButton>
      </AppCard>
    </div>

    <AppCard title="对话知识点分布" :description="topicDescription">
      <ul v-if="topics.length" class="topics">
        <li v-for="t in topics" :key="t.point" class="topic">
          <span class="topic__point">{{ t.point }}</span>
          <span class="topic__bar"><span class="topic__fill" :style="{ width: t.width + '%' }"></span></span>
          <span class="topic__count">{{ t.count }} 条</span>
        </li>
      </ul>
      <p v-else-if="topicEmptyHint" class="hint">{{ topicEmptyHint }}</p>
      <p v-if="gapHint" class="hint">{{ gapHint }}</p>
    </AppCard>

    <AppCard title="这份报告的口径">
      <ul class="notes">
        <li v-for="n in report?.notes ?? []" :key="n">{{ n }}</li>
      </ul>
    </AppCard>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { AppButton, AppCard, AppPage, AppTag } from '@superedu/ui';
import { fetchStudyReport, type StudyReport } from '@superedu/sdk';
import ActivityChart from './components/ActivityChart.vue';
import MasteryList from './components/MasteryList.vue';

const router = useRouter();
const report = ref<StudyReport | null>(null);
const busy = ref(false);
const message = ref('');

const generatedLabel = computed(() => {
  if (!report.value) return '尚未取到数据';
  const d = new Date(report.value.generatedAt);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return '统计于 ' + d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
});

const stats = computed(() => {
  const p = report.value?.practice;
  return [
    { label: '练习次数', value: String(p?.attempts ?? 0), note: '已练题目集 ' + (p?.setsAttempted ?? 0) + ' 个' },
    { label: '作答题目', value: String(p?.questions ?? 0), note: '答对 ' + (p?.correct ?? 0) + ' 题' },
    { label: '正确率', value: p?.accuracy === null || p?.accuracy === undefined ? '—' : p.accuracy + '%', note: '按全部作答题目加权' },
    { label: '对话提问', value: String(report.value?.tutor.questions ?? 0), note: '助学对话（platform=study）' },
    { label: '待订正错题', value: String(report.value?.wrong.open ?? 0), note: '已订正 ' + (report.value?.wrong.resolved ?? 0) + ' 道' },
  ];
});

async function load(): Promise<void> {
  busy.value = true;
  try {
    report.value = await fetchStudyReport();
    message.value = '';
  } catch (err) {
    message.value = '读取学习报告失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    busy.value = false;
  }
}

const topicData = computed(() => report.value?.tutor.topics ?? null);

const topics = computed(() => {
  const list = topicData.value?.topics ?? [];
  const max = list.reduce((m, t) => Math.max(m, t.count), 0);
  return list.map((t) => ({ ...t, width: max > 0 ? Math.round((t.count / max) * 100) : 0 }));
});

const topicDescription = computed(() => {
  const d = topicData.value;
  if (!d) return '最近 14 天的助学提问原文短语';
  if (!d.textAvailable) return '尚未读到可匹配的提问文本';
  return '最近 14 天 ' + d.prompts + ' 条提问，命中题库知识点 ' + d.topics.length + ' 个，未归类 ' + d.unclassified + ' 条';
});

const gapHint = computed(() => {
  const d = topicData.value;
  if (!d || !d.textAvailable) return '';
  if (d.topics.length) return '其中 ' + d.unclassified + ' 条提问没有对上题库知识点，未归类计数不猜、不归类。';
  return '这些提问都没有对上题库里的知识点：说明题库暂缺这些主题的题目，可在题库补充该知识点的题后再看这份分布。';
});

const topicEmptyHint = computed(() => {
  const d = topicData.value;
  if (!d) return '尚未取到数据。';
  if (!d.textAvailable) return '后端任务日志里还没有助学提问文本：这里保持为空，不做推断。';
  // 有提问文本但一条都没对上知识点：交给 gapHint 说明（含可在题库补题的指引），避免两句重复
  return '';
});

function goPractice(): void {
  void router.push('/practice');
}

onMounted(() => {
  load().catch(() => undefined);
});
</script>

<style scoped>
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: var(--space-3); }
.stat { display: grid; gap: 2px; padding: var(--space-3); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.stat__value { font-size: var(--font-size-2xl); font-weight: var(--font-weight-bold); }
.stat__label { font-size: var(--font-size-sm); }
.stat__note { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.grid { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(240px, 1fr); gap: var(--space-4); align-items: start; }
@media (max-width: 960px) { .grid { grid-template-columns: 1fr; } }
.wrong { display: grid; gap: var(--space-2); margin: 0 0 var(--space-3); padding: 0; list-style: none; }
.wrong__row { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-2); font-size: var(--font-size-xs); }
.wrong__count { color: var(--color-text-tertiary); }
.notes { display: grid; gap: var(--space-2); margin: 0; padding-left: var(--space-4); font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.topics { display: grid; gap: var(--space-2); margin: 0 0 var(--space-2); padding: 0; list-style: none; }
.topic { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(60px, 1fr) auto; align-items: center; gap: var(--space-3); font-size: var(--font-size-xs); }
.topic__point { overflow-wrap: anywhere; }
.topic__bar { display: block; height: 8px; border-radius: var(--radius-sm); background: var(--color-code-bg); overflow: hidden; }
.topic__fill { display: block; height: 100%; background: var(--color-primary); }
.topic__count { color: var(--color-text-tertiary); white-space: nowrap; }
.go { margin-top: var(--space-2); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>