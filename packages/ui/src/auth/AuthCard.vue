<template>
  <div class="auth">
    <div class="auth__card">
      <div class="auth__brand">
        <span class="auth__mark">{{ mark }}</span>
        <div>
          <p class="auth__title">{{ title }}</p>
          <p class="auth__sub">{{ subtitle }}</p>
        </div>
      </div>

      <div v-if="allowRegister || allowGuest" class="auth__tabs" role="tablist">
        <button
          type="button" role="tab" class="auth__tab" :class="{ 'auth__tab--on': mode === 'login' }"
          :aria-selected="mode === 'login'" @click="mode = 'login'"
        >登录</button>
        <button
          v-if="allowRegister" type="button" role="tab" class="auth__tab"
          :class="{ 'auth__tab--on': mode === 'register' }"
          :aria-selected="mode === 'register'" @click="mode = 'register'"
        >注册</button>
      </div>

      <form class="auth__form" @submit.prevent="submit">
        <label class="field">
          <span class="field__label">{{ mode === 'register' ? '账号（登录用）' : '账号' }}</span>
          <input v-model.trim="account" class="field__input" type="text" autocomplete="username" :placeholder="accountPlaceholder" />
        </label>

        <label v-if="mode === 'register'" class="field">
          <span class="field__label">姓名</span>
          <input v-model.trim="name" class="field__input" type="text" autocomplete="name" placeholder="例如 王小明" />
        </label>

        <label class="field">
          <span class="field__label">口令</span>
          <input v-model="password" class="field__input" type="password" autocomplete="current-password" placeholder="演示口令见下方" />
        </label>

        <label v-if="mode === 'register'" class="field">
          <span class="field__label">确认口令</span>
          <input v-model="confirm" class="field__input" type="password" autocomplete="new-password" placeholder="再输一次" />
        </label>

        <div v-if="mode === 'register' && roleChoices.length > 1" class="auth__roles">
          <span class="field__label">身份</span>
          <div class="auth__chips">
            <button
              v-for="item in roleChoices" :key="item.value" type="button" class="auth__chip"
              :class="{ 'auth__chip--on': role === item.value }" @click="role = item.value"
            >{{ item.label }}</button>
          </div>
        </div>

        <p v-if="mode === 'register'" class="auth__rule">{{ registerRule }}</p>
        <p v-if="localError || error" class="auth__error">{{ localError || error }}</p>
        <p v-if="notice" class="auth__notice">{{ notice }}</p>

        <AppButton variant="primary" :disabled="busy" @click="submit">
          {{ busy ? '处理中…' : mode === 'register' ? '注册并登录' : '登录' }}
        </AppButton>
      </form>

      <button v-if="allowGuest" type="button" class="auth__guest" :disabled="busy" @click="$emit('guest')">
        <span class="auth__guest-body">
          <span class="auth__guest-title">游客快速查看（不用账号）</span>
          <span class="auth__guest-sub">立刻进试用：可发起 Agent 任务、看产物；数据不入库，退出即销毁</span>
        </span>
        <span class="auth__guest-go">进入 →</span>
      </button>

      <div v-if="mode === 'login' && demoAccounts.length" class="auth__hint">
        <p class="auth__hint-title">{{ demoTip }}</p>
        <p v-for="item in demoAccounts" :key="item.account" class="auth__hint-line">
          <code>{{ item.account }}</code> / <code>{{ item.password }}</code> — {{ item.label }}
        </p>
        <p class="auth__hint-note">{{ demoNote }}</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 登录 / 注册 / 游客入口的统一外壳：只管表单与提示，不发请求。
 * 会话状态留在各端 auth.ts 里——这个组件属于设计系统，不认识后端。
 */
import { computed, ref } from 'vue';
import { AppButton } from '../primitives/index.ts';

export interface AuthDemoAccount { account: string; password: string; label: string }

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
  demoTip: '演示账号（校内试点）',
  demoNote: '学生请用学生端登录；管理与审计账号请用管理端登录。',
  allowRegister: false,
  allowGuest: false,
  busy: false,
  error: '',
  notice: '',
  accountPlaceholder: '例如 zhang.teacher',
  passwordMin: 8,
  passwordMax: 64,
  roles: () => ['teacher', 'student'],
});

const emit = defineEmits<{
  login: [payload: { account: string; password: string }];
  register: [payload: { account: string; password: string; name: string; role: 'teacher' | 'student' }];
  guest: [];
}>();

type Role = 'teacher' | 'student';
const mode = ref<'login' | 'register'>('login');
const account = ref('');
const password = ref('');
const confirm = ref('');
const name = ref('');
const role = ref<Role>(props.roles[0] ?? 'student');
const localError = ref('');

const roleChoices = computed<Array<{ value: Role; label: string }>>(() =>
  props.roles.map((value) => ({ value, label: value === 'teacher' ? '我是教师' : '我是学生' })),
);

const registerRule = computed(
  () => '账号以小写字母开头，4–32 位；口令 ' + props.passwordMin + '–' + props.passwordMax + ' 位，需含字母与数字。',
);

function submit(): void {
  if (props.busy) return;
  localError.value = '';
  if (mode.value === 'login') {
    if (!account.value || !password.value) {
      localError.value = '请填写账号与口令';
      return;
    }
    emit('login', { account: account.value, password: password.value });
    return;
  }
  if (!account.value || !password.value || !name.value) {
    localError.value = '请填写账号、姓名与口令';
    return;
  }
  if (password.value !== confirm.value) {
    localError.value = '两次输入的口令不一致';
    return;
  }
  emit('register', { account: account.value, password: password.value, name: name.value, role: role.value });
}
</script>

<style scoped>
.auth { display: grid; place-items: center; min-height: 100vh; padding: var(--space-6); background: var(--color-bg); }
.auth__card {
  width: min(440px, 100%); display: grid; gap: var(--space-4);
  padding: var(--space-6); border: 1px solid var(--color-border);
  border-radius: var(--radius-lg); background: var(--color-surface);
  box-shadow: var(--shadow-md, 0 12px 32px rgb(0 0 0 / 8%));
}
.auth__brand { display: flex; align-items: center; gap: var(--space-3); }
.auth__mark {
  display: grid; place-items: center; width: 36px; height: 36px; border-radius: var(--radius-md);
  background: var(--color-primary-soft); color: var(--color-primary); font-weight: var(--font-weight-medium);
}
.auth__title { font-size: var(--font-size-lg); color: var(--color-text-primary); }
.auth__sub { font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.auth__tabs { display: flex; gap: var(--space-1); padding: 3px; border-radius: var(--radius-md); background: var(--color-surface-soft, var(--color-bg)); }
.auth__tab {
  flex: 1; padding: 6px 0; border: 0; border-radius: var(--radius-sm); background: transparent;
  color: var(--color-text-secondary); font-size: var(--font-size-sm); cursor: pointer;
}
.auth__tab--on { background: var(--color-surface); color: var(--color-text-primary); box-shadow: var(--shadow-sm, 0 2px 6px rgb(0 0 0 / 6%)); }
.auth__form { display: grid; gap: var(--space-3); }
.field { display: grid; gap: var(--space-1); }
.field__label { font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.field__input {
  height: var(--button-height-md); padding: 0 var(--space-3); font-size: var(--font-size-base);
  color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border-strong);
  border-radius: var(--button-radius);
}
.field__input:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 1px; }
.auth__roles { display: grid; gap: var(--space-1); }
.auth__chips { display: flex; gap: var(--space-2); }
.auth__chip {
  padding: 6px 14px; border: 1px solid var(--color-border-strong); border-radius: 999px;
  background: var(--color-surface); color: var(--color-text-secondary); font-size: var(--font-size-sm); cursor: pointer;
}
.auth__chip--on { border-color: var(--color-primary); color: var(--color-primary); background: var(--color-primary-soft); }
.auth__rule { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.auth__error { font-size: var(--font-size-sm); color: var(--color-red-500); }
.auth__notice { font-size: var(--font-size-sm); color: var(--color-primary); }
.auth__guest {
  display: flex; align-items: center; gap: var(--space-3); text-align: left; padding: var(--space-3);
  border: 1px dashed var(--color-border-strong); border-radius: var(--radius-md);
  background: var(--color-primary-soft); cursor: pointer;
}
.auth__guest:hover { border-style: solid; border-color: var(--color-primary); }
.auth__guest:disabled { opacity: .6; cursor: progress; }
.auth__guest-body { display: grid; gap: 2px; flex: 1; }
.auth__guest-go { font-size: var(--font-size-sm); color: var(--color-primary); white-space: nowrap; }
.auth__guest-title { font-size: var(--font-size-sm); color: var(--color-primary); font-weight: var(--font-weight-medium); }
.auth__guest-sub { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.auth__hint { border-top: 1px dashed var(--color-border); padding-top: var(--space-3); display: grid; gap: var(--space-1); }
.auth__hint-title { font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.auth__hint-line { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.auth__hint-line code { color: var(--color-text-secondary); }
.auth__hint-note { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>