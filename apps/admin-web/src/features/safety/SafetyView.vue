<!-- 内容安全：词表、阈值与人工复核队列；审核动作与理由都会写入审计 -->
<template>
  <AppPage title="内容安全" description="命中规则的内容在这里被拦下或排队，是否放行由人决定并留痕。">
    <template #actions>
      <AppButton size="sm" variant="outline" :disabled="busy" @click="refresh">刷新</AppButton>
    </template>
    <p v-if="error" class="banner">{{ error }}</p>
    <div class="cards">
      <AppCard title="待复核">
        <p class="num">{{ summary.pending }}</p>
        <p class="hint">拦截 {{ summary.blocked }} · 观察 {{ summary.flagged }}</p>
      </AppCard>
      <AppCard title="已处理">
        <p class="num">{{ summary.approved + summary.rejected }}</p>
        <p class="hint">放行 {{ summary.approved }} · 驳回 {{ summary.rejected }}</p>
      </AppCard>
      <AppCard title="词条数">
        <p class="num">{{ summary.rules }}</p>
        <p class="hint">命中 Top：{{ topWords }}</p>
      </AppCard>
    </div>

    <div class="grid">
      <LexiconPanel
        :rules="rules"
        :threshold="threshold"
        :note="note"
        :busy="busy"
        @add="addRule"
        @remove="removeRule"
        @threshold="setThreshold"
      />
      <ReviewQueue
        :items="items"
        :status="status"
        :pending="summary.pending"
        :busy="busy"
        @decide="decide"
        @filter="changeFilter"
      />
    </div>
  </AppPage>
</template><script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppButton, AppCard, AppPage } from '@superedu/ui';
import {
  addLexiconRule,
  decideReview,
  fetchLexicon,
  fetchReviews,
  fetchSafetySummary,
  removeLexiconRule,
  setWatchThreshold,
  type LexiconRuleView,
  type ReviewItemView,
  type SafetySummary,
} from '../../app/api-client.ts';
import LexiconPanel from './components/LexiconPanel.vue';
import ReviewQueue from './components/ReviewQueue.vue';

type ReviewStatus = 'pending' | 'approved' | 'rejected';

const items = ref<ReviewItemView[]>([]);
const rules = ref<LexiconRuleView[]>([]);
const threshold = ref(1);
const note = ref('');
const status = ref<ReviewStatus>('pending');
const busy = ref(false);
const error = ref('');
const summary = ref<SafetySummary>({ pending: 0, blocked: 0, flagged: 0, approved: 0, rejected: 0, topWords: [], rules: 0 });

const topWords = computed(() => summary.value.topWords.map((w) => w.word + ' ' + w.count).join(' · ') || '—');

async function refresh(): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    const [lex, list, sum] = await Promise.all([fetchLexicon(), fetchReviews(status.value), fetchSafetySummary()]);
    rules.value = lex.rules;
    threshold.value = lex.watchThreshold;
    note.value = lex.note;
    items.value = list.items;
    summary.value = sum;
  } catch (err) {
    error.value = '读取失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    busy.value = false;
  }
}

/** 写操作统一走这里：失败原因如实显示，成功后就重新拉取（不做本地乐观更新） */
async function guard(action: () => Promise<unknown>): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    await action();
    busy.value = false;
    await refresh();
  } catch (err) {
    error.value = '操作失败：' + (err instanceof Error ? err.message : String(err));
    busy.value = false;
  }
}

async function changeFilter(next: ReviewStatus): Promise<void> {
  status.value = next;
  await refresh();
}

async function addRule(payload: { word: string; level: 'block' | 'watch'; reason: string }): Promise<void> {
  await guard(() => addLexiconRule(payload));
}

async function removeRule(word: string): Promise<void> {
  await guard(() => removeLexiconRule(word));
}

async function setThreshold(value: number): Promise<void> {
  await guard(() => setWatchThreshold(value));
}

async function decide(id: string, next: 'approved' | 'rejected', memo: string): Promise<void> {
  await guard(() => decideReview(id, next, memo));
}

onMounted(refresh);
</script><style scoped>
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr)); gap: var(--space-4); margin-bottom: var(--space-4); }
.num { font-size: var(--font-size-2xl); font-weight: var(--font-weight-bold); }
.hint { margin-top: var(--space-1, 4px); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.grid { display: grid; gap: var(--space-4); }
.banner { margin-bottom: var(--space-3); font-size: var(--font-size-sm); color: var(--color-danger); }
@media (min-width: 1080px) { .grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); } }
</style>