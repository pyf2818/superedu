<!-- 产物版本对比：同一基名的多次产出逐行对比；差异过大时如实标注为粗略差异 -->
<template>
  <AppCard title="版本对比" :description="'可对比的基名 ' + comparable + ' 组（同一份产物的多次产出）'">
    <template #actions>
      <AppButton size="sm" variant="outline" :disabled="busy" @click="loadGroups">刷新</AppButton>
    </template>

    <div class="row">
      <select v-model="base" class="field">
        <option value="">选择要对比的产物</option>
        <option v-for="g in comparableGroups" :key="g.base" :value="g.base">{{ g.base }}（{{ g.versions.length }} 个版本）</option>
      </select>
      <select v-if="versions.length" v-model="a" class="field">
        <option v-for="v in versions" :key="v.name" :value="v.name">旧：{{ stamp(v) }}</option>
      </select>
      <select v-if="versions.length" v-model="b" class="field">
        <option v-for="v in versions" :key="v.name" :value="v.name">新：{{ stamp(v) }}</option>
      </select>
      <AppButton size="sm" variant="primary" :disabled="busy || !a || !b || a === b" @click="compare">对比</AppButton>
    </div>

    <p v-if="message" class="hint">{{ message }}</p>
    <p v-if="!comparableGroups.length" class="hint">
      还没有可对比的版本：同一个任务重跑一次（或让 Agent 修订一次）后，同名产物会出现多个版本。
    </p>

    <template v-if="diff">
      <p class="hint">{{ diff.note }} · 相同 {{ diff.same }} 行 / 新增 {{ diff.added }} 行 / 删除 {{ diff.removed }} 行</p>
      <ol class="rows">
        <li v-for="(row, i) in diff.rows" :key="i" class="line" :class="'line--' + row.type">
          <span class="line__no">{{ row.a ?? '' }}</span>
          <span class="line__no">{{ row.b ?? '' }}</span>
          <span class="line__sign">{{ row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' ' }}</span>
          <span class="line__text">{{ row.text }}</span>
        </li>
      </ol>
      <p v-if="diff.truncated" class="hint">差异过长已截断，完整内容请下载两个版本自行比对。</p>
    </template>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { AppButton, AppCard } from '@superedu/ui';
import { fetchArtifactDiff, fetchArtifactVersions, type ArtifactDiff, type ArtifactVersionGroup } from '@superedu/sdk';

const groups = ref<ArtifactVersionGroup[]>([]);
const comparable = ref(0);
const base = ref('');
const a = ref('');
const b = ref('');
const diff = ref<ArtifactDiff | null>(null);
const busy = ref(false);
const message = ref('');

const comparableGroups = computed(() => groups.value.filter((g) => g.versions.length > 1));
const versions = computed(() => groups.value.find((g) => g.base === base.value)?.versions ?? []);

function stamp(v: { name: string; updatedAt: number }): string {
  return new Date(v.updatedAt).toLocaleString() + ' · ' + v.name;
}

async function loadGroups(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchArtifactVersions();
    groups.value = data.groups;
    comparable.value = data.comparable;
    if (!base.value && comparableGroups.value.length) base.value = comparableGroups.value[0]?.base ?? '';
  } catch (err) {
    message.value = '读取版本失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function compare(): Promise<void> {
  if (!a.value || !b.value) return;
  busy.value = true;
  diff.value = null;
  try {
    diff.value = await fetchArtifactDiff(a.value, b.value);
    message.value = '';
  } catch (err) {
    message.value = '对比失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

/** 切换基名时自动选中「最近两个版本」，省掉两次下拉操作 */
function pickDefaultPair(): void {
  const list = versions.value;
  diff.value = null;
  a.value = list.at(-2)?.name ?? '';
  b.value = list.at(-1)?.name ?? '';
}

onMounted(async () => {
  await loadGroups();
  pickDefaultPair();
});

watch(base, pickDefaultPair);
</script>

<style scoped>
.row { display: flex; gap: var(--space-2); align-items: center; flex-wrap: wrap; margin-bottom: var(--space-2); }
.field { padding: var(--space-2); font-size: var(--font-size-sm); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); min-width: 0; max-width: 100%; }
.rows { margin: var(--space-2) 0 0; padding: 0; list-style: none; max-height: 420px; overflow: auto;
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); font-family: var(--font-mono, monospace); font-size: var(--font-size-xs); }
.line { display: grid; grid-template-columns: 40px 40px 16px 1fr; gap: var(--space-1); padding: 1px var(--space-2); }
.line__no { color: var(--color-text-tertiary); text-align: right; }
.line__sign { text-align: center; }
.line__text { white-space: pre-wrap; word-break: break-all; }
.line--add { background: color-mix(in srgb, var(--color-success, #2e7d32) 12%, transparent); }
.line--del { background: color-mix(in srgb, var(--color-danger, #c62828) 12%, transparent); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>