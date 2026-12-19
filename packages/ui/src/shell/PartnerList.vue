<!--
  工作伙伴列表（侧栏）：三端共用。
  头像用「渐变底 + 图形符号」表示身份，不再用单个汉字充数；每个伙伴右侧都能直接换工作空间。
-->
<template>
  <div class="partners" :class="{ 'partners--compact': compact }">
    <p v-if="!compact" class="partners__title">{{ title }}</p>
    <div v-for="item in partners" :key="item.to" class="partner-row">
      <!-- 点击工作伙伴：切到该 Agent，接着它当前那段对话看（要开新会话走顶栏「新对话」） -->
      <button
        type="button"
        class="partner"
        :class="{ 'partner--compact': compact }"
        :title="item.name + ' · ' + item.desc"
        @click="openPartner(item)"
      >
        <span class="partner__avatar" :style="{ background: partnerBg() }">
          <AppIcon :name="item.icon || 'user'" :size="compact ? 16 : 15" />
        </span>
        <span v-if="compact && item.short" class="partner__short">{{ item.short }}</span>
        <span v-if="!compact" class="partner__meta">
          <strong>{{ item.name }}</strong>
          <span>{{ item.desc }}</span>
        </span>
        <span v-if="!compact && item.status" class="partner__tag">{{ item.status }}</span>
      </button>
      <button
        v-if="!compact && allowWorkspace"
        type="button"
        class="partner__ws"
        :title="'选择本地工作目录（对所有 Agent 生效）'"
        @click.stop="openPicker(item)"
      >
        <AppIcon name="folder" :size="13" />
      </button>
    </div>
    <WorkspacePicker
      :open="picker !== null"
      :current="pickerPath"
      :show-reset="true"
      @close="onPickerClose"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppIcon from '../primitives/AppIcon.vue';
import WorkspacePicker from '../agent/WorkspacePicker.vue';
import { fetchWorkspaceBinding } from '@superedu/sdk';
import { requestNewChat } from '../agent/history.ts';
import type { IconName } from '../icons/icon-paths.ts';
import { SIDEBAR_COLLAPSED_KEY } from '../layout/nav-types.ts';

export interface PartnerItem {
  name: string;
  /** 折叠态的简称（2 字以内）：图标列只放头像时也能认出是哪个 Agent */
  short?: string;
  desc: string;
  to: string;
  /** 头像主色（渐变起点） */
  tone: string;
  /** 头像渐变终点，不填就用主色 */
  tone2?: string;
  /** 头像里的图形符号，不填用通用 spark */
  icon?: IconName;
  status?: string;
}

/**
 * 头像底色用中性单色（不用彩色渐变）：三个 Agent 的图标颜色统一、不抢正文视觉，
 * 区分靠图标形状与文字，不再靠红蓝绿各来一色。tone/tone2 字段保留以兼容旧数据。
 */
function partnerBg(): string {
  return 'color-mix(in srgb, var(--color-primary) 7%, var(--color-surface))';
}

const props = withDefaults(defineProps<{
  partners: PartnerItem[];
  title?: string;
  /** 是否在每个伙伴右侧显示「选择工作目录」按钮 */
  allowWorkspace?: boolean;
}>(), { title: '工作伙伴', allowWorkspace: false });

/** 侧栏折叠时只留头像图标：标题、说明、状态标签都不渲染，避免图标列被文字挤爆 */
const sidebarCollapsed = inject(SIDEBAR_COLLAPSED_KEY, ref(false));
const compact = computed(() => sidebarCollapsed.value === true);

const picker = ref<PartnerItem | null>(null);
const pickerPath = ref('');

const router = useRouter();
const route = useRoute();

/**
 * 点工作伙伴 = 新建该 Agent 的会话：先把那个对话区清成空白，再切过去。
 * 上一段不会丢：只要发过消息，它就在服务端记录里，从下方「工作空间」列表点开即可接着看、接着追问；
 * 后台还在跑的任务也仍在跑，记录里能看到它的产物。
 */
function openPartner(item: PartnerItem): void {
  const [path = '', queryText = ''] = item.to.split('?');
  if (path) requestNewChat(path);
  if (route.path === path && !queryText) return;
  const query: Record<string, string> = {};
  if (queryText) for (const [key, value] of new URLSearchParams(queryText)) query[key] = value;
  void router.push({ path, query });
}

async function openPicker(item: PartnerItem): Promise<void> {
  try {
    const binding = await fetchWorkspaceBinding();
    pickerPath.value = binding.path;
  } catch {
    pickerPath.value = '';
  }
  picker.value = item;
}

function onPickerClose(): void {
  picker.value = null;
}

void props;
</script>

<style scoped>
.partners { display: grid; gap: 2px; }
.partners__title { margin: 0 0 4px; padding: 0 var(--space-3); font-size: 11px; color: var(--color-text-tertiary); letter-spacing: .04em; }
.partner-row { display: flex; align-items: center; gap: 2px; }
.partner {
  display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: var(--radius-md);
  color: var(--color-text-secondary); transition: background 120ms ease; flex: 1; min-width: 0;
  border: 0; background: transparent; font: inherit; text-align: left; cursor: pointer;
}
.partner:hover { background: var(--color-sidebar-hover); color: var(--color-text-primary); }
.partner__avatar {
  display: grid; place-items: center; width: 28px; height: 28px; flex: none; border-radius: 9px;
  color: var(--color-text-secondary); background: var(--color-surface);
  border: 1px solid var(--color-border);
}
.partner__avatar :deep(svg) { color: var(--color-text-secondary); stroke: var(--color-text-secondary); }
.partner__meta { display: grid; min-width: 0; flex: 1; }
.partner__meta strong { font-size: var(--font-size-xs); font-weight: var(--font-weight-medium); color: var(--color-text-primary); }
.partner__meta span { font-size: 11px; color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.partner__tag { font-size: 10px; padding: 1px 6px; border-radius: var(--radius-full); border: 1px solid var(--color-border); background: transparent; color: var(--color-text-tertiary); }
.partner__ws {
  display: grid; place-items: center; width: 24px; height: 24px; flex: none; border: 0; border-radius: var(--radius-sm);
  background: transparent; color: var(--color-text-tertiary); cursor: pointer; opacity: 0; transition: opacity 120ms ease;
}
.partner-row:hover .partner__ws, .partner__ws:focus-visible { opacity: 1; }
.partner__ws:hover { background: var(--color-surface-hover); color: var(--color-primary); }
/* 折叠态：图标列只放头像，居中，留 4px 间隔 */
.partners--compact { gap: 4px; }
.partners--compact .partner--compact { justify-content: center; padding: 6px 0; }
.partners--compact .partner__avatar { width: 30px; height: 30px; border-radius: 10px; }
/* 折叠态的简称：头像下方一行小字，不撑宽图标列 */
.partners--compact .partner--compact { flex-direction: column; gap: 2px; }
.partners--compact .partner__short { font-size: 9px; line-height: 1; color: var(--color-text-tertiary); }
</style>