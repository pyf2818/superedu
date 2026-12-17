<!--
  用户模块：点左下角用户卡向上弹出。身份先摆清楚（谁、什么角色、哪个组织、哪个账号），
  再给能动的三件事：模型状态（待配置时直达模型设置）、偏好/安全设置、退出与切换账号。
  面板只读真实数据：/health 说没配模型就写「待配置」，不写「正常」。
-->
<template>
  <div class="up" role="menu" aria-label="账号与身份">
    <header class="up__head">
      <div class="up__avatar" :style="user.avatarUrl ? undefined : { background: toneOf(user.name) }">
        <img v-if="user.avatarUrl" :src="user.avatarUrl" alt="" />
        <span v-else class="up__initial">{{ initialOf(user.name) }}</span>
        <button type="button" class="up__avatarEdit" title="更换头像" aria-label="更换头像" @click="pickAvatar">
          <AppIcon name="upload" :size="10" />
        </button>
        <input ref="fileInput" type="file" accept="image/*" class="up__file" aria-hidden="true" tabindex="-1" @change="onPick" />
      </div>
      <div class="up__id">
        <strong>{{ user.name }}</strong>
        <span>{{ user.subLabel }}</span>
      </div>
      <button type="button" class="up__x" title="关闭" @click="emit('close')">
        <AppIcon name="close" :size="12" />
      </button>
    </header>

    <dl v-if="facts.length" class="up__facts">
      <div v-for="f in facts" :key="f.label">
        <dt>{{ f.label }}</dt>
        <dd>{{ f.value }}</dd>
      </div>
    </dl>

    <section class="up__model" :class="{ 'up__model--warn': !modelReady }">
      <span class="up__dot" aria-hidden="true"></span>
      <div class="up__modeltext">
        <strong>{{ modelReady ? '模型已就绪' : '模型待配置' }}</strong>
        <span>{{ modelReady ? 'Agent 可以真正执行任务' : '现在只能打开界面，不能执行任务' }}</span>
      </div>
      <button type="button" class="up__mini" @click="emit('open-settings', 'providers')">
        {{ modelReady ? '模型设置' : '去配置' }}
      </button>
    </section>

    <div class="up__acts">
      <button type="button" class="up__act" @click="emit('open-settings', 'general')">
        <AppIcon name="settings" :size="14" /><span>偏好设置</span>
      </button>
      <button type="button" class="up__act" @click="emit('open-settings', 'account')">
        <AppIcon name="user" :size="14" /><span>账号与安全</span>
      </button>
      <button type="button" class="up__act" :disabled="busy" @click="emit('switch-account')">
        <AppIcon name="history" :size="14" /><span>切换账号</span>
      </button>
      <button type="button" class="up__act up__act--danger" :disabled="busy" @click="emit('logout')">
        <AppIcon name="close" :size="14" /><span>{{ busy ? '正在退出…' : '退出登录' }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api } from '@superedu/sdk';
import AppIcon from '../primitives/AppIcon.vue';
import type { SidebarUserShape } from './nav-types.ts';
import { initialOf, readAvatarFile, setAvatar, toneOf } from './user-avatar.ts';

const props = withDefaults(defineProps<{ user: SidebarUserShape; busy?: boolean }>(), { busy: false });
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'logout'): void;
  (e: 'switch-account'): void;
  (e: 'open-settings', section: string): void;
}>();

/** 头像自选：点小相机 -> 选图 -> 压成 192 方图存本机，立即回显 */
const fileInput = ref<HTMLInputElement | null>(null);
const avatarError = ref('');

function pickAvatar(): void {
  fileInput.value?.click();
}

async function onPick(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    avatarError.value = '';
    setAvatar(await readAvatarFile(file));
  } catch (err) {
    avatarError.value = err instanceof Error ? err.message : '头像设置失败';
  }
}

const modelReady = ref(false);

/** 身份信息只列真实存在的字段：没给组织就不摆一行空的 */
const facts = computed(() => {
  const rows: Array<{ label: string; value: string }> = [];
  if (props.user.account) rows.push({ label: '账号', value: props.user.account });
  if (props.user.role) rows.push({ label: '身份', value: props.user.role });
  if (props.user.org) rows.push({ label: '组织', value: props.user.org });
  return rows;
});

onMounted(async () => {
  try {
    const health = await api.get<{ modelState?: { ready?: boolean } }>('/health');
    modelReady.value = health.modelState?.ready === true;
  } catch {
    // 探测失败按「待配置」处理：宁可提示去配，也不要假装能跑
    modelReady.value = false;
  }
});
</script>

<style scoped>
.up {
  position: fixed; left: 12px; bottom: 86px; z-index: 400;
  display: grid; gap: 10px; width: 268px; padding: 12px;
  max-height: min(420px, 70vh); overflow-y: auto;
  background: var(--color-bg-elevated, var(--color-surface));
  border: 1px solid var(--color-border); border-radius: 14px; box-shadow: var(--shadow-pop, 0 12px 32px rgba(0, 0, 0, .18));
}
.up__head { display: flex; align-items: center; gap: 10px; }
.up__avatar {
  position: relative; display: grid; place-items: center; width: 34px; height: 34px; flex: none;
  border-radius: var(--radius-full); overflow: hidden; color: #fff;
  background: linear-gradient(140deg, var(--color-primary), var(--color-primary-hover, var(--color-primary)));
  box-shadow: inset 0 -6px 12px rgba(0, 0, 0, .2);
}
.up__avatar img { width: 100%; height: 100%; object-fit: cover; }
.up__id { display: grid; gap: 1px; min-width: 0; flex: 1 1 auto; }
.up__id strong { font-size: var(--font-size-sm); color: var(--color-text-primary); }
.up__id span { font-size: 11px; color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.up__x {
  display: grid; place-items: center; width: 20px; height: 20px; flex: none; border: 0; border-radius: var(--radius-sm);
  background: transparent; color: var(--color-text-tertiary); cursor: pointer;
}
.up__x:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }

.up__facts { display: grid; gap: 4px; margin: 0; padding: 8px 0; border-top: 1px solid var(--color-border); border-bottom: 1px solid var(--color-border); }
.up__facts > div { display: flex; gap: 8px; font-size: 11px; line-height: 1.5; }
.up__facts dt { flex: none; width: 32px; color: var(--color-text-tertiary); }
.up__facts dd { margin: 0; min-width: 0; color: var(--color-text-secondary); word-break: break-all; }

.up__model { display: flex; align-items: center; gap: 8px; padding: 8px; border-radius: 10px; background: var(--color-primary-soft, rgba(47, 122, 82, .08)); }
.up__model--warn { background: color-mix(in srgb, var(--color-warning, #faad14) 18%, var(--color-bg-elevated, var(--color-surface))); }
.up__dot { width: 8px; height: 8px; flex: none; border-radius: var(--radius-full); background: var(--color-primary); }
.up__model--warn .up__dot { background: var(--color-warning, #faad14); }
.up__modeltext { display: grid; gap: 1px; min-width: 0; flex: 1 1 auto; }
.up__modeltext strong { font-size: 11px; color: var(--color-text-primary); }
.up__modeltext span { font-size: 10px; color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.up__mini {
  flex: none; padding: 4px 8px; font-size: 11px; border-radius: var(--radius-sm); cursor: pointer;
  color: var(--color-primary); background: var(--color-bg); border: 1px solid var(--color-border);
}
.up__mini:hover { border-color: var(--color-primary); }

.up__acts { display: grid; gap: 1px; }
.up__act {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 8px;
  font-size: var(--font-size-xs); color: var(--color-text-secondary); text-align: left;
  background: transparent; border: 0; border-radius: var(--radius-sm); cursor: pointer;
}
.up__act:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.up__act:disabled { opacity: .55; cursor: not-allowed; }
.up__act--danger:hover { background: var(--color-danger-soft, #fff1f0); color: var(--color-danger, #d4380d); }

/* 头像：渐变首字作底，右上角小相机可换图；有图时直接铺满 */
.up__avatar { position: relative; overflow: hidden; }
.up__initial { display: grid; place-items: center; width: 100%; height: 100%; color: #fff; font-size: 15px; font-weight: var(--font-weight-semibold); }
.up__avatarEdit {
  position: absolute; right: -2px; bottom: -2px; width: 16px; height: 16px; padding: 0;
  display: grid; place-items: center; border-radius: 50%; cursor: pointer;
  border: 1px solid var(--color-border-strong); background: var(--color-bg-elevated); color: var(--color-text-secondary);
  opacity: 0; transition: opacity var(--motion-fast, .15s) ease;
}
.up__avatar:hover .up__avatarEdit, .up__avatar:focus-within .up__avatarEdit { opacity: 1; }
.up__file { display: none; }
</style>