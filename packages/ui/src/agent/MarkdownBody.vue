<!-- 正文渲染：模型回答、产物摘要、说明文字都走这里，保证同一套排版 -->
<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div class="md" v-html="html" />
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { renderMarkdown } from './markdown.ts';

const props = defineProps<{ text: string }>();
// 流式输出时每个 token 都全量重解析 markdown 是 O(n²)：节流到约 80ms 一次，最后一块由定时器补齐
const html = ref(renderMarkdown(props.text));
let lastAt = 0;
let timer: number | undefined;
watch(() => props.text, (text) => {
  const now = Date.now();
  if (now - lastAt >= 80) {
    lastAt = now;
    html.value = renderMarkdown(text);
    return;
  }
  if (timer !== undefined) return;
  timer = window.setTimeout(() => {
    timer = undefined;
    lastAt = Date.now();
    html.value = renderMarkdown(props.text);
  }, 80);
});
onBeforeUnmount(() => { if (timer !== undefined) window.clearTimeout(timer); });
</script>

<style scoped src="./markdown-body.css"></style>