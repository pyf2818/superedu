<!-- 壁纸：预设渐变 + 自定义图片 + 遮罩浓度。预设来自共享定义，用户不能注入任意 CSS -->
<template>
  <SettingsRow
    title="壁纸"
    desc="壁纸跟随账号偏好保存，换设备登录同样生效。遮罩越重，前景文字越清楚。"
    stack
  >
    <div class="wp-presets">
      <button
        v-for="item in WALLPAPER_PRESETS"
        :key="item.id"
        type="button"
        class="wp-preset"
        :class="{ 'is-on': mode === 'preset' && preset === item.id }"
        :disabled="ctx.busy"
        @click="choosePreset(item.id)"
      >
        <span class="wp-swatch" :style="item.css ? { background: item.css } : {}" />
        {{ item.label }}
      </button>
    </div>

    <label class="wp-lab">
      自定义图片地址
      <input v-model="url" class="set-field set-field--wide" placeholder="https://…/wallpaper.png 或 data:image/png;base64,…" />
    </label>

    <label class="wp-lab">
      遮罩浓度 {{ dim }}%
      <input v-model.number="dim" type="range" min="0" max="100" step="5" />
    </label>

    <div class="wp-acts">
      <AppButton size="sm" :disabled="ctx.busy" @click="save">保存壁纸</AppButton>
      <AppButton size="sm" variant="outline" :disabled="ctx.busy" @click="clear">恢复纯色</AppButton>
    </div>
  </SettingsRow>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { WALLPAPER_PRESETS, type SettingsPatch, type WallpaperPref } from '@superedu/sdk';
import AppButton from '../../primitives/AppButton.vue';
import SettingsRow from '../SettingsRow.vue';
import type { SettingsContext } from '../types.ts';

const props = defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{ save: [patch: SettingsPatch] }>();

const current = (): WallpaperPref => props.ctx.prefs.appearance?.wallpaper
  ?? { mode: 'none', preset: 'none', url: '', dim: 30 };

const mode = ref<WallpaperPref['mode']>(current().mode);
const preset = ref(current().preset);
const url = ref(current().url);
const dim = ref(current().dim);

watch(() => props.ctx.prefs.appearance, () => {
  const next = current();
  mode.value = next.mode;
  preset.value = next.preset;
  url.value = next.url;
  dim.value = next.dim;
});

function choosePreset(id: string): void {
  mode.value = 'preset';
  preset.value = id;
}

function save(): void {
  emit('save', {
    appearance: {
      wallpaper: {
        mode: mode.value,
        preset: preset.value,
        url: url.value.trim(),
        dim: dim.value,
      },
    },
  });
}

function clear(): void {
  mode.value = 'none';
  preset.value = 'none';
  url.value = '';
  emit('save', { appearance: { wallpaper: { mode: 'none', preset: 'none', url: '', dim: dim.value } } });
}
</script>

<style scoped>
.wp-presets { display: flex; gap: var(--space-2); flex-wrap: wrap; }
.wp-preset { display: flex; align-items: center; gap: 6px; padding: 4px 10px; font-size: var(--font-size-xs);
  border: 1px solid var(--color-border); border-radius: var(--radius-full, 999px);
  background: transparent; color: var(--color-text-secondary); cursor: pointer; }
.wp-preset.is-on { border-color: var(--color-primary); color: var(--color-primary); }
.wp-swatch { width: 14px; height: 14px; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); }
.wp-lab { display: grid; gap: 4px; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.wp-acts { display: flex; gap: var(--space-2); }
</style>
