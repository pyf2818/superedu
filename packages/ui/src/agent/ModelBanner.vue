<!--
  模型未就绪横幅：产品不自带模型，没配就不让人对着一个「跑不出结论」的输入框发呆。
  数据来自 /health 的 modelState（服务端唯一事实），失败时按「未就绪」处理并说明是探测失败。
-->
<template>
  <div v-if="!ready" class="model-banner" role="status">
    <strong class="model-banner__title">尚未配置可用模型</strong>
    <span class="model-banner__text">{{ hint }}</span>
    <a v-if="settingsPath" class="model-banner__link" :href="settingsPath">去设置 →</a>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { api } from '@superedu/sdk';

interface HealthShape { modelState?: { ready?: boolean; hint?: string } }

const props = withDefaults(defineProps<{ settingsPath?: string }>(), { settingsPath: '' });
const ready = ref(true);
const hint = ref('');

onMounted(async () => {
  try {
    const health = await api.get<HealthShape>('/health');
    ready.value = health.modelState?.ready === true;
    hint.value = health.modelState?.hint || '请到设置页填写模型名与接口地址，保存后重启后端服务。';
  } catch {
    ready.value = false;
    hint.value = '无法读取模型状态（/health 探测失败），请确认后端服务已启动。';
  }
});

void props;
</script>

<style scoped>
.model-banner {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  margin: 0 0 12px; padding: 10px 14px; border-radius: 10px;
  background: var(--color-warning-soft, #fff7e6); color: var(--color-text-primary);
  border: 1px solid var(--color-warning-border, #ffd591); font-size: var(--font-size-sm);
}
.model-banner__title { font-weight: 600; }
.model-banner__text { color: var(--color-text-secondary); }
.model-banner__link { margin-left: auto; color: var(--color-accent); text-decoration: none; }
</style>