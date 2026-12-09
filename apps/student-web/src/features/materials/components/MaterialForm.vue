<template>
  <div class="form">
    <label class="field">
      <span class="field__label">资料标题</span>
      <input v-model="title" class="field__input" placeholder="例如：第 3 章 函数与模块 复习要点" />
    </label>
    <label class="field">
      <span class="field__label">粘贴内容（支持 Markdown）</span>
      <textarea v-model="text" class="field__area" rows="7" placeholder="把讲义、笔记或课件文字粘贴到这里…" />
    </label>
    <div class="field">
      <span class="field__label">或选择本地文本文件（.txt / .md / .csv）</span>
      <input type="file" accept=".txt,.md,.csv,text/plain,text/markdown" class="field__file" @change="onFile" />
    </div>
    <div class="acts">
      <AppButton size="sm" :disabled="!canSubmit" @click="submit">{{ busy ? '解析中…' : '上传并解析' }}</AppButton>
      <span class="acts__tip">会上传到「我的学习资料」并立即可被检索，其他同学看不到</span>
    </div>
    <p v-if="message" class="msg">{{ message }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { AppButton } from '@superedu/ui';

withDefaults(defineProps<{ busy?: boolean; message?: string }>(), { busy: false, message: '' });
const emit = defineEmits<{ submit: [{ title: string; text: string; mime: string }] }>();

const title = ref('');
const text = ref('');
const mime = ref('text/markdown');

const canSubmit = computed(() => title.value.trim().length > 0 && text.value.trim().length > 20);

function submit(): void {
  if (!canSubmit.value) return;
  emit('submit', { title: title.value.trim(), text: text.value, mime: mime.value });
}

function onFile(event: Event): void {
  const picked = (event.target as HTMLInputElement).files?.[0];
  if (!picked) return;
  const reader = new FileReader();
  reader.onload = () => {
    text.value = String(reader.result ?? '');
    if (!title.value.trim()) title.value = picked.name.replace(/\.(txt|md|csv)$/i, '');
    mime.value = picked.name.toLowerCase().endsWith('.csv') ? 'text/csv' : 'text/markdown';
  };
  reader.readAsText(picked);
}
</script>

<style scoped>
.form { display: grid; gap: var(--space-3); }
.field { display: grid; gap: var(--space-2); }
.field__label { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.field__input, .field__area { width: 100%; padding: var(--space-2) var(--space-3); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); font: inherit; }
.field__area { resize: vertical; line-height: var(--line-height-base); }
.field__input:focus, .field__area:focus { outline: none; border-color: var(--color-primary); box-shadow: var(--shadow-focus); }
.acts { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
.acts__tip { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.msg { font-size: var(--font-size-sm); color: var(--color-primary); }
</style>
