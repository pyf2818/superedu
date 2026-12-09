<template>
  <div class="login">
    <form class="login__card" @submit.prevent="submit">
      <div class="login__brand">
        <span class="login__mark">学</span>
        <div>
          <p class="login__title">教学工作站 · 学生端</p>
          <p class="login__sub">登录后只能看到教师公开的资料与自己的上传</p>
        </div>
      </div>

      <label class="field">
        <span class="field__label">学号 / 账号</span>
        <input v-model.trim="account" class="field__input" type="text" autocomplete="username" placeholder="例如 lin.student" />
      </label>
      <label class="field">
        <span class="field__label">口令</span>
        <input v-model="password" class="field__input" type="password" autocomplete="current-password" placeholder="演示口令见下方" />
      </label>

      <p v-if="authError" class="login__error">{{ authError }}</p>

      <AppButton variant="primary" :disabled="busy" @click="submit">{{ busy ? '正在登录…' : '登录' }}</AppButton>

      <div class="login__hint">
        <p class="login__hint-title">演示账号（校内试点）</p>
        <p v-for="item in DEMO_ACCOUNTS" :key="item.account" class="login__hint-line">
          <code>{{ item.account }}</code> / <code>{{ item.password }}</code> — {{ item.label }}
        </p>
        <p class="login__hint-note">教师请用教师端登录；管理与审计账号请用管理端登录。</p>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AppButton } from '@superedu/ui';
import { authError, DEMO_ACCOUNTS, signIn } from './auth.ts';

const account = ref('');
const password = ref('');
const busy = ref(false);

async function submit(): Promise<void> {
  if (busy.value || !account.value || !password.value) return;
  busy.value = true;
  try {
    await signIn(account.value, password.value);
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.login { display: grid; place-items: center; min-height: 100vh; padding: var(--space-6); background: var(--color-bg); }
.login__card {
  width: min(420px, 100%); display: grid; gap: var(--space-4);
  padding: var(--space-6); border: 1px solid var(--color-border);
  border-radius: var(--radius-lg); background: var(--color-surface);
  box-shadow: var(--shadow-md, 0 12px 32px rgb(0 0 0 / 8%));
}
.login__brand { display: flex; align-items: center; gap: var(--space-3); }
.login__mark {
  display: grid; place-items: center; width: 36px; height: 36px; border-radius: var(--radius-md);
  background: var(--color-primary-soft); color: var(--color-primary); font-weight: var(--font-weight-medium);
}
.login__title { font-size: var(--font-size-lg); color: var(--color-text-primary); }
.login__sub { font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.field { display: grid; gap: var(--space-1); }
.field__label { font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.field__input {
  height: var(--button-height-md); padding: 0 var(--space-3); font-size: var(--font-size-base);
  color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border-strong);
  border-radius: var(--button-radius);
}
.field__input:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 1px; }
.login__error { font-size: var(--font-size-sm); color: var(--color-red-500); }
.login__hint { border-top: 1px dashed var(--color-border); padding-top: var(--space-3); display: grid; gap: var(--space-1); }
.login__hint-title { font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.login__hint-line { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.login__hint-line code { color: var(--color-text-secondary); }
.login__hint-note { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>