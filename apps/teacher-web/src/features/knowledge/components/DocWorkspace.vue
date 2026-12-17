<!-- 库内文档：粘贴即入库（切块后进检索），删除只影响本库 -->
<template>
  <AppCard :title="activeBase ? activeBase.name : '库内文档'">
    <p class="hint">
      {{ activeBase ? (activeBase.visibility === 'public' ? '当前公开：学生端检索可见' : '当前未公开：仅你自己可见') : '先在左侧选择或新建知识库' }}
    </p>

    <ul class="docs">
      <li v-for="doc in docs" :key="doc.id" class="doc">
        <button class="doc__main" type="button" @click="emit('preview', doc)">
          <span class="doc__title">{{ doc.title }}</span>
          <span class="doc__meta">{{ doc.size }} 字 · {{ doc.mime }}</span>
        </button>
        <AppButton size="sm" variant="ghost" :disabled="busy" @click="emit('remove', doc)">删除</AppButton>
      </li>
    </ul>
    <p v-if="activeBase && !docs.length" class="hint">这个库里还没有文档。</p>

    <pre v-if="preview" class="preview">{{ preview.preview }}…</pre>

    <details class="add">
      <summary>上传文档（粘贴 Markdown / 纯文本）</summary>
      <input v-model="title" class="field" placeholder="文档标题，例如 第 3 章 函数与模块 讲义" />
      <textarea v-model="text" class="field field--area" rows="8" placeholder="粘贴正文。入库后会按标题切块并进入检索索引。"></textarea>
      <div class="acts">
        <AppButton size="sm" :disabled="busy || !activeBase || title.trim().length < 2 || text.trim().length < 20" @click="upload">上传</AppButton>
        <span class="hint">正文少于 20 字不入库，避免产生无检索价值的碎片。</span>
      </div>
    </details>
  </AppCard>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AppButton, AppCard } from '@superedu/ui';
import type { KbDocSummary, KbBase } from '@superedu/sdk';

defineProps<{ activeBase: KbBase | null; docs: KbDocSummary[]; preview: KbDocSummary | null; busy: boolean }>();
const emit = defineEmits<{
  preview: [doc: KbDocSummary];
  remove: [doc: KbDocSummary];
  upload: [input: { title: string; text: string }];
}>();

const title = ref('');
const text = ref('');

function upload(): void {
  emit('upload', { title: title.value.trim(), text: text.value });
  title.value = '';
  text.value = '';
}
</script>

<style scoped>
.docs { display: grid; gap: var(--space-2); margin: 0 0 var(--space-2); padding: 0; list-style: none; }
.doc { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.doc__main { flex: 1; display: grid; gap: 2px; text-align: left; background: none; border: 0; cursor: pointer; color: inherit; }
.doc__title { font-size: var(--font-size-sm); }
.doc__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.preview { max-height: 180px; overflow: auto; padding: var(--space-2); font-size: var(--font-size-xs);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface-sunken, var(--color-surface)); }
.add { font-size: var(--font-size-sm); }
.field { width: 100%; margin-bottom: var(--space-2); padding: var(--space-2); font-size: var(--font-size-sm);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); }
.field--area { font-family: var(--font-family-mono); resize: vertical; }
.acts { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
