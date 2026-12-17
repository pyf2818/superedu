<!-- 赛事库：把能参加的比赛一次摊开，卡片与时间轴两种看法，点击就地预览不跳页 -->
<template>
  <section class="cl">
    <header class="cl__head">
      <div class="cl__intro">
        <h2 class="cl__title">赛事库<span class="cl__count">{{ filtered.length }} 项</span></h2>
        <p class="cl__lead">按往年惯例整理，报名与赛程以主办方公告为准；点开任一赛事可看赛程阶段与准备要点。</p>
      </div>
      <div class="cl__switches">
        <button type="button" class="cl__view" :class="{ 'is-on': view === 'cards' }" @click="view = 'cards'">卡片</button>
        <button type="button" class="cl__view" :class="{ 'is-on': view === 'timeline' }" @click="view = 'timeline'">时间轴</button>
      </div>
    </header>

    <div class="cl__filters">
      <input v-model="keyword" class="cl__search" placeholder="搜赛事名、主办方或方向" />
      <div class="cl__chips">
        <button
          v-for="level in LEVELS"
          :key="level"
          type="button"
          class="cl__chip"
          :class="{ 'is-on': levelFilter === level }"
          @click="levelFilter = levelFilter === level ? '' : level"
        >{{ level }}</button>
      </div>
      <div class="cl__chips">
        <button
          v-for="cat in CATEGORIES"
          :key="cat"
          type="button"
          class="cl__chip"
          :class="{ 'is-on': categoryFilter === cat }"
          @click="categoryFilter = categoryFilter === cat ? '' : cat"
        >{{ cat }}</button>
      </div>
    </div>

    <!-- 卡片视图 -->
    <div v-if="view === 'cards'" class="cl__grid">
      <button v-for="item in filtered" :key="item.id" type="button" class="cl__card" @click="previewing = item">
        <div class="cl__cardTop">
          <span class="cl__badge" :class="'cl__badge--' + item.level">{{ item.level }}</span>
          <span class="cl__cat">{{ item.category }}</span>
        </div>
        <strong class="cl__name">{{ item.name }}</strong>
        <p class="cl__org">{{ item.organizer }}</p>
        <p class="cl__cycle">{{ item.cycle }}</p>
        <div class="cl__months">
          <span v-for="m in item.months.slice(0, 5)" :key="m" class="cl__month">{{ m }}月</span>
        </div>
      </button>
      <p v-if="!filtered.length" class="cl__empty">没有匹配的赛事，换个关键词或清掉筛选。</p>
    </div>

    <!-- 时间轴视图：按月份铺开，一眼看出哪几个月挤在一起 -->
    <div v-else class="cl__timeline">
      <div v-for="(label, index) in MONTHS" :key="label" class="cl__row">
        <span class="cl__rowLabel">{{ label }}</span>
        <div class="cl__rowBody">
          <button
            v-for="item in byMonth(index + 1)"
            :key="item.id"
            type="button"
            class="cl__pill"
            :class="'cl__pill--' + item.level"
            :title="item.name"
            @click="previewing = item"
          >{{ item.short }}</button>
          <span v-if="!byMonth(index + 1).length" class="cl__rowEmpty">—</span>
        </div>
      </div>
    </div>

    <!-- 预览：右侧浮层，不离开当前页面 -->
    <div v-if="previewing" class="cl__mask" @click.self="previewing = null">
      <aside class="cl__drawer" role="dialog" aria-label="赛事详情">
        <header class="cl__drawerHead">
          <div>
            <span class="cl__badge" :class="'cl__badge--' + previewing.level">{{ previewing.level }}</span>
            <h3 class="cl__drawerTitle">{{ previewing.name }}</h3>
            <p class="cl__drawerSub">{{ previewing.organizer }} · {{ previewing.cycle }}</p>
          </div>
          <button type="button" class="cl__close" aria-label="关闭" @click="previewing = null">✕</button>
        </header>

        <div class="cl__drawerBody">
          <p class="cl__para">{{ previewing.intro }}</p>
          <p class="cl__fit"><strong>适合谁：</strong>{{ previewing.fit }}</p>

          <h4 class="cl__h4">赛程阶段</h4>
          <ol class="cl__stages">
            <li v-for="stage in previewing.stages" :key="stage.name" class="cl__stage">
              <span class="cl__stageDot" aria-hidden="true" />
              <div>
                <p class="cl__stageName">{{ stage.name }}<span class="cl__stageWhen">{{ stage.when }}</span></p>
                <p class="cl__stageNote">{{ stage.note }}</p>
              </div>
            </li>
          </ol>

          <h4 class="cl__h4">关键月份</h4>
          <div class="cl__months">
            <span v-for="m in previewing.months" :key="m" class="cl__month">{{ m }}月</span>
          </div>

          <p v-if="previewing.site" class="cl__site">官网：<a :href="previewing.site" target="_blank" rel="noreferrer noopener">{{ previewing.site }}</a></p>
          <p v-else class="cl__site">官网：以省厅 / 主办单位通知为准</p>

          <p class="cl__disclaim">时间按往年惯例整理，本年度具体日期以官方公告为准。</p>
        </div>

        <footer class="cl__drawerFoot">
          <AppButton v-if="showAsk" size="sm" @click="askAgent">让竞赛 Agent 帮我盯这个赛事</AppButton>
          <AppButton size="sm" variant="outline" @click="previewing = null">关闭</AppButton>
        </footer>
      </aside>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { AppButton } from '@superedu/ui';
import {
  CATEGORIES, COMPETITIONS, LEVELS, MONTHS,
  type CompetitionItem, type CompetitionLevel,
} from '../data/competitions.ts';

const emit = defineEmits<{ ask: [text: string] }>();

/** 学生端只做浏览，用不到「让 Agent 盯」这个动作 */
const props = withDefaults(defineProps<{ showAsk?: boolean }>(), { showAsk: true });
void props;

const view = ref<'cards' | 'timeline'>('cards');
const keyword = ref('');
const levelFilter = ref<CompetitionLevel | ''>('');
const categoryFilter = ref('');
const previewing = ref<CompetitionItem | null>(null);

const filtered = computed(() => {
  const key = keyword.value.trim().toLowerCase();
  return COMPETITIONS.filter((item) => {
    if (levelFilter.value && item.level !== levelFilter.value) return false;
    if (categoryFilter.value && item.category !== categoryFilter.value) return false;
    if (!key) return true;
    return [item.name, item.short, item.organizer, item.category, item.intro].join(' ').toLowerCase().includes(key);
  });
});

function byMonth(month: number): CompetitionItem[] {
  return filtered.value.filter((item) => item.months.includes(month));
}

function askAgent(): void {
  const item = previewing.value;
  if (!item) return;
  emit('ask', '帮我盯「' + item.name + '」：查官方公告确认本届报名与赛程时间，列出赛项规程要点、材料清单和倒排准备计划。');
  previewing.value = null;
}
</script>

<style scoped>
.cl {
  display: grid; gap: 12px; width: 100%; margin-top: 8px;
  border-top: 1px solid var(--color-border); padding-top: 16px;
}
.cl__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.cl__title { display: flex; align-items: baseline; gap: 8px; margin: 0; font-size: var(--font-size-base); font-weight: var(--font-weight-semibold); color: var(--color-text-primary); }
.cl__count { font-size: 11px; font-weight: 400; color: var(--color-text-tertiary); }
.cl__lead { margin: 4px 0 0; font-size: 11px; color: var(--color-text-tertiary); }
.cl__switches { display: inline-flex; padding: 2px; border-radius: var(--radius-full); border: 1px solid var(--color-border); background: var(--color-bg-elevated); }
.cl__view { padding: 4px 12px; border: 0; border-radius: var(--radius-full); background: transparent; color: var(--color-text-tertiary); font: inherit; font-size: 11px; cursor: pointer; }
.cl__view.is-on { background: var(--color-primary-soft); color: var(--color-text-primary); font-weight: var(--font-weight-semibold); }

.cl__filters { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cl__search {
  height: 30px; min-width: 200px; padding: 0 10px; border: 1px solid var(--color-border);
  border-radius: var(--radius-full); background: var(--color-bg-elevated); color: var(--color-text-primary);
  font: inherit; font-size: 12px;
}
.cl__chips { display: inline-flex; gap: 4px; flex-wrap: wrap; }
.cl__chip {
  padding: 3px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-full);
  background: transparent; color: var(--color-text-tertiary); font: inherit; font-size: 11px; cursor: pointer;
}
.cl__chip:hover { color: var(--color-text-primary); border-color: var(--color-border-strong); }
.cl__chip.is-on { background: var(--color-primary-soft); color: var(--color-text-primary); border-color: color-mix(in srgb, var(--color-primary) 40%, transparent); }

.cl__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 10px; }
.cl__card {
  display: grid; gap: 6px; padding: 12px; text-align: left; cursor: pointer;
  border: 1px solid var(--color-border); border-radius: var(--radius-md);
  background: var(--color-bg-elevated); color: inherit; font: inherit;
  transition: border-color 0.15s ease, transform 0.15s ease;
}
.cl__card:hover { border-color: var(--color-border-strong); transform: translateY(-1px); }
.cl__cardTop { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.cl__badge { padding: 1px 7px; border-radius: var(--radius-full); font-size: 10px; border: 1px solid var(--color-border); color: var(--color-text-secondary); }
.cl__badge--世界级 { color: var(--color-accent); border-color: color-mix(in srgb, var(--color-accent) 45%, transparent); }
.cl__badge--国家级 { color: var(--color-primary); border-color: color-mix(in srgb, var(--color-primary) 45%, transparent); }
.cl__badge--省级 { color: var(--color-info); border-color: color-mix(in srgb, var(--color-info) 40%, transparent); }
.cl__cat { font-size: 10px; color: var(--color-text-tertiary); }
.cl__name { font-size: 13px; line-height: 1.45; color: var(--color-text-primary); }
.cl__org { margin: 0; font-size: 11px; color: var(--color-text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cl__cycle { margin: 0; font-size: 11px; color: var(--color-text-tertiary); }
.cl__months { display: flex; gap: 4px; flex-wrap: wrap; }
.cl__month { padding: 1px 6px; border-radius: var(--radius-sm); background: var(--color-tint); font-size: 10px; color: var(--color-text-secondary); }
.cl__empty { grid-column: 1 / -1; margin: 8px 0; font-size: 12px; color: var(--color-text-tertiary); }

.cl__timeline { display: grid; gap: 2px; border: 1px solid var(--color-border); border-radius: var(--radius-md); overflow: hidden; }
.cl__row { display: grid; grid-template-columns: 56px minmax(0, 1fr); align-items: center; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--color-border); }
.cl__row:last-child { border-bottom: 0; }
.cl__rowLabel { font-size: 11px; color: var(--color-text-tertiary); }
.cl__rowBody { display: flex; gap: 4px; flex-wrap: wrap; }
.cl__rowEmpty { font-size: 11px; color: var(--color-text-tertiary); }
.cl__pill {
  padding: 2px 9px; border-radius: var(--radius-full); font-size: 11px; cursor: pointer;
  border: 1px solid var(--color-border); background: var(--color-bg-elevated); color: var(--color-text-secondary);
}
.cl__pill:hover { border-color: var(--color-primary); color: var(--color-text-primary); }
.cl__pill--世界级 { border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border)); }
.cl__pill--国家级 { border-color: color-mix(in srgb, var(--color-primary) 40%, var(--color-border)); }

.cl__mask { position: fixed; inset: 0; z-index: var(--z-modal, 400); background: var(--color-mask); display: flex; justify-content: flex-end; }
.cl__drawer {
  width: min(440px, 100%); height: 100%; display: grid; grid-template-rows: auto minmax(0, 1fr) auto;
  background: var(--color-bg-elevated); border-left: 1px solid var(--color-border); box-shadow: var(--shadow-pop);
}
.cl__drawerHead { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 16px; border-bottom: 1px solid var(--color-border); }
.cl__drawerTitle { margin: 6px 0 4px; font-size: 15px; line-height: 1.4; color: var(--color-text-primary); }
.cl__drawerSub { margin: 0; font-size: 11px; color: var(--color-text-tertiary); }
.cl__close { width: 26px; height: 26px; border-radius: var(--radius-sm); border: 1px solid var(--color-border); background: transparent; color: var(--color-text-secondary); cursor: pointer; }
.cl__drawerBody { padding: 16px; overflow-y: auto; display: grid; gap: 10px; align-content: start; }
.cl__para { margin: 0; font-size: 12px; line-height: 1.75; color: var(--color-text-secondary); }
.cl__fit { margin: 0; font-size: 12px; color: var(--color-text-secondary); }
.cl__h4 { margin: 6px 0 0; font-size: 12px; color: var(--color-text-primary); }
.cl__stages { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
.cl__stage { display: flex; gap: 10px; }
.cl__stageDot { width: 7px; height: 7px; margin-top: 5px; border-radius: 50%; background: var(--color-primary); flex: none; }
.cl__stageName { margin: 0; font-size: 12px; color: var(--color-text-primary); }
.cl__stageWhen { margin-left: 8px; font-size: 11px; color: var(--color-text-tertiary); }
.cl__stageNote { margin: 2px 0 0; font-size: 11px; color: var(--color-text-tertiary); line-height: 1.6; }
.cl__site { margin: 0; font-size: 11px; color: var(--color-text-tertiary); word-break: break-all; }
.cl__site a { color: var(--color-primary); }
.cl__disclaim { margin: 0; font-size: 10px; color: var(--color-text-tertiary); }
.cl__drawerFoot { display: flex; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--color-border); }
</style>