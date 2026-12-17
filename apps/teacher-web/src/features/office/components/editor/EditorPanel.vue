<!--
  办公右侧板：工作区文件 + 真编辑器。
  顶栏是「改哪个文件、改没改、保存」；下面按文件类型换编辑器：表格单元格、Markdown、HTML 实时预览。
-->
<template>
  <div class="ed">
    <header class="ed__head">
      <div class="ed__id">
        <span class="ed__badge" :class="'ed__badge--' + (view?.kind ?? 'none')">{{ badge }}</span>
        <div class="ed__names">
          <p class="ed__name" :title="view?.name">{{ view?.name ?? '未打开文件' }}</p>
          <p class="ed__meta">
            <template v-if="view">{{ kindLabel }} · {{ sizeLabel(view.size) }} · 保存于 {{ savedAt }}</template>
            <template v-else>从下方挑一份文件，或让 Agent 先产出一份</template>
          </p>
        </div>
      </div>
      <div class="ed__acts">
        <span v-if="dirty" class="ed__dirty">未保存</span>
        <span v-else-if="view" class="ed__saved">已同步</span>
        <button type="button" class="ed__btn" :disabled="!view || saving || !dirty" @click="save">
          {{ saving ? '保存中…' : '保存' }}
        </button>
        <button v-if="view" type="button" class="ed__icon" title="刷新" @click="() => open(active)">⟳</button>
      </div>
    </header>

    <div class="ed__bar">
      <div class="ed__picker">
        <button type="button" class="ed__pick" :class="{ 'ed__pick--on': picking }" @click="picking = !picking">
          打开文件<span class="ed__count">{{ candidates.length }}</span>
        </button>
        <div v-if="picking" class="ed__pop">
          <input v-model="keyword" class="ed__search" placeholder="按文件名过滤，例如 汇总 / 课件" />
          <ul class="ed__list">
            <li v-for="doc in filtered" :key="doc.name">
              <button type="button" class="ed__row" :class="{ 'ed__row--on': doc.name === active }" @click="choose(doc.name)">
                <span class="ed__rowTag">{{ doc.ext }}</span>
                <span class="ed__rowName">{{ doc.name }}</span>
                <span class="ed__rowMeta">{{ sizeLabel(doc.size) }}</span>
              </button>
            </li>
          </ul>
          <p v-if="!filtered.length" class="ed__none">没有匹配的可编辑文件（支持 xlsx / csv / docx / md / html / txt）</p>
        </div>
      </div>
      <span class="ed__hint">{{ hint }}</span>
    </div>

    <p v-if="error" class="ed__error">{{ error }}</p>

    <div class="ed__body">
      <p v-if="loading" class="ed__loading">读取文件中…</p>
      <template v-else-if="view?.kind === 'sheet'">
        <SheetEditor
          :grid="view.grid ?? []"
          @edit="(r, c, v) => setCell(r, c, v)"
          @add-row="addRow"
          @add-column="addColumn"
          @remove-row="removeRow"
        />
      </template>
      <template v-else-if="view?.kind === 'doc'">
        <WordEditor :text="view.text ?? ''" @edit="setText" />
      </template>
      <template v-else-if="view && (view.kind === 'text' || view.kind === 'html')">
        <TextEditor :text="view.text ?? ''" :kind="view.kind" :preview-url="previewUrl" @edit="setText" />
      </template>
      <EditorEmpty v-else :docs="filtered" :busy="saving" @open="choose" @upload="emit('upload', $event)" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { useDocEditor } from '../../composables/useDocEditor.ts';
import { artifactUrl } from '../../../../app/api-client.ts';
import SheetEditor from './SheetEditor.vue';
import TextEditor from './TextEditor.vue';
import WordEditor from './WordEditor.vue';
import EditorEmpty from './EditorEmpty.vue';

type DocEditor = ReturnType<typeof useDocEditor>;

const props = defineProps<{ editor: DocEditor }>();
const emit = defineEmits<{ upload: [payload: { name: string; text: string }] }>();
const { view, active, loading, saving, dirty, error, savedAt, keyword, filtered, open, save, setText, setCell, addRow, addColumn, removeRow } = props.editor;

const picking = ref(false);
const candidates = computed(() => filtered.value);

const KIND_LABEL: Record<string, string> = { sheet: '表格', doc: 'Word 文稿', text: '文本', html: '网页' };
const badge = computed(() => {
  if (!view.value) return '—';
  return (view.value.ext || 'doc').replace('.', '').toUpperCase();
});
const kindLabel = computed(() => KIND_LABEL[view.value?.kind ?? ''] ?? '文件');
const hint = computed(() => {
  if (!view.value) return '支持 xlsx / csv / docx / md / html / txt';
  if (view.value.kind === 'doc') return 'Word 按标题、段落、表格重建，复杂版式会简化';
  if (view.value.kind === 'html') return '右侧就是浏览器里的真实渲染';
  if (view.value.kind === 'sheet') return 'Tab 右移、Enter 下移，保存写回原文件';
  return '保存后 Agent 读到的就是这份内容';
});
const previewUrl = computed(() => (view.value && view.value.kind === 'html' ? artifactUrl(view.value.name) + '?t=' + view.value.size : ''));

function sizeLabel(size: number): string {
  if (size < 1024) return size + ' B';
  if (size < 1024 * 1024) return Math.round(size / 1024) + ' KB';
  return (size / 1024 / 1024).toFixed(1) + ' MB';
}

function choose(name: string): void {
  picking.value = false;
  void open(name);
}
</script>

<style scoped>
.ed { display: grid; grid-template-rows: auto auto minmax(0, 1fr); flex: 1 1 auto; min-height: 0; background: var(--color-bg); }
.ed__head {
  display: flex; align-items: center; gap: var(--space-3); padding: 10px var(--space-4);
  border-bottom: 1px solid var(--color-border); background: var(--color-bg-elevated);
}
.ed__id { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ed__badge {
  flex: none; display: grid; place-items: center; min-width: 40px; height: 22px; padding: 0 6px;
  border-radius: var(--radius-xs); font-family: var(--font-family-mono); font-size: 10px; letter-spacing: .04em;
  background: var(--color-tint); color: var(--color-text-secondary); border: 1px solid var(--color-border);
}
.ed__badge--sheet { color: var(--color-success); }
.ed__badge--doc { color: var(--color-info); }
.ed__badge--html { color: var(--color-primary); }
.ed__names { min-width: 0; }
.ed__name { margin: 0; font-size: var(--font-size-sm); font-weight: var(--font-weight-medium); color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ed__meta { margin: 1px 0 0; font-size: 11px; color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ed__acts { margin-left: auto; display: flex; align-items: center; gap: 8px; flex: none; }
.ed__dirty { font-size: 11px; color: var(--color-warning); }
.ed__saved { font-size: 11px; color: var(--color-text-tertiary); }
.ed__btn {
  height: 26px; padding: 0 12px; border-radius: var(--radius-sm); border: 1px solid var(--color-primary);
  background: var(--color-primary); color: var(--color-on-primary); font-size: var(--font-size-xs); cursor: pointer;
}
.ed__btn:disabled { background: transparent; border-color: var(--color-border); color: var(--color-text-tertiary); cursor: default; }
.ed__icon { width: 26px; height: 26px; border-radius: var(--radius-sm); border: 1px solid var(--color-border); background: transparent; color: var(--color-text-secondary); cursor: pointer; }

.ed__bar { display: flex; align-items: center; gap: var(--space-3); padding: 6px var(--space-4); border-bottom: 1px solid var(--color-border); }
.ed__picker { position: relative; }
.ed__pick {
  display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 10px;
  border: 1px solid var(--color-border); border-radius: var(--radius-full); background: var(--color-surface);
  color: var(--color-text-secondary); font-size: 11px; cursor: pointer;
}
.ed__pick:hover, .ed__pick--on { border-color: var(--color-primary); color: var(--color-primary); }
.ed__count { font-family: var(--font-family-mono); color: var(--color-text-tertiary); }
.ed__pop {
  position: absolute; z-index: var(--z-dropdown, 100); top: 30px; left: 0; width: min(340px, 100%); max-height: 340px; display: flex; flex-direction: column;
  border: 1px solid var(--color-border-strong); border-radius: var(--radius-md); background: var(--color-bg-elevated); box-shadow: var(--shadow-pop);
}
.ed__search { margin: 8px; height: 28px; padding: 0 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-bg); color: var(--color-text-primary); font-size: var(--font-size-xs); }
.ed__list { list-style: none; margin: 0; padding: 0 6px 8px; overflow-y: auto; }
.ed__row {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 8px; border: none; border-radius: var(--radius-xs);
  background: transparent; color: var(--color-text-secondary); font-size: var(--font-size-xs); cursor: pointer; text-align: left;
}
.ed__row:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.ed__row--on { color: var(--color-primary); }
.ed__rowTag { flex: none; font-family: var(--font-family-mono); font-size: 10px; color: var(--color-text-tertiary); width: 34px; }
.ed__rowName { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ed__rowMeta { margin-left: auto; flex: none; font-family: var(--font-family-mono); font-size: 10px; color: var(--color-text-tertiary); }
.ed__none { margin: 0; padding: 4px 14px 12px; font-size: 11px; color: var(--color-text-tertiary); }
.ed__hint { font-size: 11px; color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ed__error { margin: 0; padding: 6px var(--space-4); background: var(--color-code-bg); color: var(--color-danger); font-size: 11px; }
.ed__body { min-height: 0; overflow: hidden; display: flex; flex-direction: column; container-type: inline-size; }
.ed__loading { margin: var(--space-4); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.ed__empty { padding: var(--space-6) var(--space-5); overflow-y: auto; }
.ed__emptyTitle { margin: 0 0 6px; font-size: var(--font-size-sm); color: var(--color-text-primary); }
.ed__emptyHint { margin: 0 0 var(--space-4); font-size: var(--font-size-xs); line-height: 1.7; color: var(--color-text-tertiary); }
.ed__recent { list-style: none; margin: 0; padding: 0; display: grid; gap: 1px; }

/* 精简说明、把空间留给编辑器 */
.ed__hint { display: none; }
.ed__head { padding: 6px 10px; }
.ed__meta { display: none; }
.ed__bar { padding: 4px 10px; }
.ed { padding: 0; }
.ed__body { min-height: 0; flex: 1; }
</style>