<!-- 赛事图鉴：把「比什么、什么时候、交什么、看什么、去哪拿资料」一次摊开，点卡片展开明细 -->
<template>
  <section class="hub">
    <header class="hub__head">
      <div>
        <h3 class="hub__title">赛事图鉴</h3>
        <p class="hub__sub">{{ view ? view.items.length + ' / ' + view.facets.total + ' 项赛事 · 结构化整理，报名时间以组委会当年通知为准' : '正在载入赛事图鉴…' }}</p>
      </div>
      <input v-model="keyword" class="hub__search" placeholder="搜赛事 / 赛道 / 材料 / 评审点" @keyup.enter="reload" />
    </header>

    <div class="hub__chips">
      <button type="button" class="hub__chip" :class="{ 'is-on': level === '' }" @click="pickLevel('')">全部层级</button>
      <button v-for="item in levels" :key="item.key" type="button" class="hub__chip"
        :class="{ 'is-on': level === item.key }" @click="pickLevel(item.key)">{{ item.key }} {{ item.count }}</button>
    </div>

    <p v-if="error" class="hub__err">{{ error }}</p>
    <p v-else-if="view && !view.items.length" class="hub__err">没有匹配的赛事，换个关键词试试。</p>

    <ul class="hub__list">
      <li v-for="item in view?.items ?? []" :key="item.id" class="hub__card" :class="{ 'is-open': open === item.id }">
        <button type="button" class="hub__row" @click="toggle(item.id)">
          <span class="hub__name">{{ item.name }}</span>
          <span class="hub__line">
            <span class="hub__meta">{{ item.level }} · {{ item.cycle }}</span>
            <span class="hub__time">{{ item.window }}</span>
          </span>
        </button>
        <div v-if="open === item.id" class="hub__body">
          <p class="hub__alias">{{ item.alias.join(' / ') }} · 主办：{{ item.organizer }}</p>
          <div class="hub__grid">
            <div><b>赛道</b><ul><li v-for="t in item.tracks" :key="t">{{ t }}</li></ul></div>
            <div><b>参赛资格</b><ul><li v-for="t in item.eligibility" :key="t">{{ t }}</li></ul></div>
            <div><b>交什么</b><ul><li v-for="t in item.materials" :key="t">{{ t }}</li></ul></div>
            <div><b>看什么</b><ul><li v-for="t in item.judging" :key="t">{{ t }}</li></ul></div>
            <div><b>资料渠道</b><ul><li v-for="t in item.channels" :key="t">{{ t }}</li></ul></div>
            <div><b>备赛与课件</b><ul><li v-for="t in item.prep" :key="t">{{ t }}</li></ul></div>
          </div>
          <p class="hub__caution">⚠ {{ item.caution }}</p>
          <p v-if="item.sites.length" class="hub__sites">
            官方入口：
            <a v-for="site in item.sites" :key="site.url" :href="site.url" target="_blank" rel="noreferrer">{{ site.label }}</a>
          </p>
          <p v-else class="hub__sites">官方入口：暂未收录固定网址，按学校教务 / 团委或组委会通知核对。</p>
          <p class="hub__cta">
            <button type="button" class="hub__use" @click="useEvent(item)">让竞赛 Agent 按这套清单采集</button>
          </p>
        </div>
      </li>
    </ul>
    <p v-if="view?.note" class="hub__note">{{ view.note }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { fetchCompetitionHub, type CompetitionEvent, type CompetitionHubView } from '@superedu/sdk';

const emit = defineEmits<{ ask: [prompt: string] }>();

const view = ref<CompetitionHubView | null>(null);
const keyword = ref('');
const level = ref('');
const open = ref('');
const error = ref('');

const levels = computed(() => view.value?.facets.levels ?? []);

async function reload(): Promise<void> {
  error.value = '';
  try {
    view.value = await fetchCompetitionHub({ q: keyword.value.trim(), level: level.value });
  } catch (err) {
    error.value = '读取赛事图鉴失败：' + (err instanceof Error ? err.message : String(err));
  }
}

function pickLevel(next: string): void {
  level.value = next;
  void reload();
}

function toggle(id: string): void {
  open.value = open.value === id ? '' : id;
}

/** 把结构化条目拼成一条可执行指令：图鉴只是入口，真正干活还是交给同一个竞赛 Agent */
function useEvent(event: CompetitionEvent): void {
  const parts = [
    '围绕「' + event.name + '」铺开官方信息源，采集报名与比赛时间节点并生成时间轴；',
    '需要收集的材料：' + event.materials.join('、') + '；',
    '评审关注：' + event.judging.join('、') + '。',
  ];
  const site = event.sites[0];
  if (site) parts.push('优先从官方入口 ' + site.url + ' 开始，抓不到就如实说明。');
  emit('ask', parts.join(''));
}

onMounted(() => { void reload(); });
</script>

<style scoped>
.hub { margin: 0; max-width: none; padding: 0 0 8px; }
.hub__head { display: flex; flex-direction: column; align-items: stretch; gap: 8px; }
.hub__title { margin: 0; font-size: var(--font-size-sm); }
.hub__sub { margin: 2px 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); line-height: 1.5; }
.hub__search { width: 100%; padding: 6px 10px; border: 1px solid var(--color-border); border-radius: 8px; background: var(--color-surface); color: var(--color-text-primary); font-size: var(--font-size-xs); }
.hub__chips { display: flex; gap: 6px; flex-wrap: wrap; margin: 10px 0; }
.hub__chip { border: 1px solid var(--color-border); background: transparent; color: var(--color-text-secondary); border-radius: 999px; padding: 2px 10px; font-size: var(--font-size-xs); cursor: pointer; }
.hub__chip.is-on { background: var(--color-accent-soft, rgba(78,161,255,.16)); border-color: var(--color-accent); color: var(--color-text-primary); }
.hub__list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.hub__card { border: 1px solid var(--color-border); border-radius: 10px; background: var(--color-surface); overflow: hidden; }
.hub__card.is-open { border-color: var(--color-accent); }
.hub__row { display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; width: 100%; text-align: left; padding: 9px 10px; background: transparent; border: 0; cursor: pointer; color: inherit; font: inherit; }
.hub__name { font-weight: 600; font-size: var(--font-size-xs); }
.hub__line { display: flex; gap: 8px; flex-wrap: wrap; }
.hub__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.hub__time { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.hub__body { padding: 0 10px 10px; border-top: 1px dashed var(--color-border); }
.hub__alias { margin: 8px 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); line-height: 1.5; }
.hub__grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.hub__grid b { font-size: var(--font-size-xs); color: var(--color-text-primary); }
.hub__grid ul { margin: 2px 0 0; padding-left: 16px; }
.hub__grid li { font-size: var(--font-size-xs); color: var(--color-text-secondary); line-height: 1.6; }
.hub__caution { margin: 10px 0 4px; font-size: var(--font-size-xs); color: var(--color-warning, #d97706); }
.hub__sites { margin: 4px 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.hub__sites a { color: var(--color-accent); }
.hub__cta { margin: 8px 0 0; }
.hub__use { border: 1px solid var(--color-accent); color: var(--color-accent); background: transparent; border-radius: 8px; padding: 4px 10px; font-size: var(--font-size-xs); cursor: pointer; }
.hub__err { font-size: var(--font-size-xs); color: var(--color-danger, #dc2626); }
.hub__note { margin: 10px 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>