<!--
  模型未就绪提醒：不再占着正文顶部，改成右下角常驻小窗，随时能看到、能关掉、能一键去配。
  数据来自 /health 的 modelState（服务端唯一事实），失败时按「未就绪」处理并说明是探测失败。
-->
<template>
  <div v-if="!ready && !dismissed" class="dock" role="status">
    <span class="dock__dot" aria-hidden="true"></span>
    <div class="dock__text">
      <strong>尚未配置可用模型</strong>
      <span>{{ shortHint }}</span>
    </div>
    <a v-if="href" class="dock__link" :href="href" @click="dismissed = true">去配置</a>
    <button type="button" class="dock__close" title="先关掉" @click="dismissed = true">
      <AppIcon name="close" :size="12" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api } from '@superedu/sdk';
import AppIcon from '../primitives/AppIcon.vue';

interface HealthShape { modelState?: { ready?: boolean; hint?: string } }

const props = withDefaults(defineProps<{ settingsPath?: string }>(), { settingsPath: '/settings?section=providers' });

const ready = ref(true);
const hint = ref('');
const dismissed = ref(false);

/** 应用是 hash 路由：必须拼成 #/settings?...，直接写 /settings 会整页跳出路由、落回默认页 */
const href = computed(() => {
  const raw = props.settingsPath?.trim();
  if (!raw) return '';
  return raw.startsWith('#') ? raw : '#' + raw;
});

/** 小窗里只放一句能行动的提示，完整原因留给设置页 */
const shortHint = computed(() => {
  if (hint.value.includes('探测失败')) return '读不到模型状态，请确认后端已启动';
  return '任务暂时无法真正执行，去设置里填模型地址与密钥';
});

onMounted(async () => {
  try {
    const health = await api.get<HealthShape>('/health');
    ready.value = health.modelState?.ready === true;
    hint.value = health.modelState?.hint || '';
  } catch {
    ready.value = false;
    hint.value = '无法读取模型状态（/health 探测失败），请确认后端服务已启动。';
  }
});
</script>

<style scoped>
.dock {
  position: fixed; right: var(--space-5); bottom: var(--space-5); z-index: var(--z-toast, 60);
  display: flex; align-items: center; gap: 10px; max-width: min(360px, calc(100vw - 32px));
  padding: 10px 10px 10px 12px; border-radius: 12px;
  background: var(--color-bg-elevated, var(--color-surface));
  border: 1px solid color-mix(in srgb, var(--color-warning, #faad14) 42%, var(--color-border, #d9d9d9));
  box-shadow: var(--shadow-pop);
  font-size: var(--font-size-xs);
}
.dock__dot { width: 8px; height: 8px; flex: none; border-radius: var(--radius-full); background: var(--color-warning, #faad14); box-shadow: 0 0 0 4px var(--color-warning-soft, #fff7e6); }
.dock__text { display: grid; gap: 1px; min-width: 0; }
.dock__text strong { font-size: var(--font-size-xs); color: var(--color-text-primary); font-weight: 600; }
.dock__text span { color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dock__link { flex: none; color: var(--color-primary); text-decoration: none; font-weight: 500; }
.dock__close { display: grid; place-items: center; width: 20px; height: 20px; flex: none; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--color-text-tertiary); cursor: pointer; }
.dock__close:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
/* 窄屏只留一条：「模型未配置 ×」，不压住输入框右下角的发送按钮 */
@media (max-width: 720px) {
  .dock { right: var(--space-3); bottom: var(--space-3); max-width: 190px; padding: 8px 8px 8px 10px; }
  .dock__text span, .dock__link { display: none; }
}
</style>