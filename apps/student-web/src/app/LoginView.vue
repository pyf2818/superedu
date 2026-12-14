<template>
  <AuthCard
    mark="学"
    title="教学工作站 · 学生端"
    subtitle="登录后能看到教师公开的资料，以及自己上传的学习材料"
    :demo-accounts="DEMO_ACCOUNTS"
    demo-note="教师请用教师端登录；管理与审计账号请用管理端登录。"
    account-placeholder="例如 lin.student"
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
import { ref } from 'vue';
import { AuthCard } from '@superedu/ui';
import type { RegisterInput } from '@superedu/sdk';
import { DEMO_ACCOUNTS, REGISTER_ROLE, authError, authNotice, enterAsGuest, signIn, signUp } from './auth.ts';

const busy = ref(false);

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