<!-- 设置：独立窗口页（不经工作台侧栏），所有基础设置项按分区收在这里 -->
<template>
  <SettingsWindow v-if="ctx" :ctx="ctx" @save="save" @theme="changeTheme" @key="changeKey" @test="test"
    @image-key="changeImageKey" @image-test="testImage" @route-test="testRoute" @diagnose="diagnose"
    @rollback="rollback" @logout-all="logoutAll" @sign-out="leave" @close="close" @open-window="openWindow" />
  <div v-else class="boot">正在读取设置…</div>
</template>

<script setup lang="ts">
import { SettingsWindow } from '@superedu/ui';
import { useSettingsScreen } from './useSettingsScreen.ts';

const { ctx, save, changeTheme, changeKey, test, changeImageKey, testImage, testRoute, diagnose, rollback, logoutAll, leave, close, openWindow } = useSettingsScreen();
</script>

<style scoped>
.boot { display: grid; place-items: center; min-height: 100vh; color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
</style>