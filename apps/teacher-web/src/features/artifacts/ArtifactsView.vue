<!-- 产物中心：Agent 与门禁产出的文件都在这里，先核验再复用 -->
<template>
  <AppPage title="产物中心" subtitle="课件网页、时间线文稿、汇总表格与讲解材料">
    <p v-if="message" class="hint">{{ message }}</p>
    <div class="grid">
      <AppCard title="产物列表">
        <div class="row">
          <input v-model="keyword" class="field" placeholder="按文件名筛选" />
          <select v-model="type" class="field field--select">
            <option value="">全部类型</option>
            <option v-for="t in types" :key="t" :value="t">{{ t.toUpperCase() }}</option>
          </select>
          <AppButton size="sm" variant="outline" :disabled="busy" @click="load">刷新</AppButton>
        </div>
        <ul class="list">
          <li v-for="file in shown" :key="file.name" class="item" :class="{ 'item--on': file.name === active?.name }">
            <button class="item__main" type="button" @click="active = file">
              <span class="item__name">{{ file.name }}</span>
              <span class="item__meta">{{ file.type.toUpperCase() }} · {{ file.size }} 字节 · {{ new Date(file.updatedAt).toLocaleString() }}</span>
            </button>
            <div v-if="exportablesFor(file.name).length || isBinaryArtifact(file.name)" class="item__actions">
              <AppButton
                v-for="fmt in exportablesFor(file.name)"
                :key="fmt"
                size="sm"
                variant="ghost"
                :disabled="busyKey === file.name + fmt"
                @click="runExport(file.name, fmt)"
              >导出 {{ formatLabel(fmt) }}</AppButton>
              <a v-if="isBinaryArtifact(file.name)" class="item__link" :href="downloadUrl(file.name)" :download="file.name">下载</a>
            </div>
          </li>
        </ul>
        <p v-if="!items.length" class="hint">还没有产物：在教师工作台跑一次备课或课件任务，或到比赛页采集一次时间线。</p>
        <p v-else-if="!shown.length" class="hint">当前筛选没有匹配的产物。</p>
      </AppCard>
      <ArtifactPreview :file="active" />
    </div>
    <VersionDiff />
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppButton, AppCard, AppPage } from '@superedu/ui';
import { fetchArtifacts, type ArtifactItem } from '@superedu/sdk';
import ArtifactPreview from './components/ArtifactPreview.vue';
import VersionDiff from './components/VersionDiff.vue';
import { downloadUrl, exportablesFor, exportArtifact, formatLabel, isBinaryArtifact, type ExportFormat } from '../../shared/artifact-export.ts';

const items = ref<ArtifactItem[]>([]);
const active = ref<ArtifactItem | null>(null);
const keyword = ref('');
const type = ref('');
const busy = ref(false);
const busyKey = ref('');
const message = ref('');

/** 导出 Word/PDF/PPT/Excel：与服务端 office.export 同一实现，失败原因原样回显 */
async function runExport(fileName: string, format: ExportFormat): Promise<void> {
  busyKey.value = fileName + format;
  try {
    const result = await exportArtifact(fileName, format);
    message.value = '已生成 ' + result.item.name + '（' + result.note + '），可下载后使用';
    await load();
  } catch (err) {
    message.value = '导出失败：' + (err as Error).message;
  } finally {
    busyKey.value = '';
  }
}

const types = computed(() => [...new Set(items.value.map((i) => i.type))].sort());
const shown = computed(() => items.value.filter((i) =>
  (!type.value || i.type === type.value) && (!keyword.value.trim() || i.name.includes(keyword.value.trim()))));

async function load(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchArtifacts();
    items.value = data.items;
    if (!active.value && items.value.length) active.value = items.value[0] ?? null;
    message.value = '共 ' + items.value.length + ' 个产物';
  } catch (err) {
    message.value = '读取产物失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

onMounted(() => { load(); });
</script>

<style scoped>
.grid { display: grid; grid-template-columns: minmax(280px, 1fr) minmax(320px, 1.3fr); gap: var(--space-4); align-items: start; }
.row { display: flex; gap: var(--space-2); align-items: center; margin-bottom: var(--space-2); flex-wrap: wrap; }
.field { padding: var(--space-2); font-size: var(--font-size-sm); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); }
.field:first-child { flex: 1; min-width: 140px; }
.list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.item { border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.item--on { border-color: var(--color-primary); }
.item__main { width: 100%; display: grid; gap: 2px; padding: var(--space-2); text-align: left;
  background: none; border: 0; cursor: pointer; color: inherit; }
.item__name { font-size: var(--font-size-sm); word-break: break-all; }
.item__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.item__actions { display: flex; flex-wrap: wrap; gap: var(--space-1); padding: 0 var(--space-2) var(--space-2); }
.item__link { align-self: center; font-size: var(--font-size-xs); color: var(--color-accent); text-decoration: none; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
@media (max-width: 960px) { .grid { grid-template-columns: 1fr; } }
</style>
