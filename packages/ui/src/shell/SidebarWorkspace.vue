<!--
  侧栏工作空间：本机已连接的文件夹 + 每个文件夹下的对话历史。
  「切换」直接弹目录选择；点某个空间就切过去，历史跟着换成那个空间的。
-->
<template>
  <div class="wsc" :class="{ 'wsc--compact': compact }">
    <template v-if="!compact">
      <div class="wsc__head">
        <span class="wsc__title">工作空间</span>
        <button type="button" class="wsc__add" title="连接本机的一个文件夹" @click="pickerOpen = true">
          <AppIcon name="plus" :size="12" />
          <span>连接</span>
        </button>
      </div>

      <p v-if="!spaces.length" class="wsc__empty">还没有连接文件夹：点「连接」选一个本机目录。</p>
      <ul v-else class="wsc__spaces">
        <li v-for="space in spaces" :key="space.id">
          <div class="wsc__row" :class="{ 'is-active': space.id === activeId }">
            <button type="button" class="wsc__open" :title="space.path" @click="onPick(space.id)">
              <AppIcon name="folder" :size="13" />
              <span class="wsc__name">{{ space.name }}</span>
              <span v-if="space.id === activeId" class="wsc__badge">当前</span>
            </button>
            <button type="button" class="wsc__del" title="断开这个空间（只删记录，不动磁盘文件）" @click="onForget(space.id)">
              <AppIcon name="trash" :size="12" />
            </button>
          </div>

          <!-- 历史只挂在当前空间下：一眼看清「这个文件夹里聊过什么」 -->
          <ul v-if="space.id === activeId" class="wsc__history">
            <li v-for="entry in history" :key="entry.id" class="wsc__histrow" :class="{ 'is-active': entry.id === activeHistId }">
              <button type="button" class="wsc__hist" :title="entry.title + ' · ' + timeLabel(entry.at)" @click="onOpen(entry)">
                <AppIcon :name="agentIcon(entry.agentId)" :size="12" class="wsc__agenticon" />
                <span class="wsc__histxt">{{ entry.title }}</span>
              </button>
              <button type="button" class="wsc__histdel" title="删除这条对话记录" @click="onRemove(entry.id)">
                <AppIcon name="trash" :size="12" />
              </button>
            </li>
            <li v-if="!history.length" class="wsc__nohist">这个空间还没有对话记录</li>
          </ul>
        </li>
      </ul>
      <p v-if="notice" class="wsc__err">{{ notice }}</p>
    </template>
    <button v-else type="button" class="wsc__icon" title="工作空间" @click="pickerOpen = true">
      <AppIcon name="folder" :size="16" />
    </button>

    <WorkspacePicker :open="pickerOpen" :current="activePath" :show-reset="Boolean(activePath)" @close="onPickerClose" />
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon from '../primitives/AppIcon.vue';
import WorkspacePicker from '../agent/WorkspacePicker.vue';
import { chatOptions, refreshWorkspace } from '../agent/chat-options.ts';
import { activateSpace, activeSpace, forgetSpace, rememberSpace, syncSpacesFromBinding, workspaceSpaces } from '../agent/workspace-spaces.ts';
import { historyStore, NEW_CHAT_EVENT, removeHistory, requestOpenHistory, timeLabel, type HistoryEntry } from '../agent/history.ts';
import type { IconName } from '../icons/icon-paths.ts';
import { SIDEBAR_COLLAPSED_KEY } from '../layout/nav-types.ts';

const sidebarCollapsed = inject(SIDEBAR_COLLAPSED_KEY, ref(false));
const compact = computed(() => sidebarCollapsed.value === true);
const router = useRouter();

/** 当前选中的历史条目：侧栏里要一眼看出「现在看的是哪一段对话」 */
const activeHistId = ref('');
const clearActive = (): void => { activeHistId.value = ''; };
const pickerOpen = ref(false);
const notice = ref('');
const spaces = computed(() => workspaceSpaces.items);
/** 当前空间与归档口径同源（activeSpace）：历史写进哪个空间，侧栏就显示哪个空间的。
 *  以前按后端绑定路径匹配，绑定与本地列表不一致时（未绑定回落默认、或换了目录）
 *  记录明明存着、侧栏却显示「还没有对话记录」——用户看着就是「没保存」。 */
const activeId = computed(() => activeSpace.value?.id ?? '');
const activePath = computed(() => chatOptions.workspace || activeSpace.value?.path || '');
const history = computed(() => (activeId.value
  ? historyStore.items.filter((item) => item.spaceId === activeId.value).sort((a, b) => b.at - a.at)
  : []));

async function onPick(id: string): Promise<void> {
  if (id === activeId.value) return;
  notice.value = '';
  const result = await activateSpace(id);
  if (!result.ok) {
    notice.value = result.message ?? '切换失败';
    return;
  }
  await refreshWorkspace();
}

async function onForget(id: string): Promise<void> {
  await forgetSpace(id);
  removeHistoryOfSpace(id);
  await refreshWorkspace();
}

/** 断开空间时连带清掉它的历史，避免下次同名目录接回来看到旧记录 */
function removeHistoryOfSpace(id: string): void {
  for (const entry of historyStore.items.filter((item) => item.spaceId === id)) removeHistory(entry.id);
}

async function onPickerClose(): Promise<void> {
  pickerOpen.value = false;
  await refreshWorkspace();
  // 选择器内部已完成绑定：把选中的目录记成空间，并设为当前
  if (chatOptions.workspace) rememberSpace(chatOptions.workspace);
}

function onOpen(entry: HistoryEntry): void {
  activeHistId.value = entry.id;
  const here = typeof location !== 'undefined' ? location.hash.replace(/^#/, '').split('?')[0] : '';
  // 旧记录里的 agentId 可能带查询串（?prompt= / ?doc=）：只取路径，槽位才与当前页一致
  const target = (entry.agentId || '').split('?')[0] ?? '';
  const away = Boolean(target) && target !== here;
  if (away) router.push(target);
  window.setTimeout(() => requestOpenHistory(entry), away ? 320 : 0);
}

function onRemove(id: string): void {
  if (activeHistId.value === id) activeHistId.value = '';
  removeHistory(id);
}

/** 会话历史条目前置该条对话由哪个 agent 完成的图标：教学 book / 办公 clipboard / 竞赛 trophy / 助学 zap */
function agentIcon(agentId: string): IconName {
  const head = agentId.replace(/^[#/]+/, '').split(/[/?]/)[0];
  if (head === 'teaching') return 'book';
  if (head === 'office') return 'clipboard';
  if (head === 'competition') return 'trophy';
  if (head === 'study') return 'zap';
  return 'history';
}

onMounted(() => {
  void refreshWorkspace().then(syncSpacesFromBinding);
  window.addEventListener(NEW_CHAT_EVENT, clearActive);
});
onBeforeUnmount(() => { window.removeEventListener(NEW_CHAT_EVENT, clearActive); });
defineExpose({ reload: syncSpacesFromBinding });
</script>

<style scoped>
.wsc { display: grid; gap: 4px; padding: 2px var(--space-2) 0; min-width: 0; max-width: 100%; }
.wsc__head { display: flex; align-items: center; justify-content: space-between; padding: 0 var(--space-1); }
.wsc__title { font-size: 11px; color: var(--color-text-tertiary); letter-spacing: .04em; }
.wsc__add {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border: 0; border-radius: var(--radius-full);
  background: transparent; color: var(--color-text-tertiary); font-size: 11px; cursor: pointer;
}
.wsc__add:hover { background: var(--color-surface-hover); color: var(--color-primary); }

/* 列表项在 grid 里默认 min-width:auto，长标题会把整栏撑宽并被裁断：清掉默认 list padding 并给 min-width:0 */
.wsc__spaces { display: grid; gap: 2px; margin: 2px 0 0; padding: 0; list-style: none; }
.wsc__spaces > li { min-width: 0; }
.wsc__row { display: flex; align-items: center; gap: 2px; border-radius: var(--radius-sm); }
.wsc__row:hover { background: var(--color-surface-hover); }
.wsc__row.is-active { background: var(--color-primary-soft); }
.wsc__open {
  flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 6px; padding: 5px var(--space-1);
  border: 0; background: transparent; color: var(--color-text-secondary); font-size: 12px; cursor: pointer; text-align: left;
}
.wsc__row.is-active .wsc__open { color: var(--color-primary); font-weight: var(--font-weight-medium); }
.wsc__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wsc__badge { flex: none; font-size: 10px; color: var(--color-primary); opacity: .8; }
.wsc__del {
  flex: none; width: 22px; height: 22px; display: grid; place-items: center; margin-right: 2px;
  border: 0; border-radius: var(--radius-xs); background: transparent; color: var(--color-text-tertiary);
  cursor: pointer; opacity: 0; transition: opacity 120ms ease;
}
.wsc__row:hover .wsc__del { opacity: 1; }
.wsc__del:hover { background: var(--color-surface-hover); color: var(--color-danger); }

/* 会话多了整体限高可滚动：侧栏不再被几十条历史撑到无限长 */
.wsc__history { display: grid; gap: 1px; margin: 1px 0 4px 8px; padding: 0 0 2px 8px; border-left: 1px solid var(--color-border); max-height: 264px; overflow-y: auto; list-style: none; }
.wsc__history > li { min-width: 0; }
.wsc__histrow { display: flex; align-items: center; gap: 2px; border-radius: var(--radius-xs); border-left: 2px solid transparent; }
.wsc__histrow:hover { background: var(--color-surface-hover); }
.wsc__hist {
  flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 6px; padding: 4px 6px; border: 0;
  border-radius: var(--radius-xs); background: transparent; color: var(--color-text-secondary);
  font-size: 11px; cursor: pointer; text-align: left;
}
.wsc__hist:hover { color: var(--color-text-primary); }
/* 选中的历史条目：主色底 + 左侧色条 + 加粗，和普通条目拉开差距 */
.wsc__histrow.is-active { background: var(--color-primary-soft); border-left-color: var(--color-primary); }
.wsc__histrow.is-active .wsc__hist { color: var(--color-primary); font-weight: var(--font-weight-medium); }
.wsc__histrow.is-active .wsc__agenticon { opacity: 1; }
/* 删除按钮常显（半透明），hover 才完全亮起：删除会话是常用操作，不能藏到 hover 才被发现 */
.wsc__histdel {
  flex: none; width: 20px; height: 20px; display: grid; place-items: center; margin-right: 2px;
  border: 0; border-radius: var(--radius-xs); background: transparent; color: var(--color-text-tertiary);
  cursor: pointer; opacity: .55; transition: opacity 120ms ease;
}
.wsc__histrow:hover .wsc__histdel { opacity: 1; }
.wsc__histdel:hover { background: var(--color-surface-hover); color: var(--color-danger); }
.wsc__histxt { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wsc__agenticon { flex: none; color: var(--color-primary); opacity: .9; }
.wsc__time { flex: none; color: var(--color-text-tertiary); font-size: 10px; }
.wsc__nohist { padding: 3px 6px; font-size: 11px; color: var(--color-text-tertiary); }

.wsc__empty, .wsc__err { margin: 0; padding: 2px var(--space-1); font-size: 11px; color: var(--color-text-tertiary); line-height: 1.6; }
.wsc__err { color: var(--color-danger); }
.wsc--compact { padding: 0; }
.wsc__icon {
  display: grid; place-items: center; width: 100%; height: 32px; border: 0; border-radius: var(--radius-sm);
  background: transparent; color: var(--color-text-tertiary); cursor: pointer;
}
.wsc__icon:hover { background: var(--color-surface-hover); color: var(--color-primary); }
</style>