<!-- 赛事库浮层：不用先跟 Agent 聊也能把能报的比赛看全；从对话页挪出来，不再占据中间那一列 -->
<template>
  <div class="libmodal" role="dialog" aria-label="赛事库" @click.self="emit('close')">
    <div class="libmodal__box">
      <header class="libmodal__head">
        <strong>赛事库</strong>
        <button type="button" class="libmodal__x" title="关闭赛事库" @click="emit('close')">×</button>
      </header>
      <div class="libmodal__body">
        <CompetitionLibrary @ask="(text: string) => emit('ask', text)" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import CompetitionLibrary from './CompetitionLibrary.vue';

const emit = defineEmits<{ close: []; ask: [text: string] }>();
</script>

<style scoped>
.libmodal { position: fixed; inset: 0; z-index: var(--z-modal, 400); display: grid; place-items: center; padding: 24px; background: var(--color-mask); }
.libmodal__box {
  width: min(1080px, 100%); max-height: min(86vh, 820px); display: flex; flex-direction: column;
  border: 1px solid var(--color-border); border-radius: var(--radius-lg);
  background: var(--color-bg-elevated); box-shadow: var(--shadow-pop); overflow: hidden;
}
.libmodal__head { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid var(--color-border); font-size: var(--font-size-sm); }
.libmodal__x { padding: 0 6px; font-size: 18px; line-height: 1; color: var(--color-text-tertiary); background: transparent; border: 0; cursor: pointer; }
.libmodal__x:hover { color: var(--color-text-primary); }
.libmodal__body { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 12px 16px 16px; }
</style>