<!-- 三个新建入口：新建文档 / 新建多维表格 / 上传文件。上传只收文本类，就地读成文本再入库 -->
<template>
  <div class="cards">
    <button type="button" class="card" :disabled="busy" @click="createDoc">
      <span class="card__icon card__icon--doc"><AppIcon name="doc" :size="18" /></span>
      <span class="card__body">
        <strong>新建文档</strong>
        <small>Markdown 正文，写教案、通知、总结</small>
      </span>
    </button>
    <button type="button" class="card" :disabled="busy" @click="createSheet">
      <span class="card__icon card__icon--sheet"><AppIcon name="sheet" :size="18" /></span>
      <span class="card__body">
        <strong>新建多维表格</strong>
        <small>CSV 表格，成绩、名单、报名表</small>
      </span>
    </button>
    <button type="button" class="card" :disabled="busy" @click="pick">
      <span class="card__icon card__icon--up"><AppIcon name="upload" :size="18" /></span>
      <span class="card__body">
        <strong>上传文件</strong>
        <small>从这台电脑选 md / txt / csv / html</small>
      </span>
    </button>
    <input ref="picker" class="cards__input" type="file" accept=".md,.markdown,.txt,.csv,.tsv,.json,.html,.htm" @change="onPick" />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AppIcon } from '@superedu/ui';

const props = defineProps<{ busy: boolean }>();
const emit = defineEmits<{
  'create-doc': [name: string];
  'create-sheet': [name: string];
  upload: [file: File];
}>();

const picker = ref<HTMLInputElement | null>(null);

function stamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
}

const createDoc = () => emit('create-doc', '未命名文档-' + stamp() + '.md');
const createSheet = () => emit('create-sheet', '未命名表格-' + stamp() + '.csv');

function pick(): void {
  if (props.busy) return;
  picker.value?.click();
}

function onPick(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) emit('upload', file);
}
</script>

<style scoped>
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--space-2); }
.card { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-3); text-align: left; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-md, var(--radius-sm)); cursor: pointer; }
.card:hover:not(:disabled) { border-color: var(--color-accent, #2f6fed); }
.card:disabled { opacity: 0.6; cursor: progress; }
.card__icon { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: var(--radius-sm); }
.card__icon--doc { color: #2f6fed; background: rgba(47, 111, 237, 0.12); }
.card__icon--sheet { color: #12864a; background: rgba(18, 134, 74, 0.12); }
.card__icon--up { color: #a3610a; background: rgba(163, 97, 10, 0.12); }
.card__body { display: grid; gap: 2px; min-width: 0; }
.card__body strong { font-size: var(--font-size-sm); }
.card__body small { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.cards__input { display: none; }
</style>