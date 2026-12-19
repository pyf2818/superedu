<template>
  <div class="auth">
    <div class="auth__card">
      <aside class="auth__brand">
        <span class="auth__mark">{{ mark }}</span>
        <div class="auth__head">
          <h1 class="auth__title">{{ title }}</h1>
          <p class="auth__sub">{{ subtitle }}</p>
        </div>
        <span class="auth__dot" aria-hidden="true" />
      </aside>

      <section class="auth__panel">
        <div v-if="allowRegister" class="auth__tabs" role="tablist">
          <button
            type="button" role="tab" class="auth__tab" :class="{ 'auth__tab--on': mode === 'login' }"
            :aria-selected="mode === 'login'" @click="mode = 'login'"
          >登录</button>
          <button
            type="button" role="tab" class="auth__tab" :class="{ 'auth__tab--on': mode === 'register' }"
            :aria-selected="mode === 'register'" @click="mode = 'register'"
          >注册</button>
        </div>

        <form class="auth__form" @submit.prevent="submit">
          <input
            v-model.trim="account" class="field" type="text" autocomplete="username"
            placeholder="账号" :aria-label="'账号'" />
          <input
            v-if="mode === 'register'" v-model.trim="name" class="field" type="text" autocomplete="name"
            placeholder="昵称（选填）" aria-label="昵称" />
          <input
            v-model="password" class="field" type="password" :autocomplete="mode === 'register' ? 'new-password' : 'current-password'"
            placeholder="口令" aria-label="口令" />

          <template v-if="mode === 'register'">
            <label class="auth__profileTitle">完善初期画像（选填）</label>
            <input v-model="profile.courses" class="field field--small" :aria-label="role === 'teacher' ? '任教授课' : '修读课程'" :placeholder="role === 'teacher' ? '任教授课，例如：Vue 前端开发' : '修读课程，例如：计算机网络'" />
            <input v-model="profile.fields" class="field field--small" aria-label="专业或工作领域" placeholder="专业 / 工作领域" />
            <input v-model="profile.interests" class="field field--small" aria-label="关注方向" placeholder="关注方向，例如：课堂互动、技能竞赛" />
            <textarea v-model="profile.goals" class="field auth__textarea" aria-label="当前目标" placeholder="当前目标（选填）" rows="2" />
          </template>

          <div v-if="mode === 'register' && roleChoices.length > 1" class="auth__chips">
            <button
              v-for="item in roleChoices" :key="item.value" type="button" class="auth__chip"
              :class="{ 'auth__chip--on': role === item.value }" @click="role = item.value"
            >{{ item.label }}</button>
          </div>

          <p v-if="localError || error" class="auth__msg auth__msg--err">{{ localError || error }}</p>
          <p v-else-if="notice" class="auth__msg">{{ notice }}</p>

          <button type="submit" class="auth__submit" :disabled="busy">
            {{ busy ? '···' : mode === 'register' ? '注册并进入' : '进入' }}
          </button>
        </form>

        <button v-if="allowGuest" type="button" class="auth__guest" :disabled="busy" @click="$emit('guest')">
          游客直达 <span aria-hidden="true">→</span>
        </button>

        <div v-if="mode === 'login' && demoAccounts.length" class="auth__demos">
          <button
            v-for="item in demoAccounts" :key="item.account" type="button" class="auth__demo" :disabled="busy"
            :title="item.account" @click="pickDemo(item)"
          >{{ item.label }}</button>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 登录 / 注册 / 游客入口的统一外壳：只管表单与提示，不发请求。
 * 会话状态留在各端 auth.ts 里——这个组件属于设计系统，不认识后端。
 */
import { computed, reactive, ref } from 'vue';
import type { RegisterInput, UserProfile } from '@superedu/sdk';

export interface AuthDemoAccount { account: string; label: string; /** 只有服务端开启演示开关时才下发；前端包本身不带口令 */ password?: string }

const props = withDefaults(defineProps<{
  mark: string;
  title: string;
  subtitle: string;
  demoAccounts: AuthDemoAccount[];
  demoTip?: string;
  demoNote?: string;
  allowRegister?: boolean;
  allowGuest?: boolean;
  busy?: boolean;
  error?: string;
  notice?: string;
  accountPlaceholder?: string;
  passwordMin?: number;
  passwordMax?: number;
  /** 本端开放注册的角色：只给一个就隐藏身份选择（教师端只注册教师、学生端只注册学生） */
  roles?: Array<'teacher' | 'student'>;
}>(), {
  allowRegister: false,
  allowGuest: false,
  busy: false,
  error: '',
  notice: '',
  roles: () => ['teacher', 'student'],
});

const emit = defineEmits<{
  login: [payload: { account: string; password: string }];
  register: [payload: RegisterInput];
  guest: [];
}>();

type Role = 'teacher' | 'student';
const mode = ref<'login' | 'register'>('login');
const account = ref('');
const password = ref('');
const name = ref('');
const role = ref<Role>(props.roles[0] ?? 'student');
const profile = reactive<UserProfile>({ courses: '', fields: '', interests: '', goals: '', bio: '' });
const localError = ref('');

const roleChoices = computed<Array<{ value: Role; label: string }>>(() =>
  props.roles.map((value) => ({ value, label: value === 'teacher' ? '我是教师' : '我是学生' })),
);

function pickDemo(item: AuthDemoAccount): void {
  if (props.busy) return;
  localError.value = '';
  account.value = item.account;
  if (item.password) {
    password.value = item.password;
    emit('login', { account: item.account, password: item.password });
    return;
  }
  password.value = '';
}

function submit(): void {
  if (props.busy) return;
  localError.value = '';
  if (!account.value || !password.value) {
    localError.value = '填一下账号和口令';
    return;
  }
  if (mode.value === 'login') {
    emit('login', { account: account.value, password: password.value });
    return;
  }
  emit('register', { account: account.value, password: password.value, name: name.value || account.value, role: role.value, profile: { ...profile } });
}
</script>

<style scoped>
.auth {
  position: relative; display: grid; place-items: center; min-height: 100vh; padding: 28px;
  background: var(--color-bg); overflow: hidden;
}
.auth::before {
  content: ''; position: absolute; inset: -25%; pointer-events: none;
  background:
    radial-gradient(720px 480px at 12% 18%, color-mix(in srgb, var(--color-primary) 26%, transparent), transparent 70%),
    radial-gradient(560px 420px at 88% 84%, color-mix(in srgb, var(--color-primary) 20%, transparent), transparent 70%),
    radial-gradient(420px 320px at 70% 8%, color-mix(in srgb, var(--color-primary) 12%, transparent), transparent 70%);
  filter: blur(6px);
}
.auth__card {
  position: relative; width: min(860px, 100%); display: grid; grid-template-columns: 1.02fr 0.98fr;
  border: 1px solid var(--color-border); border-radius: 26px; overflow: hidden;
  background: color-mix(in srgb, var(--color-surface) 90%, transparent);
  backdrop-filter: blur(18px);
  box-shadow: 0 28px 70px rgb(0 0 0 / 16%), 0 2px 6px rgb(0 0 0 / 6%);
}
.auth__brand {
  position: relative; display: flex; flex-direction: column; justify-content: space-between; gap: 28px;
  padding: 44px 40px; color: #fff;
  background:
    radial-gradient(120% 90% at 100% 0%, rgb(255 255 255 / 16%), transparent 60%),
    linear-gradient(155deg, var(--color-primary) 0%, color-mix(in srgb, var(--color-primary) 62%, #101428) 100%);
}
.auth__mark {
  display: grid; place-items: center; width: 46px; height: 46px; border-radius: 14px;
  font-size: 22px; font-weight: 600; letter-spacing: 1px;
  background: rgb(255 255 255 / 16%); border: 1px solid rgb(255 255 255 / 28%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 30%);
  backdrop-filter: blur(8px);
}
.auth__title { margin: 0; font-size: 26px; line-height: 1.25; font-weight: 650; letter-spacing: .5px; }
.auth__sub { margin: 8px 0 0; font-size: 13px; line-height: 1.6; color: rgb(255 255 255 / 72%); }
.auth__dot {
  align-self: flex-start; width: 26px; height: 3px; border-radius: 999px; background: rgb(255 255 255 / 45%);
}
.auth__panel { display: grid; gap: 14px; align-content: center; padding: 40px 36px; }

.auth__tabs {
  display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px;
  border-radius: 14px; background: color-mix(in srgb, var(--color-text-primary) 6%, transparent);
}
.auth__tab {
  height: 34px; border: 0; border-radius: 10px; background: transparent; cursor: pointer;
  color: var(--color-text-secondary); font-size: 13px; font-weight: 500; transition: background .18s, color .18s, box-shadow .18s;
}
.auth__tab--on {
  background: var(--color-surface); color: var(--color-text-primary);
  box-shadow: 0 1px 3px rgb(0 0 0 / 10%), 0 1px 0 rgb(255 255 255 / 50%) inset;
}

.auth__form { display: grid; gap: 10px; }
.field {
  width: 100%; height: 46px; box-sizing: border-box; padding: 0 14px;
  font-size: 14px; color: var(--color-text-primary);
  background: color-mix(in srgb, var(--color-surface) 82%, var(--color-bg));
  border: 1px solid var(--color-border); border-radius: 12px;
  transition: border-color .18s, box-shadow .18s, background .18s;
}
.field::placeholder { color: var(--color-text-tertiary); }
.field:hover { border-color: var(--color-border-strong); }
.field:focus {
  outline: none; border-color: var(--color-primary); background: var(--color-surface);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--color-primary) 16%, transparent);
}
.auth__profileTitle { margin: 4px 0 0; font-size: 12px; color: var(--color-text-secondary); }
.field--small { height: 38px; font-size: 12px; }
.auth__textarea { height: auto; min-height: 48px; padding: 9px 14px; resize: vertical; font-family: inherit; }
.auth__chips { display: flex; gap: 8px; }
.auth__chip {
  flex: 1; height: 36px; border-radius: 10px; cursor: pointer; font-size: 13px;
  border: 1px solid var(--color-border); background: transparent; color: var(--color-text-secondary);
  transition: border-color .18s, color .18s, background .18s;
}
.auth__chip--on {
  border-color: color-mix(in srgb, var(--color-primary) 55%, transparent);
  color: var(--color-primary); background: color-mix(in srgb, var(--color-primary) 10%, transparent);
}
.auth__msg { margin: 2px 0 0; font-size: 12.5px; line-height: 1.5; color: var(--color-primary); }
.auth__msg--err { color: var(--color-red-500); }

.auth__submit {
  height: 46px; border: 0; border-radius: 12px; cursor: pointer; font-size: 14.5px; font-weight: 600; color: #fff;
  background: linear-gradient(135deg, var(--color-primary), color-mix(in srgb, var(--color-primary) 78%, #3b2a86));
  box-shadow: 0 10px 22px color-mix(in srgb, var(--color-primary) 32%, transparent);
  transition: transform .12s, box-shadow .18s, filter .18s;
}
.auth__submit:hover:not(:disabled) { transform: translateY(-1px); filter: brightness(1.04); box-shadow: 0 14px 26px color-mix(in srgb, var(--color-primary) 36%, transparent); }
.auth__submit:active:not(:disabled) { transform: translateY(0); }
.auth__submit:disabled { opacity: .7; cursor: progress; }

.auth__guest {
  height: 42px; border-radius: 12px; cursor: pointer; font-size: 13px;
  color: var(--color-text-secondary); background: transparent;
  border: 1px dashed var(--color-border-strong);
  transition: color .18s, border-color .18s, background .18s;
}
.auth__guest:hover:not(:disabled) {
  color: var(--color-primary); border-color: color-mix(in srgb, var(--color-primary) 50%, transparent);
  background: color-mix(in srgb, var(--color-primary) 7%, transparent);
}
.auth__guest:disabled { opacity: .6; cursor: progress; }

.auth__demos { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 2px; }
.auth__demo {
  height: 32px; padding: 0 12px; border-radius: 999px; cursor: pointer; font-size: 12px;
  color: var(--color-text-secondary); border: 1px solid var(--color-border); background: transparent;
  transition: border-color .18s, color .18s, background .18s;
}
.auth__demo:hover:not(:disabled) {
  color: var(--color-text-primary); background: color-mix(in srgb, var(--color-text-primary) 5%, transparent);
  border-color: var(--color-border-strong);
}

@media (max-width: 760px) {
  .auth__card { grid-template-columns: 1fr; }
  .auth__brand { flex-direction: row; justify-content: flex-start; align-items: center; gap: 14px; padding: 22px 22px; }
  .auth__head { flex: 1; min-width: 0; }
  .auth__title { font-size: 18px; }
  .auth__sub { margin-top: 3px; }
  .auth__dot { display: none; }
  .auth__panel { padding: 22px; }
}
</style>