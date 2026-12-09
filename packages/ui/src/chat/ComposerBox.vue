<template>
  <div class="composer">
    <textarea
      ref="inputEl"
      class="composer__input"
      :value="modelValue"
      :placeholder="placeholder"
      rows="3"
      @input="onInput"
      @keydown.ctrl.enter.prevent="submit"
      @keydown.meta.enter.prevent="submit"
    />
    <div class="composer__bar">
      <div class="composer__left"><slot name="left" /></div>
      <div class="composer__chips"><slot name="chips" /></div>
      <button class="composer__send" type="button" :disabled="!modelValue.trim()" title="发送（Ctrl+Enter）" @click="submit">
        <AppIcon name="send" :size="18" />
      </button>
    </div>
  </div>
  <div v-if="$slots.footer" class="composer__footer"><slot name="footer" /></div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import AppIcon from '../primitives/AppIcon.vue';

const props = withDefaults(defineProps<{ modelValue: string; placeholder?: string }>(), {
  placeholder: '描述你要完成的任务，或输入 / 选择技能、知识库…',
});
const emit = defineEmits<{ 'update:modelValue': [value: string]; submit: [value: string] }>();

const inputEl = ref<HTMLTextAreaElement | null>(null);

function onInput(event: Event): void {
  emit('update:modelValue', (event.target as HTMLTextAreaElement).value);
}
function submit(): void {
  const value = props.modelValue.trim();
  if (!value) return;
  emit('submit', value);
}
</script>

<style scoped>
.composer {
  position: relative; display: flex; flex-direction: column; min-height: var(--composer-min-height);
  padding: var(--composer-padding) 0 0;
  background: transparent; border: 0; border-top: 1px solid var(--color-border);
  border-radius: 0; box-shadow: none;
}
.composer:focus-within { border-top-color: var(--color-primary); box-shadow: none; }
.composer__input {
  flex: 1; min-height: 44px; border: 0; outline: 0; background: transparent;
  color: var(--color-text-primary); line-height: var(--line-height-base);
}
.composer__input::placeholder { color: var(--color-text-tertiary); }
.composer__bar { display: flex; align-items: center; gap: var(--space-2); padding-top: var(--space-2); flex-wrap: wrap; }
.composer__left { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; min-width: 0; }
.composer__chips { display: flex; align-items: center; gap: var(--space-2); margin-left: auto; flex-wrap: wrap; min-width: 0; }
.composer__send {
  display: grid; place-items: center; width: 40px; height: 40px; flex: none;
  border: 0; border-radius: var(--radius-full); background: var(--color-primary);
  color: var(--color-on-primary); cursor: pointer;
  transition: background var(--duration-fast) ease, opacity var(--duration-fast) ease;
}
.composer__send:hover { background: var(--color-primary-hover); }
.composer__send:disabled { opacity: .45; cursor: not-allowed; }
.composer__footer { margin-top: var(--space-2); display: flex; justify-content: space-between; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
