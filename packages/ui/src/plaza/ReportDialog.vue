<!-- 举报理由对话框：理由必须由人写清楚，服务端只登记与排队，不自动下架 -->
<template>
  <AppCard v-if="open" title="举报内容" :description="'被举报：' + targetTitle">
    <div class="reasons">
      <button
        v-for="preset in PRESETS"
        :key="preset"
        class="reason"
        :class="{ 'reason--on': reason === preset }"
        type="button"
        @click="reason = preset"
      >{{ preset }}</button>
    </div>
    <textarea v-model="detail" class="field" rows="3" placeholder="补充说明（可选）：具体哪里有问题、涉及谁、什么时候" />
    <p class="hint">提交后会进入内容安全人工复核队列，由管理/审计角色裁决；驳回即下架，放行即保留。</p>
    <div class="acts">
      <AppButton size="sm" :disabled="busy || reason.length < 2" @click="submit">提交举报</AppButton>
      <AppButton size="sm" variant="ghost" :disabled="busy" @click="emit('cancel')">取消</AppButton>
    </div>
  </AppCard>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import AppButton from '../primitives/AppButton.vue';
import AppCard from '../primitives/AppCard.vue';

const PRESETS = [
  '包含学生个人信息（姓名/电话/成绩）',
  '含未公开赛题或内部材料',
  '人身攻击、歧视或不文明用语',
  '广告、刷屏或与教学无关',
];

const props = defineProps<{ open: boolean; targetTitle: string; busy?: boolean }>();
const emit = defineEmits<{ submit: [reason: string]; cancel: [] }>();

const reason = ref(PRESETS[0] ?? '');
const detail = ref('');

watch(() => props.open, (open) => { if (open) { reason.value = PRESETS[0] ?? ''; detail.value = ''; } });

function submit(): void {
  const text = [reason.value, detail.value.trim()].filter(Boolean).join('；');
  emit('submit', text);
}
</script>

<style scoped>
.reasons { display: flex; flex-wrap: wrap; gap: var(--space-1); margin-bottom: var(--space-2); }
.reason { padding: 4px var(--space-2); font-size: var(--font-size-xs); border: 1px solid var(--color-border);
  border-radius: var(--radius-pill, 999px); background: transparent; color: var(--color-text-secondary); cursor: pointer; }
.reason--on { border-color: var(--color-primary); color: var(--color-primary); }
.field { width: 100%; padding: var(--space-2); font-size: var(--font-size-sm); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); resize: vertical; }
.hint { margin: var(--space-2) 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.acts { display: flex; gap: var(--space-2); }
</style>