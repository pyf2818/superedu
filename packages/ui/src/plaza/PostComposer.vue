<!-- 发布器：标题/正文/标签/可见性；可切换为「交互式作品」发布 HTML（沙箱预览 + 可 Fork） -->
<template>
  <AppCard title="发布内容">
    <p class="hint">默认全校可见。请勿上传学生个人信息、未公开赛题与内部材料。</p>
    <div class="modes">
      <button type="button" class="mode" :class="{ 'mode--on': mode === 'text' }" @click="mode = 'text'">文字帖</button>
      <button type="button" class="mode" :class="{ 'mode--on': mode === 'work' }" @click="mode = 'work'">交互式作品</button>
    </div>
    <input v-model="title" class="field" placeholder="标题，例如 函数参数传递怎么理解" />
    <textarea v-model="body" class="field field--area" rows="4" placeholder="正文：写清课程、进度和已经尝试过的做法"></textarea>
    <div class="pics">
      <div v-for="(src, i) in images" :key="i" class="pics__item">
        <img :src="src" alt="配图" class="pics__img" />
        <button type="button" class="pics__del" title="移除图片" @click="removeImage(i)">×</button>
      </div>
      <label v-if="images.length < 6" class="pics__add">
        <input type="file" accept="image/*" multiple class="pics__file" @change="onPick" />
        <span>＋ 添加图片（{{ images.length }}/6）</span>
      </label>
    </div>
    <template v-if="mode === 'work'">
      <textarea
        v-model="workHtml"
        class="field field--code"
        rows="8"
        placeholder="粘贴完整 HTML 源码（可含内联脚本）。发布后别人可在隔离沙箱里预览并 Fork 到自己的工作区。"
      ></textarea>
      <p class="hint">作品源码体积 {{ workBytes }} KB（上限 256KB）。沙箱里脚本可运行，但读不到本站会话与数据。</p>
    </template>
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
  submit: [payload: { title: string; body: string; tags: string[]; visibility: 'public' | 'course'; workHtml?: string; images?: string[] }];
}>();

const mode = ref<'text' | 'work'>('text');
const title = ref('');
const body = ref('');
const tagText = ref('');
const workHtml = ref('');
const images = ref<string[]>([]);
const visibility = ref<'public' | 'course'>('public');
const message = ref('');

const workBytes = computed(() => Math.round(new Blob([workHtml.value]).size / 1024));
const canSubmit = computed(() => {
  if (title.value.trim().length < 4 || body.value.trim().length < 10) return false;
  if (mode.value === 'work') return /<[a-z!]/i.test(workHtml.value) && workBytes.value <= 256;
  return true;
});

function onPick(e: Event): void {
  const input = e.target as HTMLInputElement;
  const files = Array.from(input.files ?? []).slice(0, 6 - images.value.length);
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    if (f.size > 1.5 * 1024 * 1024) { message.value = f.name + ' 超过 1.5MB，请压缩后再传'; continue; }
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      if (s) images.value = [...images.value, s].slice(0, 6);
    };
    reader.readAsDataURL(f);
  }
  input.value = '';
}

function removeImage(i: number): void {
  images.value = images.value.filter((_, idx) => idx !== i);
}

function submit(): void {
  if (!canSubmit.value) {
    message.value = mode.value === 'work'
      ? '标题至少 4 个字、正文至少 10 个字，作品源码需是 HTML 且不超过 256KB'
      : '标题至少 4 个字、正文至少 10 个字';
    return;
  }
  // 不在这里清空：发布可能失败（网络、服务端拒绝），清了就等于把用户写的东西弄丢。
  // 父组件确认发布成功后调用 clear() 收走表单。
  emit('submit', {
    title: title.value.trim(),
    body: body.value.trim(),
    tags: tagText.value.split(/\s+/).map((t) => t.trim()).filter(Boolean).slice(0, 6),
    visibility: visibility.value,
    ...(mode.value === 'work' ? { workHtml: workHtml.value.trim() } : {}),
    ...(images.value.length ? { images: images.value } : {}),
  });
}

/** 发布成功后由父组件调用：这时才把表单收干净 */
function clear(): void {
  title.value = '';
  body.value = '';
  tagText.value = '';
  workHtml.value = '';
  images.value = [];
  message.value = '';
}

defineExpose({ markSent: (text: string) => { message.value = text; }, clear });
void props;
</script>

<style scoped>
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.modes { display: flex; gap: var(--space-1); margin-bottom: var(--space-2); }
.mode { padding: 4px var(--space-2); font-size: var(--font-size-xs); border: 1px solid var(--color-border);
  border-radius: var(--radius-pill, 999px); background: transparent; color: var(--color-text-secondary); cursor: pointer; }
.mode--on { border-color: var(--color-primary); color: var(--color-primary); }
.field { width: 100%; margin-bottom: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-surface); color: var(--color-text-primary); font-size: var(--font-size-sm); }
.field--area { font-family: inherit; resize: vertical; }
.field--code { font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--font-size-xs); resize: vertical; }
.row { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.field--tag { flex: 1; min-width: 160px; margin-bottom: 0; }
.field--select { width: auto; margin-bottom: 0; }
.msg { margin-top: var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }

/* plaza-images */
.pics { display: flex; flex-wrap: wrap; gap: 8px; }
.pics__item { position: relative; width: 84px; height: 84px; border-radius: var(--radius-sm); overflow: hidden; border: 1px solid var(--color-border); }
.pics__img { width: 100%; height: 100%; object-fit: cover; display: block; }
.pics__del { position: absolute; top: 2px; right: 2px; width: 18px; height: 18px; border: 0; border-radius: 50%; background: rgba(0,0,0,.55); color: #fff; cursor: pointer; line-height: 1; }
.pics__add { display: grid; place-items: center; width: 84px; height: 84px; border: 1px dashed var(--color-border-strong); border-radius: var(--radius-sm); cursor: pointer; color: var(--color-text-secondary); font-size: 11px; text-align: center; }
.pics__add:hover { border-color: var(--color-primary); color: var(--color-primary); }
.pics__file { display: none; }
</style>
