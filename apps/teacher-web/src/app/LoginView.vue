<template>
  <AuthCard
    mark="教"
    title="教学工作站 · 教师端"
    subtitle="备课 · 教学 · 竞赛"
    :demo-accounts="demoAccounts"
    :roles="[REGISTER_ROLE]"
    allow-register
    allow-guest
    :busy="busy"
    :error="authError"
    :notice="authNotice"
    @login="onLogin"
    @register="onRegister"
    @guest="onGuest"
  />
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { AuthCard } from '@superedu/ui';
import type { RegisterInput } from '@superedu/sdk';
import { demoAccounts, loadDemoAccounts, REGISTER_ROLE, authError, authNotice, enterAsGuest, signIn, signUp } from './auth.ts';

const busy = ref(false);

onMounted(() => { void loadDemoAccounts(); });

async function run(task: () => Promise<boolean>): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    await task();
  } finally {
    busy.value = false;
  }
}

const onLogin = (payload: { account: string; password: string }): Promise<void> =>
  run(() => signIn(payload.account, payload.password));
const onRegister = (payload: RegisterInput): Promise<void> => run(() => signUp(payload));
const onGuest = (): Promise<void> => run(enterAsGuest);
</script>