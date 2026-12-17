<!--
  顶部错误条：提交失败、审批失败、事件流断线都挂在这里。
  它渲染在工作台正文的最上方（不随对话内容分支切换而消失），
  所以失败时用户一定看得到原因，也能在这里直接重连。
-->
<template>
  <div v-if="message" class="errbar" role="alert">
    <span class="errbar__text">{{ message }}</span>
    <button v-if="reconnectable" type="button" class="errbar__btn" :disabled="busy" @click="$emit('reconnect')">重新连接</button>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  /** 错误文案：为空时不渲染（成功路径不留残条） */
  message?: string;
  /** 是否给出「重新连接」入口（事件流断了才给） */
  reconnectable?: boolean;
  busy?: boolean;
}>(), {
  message: '',
  reconnectable: false,
  busy: false,
});

defineEmits<{ reconnect: [] }>();
</script>

<style scoped>
.errbar {
  position: sticky; top: 0; z-index: 2;
  display: flex; align-items: center; gap: var(--space-2);
  margin: 0 auto var(--space-2); max-width: 760px;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-danger); border-radius: var(--radius-sm);
  background: var(--color-code-bg); color: var(--color-danger);
  font-size: var(--font-size-sm); line-height: 1.5;
}
.errbar__text { flex: 1; min-width: 0; }
.errbar__btn {
  flex: none; padding: 2px 10px; border: 1px solid currentColor; border-radius: var(--radius-sm);
  background: transparent; color: inherit; font-size: var(--font-size-xs); cursor: pointer;
}
.errbar__btn:hover { background: var(--color-surface-hover); }
.errbar__btn:disabled { opacity: .6; cursor: progress; }
</style>
