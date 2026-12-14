<!--
  表格编辑器：真表格式的单元格编辑（不是把 CSV 塞进 textarea）。
  首行是列字母、首列是行号，粘住表头，滚动时仍知道自己在改哪一格。
-->
<template>
  <div class="sheet">
    <div class="sheet__scroll">
      <table class="sheet__table">
        <thead>
          <tr>
            <th class="sheet__corner" scope="col" />
            <th v-for="(_, col) in columns" :key="col" class="sheet__col" scope="col">{{ columnName(col) }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, r) in grid" :key="r">
            <th class="sheet__row" scope="row">{{ r + 1 }}</th>
            <td v-for="(cell, c) in row" :key="c">
              <input
                class="sheet__cell"
                :value="cell"
                :class="{ 'sheet__cell--head': r === 0 }"
                spellcheck="false"
                @input="onInput(r, c, $event)"
                @keydown.enter.prevent="focusNext(r, c, 1, 0)"
                @keydown.tab.prevent="focusNext(r, c, 0, $event.shiftKey ? -1 : 1)"
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <footer class="sheet__foot">
      <span class="sheet__stat">{{ grid.length }} 行 × {{ columns.length }} 列</span>
      <span class="sheet__sep" />
      <button type="button" class="sheet__btn" @click="emit('addRow')">＋ 行</button>
      <button type="button" class="sheet__btn" @click="emit('addColumn')">＋ 列</button>
      <button type="button" class="sheet__btn" :disabled="grid.length <= 1" @click="emit('removeRow')">删除末行</button>
      <span class="sheet__tip">Tab 右移 · Enter 下移</span>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ grid: string[][] }>();
const emit = defineEmits<{
  'edit': [row: number, col: number, value: string];
  'addRow': [];
  'addColumn': [];
  'removeRow': [];
}>();

const columns = computed(() => {
  const width = props.grid.reduce((max, row) => Math.max(max, row.length), 0);
  return Array.from({ length: width }, () => 0);
});

function columnName(index: number): string {
  let name = '';
  let n = index;
  do {
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return name;
}

function onInput(row: number, col: number, event: Event): void {
  emit('edit', row, col, (event.target as HTMLInputElement).value);
}

/** 键盘走位：让「改表」像在 Excel 里，而不是每改一格都要点一次鼠标 */
function focusNext(row: number, col: number, dRow: number, dCol: number): void {
  const table = (document.activeElement as HTMLElement | null)?.closest('table');
  if (!table) return;
  const targetRow = row + dRow;
  const targetCol = col + dCol;
  const inputs = table.querySelectorAll<HTMLInputElement>('.sheet__cell');
  const width = columns.value.length || 1;
  const next = inputs[targetRow * width + targetCol];
  if (next) next.focus();
  else if (dRow) {
    const last = inputs[(props.grid.length - 1) * width + col];
    last?.focus();
  }
}
</script>

<style scoped>
.sheet { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.sheet__scroll { flex: 1; min-height: 0; overflow: auto; background: var(--color-bg); }
.sheet__table { border-collapse: collapse; width: 100%; table-layout: fixed; font-family: var(--font-family-mono); font-size: var(--font-size-xs); }
.sheet__corner, .sheet__col, .sheet__row {
  position: sticky; z-index: 2; background: var(--color-bg-elevated);
  color: var(--color-text-tertiary); font-weight: var(--font-weight-regular);
  font-size: 11px; text-align: center; border: 1px solid var(--color-border);
}
.sheet__col { top: 0; height: 22px; min-width: 104px; }
.sheet__corner { top: 0; left: 0; z-index: 3; width: 34px; height: 22px; }
.sheet__row { left: 0; width: 34px; height: 26px; }
.sheet td { border: 1px solid var(--color-border); padding: 0; }
.sheet__cell {
  width: 100%; height: 26px; min-width: 104px; padding: 0 6px; border: none; outline: none;
  background: transparent; color: var(--color-text-primary); font: inherit;
}
.sheet__cell:focus { outline: 2px solid var(--color-primary); outline-offset: -2px; background: var(--color-primary-soft); }
.sheet__cell--head { background: var(--color-tint); color: var(--color-text-primary); font-weight: var(--font-weight-medium); }
.sheet__foot {
  display: flex; align-items: center; gap: 6px; padding: 6px 8px; flex: none;
  border-top: 1px solid var(--color-border); background: var(--color-bg-elevated);
  font-size: 11px; color: var(--color-text-tertiary);
}
.sheet__stat { font-family: var(--font-family-mono); }
.sheet__sep { width: 1px; height: 12px; background: var(--color-border); }
.sheet__btn {
  border: 1px solid var(--color-border); border-radius: var(--radius-xs); background: transparent;
  color: var(--color-text-secondary); font-size: 11px; padding: 2px 6px; cursor: pointer;
}
.sheet__btn:hover:not(:disabled) { border-color: var(--color-primary); color: var(--color-primary); }
.sheet__btn:disabled { opacity: .45; cursor: default; }
.sheet__tip { margin-left: auto; }
</style>