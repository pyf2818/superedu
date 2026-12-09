<!-- 我的资料：办公 Agent 的源表管理（只走 CSV/TSV 文本通道）。上传后立即回显解析出的表头与行数 -->
<template>
  <AppPage title="我的资料" subtitle="办公 Agent 的源表与教学附件；文本通道只收 CSV / TSV，避免二进制解析歧义">
    <p v-if="message" class="hint">{{ message }}</p>

    <div class="grid">
      <AppCard title="资料清单" :description="'目录：' + dir + ' · 共 ' + items.length + ' 份'">
        <template #actions>
          <AppButton size="sm" variant="outline" :disabled="busy" @click="load">刷新</AppButton>
        </template>
        <ul class="list">
          <li v-for="file in items" :key="file.name" class="item">
            <div class="item__head">
              <span class="item__name">{{ file.name }}</span>
              <span class="item__meta">{{ file.size }} 字节 · {{ file.rows }} 行数据 · {{ when(file.updatedAt) }}</span>
            </div>
            <div class="cols">
              <AppTag v-for="col in file.header.slice(0, 8)" :key="col" tone="neutral">{{ col }}</AppTag>
              <AppTag v-if="file.header.length > 8" tone="neutral">+{{ file.header.length - 8 }}</AppTag>
              <span v-if="!file.header.length" class="hint">未解析到表头</span>
            </div>
          </li>
        </ul>
        <p v-if="!items.length" class="hint">还没有资料：用右侧表单粘贴一份 CSV/TSV，或让办公 Agent 直接处理表格。</p>
      </AppCard>

      <AppCard title="上传资料" description="粘贴 CSV/TSV 文本；同名文件会被覆盖（接口会明确回显是否覆盖）">
        <div class="form">
          <input v-model="name" class="field" placeholder="文件名，例如 技能大赛报名表.csv" />
          <textarea v-model="text" class="field field--area" rows="8" placeholder="姓名,班级,参赛项目,总分&#10;张伟,计应2301,Web应用开发,86"></textarea>
          <div class="acts">
            <AppButton size="sm" variant="primary" :disabled="busy || !name.trim() || !text.trim()" @click="upload">上传并解析</AppButton>
            <AppButton size="sm" variant="ghost" :disabled="busy" @click="fillSample">填入示例</AppButton>
          </div>
          <p class="hint">
            限制：单文件 2MB 以内；文件名只允许中英文、数字、点与短横线，后缀必须 .csv 或 .tsv；含路径分隔符会被拒绝。
          </p>
        </div>
      </AppCard>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { AppButton, AppCard, AppPage, AppTag } from '@superedu/ui';
import { fetchInputFiles, uploadInputFile, type InputFile } from '../../app/api-client.ts';

const items = ref<InputFile[]>([]);
const dir = ref('');
const name = ref('');
const text = ref('');
const busy = ref(false);
const message = ref('');

function when(iso: string): string {
  return iso ? new Date(iso).toLocaleString() : '未知';
}

async function load(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchInputFiles();
    items.value = data.items;
    dir.value = data.dir;
    message.value = '共 ' + data.items.length + ' 份资料';
  } catch (err) {
    message.value = '读取资料失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function upload(): Promise<void> {
  busy.value = true;
  try {
    const saved = await uploadInputFile(name.value.trim(), text.value);
    message.value = (saved.overwritten ? '已覆盖 ' : '已新增 ') + saved.name + '：解析到 ' + saved.header.length + ' 列、' + saved.rows + ' 行数据';
    text.value = '';
    await load();
  } catch (err) {
    message.value = '上传失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

function fillSample(): void {
  name.value = '示例-课堂小测成绩.csv';
  text.value = '学号,姓名,成绩\n2301001,张伟,88\n2301002,李娜,91\n2301003,王强,76\n';
}

onMounted(() => { load(); });
</script>

<style scoped>
.grid { display: grid; grid-template-columns: minmax(300px, 1.2fr) minmax(280px, 1fr); gap: var(--space-4); align-items: start; }
.list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.item { display: grid; gap: var(--space-1); padding: var(--space-2); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.item__head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-2); flex-wrap: wrap; }
.item__name { font-size: var(--font-size-sm); font-weight: var(--font-weight-semibold); word-break: break-all; }
.item__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.cols { display: flex; gap: var(--space-1); flex-wrap: wrap; }
.form { display: grid; gap: var(--space-2); }
.field { padding: var(--space-2); font-size: var(--font-size-sm); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); min-width: 0; }
.field--area { font-family: var(--font-mono, monospace); resize: vertical; }
.acts { display: flex; gap: var(--space-2); flex-wrap: wrap; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
@media (max-width: 960px) { .grid { grid-template-columns: 1fr; } }
</style>