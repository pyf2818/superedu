<!--
  学生端比赛信息：读后端真实数据，不再是三张「M5 起建设」占位卡。
  两块内容：教师采集到的赛程节点（带原文出处）与结构化赛事图鉴（资格/材料/评审/备赛）。
-->
<template>
  <AppPage title="比赛信息" description="浏览公开的赛程节点与赛事图鉴；点「带进 Studio 备赛」可直接开始准备。">
    <template #actions>
      <AppButton size="sm" variant="ghost" :disabled="busy" @click="load">刷新</AppButton>
    </template>

    <p v-if="error" class="banner">{{ error }}</p>

    <section class="block">
      <h2 class="block__t">赛程节点 <small>来自已登记信息源的采集结果，每条都带出处</small></h2>
      <p v-if="!nodes.length" class="empty">
        还没有采集到赛程节点：教师在竞赛工作台登记信息源并采集后，这里会列出带日期的节点。
      </p>
      <ul v-else class="nodes">
        <li v-for="node in nodes" :key="node.id" class="node">
          <span class="node__date">{{ node.date ?? node.dateText }}</span>
          <AppTag tone="neutral">{{ node.category }}</AppTag>
          <span class="node__title">{{ node.title }}</span>
          <a v-if="node.sourceUrl" class="node__src" :href="node.sourceUrl" target="_blank" rel="noreferrer">{{ node.sourceName }}</a>
          <span v-else class="node__src">{{ node.sourceName }}</span>
        </li>
      </ul>
      <p v-if="needsReview" class="note">有 {{ needsReview }} 个节点只有「月日」没有年份，日期待人工核对，不要直接当截止日用。</p>
    </section>

    <CompetitionLibrary :show-ask="false" />

    <section class="block">
      <h2 class="block__t">赛事图鉴 <small>共 {{ total }} 项 · 比什么 / 什么时候 / 要交什么 / 看什么</small></h2>
      <div class="grid">
        <HubCard v-for="event in events" :key="event.id" :event="event" @prep="prep" />
      </div>
      <p v-if="note" class="note">{{ note }}</p>
    </section>
  </AppPage>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { AppButton, AppPage, AppTag } from '@superedu/ui';
import { api } from '@superedu/sdk';
import HubCard, { type HubEvent } from './components/HubCard.vue';
import CompetitionLibrary from './components/CompetitionLibrary.vue';

interface TimelineNode {
  id: string;
  category: string;
  title: string;
  date: string | null;
  dateText: string;
  sourceName: string;
  sourceUrl?: string;
}

const router = useRouter();
const events = ref<HubEvent[]>([]);
const nodes = ref<TimelineNode[]>([]);
const needsReview = ref(0);
const total = ref(0);
const note = ref('');
const busy = ref(false);
const error = ref('');

async function load(): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    const [hub, timeline] = await Promise.all([
      api.get<{ items: HubEvent[]; total: number; note: string }>('/competition/hub'),
      api.get<{ nodes: TimelineNode[]; needsReview: number }>('/competition/timeline'),
    ]);
    events.value = hub.items;
    total.value = hub.total;
    note.value = hub.note;
    nodes.value = timeline.nodes;
    needsReview.value = timeline.needsReview;
  } catch (err) {
    error.value = '读取赛事数据失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    busy.value = false;
  }
}

/** 把备赛意图带进 Studio：学生不用自己想该怎么问 */
function prep(event: HubEvent): void {
  const prompt = '我想准备「' + event.name + '」（' + event.level + '）。请结合它的赛道、参赛资格与材料要求，给我一份备赛计划，并出 1 道模拟题。';
  void router.push({ path: '/', query: { prompt } });
}

onMounted(load);
</script>

<style scoped>
.banner { padding: var(--space-3); border-radius: var(--radius-sm); background: var(--color-code-bg); color: var(--color-danger); font-size: var(--font-size-sm); }
.block { margin-bottom: var(--space-6); }
.block__t { margin: 0 0 var(--space-3); font-size: var(--font-size-base); color: var(--color-text-primary); }
.block__t small { margin-left: 8px; font-size: var(--font-size-xs); font-weight: var(--font-weight-regular); color: var(--color-text-tertiary); }
.empty { margin: 0; padding: var(--space-4); border: 1px dashed var(--color-border-strong); border-radius: var(--radius-md);
  font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.nodes { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; }
.node {
  display: grid; grid-template-columns: 96px auto minmax(0, 1fr) auto; align-items: center; gap: 10px;
  padding: 8px 12px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface);
}
.node__date { font-family: var(--font-family-mono); font-size: var(--font-size-xs); color: var(--color-accent); }
.node__title { font-size: var(--font-size-sm); color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.node__src { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
a.node__src { color: var(--color-primary); }
.note { margin: var(--space-3) 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: var(--space-4); }
@media (max-width: 1080px) {
  .node { grid-template-columns: minmax(0, 1fr) auto; }
  .node__title { grid-column: 1 / -1; white-space: normal; }
}
</style>
