<!-- 表格产物预览：直接读产物文件解析成表格，避免「只给下载链接、内容不可见」 -->
<template>
  <div class="sp">
    <div class="sp__head">
      <span class="sp__name">{{ artifact.fileName }}</span>
      <a class="sp__link" :href="url" target="_blank" rel="noreferrer">原文件</a>
    </div>
    <p v-if="error" class="sp__error">{{ error }}</p>
    <AppDataTable v-else :columns="table.header" :rows="table.rows" empty="正在读取…" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { AppDataTable } from '@superedu/ui';
import type { ArtifactRef } from '@superedu/sdk';
import { artifactUrl } from '../../../app/api-client.ts';

const props = defineProps<{ artifact: ArtifactRef }>();
const table = ref<{ header: string[]; rows: string[][] }>({ header: [], rows: [] });
const error = ref('');
const url = computed(() => artifactUrl(props.artifact.fileName ?? ''));

/** 与服务端同一套朴素解析：支持逗号/制表符，去引号；预览只看前 100 行 */
function parse(text: string): { header: string[]; rows: string[][] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const first = lines[0] ?? '';
  const delimiter = first.includes('\t') ? '\t' : ',';
  const cells = (line: string) => line.split(delimiter).map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
  return { header: first ? cells(first) : [], rows: lines.slice(1, 101).map(cells) };
}

async function load(): Promise<void> {
  error.value = '';
  try {
    const res = await fetch(url.value);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    table.value = parse(await res.text());
  } catch (err) {
    error.value = '预览失败：' + (err instanceof Error ? err.message : String(err));
  }
}

onMounted(load);
watch(() => props.artifact.fileName, load);
</script>

<style scoped>
.sp { display: grid; gap: var(--space-2); }
.sp__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.sp__name { font-family: var(--font-family-mono); font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.sp__link { font-size: var(--font-size-xs); color: var(--color-primary); }
.sp__error { font-size: var(--font-size-xs); color: var(--color-danger); }
</style>
