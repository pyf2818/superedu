<!--
  能力位路由：决定「哪类任务走哪个模型」。
  模型本身在供应商清单里管理（含生图模型），这里只做指派，不再重复填地址与密钥。
-->
<template>
  <section>
    <p class="set-lead">当前生效模型：{{ ctx.status.activeLabel }}。{{ ctx.status.hint }}</p>
    <CapabilityRouting
      :ctx="ctx"
      @save="(patch) => emit('save', patch)"
      @route-test="(capability) => emit('route-test', capability)"
    />
  </section>
</template>

<script setup lang="ts">
import CapabilityRouting from './CapabilityRouting.vue';
import type { SettingsContext } from '../types.ts';
import type { ModelCapability, SettingsPatch } from '@superedu/sdk';

const props = defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{
  save: [patch: SettingsPatch];
  'route-test': [capability: ModelCapability];
}>();

// props 由模板使用（ctx），这里显式引用一次，避免被误读成未使用
void props;
</script>