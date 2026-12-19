<!--
  编辑器空态：先说清「这里能改真文件」，再给两条上手路径——
  挑一份最近文件，或把 CSV 粘进来存成新表（办公最常从一张表开始）。
-->
<template>
  <div class="ee">
    <p class="ee__title">这里改的是工作区里的真文件</p>
    <p class="ee__hint">
      表格按单元格改、Word 按标题段落改、文本与网页默认给的是预览视图；点保存写回原文件，Agent 下一次读到的就是新内容。
    </p>

    <ul class="ee__recent">
      <li v-for="doc in docs.slice(0, 6)" :key="doc.name">
        <button type="button" class="ee__row" @click="emit('open', doc.name)">
          <span class="ee__tag">{{ extOf(doc.ext) }}</span>
          <span class="ee__name" :title="doc.name">{{ doc.name }}</span>
          <span class="ee__meta">{{ sizeOf(doc.size) }}</span>
        </button>
      </li>
    </ul>
    <p v-if="!docs.length" class="ee__none">工作区里还没有可编辑文件：可以让 Agent 先产出，或直接在下面粘一张表。</p>

    <details class="ee__paste">
      <summary>粘贴 CSV 存成新表</summary>
      <input v-model="name" class="ee__input" placeholder="文件名，例如 报名汇总.csv" />
      <textarea v-model="text" class="ee__area" rows="4" spellcheck="false" placeholder="姓名,班级,总分&#10;张三,计应2301,88" />
      <div class="ee__acts">
        <button type="button" class="ee__btn" :disabled="!name.trim() || !text.trim() || busy" @click="submit">
          {{ busy ? '保存中…' : '保存并打开' }}
        </button>
        <span v-if="message" class="ee__msg">{{ message }}</span>
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import type { DocMeta } from '../../../../app/api-client.ts';

defineProps<{ docs: DocMeta[]; busy: boolean }>();
const emit = defineEmits<{ open: [name: string]; upload: [payload: { name: string; text: string }] }>();

const name = ref('');
const text = ref('');
const message = ref('');

function extOf(ext: string): string {
  return (ext || 'file').replace('.', '').toUpperCase();
}

function sizeOf(size: number): string {
  if (size < 1024) return size + ' B';
  if (size < 1024 * 1024) return Math.round(size / 1024) + ' KB';
  return (size / 1024 / 1024).toFixed(1) + ' MB';
}

function submit(): void {
  const fileName = name.value.trim();
  if (!fileName) return;
  emit('upload', { name: fileName, text: text.value });
  message.value = '已提交：' + fileName;
  text.value = '';
}
</script>

<style scoped>
.ee { padding: var(--space-5) var(--space-4) var(--space-8); overflow-y: auto; }
.ee__title { margin: 0 0 6px; font-size: var(--font-size-sm); color: var(--color-text-primary); }
.ee__hint { margin: 0 0 var(--space-4); font-size: 11px; line-height: 1.75; color: var(--color-text-tertiary); }

.ee__recent { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--color-border); }
.ee__recent li { border-bottom: 1px solid var(--color-border); }
.ee__row {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 2px;
  border: none; background: transparent; text-align: left; cursor: pointer;
}
.ee__row:hover .ee__name { color: var(--color-text-primary); }
.ee__tag {
  flex: none; min-width: 38px; padding: 1px 5px; text-align: center; border-radius: var(--radius-xs);
  border: 1px solid var(--color-border); font-family: var(--font-family-mono); font-size: 10px; color: var(--color-text-tertiary);
}
.ee__name { font-size: var(--font-size-xs); color: var(--color-text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ee__meta { margin-left: auto; flex: none; font-family: var(--font-family-mono); font-size: 10px; color: var(--color-text-tertiary); }
.ee__none { margin: var(--space-3) 0; font-size: 11px; color: var(--color-text-tertiary); }

.ee__paste { margin-top: var(--space-4); border-top: 1px solid var(--color-border); padding-top: var(--space-3); }
.ee__paste summary { font-size: 11px; color: var(--color-text-secondary); cursor: pointer; }
.ee__input, .ee__area {
  width: 100%; margin-top: 6px; padding: 6px 8px; border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-bg); color: var(--color-text-primary); font-size: var(--font-size-xs);
}
.ee__area { font-family: var(--font-family-mono); resize: vertical; }
.ee__acts { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
.ee__btn {
  height: 24px; padding: 0 10px; border-radius: var(--radius-sm); border: 1px solid var(--color-primary);
  background: var(--color-primary); color: var(--color-on-primary); font-size: 11px; cursor: pointer;
}
.ee__btn:disabled { background: transparent; border-color: var(--color-border); color: var(--color-text-tertiary); cursor: default; }
.ee__msg { font-size: 10px; color: var(--color-text-tertiary); }
</style>