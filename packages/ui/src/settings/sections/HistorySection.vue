<!-- 版本与回滚：每次保存/密钥变更都留档；回滚只恢复偏好，密钥不吃回滚 -->
<template>
  <section>
    <h2 class="set-h2">版本与回滚</h2>
    <p class="set-lead">设置改动按账号留档（最近 {{ ctx.versions.length }} 条），改错了可以回到任意一版。</p>
    <PrefsHistory :versions="ctx.versions" :busy="ctx.busy" @rollback="(v) => emit('rollback', v)" />
    <p class="set-note">密钥不在历史里：回滚后模型仍用当前密钥，连通性请在「模型与算力」里重新测一次。</p>
  </section>
</template>

<script setup lang="ts">
import PrefsHistory from '../PrefsHistory.vue';
import type { SettingsContext } from '../types.ts';

defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{ rollback: [version: number] }>();
</script>