/**
 * 教学空间：只有一个「知识库」模块（资料、检索、产物、专业与课程都在这页里），
 * 不再并列三四个互相重复的标签；旧路径全部重定向过来，深链不会 404。
 */
<template>
  <div class="space">
    <div class="space__body">
      <RouterView />
    </div>
  </div>
</template>

<script setup lang="ts">
import { RouterView } from 'vue-router';
</script>

<style scoped>
.space { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.space__body { flex: 1 1 auto; min-height: 0; overflow: hidden; }
</style>
