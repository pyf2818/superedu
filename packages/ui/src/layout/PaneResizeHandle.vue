<!--
  侧栏拖拽把手：平时几乎看不见，悬停/聚焦/拖拽时才显形。
  双击复位，聚焦后左右方向键微调（Shift 加速），宽度按 storageKey 记住。
-->
<template>
  <div
    class="pane-handle"
    :class="[{ 'is-dragging': dragging }, placement === 'auto' ? 'pane-handle--' + edge : '']"
    role="separator"
    aria-orientation="vertical"
    :aria-label="label"
    :aria-valuenow="Math.round(width)"
    :aria-valuemin="min"
    :aria-valuemax="max"
    tabindex="0"
    :title="label + '（拖动调整，双击复位）'"
    @pointerdown="onPointerDown"
    @dblclick="reset"
    @keydown="onKeydown"
  >
    <i />
  </div>
</template>

<script setup lang="ts">
import { watch } from 'vue';
import { usePaneResize } from './usePaneResize.ts';

const props = withDefaults(defineProps<{
  storageKey: string;
  min: number;
  max: number;
  initial: number;
  edge?: 'left' | 'right';
  label?: string;
  /** auto=按 edge 自己贴边；manual=外部用 CSS 定位（如挂在 shell 的侧栏边界上） */
  placement?: 'auto' | 'manual';
}>(), { edge: 'right', label: '调整侧栏宽度', placement: 'auto' });

const width = defineModel<number>('width', { default: 0 });
const { width: inner, dragging, onPointerDown, onKeydown, reset } = usePaneResize({
  storageKey: props.storageKey,
  min: props.min,
  max: props.max,
  initial: props.initial,
  edge: props.edge,
});

// 首次挂载就把记忆宽度交给父级，之后双向同步
width.value = inner.value;
watch(inner, (next) => { width.value = next; });
watch(width, (next) => {
  if (next !== inner.value) inner.value = next;
});
</script>

<style scoped>
.pane-handle {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 9px;
  display: flex;
  justify-content: center;
  cursor: col-resize;
  touch-action: none;
  z-index: 6;
  background: transparent;
}
.pane-handle--right { right: -4px; }
.pane-handle--left { left: -4px; }
.pane-handle i {
  width: 2px;
  height: 100%;
  border-radius: var(--radius-full);
  background: transparent;
  transition: background var(--duration-fast, 140ms) ease;
}
.pane-handle:hover i,
.pane-handle:focus-visible i,
.pane-handle.is-dragging i { background: var(--color-primary); }
.pane-handle:focus-visible { outline: none; }
</style>