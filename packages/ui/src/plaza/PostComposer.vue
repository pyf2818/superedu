<!-- 发布器：标题/正文/标签/可见性；前端做长度提示，但不替代后端校验 -->
<template>
  <AppCard title="发布内容">
    <p class="hint">默认全校可见。请勿上传学生个人信息、未公开赛题与内部材料。</p>
    <input v-model="title" class="field" placeholder="标题，例如 函数参数传递怎么理解" />
    <textarea v-model="body" class="field field--area" rows="4" placeholder="正文：写清课程、进度和已经尝试过的做法"></textarea>
    <div class="row">
      <input v-model="tagText" class="field field--tag" placeholder="标签，用空格分隔" />
      <select v-model="visibility" class="field field--select">
        <option value="public">全校可见</option>
        <option value="course">仅课程内</option>
      </select>
      <AppButton size="sm" :disabled="busy || !canSubmit" @click="submit">发布</AppButton>
    </div>
    <p v-if="message" class="msg">{{ message }}</p>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import AppButton from '../primitives/AppButton.vue';
import AppCard from '../primitives/AppCard.vue';

const props = defineProps<{ busy?: boolean }>();
const emit = defineEmits<{
  submit: [payload: { title: string; body: string; tags: string[]; visibility: 'public' | 'course' }];
}>();

const title = ref('');
const body = ref('');
const tagText = ref('');
const visibility = ref<'public' | 'course'>('public');
const message = ref('');

const canSubmit = computed(() => title.value.trim().length >= 4 && body.value.trim().length >= 10);

function submit(): void {
  if (!canSubmit.value) {
    message.value = '标题至少 4 个字、正文至少 10 个字';
    return;
  }
  emit('submit', {
    title: title.value.trim(),
    body: body.value.trim(),
    tags: tagText.value.split(/\s+/).map((t) => t.trim()).filter(Boolean).slice(0, 6),
    visibility: visibility.value,
  });
  message.value = '';
  title.value = '';
  body.value = '';
  tagText.value = '';
}

defineExpose({ markSent: (text: string) => { message.value = text; } });
void props;
</script>

<style scoped>
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.field { width: 100%; margin-bottom: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-surface); color: var(--color-text); font-size: var(--font-size-sm); }
.field--area { font-family: inherit; resize: vertical; }
.row { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.field--tag { flex: 1; min-width: 160px; margin-bottom: 0; }
.field--select { width: auto; margin-bottom: 0; }
.msg { margin-top: var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
