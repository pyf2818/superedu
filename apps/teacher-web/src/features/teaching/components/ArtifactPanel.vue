<template>
  <section class="panel">
    <header class="panel__head">
      <h3 class="panel__title">产物</h3>
      <span class="panel__hint">{{ artifacts.length }} 个</span>
    </header>
    <div class="panel__list">
      <div v-for="item in artifacts" :key="item.id" class="item">
        <AgentArtifactCard
          :artifact="item"
          :url="item.fileName ? artifactUrl(item.fileName) : undefined"
          @preview="previewUrl = $event"
        />
        <div v-if="item.fileName" class="actions">
          <AppButton
            v-for="fmt in exportablesFor(item.fileName)"
            :key="fmt"
            size="sm"
            variant="ghost"
            :disabled="busy === item.fileName + fmt"
            @click="runExport(item.fileName, fmt)"
          >导出 {{ formatLabel(fmt) }}</AppButton>
          <a v-if="isBinaryArtifact(item.fileName)" class="actions__link" :href="downloadUrl(item.fileName)" :download="item.fileName">下载</a>
        </div>
      </div>
      <p v-if="!artifacts.length" class="panel__empty">任务产出会出现在这里：教案为 Markdown、课件为单文件 HTML，可直接导出 PDF / Word / PPT。</p>
    </div>
    <p v-if="message" class="panel__msg">{{ message }}</p>
    <div v-if="previewUrl" class="preview">
      <header class="preview__head">
        <span class="preview__url">{{ previewUrl }}</span>
        <AppButton size="sm" variant="ghost" @click="previewUrl = ''">关闭预览</AppButton>
      </header>
      <iframe class="preview__frame" :src="previewUrl" sandbox="allow-scripts" title="产物预览" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AgentArtifactCard, AppButton } from '@superedu/ui';
import type { ArtifactRef } from '@superedu/sdk';
import { artifactUrl } from '../../../app/api-client.ts';
import { downloadUrl, exportablesFor, exportArtifact, formatLabel, isBinaryArtifact, type ExportFormat } from '../../../shared/artifact-export.ts';

defineProps<{ artifacts: ArtifactRef[] }>();
const emit = defineEmits<{ (event: 'exported', item: { fileName: string }): void }>();

const previewUrl = ref('');
const busy = ref('');
const message = ref('');

/** 导出走服务端同一份转换实现；失败时把服务端说明原样显示，不吞掉原因 */
async function runExport(fileName: string, format: ExportFormat): Promise<void> {
  busy.value = fileName + format;
  message.value = '';
  try {
    const result = await exportArtifact(fileName, format);
    message.value = '已生成 ' + result.item.name + '（' + result.note + '）';
    emit('exported', { fileName: result.item.name });
  } catch (err) {
    message.value = '导出失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    busy.value = '';
  }
}
</script>

<style scoped>
.panel { display: grid; gap: var(--space-3); align-content: start; }
.panel__head { display: flex; align-items: baseline; justify-content: space-between; }
.panel__title { font-size: var(--font-size-base); font-weight: var(--font-weight-semibold); }
.panel__hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.panel__list { display: grid; gap: var(--space-2); }
.panel__empty { font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.panel__msg { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.item { display: grid; gap: var(--space-1); }
.actions { display: flex; flex-wrap: wrap; gap: var(--space-1); padding-left: var(--space-1); }
.actions__link { align-self: center; font-size: var(--font-size-xs); color: var(--color-accent); text-decoration: none; }
.preview { display: grid; gap: var(--space-2); }
.preview__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); min-width: 0; }
.preview__url { flex: 1; min-width: 0; text-align: left; font-size: var(--font-size-xs); color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.preview__frame { width: 100%; height: 420px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface); }
</style>