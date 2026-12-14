<template>
  <AuthCard
    mark="管"
    title="教学工作站 · 管理端"
    subtitle="治理看板、组织成员、内容安全与审计留痕"
    :demo-accounts="DEMO_ACCOUNTS"
    demo-note="本端只对管理与审计角色开放；教师与学生的自助注册只在教师端/学生端开放。"
    account-placeholder="例如 admin.ict"
    :busy="busy"
    :error="authError"
    @login="onLogin"
  />
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AuthCard } from '@superedu/ui';
import { DEMO_ACCOUNTS, authError, signIn } from './auth.ts';

const busy = ref(false);

async function onLogin(payload: { account: string; password: string }): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    await signIn(payload.account, payload.password);
  } finally {
    busy.value = false;
  }
}
</script>