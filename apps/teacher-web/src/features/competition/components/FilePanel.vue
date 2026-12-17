<!-- 文件中心：官方规程/名单的在线预览与下载，保留 SHA-256 便于核对「拿的是不是同一份」 -->
<template>
  <AppCard title="文件中心">
    <p class="hint">文本类文件（md/txt/csv）可直接预览；pdf/office 文件走下载，浏览器不内联渲染，避免看起来像已核对。</p>
    <ul class="files">
      <li v-for="file in files" :key="file.name" class="files__item">
        <div class="files__body">
          <span class="files__name">{{ file.name }}</span>
          <span class="files__meta">{{ sizeLabel(file.size) }} · SHA-256 {{ file.sha256.slice(0, 12) }}…</span>
        </div>
        <a class="files__act" :href="url(file.name)" target="_blank" rel="noreferrer">预览/下载</a>
      </li>
    </ul>
    <p v-if="!files.length" class="hint">还没有官方文件：可在下方粘贴文本类原文保存，或由管理员把 pdf/office 原件放入工作区文件目录后刷新。</p>

    <details v-if="remote.length" class="remote">
      <summary>采集时发现的远程附件（{{ remote.length }}）</summary>
      <ul class="remote__list">
        <li v-for="item in remote" :key="item.url" class="remote__item">
          <span>{{ item.name }}</span>
          <span class="remote__meta">{{ item.status === 'downloaded' ? '已下载' : item.status === 'pending' ? '待人工处理' : '下载失败' }}{{ item.error ? ' · ' + item.error : '' }}</span>
        </li>
      </ul>
    </details>

    <details class="upload">
      <summary>保存一份官方文本文件</summary>
      <input v-model="name" class="upload__input" placeholder="文件名，例如 2026年赛项规程.md" />
      <textarea v-model="text" class="upload__text" rows="6" placeholder="粘贴官方文件正文"></textarea>
      <div class="upload__acts">
        <AppButton size="sm" :disabled="!name.trim() || !text.trim()" @click="save">保存文件</AppButton>
        <span class="hint">保存后可在文件中心预览与下载，SHA-256 用于核对版本。</span>
      </div>
    </details>
  </AppCard>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AppButton, AppCard } from '@superedu/ui';
import type { CompFile, CompRemoteFile } from '../../../app/api-client.ts';
import { compFileUrl } from '../../../app/api-client.ts';

defineProps<{ files: CompFile[]; remote: CompRemoteFile[] }>();
const emit = defineEmits<{ upload: [payload: { name: string; text: string }] }>();

const name = ref('');
const text = ref('');

function sizeLabel(size: number): string {
  if (size < 1024) return size + ' B';
  if (size < 1024 * 1024) return Math.round(size / 1024) + ' KB';
  return (size / 1024 / 1024).toFixed(1) + ' MB';
}

function url(fileName: string): string {
  return compFileUrl(fileName);
}

function save(): void {
  emit('upload', { name: name.value.trim(), text: text.value });
  name.value = '';
  text.value = '';
}
</script>

<style scoped>
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.files { display: grid; gap: var(--space-2); margin: var(--space-2) 0; padding: 0; list-style: none; }
.files__item { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.files__body { flex: 1; display: grid; gap: 2px; min-width: 0; }
.files__name { font-size: var(--font-size-sm); word-break: break-all; }
.files__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.files__act { font-size: var(--font-size-xs); color: var(--color-primary); }
.remote, .upload { margin-top: var(--space-2); font-size: var(--font-size-sm); }
.remote__list { display: grid; gap: 4px; margin: var(--space-2) 0 0; padding: 0; list-style: none; font-size: var(--font-size-xs); }
.remote__item { display: flex; justify-content: space-between; gap: var(--space-2); }
.remote__meta { color: var(--color-text-tertiary); }
.upload__input, .upload__text { width: 100%; margin: var(--space-2) 0; padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); }
.upload__text { font-family: var(--font-family-mono); font-size: var(--font-size-xs); }
.upload__acts { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
</style>
