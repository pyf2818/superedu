<template>
  <AuthCard
    mark="管"
    title="教学工作站 · 管理端"
    subtitle="治理 · 成员 · 审计"
    :demo-accounts="demoAccounts"
    :busy="busy"
    :error="authError"
    @login="onLogin"
  />
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { AuthCard } from '@superedu/ui';
import { demoAccounts, loadDemoAccounts, authError, signIn } from './auth.ts';

const busy = ref(false);

onMounted(() => { void loadDemoAccounts(); });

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