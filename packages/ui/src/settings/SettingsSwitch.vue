<!-- 开关：用 button[role=switch] 而不是假 div，键盘可聚焦、状态可被读屏读出 -->
<template>
  <button
    type="button"
    role="switch"
    class="set-switch"
    :class="{ 'is-on': modelValue }"
    :aria-checked="modelValue"
    :aria-label="label"
    :disabled="disabled"
    @click="emit('update:modelValue', !modelValue)"
  />
</template>

<script setup lang="ts">
withDefaults(defineProps<{ modelValue: boolean; label: string; disabled?: boolean }>(), { disabled: false });
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
</script>