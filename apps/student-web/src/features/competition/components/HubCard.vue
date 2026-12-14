<!--
  赛事图鉴卡片：比什么、什么时候、要交什么、看什么、去哪拿资料。
  数据来自后端 /competition/hub，不是写死的卡片——原来这里只有三张「M5 起建设」占位。
-->
<template>
  <article class="hub">
    <header class="hub__head">
      <div class="hub__id">
        <h3 class="hub__name">{{ event.name }}</h3>
        <p class="hub__org">{{ event.organizer }} · {{ event.cycle }}</p>
      </div>
      <AppTag :tone="event.level === '国家级' ? 'primary' : 'neutral'">{{ event.level }}</AppTag>
    </header>

    <p class="hub__window">通常时间：{{ event.window }}（具体以当年通知为准）</p>

    <div v-if="event.tracks.length" class="hub__tracks">
      <AppTag v-for="track in event.tracks" :key="track" tone="neutral">{{ track }}</AppTag>
    </div>

    <button type="button" class="hub__more" @click="open = !open">
      {{ open ? '收起细节' : '看资格 / 材料 / 评审 / 备赛建议' }}
    </button>

    <div v-if="open" class="hub__detail">
      <section v-for="block in blocks" :key="block.label">
        <h4>{{ block.label }}</h4>
        <ul>
          <li v-for="item in block.items" :key="item">{{ item }}</li>
        </ul>
      </section>
      <p class="hub__caution">合规提示：{{ event.caution }}</p>
      <p v-if="event.sites.length" class="hub__sites">
        官方入口：
        <a v-for="site in event.sites" :key="site.url" :href="site.url" target="_blank" rel="noreferrer">{{ site.label }}</a>
      </p>
    </div>

    <AppButton size="sm" variant="soft" @click="emit('prep', event)">带进 Studio 备赛</AppButton>
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { AppButton, AppTag } from '@superedu/ui';

export interface HubSite { label: string; url: string }
export interface HubEvent {
  id: string;
  name: string;
  level: string;
  organizer: string;
  cycle: string;
  window: string;
  tracks: string[];
  eligibility: string[];
  materials: string[];
  judging: string[];
  channels: string[];
  prep: string[];
  sites: HubSite[];
  caution: string;
}

const props = defineProps<{ event: HubEvent }>();
const emit = defineEmits<{ prep: [event: HubEvent] }>();

const open = ref(false);

/** 只列有内容的分组：空清单不占版面，也别让「暂无」显得像数据缺失 */
const blocks = computed(() => [
  { label: '参赛资格', items: props.event.eligibility },
  { label: '要交的材料', items: props.event.materials },
  { label: '评审看什么', items: props.event.judging },
  { label: '去哪拿资料', items: props.event.channels },
  { label: '备赛建议', items: props.event.prep },
].filter((block) => block.items.length > 0));
</script>

<style scoped>
.hub { display: grid; gap: var(--space-3); padding: var(--space-4); border: 1px solid var(--color-border); border-radius: var(--radius-lg); background: var(--color-surface); }
.hub__head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-3); }
.hub__id { min-width: 0; }
.hub__name { margin: 0; font-size: var(--font-size-base); color: var(--color-text-primary); }
.hub__org { margin: 2px 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.hub__window { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.hub__tracks { display: flex; flex-wrap: wrap; gap: 6px; }
.hub__more { justify-self: start; padding: 0; border: 0; background: transparent; color: var(--color-primary); font-size: var(--font-size-xs); cursor: pointer; }
.hub__detail { display: grid; gap: var(--space-3); padding-top: var(--space-3); border-top: 1px solid var(--color-border); }
.hub__detail h4 { margin: 0 0 4px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); font-weight: var(--font-weight-semibold); }
.hub__detail ul { margin: 0; padding-left: 18px; display: grid; gap: 2px; }
.hub__detail li { font-size: var(--font-size-xs); color: var(--color-text-secondary); line-height: 1.6; }
.hub__caution { margin: 0; font-size: var(--font-size-xs); color: var(--color-warning); }
.hub__sites { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.hub__sites a { margin-left: 8px; color: var(--color-primary); }
</style>
