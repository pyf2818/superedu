<!-- 隐私与数据：可见性由服务端在检索阶段过滤，这里只决定「你自己愿不愿意公开」 -->
<template>
  <section>
    <h2 class="set-h2">隐私与数据</h2>
    <p class="set-lead">知识库与广场的可见性由服务端在检索阶段过滤；这里的开关只影响你自己的发布与订阅行为。</p>

    <div class="set-group">
      <SettingsRow v-for="item in ITEMS" :key="item.key" :title="item.label" :desc="item.desc">
        <SettingsSwitch :model-value="ctx.prefs.privacy[item.key]" :label="item.label" :disabled="ctx.busy"
          @update:model-value="(v) => toggle(item.key, v)" />
      </SettingsRow>
    </div>

    <p class="set-note">诊断信息只包含运行耗时、失败码与工具名，不含对话正文、文件内容与密钥；上传与否由你决定。</p>
  </section>
</template>

<script setup lang="ts">
import SettingsRow from '../SettingsRow.vue';
import SettingsSwitch from '../SettingsSwitch.vue';
import type { SettingsContext } from '../types.ts';
import type { PrivacyPref, SettingsPatch } from '@superedu/sdk';

const props = defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{ save: [patch: SettingsPatch] }>();

/** 与通知同理：补全结构再上行，服务端只覆盖对应字段 */
function toggle(key: keyof PrivacyPref, value: boolean): void {
  emit('save', { privacy: { ...props.ctx.prefs.privacy, [key]: value } });
}

const ITEMS: Array<{ key: keyof PrivacyPref; label: string; desc: string }> = [
  { key: 'plazaPublishPublic', label: '发布到广场默认公开', desc: '关闭后发布默认仅自己可见，需要时再单独设为公开。' },
  { key: 'kbPublicRead', label: '我的知识库允许公开阅读', desc: '关闭后只有你自己（与被授权成员）能检索到你的库。' },
  { key: 'sendDiagnostics', label: '发送诊断信息', desc: '用于排查「为什么这次失败了」，不含正文与密钥。' },
];
</script>