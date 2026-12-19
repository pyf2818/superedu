<template>
  <section>
    <h2 class="set-h2">我的画像</h2>
    <p class="set-lead">告诉各个 Agent 你教什么、学什么、关注什么。画像只作为背景，不会覆盖权限、任务要求与安全边界。</p>
    <div class="set-group">
      <SettingsRow title="注入 Agent 上下文" desc="关闭后仍保留画像，但后续新任务不携带这些内容。">
        <SettingsSwitch :model-value="form.enabled" label="画像注入" @update:model-value="form.enabled = $event" />
      </SettingsRow>
      <label class="set-lab profile-field">{{ ctx.prefs.role === 'teacher' ? '任教授课' : '修读课程' }}<textarea v-model="form.courses" rows="2" maxlength="500" placeholder="例如：Vue 前端开发、计算机网络" /></label>
      <label class="set-lab profile-field">专业 / 工作领域<textarea v-model="form.fields" rows="2" maxlength="300" placeholder="例如：软件技术、职业教育、行政办公" /></label>
      <label class="set-lab profile-field">关注方向<textarea v-model="form.interests" rows="2" maxlength="300" placeholder="例如：课堂互动、技能竞赛、学习效率" /></label>
      <label class="set-lab profile-field">当前目标<textarea v-model="form.goals" rows="2" maxlength="300" placeholder="例如：备好下周课程、建立错题复习计划" /></label>
      <label class="set-lab profile-field">个人简介<textarea v-model="form.bio" rows="4" maxlength="1000" placeholder="补充你希望的协作方式或其他背景" /></label>
    </div>
    <AppButton variant="soft" :disabled="ctx.busy" @click="save">保存画像</AppButton>
    <p class="set-note">请勿填写密码、密钥、证件号码等敏感信息。服务端会限制字段长度并过滤控制字符。</p>
  </section>
</template>
<script setup lang="ts">
import { reactive, watch } from 'vue';
import AppButton from '../../primitives/AppButton.vue';
import SettingsRow from '../SettingsRow.vue';
import SettingsSwitch from '../SettingsSwitch.vue';
import type { SettingsContext } from '../types.ts';
const props = defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{ save: [patch: { profile: SettingsContext['prefs']['profile'] }] }>();
const form = reactive({ ...props.ctx.prefs.profile });
watch(() => props.ctx.prefs.profile, (next) => Object.assign(form, next), { deep: true });
function save(): void { emit('save', { profile: { ...form } }); }
</script>
<style scoped>
.profile-field { padding: 10px 0; color: var(--color-text-secondary); }
.profile-field textarea { width: 100%; box-sizing: border-box; resize: vertical; padding: 9px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-bg); color: var(--color-text-primary); font: inherit; line-height: 1.6; }
</style>
