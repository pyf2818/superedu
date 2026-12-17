<!--
  Word 式文档编辑器：页面即所见即所得，工具栏改格式，底层仍存 Markdown（保存重建 docx）。
  白纸按 A4 比例居中，底部页码 / 字数 / 缩放像桌面 Office；右侧「大纲」按标题跳转。
-->
<template>
  <div class="we">
    <div class="we__bar">
      <button type="button" class="we__tb" title="撤销 (Ctrl+Z)" @mousedown.prevent @click="exec('undo')">↶</button>
      <button type="button" class="we__tb" title="重做 (Ctrl+Y)" @mousedown.prevent @click="exec('redo')">↷</button>
      <span class="we__sep" />
      <select class="we__select" :value="blockTag" title="段落样式" @change="onBlockSelect">
        <option value="p">正文</option>
        <option value="h1">标题 1</option>
        <option value="h2">标题 2</option>
        <option value="h3">标题 3</option>
        <option value="blockquote">引用</option>
      </select>
      <span class="we__sep" />
      <button type="button" class="we__tb" title="加粗 (Ctrl+B)" @mousedown.prevent @click="exec('bold')"><b>B</b></button>
      <button type="button" class="we__tb" title="斜体 (Ctrl+I)" @mousedown.prevent @click="exec('italic')"><i>I</i></button>
      <button type="button" class="we__tb" title="下划线 (Ctrl+U)" @mousedown.prevent @click="exec('underline')"><u>U</u></button>
      <button type="button" class="we__tb" title="删除线" @mousedown.prevent @click="exec('strikeThrough')"><s>S</s></button>
      <span class="we__sep" />
      <button type="button" class="we__tb we__tb--text" title="无序列表" @mousedown.prevent @click="exec('insertUnorderedList')">• 列表</button>
      <button type="button" class="we__tb we__tb--text" title="有序列表" @mousedown.prevent @click="exec('insertOrderedList')">1. 列表</button>
      <span class="we__sep" />
      <button type="button" class="we__tb" title="左对齐" @mousedown.prevent @click="exec('justifyLeft')">⇤</button>
      <button type="button" class="we__tb" title="居中" @mousedown.prevent @click="exec('justifyCenter')">≡</button>
      <button type="button" class="we__tb" title="右对齐" @mousedown.prevent @click="exec('justifyRight')">⇥</button>
      <span class="we__sep" />
      <button type="button" class="we__tb we__tb--text" title="插入 3×3 表格" @mousedown.prevent @click="insertTable">▦ 表格</button>
      <button type="button" class="we__tb we__tb--text" title="插入分隔线" @mousedown.prevent @click="exec('insertHorizontalRule')">— 分隔线</button>
      <span class="we__grow" />
      <button type="button" class="we__tb we__tb--text" :class="{ 'we__tb--on': sourceMode }" @click="toggleSource">
        {{ sourceMode ? '回到页面' : 'Markdown 源码' }}
      </button>
    </div>

    <div class="we__main">
      <div v-if="sourceMode" class="we__source">
        <textarea class="we__area" :value="text" spellcheck="false" @input="onSourceInput" />
      </div>
      <div v-else ref="canvasEl" class="we__canvas" @scroll="onScroll">
        <div class="we__paperWrap" :style="{ zoom: zoom / 100 }">
          <div
            ref="pageEl"
            class="we__paper"
            contenteditable="true"
            spellcheck="false"
            role="textbox"
            aria-multiline="true"
            aria-label="文档正文"
            @input="onPageInput"
            @keyup="syncBlock"
            @mouseup="syncBlock"
          />
        </div>
      </div>

      <aside class="we__outline" :class="{ 'we__outline--open': outlineOpen }">
        <button type="button" class="we__outlineTab" :title="outlineOpen ? '收起大纲' : '展开大纲'" @click="outlineOpen = !outlineOpen">大纲</button>
        <div v-if="outlineOpen" class="we__outlineBody">
          <p class="we__outlineTitle">大纲</p>
          <ol class="we__outlineList">
            <li v-for="(item, i) in outline" :key="i">
              <button type="button" class="we__outlineItem" :style="{ paddingLeft: (item.level - 1) * 10 + 'px' }" @click="jumpTo(i)">{{ item.text }}</button>
            </li>
          </ol>
          <p v-if="!outline.length" class="we__outlineEmpty">用「标题 1/2/3」写的段落会列在这里</p>
        </div>
      </aside>
    </div>

    <footer class="we__status">
      <span class="we__stat">第 {{ currentPage }} 页 / 共 {{ pageCount }} 页</span>
      <span class="we__stat">{{ wordCount }} 个字</span>
      <span class="we__grow" />
      <div class="we__zoom">
        <button type="button" class="we__zoomBtn" title="缩小" @click="setZoom(zoom - 10)">−</button>
        <button type="button" class="we__zoomBtn we__zoomVal" title="恢复 100%" @click="setZoom(100)">{{ zoom }}%</button>
        <button type="button" class="we__zoomBtn" title="放大" @click="setZoom(zoom + 10)">+</button>
      </div>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';
import { renderMarkdown } from '../../../../shared/markdown.ts';
import { htmlToMarkdown } from './doc-markdown.ts';

const props = defineProps<{ text: string }>();
const emit = defineEmits<{ edit: [text: string] }>();

/** A4 纸在 96dpi 下的像素高度：用来估算页数 */
const PAGE_H = 1123;
const ZOOM_MIN = 50;
const ZOOM_MAX = 150;

const pageEl = ref<HTMLDivElement | null>(null);
const canvasEl = ref<HTMLDivElement | null>(null);
const sourceMode = ref(false);
const outlineOpen = ref(false);
const zoom = ref(100);
const blockTag = ref('p');
const wordCount = ref(0);
const pageCount = ref(1);
const currentPage = ref(1);
const outline = ref<Array<{ level: number; text: string }>>([]);
/** 自己刚发出的 Markdown：props 回传同一个值时不重写 innerHTML，光标不会被弹回开头 */
let lastEmitted: string | null = null;

function renderFromProps(): void {
  const el = pageEl.value;
  if (!el) return;
  el.innerHTML = renderMarkdown(props.text || '');
  refreshMeta();
}

function emitFromDom(): void {
  const el = pageEl.value;
  if (!el) return;
  const md = htmlToMarkdown(el);
  lastEmitted = md;
  emit('edit', md);
  refreshMeta();
}

function onPageInput(): void {
  emitFromDom();
}

function onSourceInput(event: Event): void {
  const md = (event.target as HTMLTextAreaElement).value;
  lastEmitted = md;
  emit('edit', md);
}

function exec(command: string, value?: string): void {
  document.execCommand(command, false, value);
  if (sourceMode.value) return;
  emitFromDom();
}

function onBlockSelect(event: Event): void {
  const tag = (event.target as HTMLSelectElement).value;
  exec('formatBlock', '<' + tag + '>');
}

function insertTable(): void {
  const head = '<tr><th>列 1</th><th>列 2</th><th>列 3</th></tr>';
  const row = '<tr><td>\u00a0</td><td>\u00a0</td><td>\u00a0</td></tr>';
  exec('insertHTML', '<table><thead>' + head + '</thead><tbody>' + row + row + '</tbody></table><p><br></p>');
}

function toggleSource(): void {
  sourceMode.value = !sourceMode.value;
  if (!sourceMode.value) void nextTick(renderFromProps);
}

/** 光标所在块是什么样式：工具栏下拉跟着变；同时刷新字数/页数/大纲 */
function syncBlock(): void {
  try {
    const value = String(document.queryCommandValue('formatBlock') || '').toLowerCase().replace(/[<>]/g, '');
    if (['p', 'h1', 'h2', 'h3', 'h4', 'blockquote'].includes(value)) blockTag.value = value;
  } catch { /* 未聚焦时 queryCommandValue 可能抛错 */ }
}

function refreshMeta(): void {
  const el = pageEl.value;
  if (!el) return;
  wordCount.value = (el.innerText || '').replace(/\s+/g, '').length;
  pageCount.value = Math.max(1, Math.ceil(el.scrollHeight / PAGE_H));
  outline.value = Array.from(el.querySelectorAll('h1, h2, h3, h4'))
    .map((node) => ({ level: Number(node.tagName[1]), text: (node.textContent || '').trim().slice(0, 48) }))
    .filter((item) => item.text);
  syncBlock();
  updateCurrentPage();
}

function updateCurrentPage(): void {
  const canvas = canvasEl.value;
  if (!canvas) return;
  const pagePx = PAGE_H * (zoom.value / 100);
  const top = Math.max(0, canvas.scrollTop - 24);
  currentPage.value = Math.min(pageCount.value, Math.max(1, Math.floor(top / pagePx) + 1));
}

function onScroll(): void {
  updateCurrentPage();
}

function setZoom(value: number): void {
  zoom.value = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
  void nextTick(updateCurrentPage);
}

function jumpTo(index: number): void {
  const heads = pageEl.value?.querySelectorAll('h1, h2, h3, h4');
  const titled = heads ? Array.from(heads).filter((el) => (el.textContent ?? '').trim().length > 0) : [];
  titled[index]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

watch(() => props.text, (next) => {
  if (next === lastEmitted) return;
  lastEmitted = null;
  if (!sourceMode.value && pageEl.value) renderFromProps();
});

onMounted(() => {
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* noop */ }
  renderFromProps();
});
</script>

<style scoped>
.we { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; height: 100%; min-height: 0; background: var(--color-bg); }
.we__bar {
  display: flex; align-items: center; gap: 2px; padding: 5px 8px; overflow-x: auto; white-space: nowrap;
  border-bottom: 1px solid var(--color-border); background: var(--color-bg-elevated);
}
.we__tb {
  flex: none; height: 28px; min-width: 28px; padding: 0 7px; border: 1px solid transparent; border-radius: 6px;
  background: transparent; color: var(--color-text-secondary); font-size: 13px; line-height: 1; cursor: pointer;
}
.we__tb:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.we__tb--text { font-size: 11px; }
.we__tb--on { border-color: var(--color-primary); color: var(--color-primary); }
.we__select {
  flex: none; height: 28px; padding: 0 6px; border: 1px solid var(--color-border); border-radius: 6px;
  background: var(--color-surface); color: var(--color-text-secondary); font-size: 12px; cursor: pointer;
}
.we__sep { flex: none; width: 1px; height: 18px; margin: 0 4px; background: var(--color-border); }
.we__grow { flex: 1 1 auto; }

.we__main { position: relative; min-height: 0; display: flex; }
.we__canvas { flex: 1; min-width: 0; overflow: auto; padding: 24px 24px 48px; background: #eceef1; }
.we__paperWrap { display: flex; justify-content: center; }
.we__paper {
  width: 794px; min-height: 1123px; padding: 76px 78px 96px; box-sizing: border-box; outline: none;
  background: #fff; color: #1f2328; box-shadow: 0 1px 3px rgba(15, 23, 42, .14), 0 10px 28px rgba(15, 23, 42, .1);
  font-family: "Times New Roman", "SimSun", "Songti SC", "Noto Serif SC", serif; font-size: 15px; line-height: 1.9;
  word-break: break-word;
}
.we__paper:empty::before { content: '在这里直接输入正文，或用工具栏改格式…'; color: #9aa0a6; }
.we__paper :deep(h1) { margin: 0 0 18px; font-size: 24px; font-weight: 700; text-align: center; line-height: 1.5; }
.we__paper :deep(h2) { margin: 22px 0 10px; font-size: 18px; font-weight: 700; line-height: 1.5; }
.we__paper :deep(h3), .we__paper :deep(h4) { margin: 16px 0 8px; font-size: 16px; font-weight: 700; line-height: 1.5; }
.we__paper :deep(p) { margin: 0 0 10px; }
.we__paper :deep(div) { margin: 0 0 6px; }
.we__paper :deep(ul), .we__paper :deep(ol) { margin: 0 0 10px; padding-left: 26px; }
.we__paper :deep(li) { margin: 0 0 4px; }
.we__paper :deep(blockquote) { margin: 0 0 10px; padding: 4px 14px; border-left: 3px solid #c8ccd2; color: #57606a; }
.we__paper :deep(hr) { margin: 16px 0; border: none; border-top: 1px solid #c8ccd2; }
.we__paper :deep(table) { width: 100%; margin: 0 0 12px; border-collapse: collapse; font-size: 13px; line-height: 1.7; }
.we__paper :deep(th), .we__paper :deep(td) { min-width: 40px; padding: 5px 8px; border: 1px solid #9aa0a6; text-align: left; vertical-align: top; }
.we__paper :deep(th) { background: #f3f4f6; font-weight: 700; }
.we__paper :deep(code) { padding: 1px 4px; border-radius: 3px; background: #f3f4f6; font-family: var(--font-family-mono); font-size: 13px; }
.we__paper :deep(pre) { margin: 0 0 12px; padding: 10px 12px; border-radius: 6px; background: #f6f8fa; font-family: var(--font-family-mono); font-size: 13px; line-height: 1.7; white-space: pre-wrap; }
.we__paper :deep(pre code) { padding: 0; background: transparent; }
.we__paper :deep(a) { color: #1a66cc; }

.we__source { flex: 1; min-width: 0; display: flex; }
.we__area {
  flex: 1; width: 100%; min-height: 0; padding: 20px 22px; border: none; outline: none; resize: none;
  background: var(--color-bg); color: var(--color-text-primary);
  font-family: var(--font-family-mono); font-size: var(--font-size-xs); line-height: 1.8;
}

.we__outline { flex: none; display: flex; align-items: flex-start; gap: 0; border-left: 1px solid var(--color-border); background: var(--color-bg-elevated); }
.we__outlineTab {
  writing-mode: vertical-rl; padding: 12px 6px; border: none; background: transparent; color: var(--color-text-tertiary);
  font-size: 11px; letter-spacing: .16em; cursor: pointer;
}
.we__outlineTab:hover { color: var(--color-text-primary); }
.we__outlineBody { width: 176px; max-height: 100%; overflow-y: auto; padding: 10px 8px 14px; border-left: 1px solid var(--color-border); }
.we__outlineTitle { margin: 0 0 8px 4px; font-size: 11px; font-weight: 600; color: var(--color-text-secondary); }
.we__outlineList { list-style: none; margin: 0; padding: 0; display: grid; gap: 1px; }
.we__outlineItem {
  display: block; width: 100%; padding: 3px 4px; border: none; border-radius: 4px; background: transparent;
  color: var(--color-text-secondary); font-size: 12px; text-align: left; cursor: pointer;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.we__outlineItem:hover { background: var(--color-surface-hover); color: var(--color-primary); }
.we__outlineEmpty { margin: 6px 4px 0; font-size: 11px; line-height: 1.6; color: var(--color-text-tertiary); }

.we__status {
  display: flex; align-items: center; gap: 16px; padding: 4px 12px;
  border-top: 1px solid var(--color-border); background: var(--color-bg-elevated);
  font-size: 11px; color: var(--color-text-tertiary);
}
.we__stat { white-space: nowrap; }
.we__zoom { display: flex; align-items: center; gap: 2px; }
.we__zoomBtn {
  height: 22px; min-width: 22px; padding: 0 6px; border: 1px solid transparent; border-radius: 4px;
  background: transparent; color: var(--color-text-secondary); font-size: 12px; cursor: pointer;
}
.we__zoomBtn:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.we__zoomVal { min-width: 46px; font-family: var(--font-family-mono); font-size: 11px; }
</style>
