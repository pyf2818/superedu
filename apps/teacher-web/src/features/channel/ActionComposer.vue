<template>
  <div class="rc-composer">
    <div class="rc-kinds">
      <button
        v-for="kind in KINDS" :key="kind.value" type="button"
        :class="['rc-kind', { 'is-on': form.kind === kind.value }]"
        @click="form.kind = kind.value"
      >{{ kind.label }}</button>
    </div>

    <div class="rc-form">
      <label v-if="form.kind === 'move' || form.kind === 'click'">
        坐标
        <span class="rc-inline">
          <input v-model.number="form.x" type="number" min="0" max="20000" aria-label="x 坐标" /> ×
          <input v-model.number="form.y" type="number" min="0" max="20000" aria-label="y 坐标" />
        </span>
      </label>
      <label v-if="form.kind === 'click'">
        键位
        <select v-model="form.button">
          <option value="left">左键</option>
          <option value="right">右键</option>
        </select>
      </label>
      <label v-if="form.kind === 'type'">
        文字
        <input v-model="form.text" type="text" maxlength="2000" placeholder="支持中文，走 Unicode 注入" />
      </label>
      <label v-if="form.kind === 'key'">
        按键
        <input v-model="form.key" type="text" placeholder="enter / tab / esc / backspace / f5" />
      </label>
      <label v-if="form.kind === 'wheel'">
        滚动
        <input v-model.number="form.amount" type="number" step="120" placeholder="正数向下" />
      </label>
      <label>
        目标窗口（前台不是它就在代理侧中止）
        <input v-model="form.expectTitle" type="text" :placeholder="status?.foreground || '可留空表示不校验'" />
      </label>
    </div>

    <div class="rc-actions">
      <AppButton variant="primary" size="sm" :disabled="busy" @click="emitAuthorize">生成授权（不执行）</AppButton>
      <AppButton variant="outline" size="sm" class="rc-stop" :disabled="busy" @click="emit('stop')">停止键鼠</AppButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { reactive, watch } from 'vue';
import { AppButton } from '@superedu/ui';
import type { ComputerChannelStatus, ComputerInputAction, ComputerInputKind } from '@superedu/sdk';

const props = defineProps<{ status: ComputerChannelStatus | null; busy: boolean }>();
const emit = defineEmits<{ authorize: [action: ComputerInputAction, expectTitle: string]; stop: [] }>();

const KINDS: Array<{ value: ComputerInputKind; label: string }> = [
  { value: 'move', label: '移动' },
  { value: 'click', label: '点击' },
  { value: 'type', label: '键入' },
  { value: 'key', label: '单键' },
  { value: 'wheel', label: '滚轮' },
];

const form = reactive({
  kind: 'move' as ComputerInputKind,
  x: 0, y: 0, text: '', key: '', button: 'left' as 'left' | 'right', amount: 0, expectTitle: '',
});

// 目标窗口默认锁当前前台：用户没清空就一直带着校验，避免「以为点了 A，实际点到 B」
watch(() => props.status?.foreground, (fg) => {
  if (fg && !form.expectTitle.trim()) form.expectTitle = fg.trim();
}, { immediate: true });

function buildAction(): ComputerInputAction {
  if (form.kind === 'type') return { kind: 'type', text: form.text };
  if (form.kind === 'key') return { kind: 'key', key: form.key.trim() };
  if (form.kind === 'wheel') return { kind: 'wheel', amount: form.amount };
  if (form.kind === 'click') return { kind: 'click', x: form.x, y: form.y, button: form.button };
  return { kind: 'move', x: form.x, y: form.y };
}

function emitAuthorize(): void {
  emit('authorize', buildAction(), form.expectTitle);
}
</script>

<style scoped>
.rc-composer { display: flex; flex-direction: column; gap: 10px; }
.rc-kinds { display: flex; gap: 6px; flex-wrap: wrap; }
.rc-kind { border: 1px solid var(--color-border, #e3e6ea); background: transparent; color: var(--color-text-secondary, #4a5260); border-radius: 999px; padding: 4px 10px; font-size: 12px; cursor: pointer; }
.rc-kind.is-on { border-color: var(--color-primary, #2f6feb); color: var(--color-primary, #2f6feb); font-weight: 600; }
.rc-form { display: flex; flex-direction: column; gap: 8px; }
.rc-form label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--color-text-secondary, #4a5260); }
.rc-form input, .rc-form select { border: 1px solid var(--color-border, #e3e6ea); border-radius: 8px; padding: 6px 8px; font-size: 12px; background: var(--color-surface, #fff); color: var(--color-text-primary, #1f2430); }
.rc-inline { display: flex; align-items: center; gap: 6px; }
.rc-inline input { width: 88px; }
.rc-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.rc-stop { border-color: var(--color-danger, #b42318); color: var(--color-danger, #b42318); }
</style>