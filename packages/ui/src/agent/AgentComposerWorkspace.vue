<!--
  工作空间入口：一个 chip + 弹层 + 目录选择器。
  单独成组件的原因：它自带「服务端判定 → 选目录 → 绑定」的完整流程，输入区只负责摆放位置。
-->
<template>
  <button type="button" class="chip chip--ws" :class="{ 'chip--accent': chatOptions.workspaceBound }" :title="title" @click="toggle">
    <span class="chip__dot" :class="writable ? 'chip__dot--ok' : 'chip__dot--ro'" />
    <AppIcon name="folder" :size="12" />
    <span class="chip__text">工作空间 · {{ label }}</span>
  </button>

  <div v-if="open" class="composer__pop composer__pop--ws">
    <p class="pop__row"><span class="pop__k">工作目录</span><span class="pop__v">{{ path || '读取中…' }}</span></p>
    <p class="pop__row"><span class="pop__k">产物目录</span><span class="pop__v">{{ path ? path + '\\artifacts' : '—' }}</span></p>
    <p class="pop__row"><span class="pop__k">来源</span><span class="pop__v">{{ chatOptions.workspaceBound ? '你自己选的目录' : '默认工作区（可换成任意本机目录）' }}</span></p>
    <p class="pop__row"><span class="pop__k">边界</span><span class="pop__v">读写都在工作区内，越界由沙箱拦截</span></p>
    <p v-if="chatOptions.workspaceNote" class="pop__row"><span class="pop__k">提示</span><span class="pop__v pop__v--warn">{{ chatOptions.workspaceNote }}</span></p>
    <div class="pop__acts">
      <button type="button" class="pop__copy" @click="pickerOpen = true">选择本机目录…</button>
      <button type="button" class="pop__copy" @click="copyPath">{{ copied ? '已复制路径' : '复制路径' }}</button>
    </div>
  </div>

  <WorkspacePicker
    :open="pickerOpen"
    :current="path"
    :show-reset="chatOptions.workspaceBound"
    @close="pickerOpen = false"
  />
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import AppIcon from '../primitives/AppIcon.vue';
import WorkspacePicker from './WorkspacePicker.vue';
import { baseName, chatOptions, refreshWorkspace } from './chat-options.ts';

const props = withDefaults(defineProps<{ workspace?: string; writable?: boolean }>(), {
  workspace: '',
  writable: true,
});

const open = ref(false);
const pickerOpen = ref(false);
const copied = ref(false);

onMounted(() => {
  if (!chatOptions.workspace && !chatOptions.workspaceLoading) void refreshWorkspace();
});

/** 服务端判定的目录优先；页面带来的 workspace 只作为首帧占位 */
const path = computed(() => chatOptions.workspace || props.workspace);
const label = computed(() => (path.value ? baseName(path.value) : '读取中'));
const title = computed(() => {
  const base = path.value || '工作空间（读取中）';
  return chatOptions.workspaceBound ? base + '\n点击换成本机任意目录' : base + '\n默认工作区，点击可选本机目录';
});

function toggle(): void {
  open.value = !open.value;
  if (!open.value) copied.value = false;
}

async function copyPath(): Promise<void> {
  if (!path.value) return;
  try {
    await navigator.clipboard.writeText(path.value);
    copied.value = true;
    window.setTimeout(() => { copied.value = false; }, 1600);
  } catch {
    copied.value = false;
  }
}
</script>

<style scoped>
.chip {
  display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 9px; flex: none;
  border-radius: var(--radius-full); border: 1px solid var(--color-border);
  background: transparent; color: var(--color-text-tertiary);
  font-size: var(--font-size-xs); cursor: pointer; max-width: 200px;
}
.chip:hover { color: var(--color-text-secondary); border-color: var(--color-border-strong); }
.chip--accent { color: var(--color-accent); border-color: var(--color-accent); }
.chip__text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chip__dot { width: 5px; height: 5px; border-radius: 50%; background: var(--color-success); }
.chip__dot--ro { background: var(--color-warning); }

.composer__pop {
  position: absolute; left: 10px; bottom: calc(100% - 4px); z-index: 5;
  min-width: 320px; max-width: 440px; padding: 10px 12px;
  border: 1px solid var(--color-border-strong); border-radius: var(--radius-md);
  background: var(--color-bg-elevated); box-shadow: var(--shadow-pop);
}
.pop__row { display: flex; gap: 10px; margin: 0 0 6px; font-size: var(--font-size-xs); }
.pop__k { flex: none; width: 56px; color: var(--color-text-tertiary); }
.pop__v { color: var(--color-text-secondary); word-break: break-all; }
.pop__v--warn { color: var(--color-warning); }
.pop__acts { display: flex; gap: 6px; margin-top: 6px; flex-wrap: wrap; }
.pop__copy {
  padding: 3px 9px; border: 1px solid var(--color-border); border-radius: var(--radius-full);
  background: transparent; color: var(--color-text-secondary); font-size: var(--font-size-xs); cursor: pointer;
}
.pop__copy:hover { border-color: var(--color-accent); color: var(--color-accent); }
</style>