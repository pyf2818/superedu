<!-- 我的知识库：库 → 文档 → 可见性；学生端能不能检索到，取决于这里的公开开关 -->
<template>
  <AppPage title="我的知识库" subtitle="课程资料、讲义与标准文件；公开后学生端可检索">
    <p v-if="message" class="hint">{{ message }}</p>
    <div class="grid">
      <BaseList :bases="bases" :active-id="activeBaseId" :busy="busy" @pick="pick" @toggle="toggle" @create="createBase" @remove="removeBase" />
      <DocWorkspace :active-base="activeBase" :docs="docs" :preview="preview" :busy="busy"
        @preview="preview = $event" @remove="removeDoc" @upload="upload" />
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppPage } from '@superedu/ui';
import {
  createKbBase, fetchKbBases, fetchKbDocs, removeKbBase, removeKbDoc, setKbBaseVisibility, uploadKbDoc,
  type KbBase, type KbDocSummary,
} from '@superedu/sdk';
import BaseList from './components/BaseList.vue';
import DocWorkspace from './components/DocWorkspace.vue';

const bases = ref<KbBase[]>([]);
const docs = ref<KbDocSummary[]>([]);
const preview = ref<KbDocSummary | null>(null);
const activeBaseId = ref('');
const busy = ref(false);
const message = ref('');

const activeBase = computed(() => bases.value.find((b) => b.id === activeBaseId.value) ?? null);

async function loadBases(): Promise<void> {
  const data = await fetchKbBases();
  bases.value = data.items;
  if (!activeBaseId.value && bases.value.length) activeBaseId.value = bases.value[0]?.id ?? '';
}

async function loadDocs(): Promise<void> {
  if (!activeBaseId.value) {
    docs.value = [];
    return;
  }
  const data = await fetchKbDocs(activeBaseId.value);
  docs.value = data.items;
}

async function refresh(): Promise<void> {
  await loadBases();
  await loadDocs();
}

onMounted(() => {
  refresh().catch((err: Error) => { message.value = '读取知识库失败：' + err.message; });
});

async function pick(baseId: string): Promise<void> {
  activeBaseId.value = baseId;
  preview.value = null;
  await loadDocs();
}

async function toggle(base: KbBase): Promise<void> {
  busy.value = true;
  try {
    const next = base.visibility === 'public' ? 'private' : 'public';
    await setKbBaseVisibility(base.id, next);
    await loadBases();
    message.value = next === 'public' ? '已公开：学生端现在可以检索到这个库' : '已收回：学生端不再能检索到这个库';
  } catch (err) {
    message.value = '修改可见性失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function createBase(input: { name: string; course?: string; visibility: 'public' | 'private' }): Promise<void> {
  busy.value = true;
  try {
    const data = await createKbBase({ ...input });
    activeBaseId.value = data.base.id;
    await refresh();
    message.value = '已创建知识库：' + data.base.name;
  } catch (err) {
    message.value = '创建失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function upload(input: { title: string; text: string }): Promise<void> {
  busy.value = true;
  try {
    const data = await uploadKbDoc({ baseId: activeBaseId.value, title: input.title, text: input.text });
    await refresh();
    message.value = '已入库：切分为 ' + data.chunks + ' 个检索块';
  } catch (err) {
    message.value = '上传失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function removeDoc(doc: KbDocSummary): Promise<void> {
  busy.value = true;
  try {
    await removeKbDoc(doc.id);
    if (preview.value?.id === doc.id) preview.value = null;
    await loadDocs();
    message.value = '已删除：' + doc.title;
  } catch (err) {
    message.value = '删除失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function removeBase(base: KbBase): Promise<void> {
  busy.value = true;
  try {
    await removeKbBase(base.id);
    if (activeBaseId.value === base.id) {
      activeBaseId.value = '';
      preview.value = null;
    }
    await refresh();
    message.value = '已删除知识库：' + base.name;
  } catch (err) {
    message.value = '删除知识库失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.grid { display: grid; grid-template-columns: minmax(280px, 1fr) minmax(320px, 1.4fr); gap: var(--space-4); align-items: start; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-bottom: var(--space-2); }
@media (max-width: 960px) { .grid { grid-template-columns: 1fr; } }
</style>
