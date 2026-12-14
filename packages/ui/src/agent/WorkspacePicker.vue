<!--
  工作空间选择器：列真实磁盘目录（盘符 → 逐层进入），选定后由服务端校验并写成该用户的工作区。
  不做「手填路径」的旁路：能选到、能用，才算真的连上了本机目录。
-->
<template>
  <div v-if="open" class="ws" @click.self="emit('close')">
    <div class="ws__panel" role="dialog" aria-label="选择工作空间">
      <header class="ws__head">
        <div>
          <h3 class="ws__title">选择工作空间</h3>
          <p class="ws__hint">Agent 的读写都限制在这个目录内；选好后所有 Agent 都用它。</p>
        </div>
        <button type="button" class="ws__close" title="关闭" @click="emit('close')">
          <AppIcon name="close" :size="14" />
        </button>
      </header>

      <div class="ws__bar">
        <div class="ws__roots">
          <button
            v-for="root in listing?.roots ?? []"
            :key="root.path"
            type="button"
            class="ws__root"
            :class="{ 'is-on': root.path === listing?.path }"
            @click="go(root.path)"
          >{{ root.name }}</button>
        </div>
        <button type="button" class="ws__up" :disabled="!listing?.parent" @click="go(listing?.parent ?? '')">上一级</button>
      </div>

      <nav class="ws__crumbs">
        <button
          v-for="(crumb, i) in crumbs"
          :key="crumb.path"
          type="button"
          class="ws__crumb"
          @click="go(crumb.path)"
        >{{ crumb.label }}<span v-if="i < crumbs.length - 1" class="ws__sep">›</span></button>
      </nav>

      <div class="ws__list">
        <p v-if="loading" class="ws__state">正在读取目录…</p>
        <p v-else-if="listing?.error" class="ws__state ws__state--bad">{{ listing.error }}</p>
        <p v-else-if="!listing?.dirs?.length" class="ws__state">这一层没有子目录，可以直接选它。</p>
        <button
          v-for="dir in listing?.dirs ?? []"
          :key="dir.path"
          type="button"
          class="ws__dir"
          @click="go(dir.path)"
        >
          <AppIcon name="folder" :size="14" />
          <span class="ws__dir-name">{{ dir.name }}</span>
        </button>
      </div>

      <footer class="ws__foot">
        <div class="ws__current">
          <span class="ws__k">当前目录</span>
          <span class="ws__v" :title="listing?.path">{{ listing?.path || '读取中…' }}</span>
        </div>
        <div class="ws__acts">
          <button v-if="showReset" type="button" class="ws__ghost" :disabled="busy" @click="reset">用默认工作区</button>
          <button type="button" class="ws__primary" :disabled="busy || !listing?.path" @click="useThis">用这个目录</button>
        </div>
      </footer>
      <p v-if="message" class="ws__msg" :class="{ 'ws__msg--bad': failed }">{{ message }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppIcon from '../primitives/AppIcon.vue';
import { browseWorkspace, type WorkspaceListing } from '@superedu/sdk';
import { chooseWorkspace, resetWorkspace } from './chat-options.ts';

const props = defineProps<{ open: boolean; current?: string; showReset?: boolean }>();
const emit = defineEmits<{ close: [] }>();

const listing = ref<WorkspaceListing | null>(null);
const loading = ref(false);
const busy = ref(false);
const message = ref('');
const failed = ref(false);

/** 路径面包屑：逐段可点，长路径不必一层层往上点 */
const crumbs = computed<Array<{ label: string; path: string }>>(() => {
  const path = listing.value?.path ?? '';
  if (!path) return [];
  const parts = path.split(/[\\/]+/).filter(Boolean);
  const out: Array<{ label: string; path: string }> = [];
  let acc = path.startsWith('/') ? '' : '';
  if (/^[a-zA-Z]:$/.test(parts[0] ?? '')) {
    acc = parts[0] + '\\';
    out.push({ label: parts[0] + '\\', path: acc });
    for (const part of parts.slice(1)) {
      acc = acc.endsWith('\\') ? acc + part : acc + '\\' + part;
      out.push({ label: part, path: acc });
    }
    return out;
  }
  out.push({ label: '/', path: '/' });
  for (const part of parts) {
    acc = acc + '/' + part;
    out.push({ label: part, path: acc });
  }
  return out;
});

async function go(path: string): Promise<void> {
  if (!path) return;
  loading.value = true;
  message.value = '';
  try {
    listing.value = await browseWorkspace(path);
  } catch (err) {
    failed.value = true;
    message.value = '读取失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    loading.value = false;
  }
}

async function useThis(): Promise<void> {
  const path = listing.value?.path;
  if (!path) return;
  busy.value = true;
  message.value = '';
  failed.value = false;
  try {
    // 绑定由服务端裁决：成功即关闭；被拒就把原话留在这里，不让用户以为「点了没反应」
    const result = await chooseWorkspace(path);
    if (result.ok) {
      emit('close');
      return;
    }
    failed.value = true;
    message.value = result.message ?? '服务端拒绝了这次绑定';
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

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    failed.value = false;
    message.value = '';
    void go(props.current || '');
  },
  { immediate: true },
);
</script>

<style scoped>
.ws {
  position: fixed; inset: 0; z-index: var(--z-modal);
  display: grid; place-items: center;
  background: var(--color-mask);
}
.ws__panel {
  width: min(680px, calc(100vw - 32px)); max-height: min(78vh, 720px);
  display: grid; grid-template-rows: auto auto auto minmax(0, 1fr) auto auto;
  background: var(--color-bg-elevated); border: 1px solid var(--color-border);
  border-radius: var(--radius-lg); box-shadow: var(--shadow-pop); overflow: hidden;
}
.ws__head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-4); padding: var(--space-5) var(--space-5) var(--space-3); }
.ws__title { margin: 0; font-size: var(--font-size-lg); color: var(--color-text-primary); }
.ws__hint { margin: 4px 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.ws__close { border: none; background: none; color: var(--color-text-tertiary); cursor: pointer; padding: 4px; border-radius: var(--radius-sm); }
.ws__close:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.ws__bar { display: flex; align-items: center; gap: var(--space-2); padding: 0 var(--space-5) var(--space-2); }
.ws__roots { display: flex; gap: 6px; flex-wrap: wrap; }
.ws__root, .ws__up {
  height: 26px; padding: 0 10px; font-size: var(--font-size-xs); cursor: pointer;
  color: var(--color-text-secondary); background: var(--color-surface);
  border: 1px solid var(--color-border); border-radius: var(--radius-full);
}
.ws__root.is-on { color: var(--color-on-primary); background: var(--color-primary); border-color: var(--color-primary); }
.ws__up { margin-left: auto; }
.ws__up:disabled { opacity: 0.45; cursor: not-allowed; }
.ws__crumbs { display: flex; flex-wrap: wrap; gap: 2px; padding: 0 var(--space-5) var(--space-2); }
.ws__crumb { border: none; background: none; padding: 2px 4px; font-size: var(--font-size-xs); color: var(--color-text-secondary); cursor: pointer; border-radius: var(--radius-xs); }
.ws__crumb:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.ws__sep { margin-left: 4px; color: var(--color-text-tertiary); }
.ws__list { overflow: auto; padding: 0 var(--space-5) var(--space-3); display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 4px; align-content: start; }
.ws__dir {
  display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 10px;
  text-align: left; cursor: pointer; font-size: var(--font-size-sm);
  color: var(--color-text-primary); background: var(--color-surface);
  border: 1px solid transparent; border-radius: var(--radius-sm);
}
.ws__dir:hover { background: var(--color-surface-hover); border-color: var(--color-border); }
.ws__dir-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ws__state { grid-column: 1 / -1; margin: 8px 0; font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.ws__state--bad { color: var(--color-danger); }
.ws__foot { display: flex; align-items: center; justify-content: space-between; gap: var(--space-4); padding: var(--space-3) var(--space-5); border-top: 1px solid var(--color-border); background: var(--color-bg); }
.ws__current { display: grid; gap: 2px; min-width: 0; }
.ws__k { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.ws__v { font-size: var(--font-size-sm); color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ws__acts { display: flex; gap: var(--space-2); flex: none; }
.ws__ghost, .ws__primary { height: 32px; padding: 0 14px; font-size: var(--font-size-sm); border-radius: var(--radius-md); cursor: pointer; }
.ws__ghost { background: var(--color-surface); color: var(--color-text-secondary); border: 1px solid var(--color-border); }
.ws__primary { background: var(--color-primary); color: var(--color-on-primary); border: 1px solid var(--color-primary); }
.ws__primary:disabled, .ws__ghost:disabled { opacity: 0.5; cursor: not-allowed; }
.ws__msg { margin: 0; padding: 0 var(--space-5) var(--space-3); font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.ws__msg--bad { color: var(--color-danger); }
</style>