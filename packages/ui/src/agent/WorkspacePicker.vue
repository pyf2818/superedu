<!-- 工作空间选择器：直接打开本机文件夹选择框，选完即用，不再逐层读目录 -->
<template>
  <Teleport to="body">
    <div v-if="open" class="ws" @click.self="emit('close')">
      <div class="ws__panel" role="dialog" aria-label="选择工作空间">
        <header class="ws__head">
          <h3 class="ws__title">选择工作空间</h3>
          <button type="button" class="ws__close" title="关闭" @click="emit('close')"><AppIcon name="close" :size="14" /></button>
        </header>

        <p class="ws__hint">直接选这台电脑上的文件夹，Agent 的读写都在里面进行。</p>

        <input ref="dirInput" class="ws__file" type="file" webkitdirectory directory multiple @change="onPick" />
        <button type="button" class="ws__pick" :disabled="busy" @click="pick">
          <AppIcon name="folder" :size="15" />{{ path ? '重新选择文件夹…' : '选择文件夹…' }}
        </button>

        <div v-if="path" class="ws__cur">
          <span class="ws__k">已选目录</span>
          <span class="ws__v" :title="path">{{ path }}</span>
        </div>

        <input v-model="path" class="ws__manual" type="text" placeholder="或直接粘贴 / 输入文件夹绝对路径" />
        <p v-if="message" class="ws__msg">{{ message }}</p>

        <footer class="ws__acts">
          <button v-if="showReset" type="button" class="ws__ghost" :disabled="busy" @click="reset">用默认工作区</button>
          <button type="button" class="ws__primary" :disabled="busy || !path" @click="useThis">用这个目录</button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import AppIcon from '../primitives/AppIcon.vue';
import { chooseWorkspace, resetWorkspace } from './chat-options.ts';

const props = defineProps<{ open: boolean; current?: string; showReset?: boolean }>();
const emit = defineEmits<{ close: [] }>();

const dirInput = ref<HTMLInputElement | null>(null);
const path = ref('');
const busy = ref(false);
const message = ref('');

watch(() => props.open, (open) => {
  if (!open) return;
  path.value = props.current || '';
  message.value = '';
  // 打开即弹系统文件夹选择框
  setTimeout(() => dirInput.value?.click(), 60);
}, { immediate: true });

function pick(): void {
  message.value = '';
  dirInput.value?.click();
}

function onPick(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] as (File & { path?: string }) | undefined;
  input.value = '';
  if (!file) return;
  const rel = (file.webkitRelativePath || '').split('/').filter(Boolean).slice(0, -1);
  let dir = file.path || '';
  if (dir) {
    // Electron 会给出文件绝对路径：按相对路径的层数把文件名逐级去掉，得到所选文件夹的绝对路径
    for (let i = 0; i < Math.max(rel.length, 1); i += 1) dir = dir.replace(/[\\/][^\\/]+$/, '');
  }
  if (!dir) {
    // 普通浏览器拿不到绝对路径：退回用所选文件夹名提示，用户可手动补全
    message.value = '当前环境拿不到文件夹绝对路径，请把路径粘贴到下方再确认';
    path.value = rel[rel.length - 1] || '';
    return;
  }
  path.value = dir;
}

async function useThis(): Promise<void> {
  if (!path.value) return;
  busy.value = true;
  message.value = '';
  try {
    const res = await chooseWorkspace(path.value.trim());
    if (res.ok) { emit('close'); return; }
    message.value = res.message ?? '绑定失败';
  } finally {
    busy.value = false;
  }
}

async function reset(): Promise<void> {
  busy.value = true;
  try {
    await resetWorkspace();
    emit('close');
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.ws { position: fixed; inset: 0; z-index: var(--z-modal); display: grid; place-items: center; background: var(--color-mask); }
.ws__panel {
  width: min(520px, calc(100vw - 32px)); display: grid; gap: 12px; padding: 20px 22px;
  background: var(--color-bg-elevated); border: 1px solid var(--color-border);
  border-radius: var(--radius-lg); box-shadow: var(--shadow-pop); box-sizing: border-box;
}
.ws__head { display: flex; align-items: center; justify-content: space-between; }
.ws__title { margin: 0; font-size: var(--font-size-lg); color: var(--color-text-primary); }
.ws__close { border: none; background: none; color: var(--color-text-tertiary); cursor: pointer; padding: 4px; border-radius: var(--radius-sm); }
.ws__close:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.ws__hint { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.ws__file { display: none; }
.ws__pick {
  display: flex; align-items: center; justify-content: center; gap: 8px; height: 44px;
  font-size: var(--font-size-sm); color: var(--color-text-primary); cursor: pointer;
  background: var(--color-surface); border: 1px dashed var(--color-border-strong); border-radius: var(--radius-md);
}
.ws__pick:hover { border-color: var(--color-primary); color: var(--color-primary); }
.ws__cur { display: grid; gap: 2px; min-width: 0; }
.ws__k { font-size: 11px; color: var(--color-text-tertiary); }
.ws__v { font-size: var(--font-size-sm); color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ws__manual { height: 36px; padding: 0 12px; font-size: var(--font-size-sm); color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-sm); outline: none; box-sizing: border-box; }
.ws__manual:focus { border-color: var(--color-primary); }
.ws__msg { margin: 0; font-size: var(--font-size-xs); color: var(--color-danger); }
.ws__acts { display: flex; justify-content: flex-end; gap: 8px; }
.ws__ghost, .ws__primary { height: 34px; padding: 0 14px; font-size: var(--font-size-sm); border-radius: var(--radius-md); cursor: pointer; }
.ws__ghost { background: var(--color-surface); color: var(--color-text-secondary); border: 1px solid var(--color-border); }
.ws__primary { background: var(--color-primary); color: var(--color-on-primary); border: 1px solid var(--color-primary); }
.ws__ghost:disabled, .ws__primary:disabled { opacity: .5; cursor: not-allowed; }
</style>