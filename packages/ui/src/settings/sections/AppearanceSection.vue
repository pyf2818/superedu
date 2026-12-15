<!-- 外观：主题三态 + 一块就地预览。预览用真实令牌画，不另外画一套假配色 -->
<template>
  <section>
    <h2 class="set-h2">外观与主题</h2>
    <p class="set-lead">主题切换同时写入本机存储与账户偏好：本机立即生效，换设备登录也保持一致。</p>

    <div class="set-group">
      <SettingsRow title="主题" desc="跟随系统时，操作系统切换深浅色会即时跟随。">
        <div class="set-seg">
          <button v-for="item in MODES" :key="item.value" type="button"
            :class="{ 'is-on': ctx.themeMode === item.value }" @click="emit('theme', item.value)">{{ item.label }}</button>
        </div>
      </SettingsRow>
      <SettingsRow title="当前生效" :desc="'偏好 ' + ctx.themeMode + '，实际渲染 ' + (ctx.resolved === 'dark' ? '深色' : '浅色') + '。'">
        <span class="set-row__v">{{ ctx.resolved }}</span>
      </SettingsRow>
    </div>

    <p class="set-h3">预览</p>
    <div class="preview">
      <div class="preview__bar"><i /><i /><i /><span>预览 · 教学 Agent</span></div>
      <div class="preview__body">
        <p class="preview__bubble">帮我把这节课的教案改成 45 分钟两课时</p>
        <p class="preview__tool">▸ doc.write — 正在生成教案（L1 工作区写入）</p>
        <p class="preview__line">⎿ 已写入 artifacts/lesson-plan.md · 1.2 KB</p>
      </div>
    </div>
    <p class="set-note">预览里的颜色、边框、圆角都来自当前主题令牌；切主题时它跟着一起变，不需要刷新。</p>

    <h2 class="set-h2">壁纸</h2>
    <WallpaperPicker :ctx="ctx" @save="(patch) => emit('save', patch)" />
  </section>
</template>

<script setup lang="ts">
import SettingsRow from '../SettingsRow.vue';
import WallpaperPicker from './WallpaperPicker.vue';
import type { SettingsContext } from '../types.ts';
import type { ThemeMode } from '../../theme/useTheme.ts';
import type { SettingsPatch } from '@superedu/sdk';

const props = defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{ theme: [mode: ThemeMode]; save: [patch: SettingsPatch] }>();
void props;

const MODES: Array<{ value: ThemeMode; label: string }> = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' },
];
</script>

<style scoped>
.preview { border: 1px solid var(--color-border); border-radius: var(--radius-lg); background: var(--color-surface); overflow: hidden; }
.preview__bar { display: flex; align-items: center; gap: 5px; padding: 8px 10px; border-bottom: 1px solid var(--color-border); background: var(--color-bg-elevated); }
.preview__bar i { width: 8px; height: 8px; border-radius: 50%; background: var(--color-border-strong); }
.preview__bar span { margin-left: 6px; font-size: 10px; color: var(--color-text-tertiary); }
.preview__body { display: grid; gap: 6px; padding: 12px 14px 16px; background: var(--color-bg); }
.preview__bubble { margin: 0; justify-self: end; max-width: 80%; padding: 6px 10px; border-radius: var(--radius-md);
  background: var(--color-primary-soft); color: var(--color-text-primary); font-size: var(--font-size-xs); }
.preview__tool { margin: 0; font-family: var(--font-family-mono); font-size: 10px; color: var(--color-text-secondary); }
.preview__line { margin: 0 0 0 10px; font-size: 10px; color: var(--color-text-tertiary); }
</style>