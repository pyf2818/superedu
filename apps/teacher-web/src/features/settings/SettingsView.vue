<!-- 设置：独立窗口页（不经工作台侧栏），所有基础设置项按分区收在这里；支持 ?section= 直达某个分区 -->
<template>
  <SettingsWindow v-if="ctx" :ctx="ctx" :initial="initial" @save="save" @theme="changeTheme" @key="changeKey" @test="test"
    @image-key="changeImageKey" @image-test="testImage" @route-test="testRoute" @diagnose="diagnose"
    @rollback="rollback" @logout-all="logoutAll" @sign-out="leave" @close="close" @open-window="openWindow" />
  <div v-else class="boot">正在读取设置…</div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { SettingsWindow, type SettingsSectionKey } from '@superedu/ui';
import { useSettingsScreen } from './useSettingsScreen.ts';

const { ctx, save, changeTheme, changeKey, test, changeImageKey, testImage, testRoute, diagnose, rollback, logoutAll, leave, close, openWindow } = useSettingsScreen();

/** 模型未配置提醒里的「去配置」带 ?section=providers，进来就直接落在模型与算力，不用再找一遍 */
const SECTION_KEYS: SettingsSectionKey[] = ['general', 'profile', 'appearance', 'providers', 'notify', 'privacy', 'account', 'history', 'about'];
const route = useRoute();
const initial = computed<SettingsSectionKey>(() => {
  const raw = String(route.query.section ?? '').trim();
  return (SECTION_KEYS as string[]).includes(raw) ? (raw as SettingsSectionKey) : 'general';
});
</script>

<style scoped>
.boot { display: grid; place-items: center; min-height: 100vh; color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
</style>