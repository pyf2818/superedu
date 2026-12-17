<!-- 推理强度：独立的三档下拉入口，不与模型选择挤在同一个胶囊里 -->
<template>
  <div ref="rootEl" class="effort-wrap">
    <button
      type="button"
      class="effort"
      :class="{ 'is-open': open }"
      :title="'推理强度：' + label"
      :aria-expanded="open"
      aria-haspopup="menu"
      @click="toggle"
    >
      <AppIcon name="zap" :size="12" />
      <span class="effort__lvl">{{ label }}</span>
      <AppIcon name="chevronDown" :size="10" class="effort__caret" />
    </button>
    <div v-if="open" class="effort-menu" role="menu">
      <button
        v-for="item in LEVELS"
        :key="item.value"
        type="button"
        role="menuitemradio"
        :aria-checked="modelValue === item.value"
        class="effort-menu__item"
        :class="{ 'is-on': modelValue === item.value }"
        @click="pick(item.value)"
      >
        <span class="effort-menu__label">{{ item.label }}</span>
        <span class="effort-menu__hint">{{ item.hint }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { ReasoningEffort } from '@superedu/sdk';
import AppIcon from '../primitives/AppIcon.vue';

const LEVELS: Array<{ value: ReasoningEffort; label: string; hint: string }> = [
  { value: 'low', label: '快速', hint: '少想几步，回得更快' },
  { value: 'medium', label: '均衡', hint: '速度和质量折中' },
  { value: 'high', label: '高推理', hint: '多想几步，复杂任务更稳' },
];

const props = withDefaults(defineProps<{ modelValue?: ReasoningEffort }>(), { modelValue: 'medium' });
const emit = defineEmits<{ 'update:modelValue': [value: ReasoningEffort]; open: [] }>();

const open = ref(false);
const rootEl = ref<HTMLElement | null>(null);
const label = computed(() => LEVELS.find((item) => item.value === props.modelValue)?.label ?? '均衡');

function toggle(): void {
  open.value = !open.value;
  if (open.value) emit('open');
}
function pick(next: ReasoningEffort): void {
  open.value = false;
  if (next !== props.modelValue) emit('update:modelValue', next);
}
/** 点别处收起；点本身则交给按钮的 click 处理 */
function onOutside(event: MouseEvent): void {
  if (!open.value) return;
  const el = rootEl.value;
  if (el && event.target instanceof Node && el.contains(event.target)) return;
  open.value = false;
}

onMounted(() => document.addEventListener('mousedown', onOutside));
onBeforeUnmount(() => document.removeEventListener('mousedown', onOutside));
</script>

<style scoped src="./reasoning-effort-menu.css"></style>