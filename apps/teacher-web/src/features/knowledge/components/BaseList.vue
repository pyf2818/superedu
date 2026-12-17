<!-- 知识库列表：可见性一眼可见，公开/收回是可以立即执行的动作 -->
<template>
  <AppCard title="我的知识库">
    <ul class="list">
      <li v-for="base in bases" :key="base.id" class="item" :class="{ 'item--on': base.id === activeId }">
        <template v-if="confirmId === base.id">
          <span class="item__confirm">确认删除「{{ base.name }}」？库内文档会一并删除</span>
          <AppButton size="sm" variant="primary" :disabled="busy" @click="confirmRemove(base)">确认删除</AppButton>
          <AppButton size="sm" variant="ghost" :disabled="busy" @click="cancelConfirm">取消</AppButton>
        </template>
        <template v-else>
          <button class="item__main" type="button" @click="emit('pick', base.id)">
            <span class="item__name">{{ base.name }}</span>
            <span class="item__meta">
              {{ base.course || '未标注课程' }} · {{ base.visibility === 'public' ? '全校可见' : '仅本人可见' }}
            </span>
          </button>
          <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('toggle', base)">
            {{ base.visibility === 'public' ? '收回' : '公开' }}
          </AppButton>
          <AppButton size="sm" variant="ghost" :disabled="busy" @click="askRemove(base.id)">删除</AppButton>
        </template>
      </li>
    </ul>
    <p v-if="!bases.length" class="hint">还没有知识库：用下面的表单新建一个，再把讲义或课程标准粘贴进去。</p>

    <details class="add" open>
      <summary>新建知识库</summary>
      <input v-model="name" class="field" placeholder="名称，例如 Python 程序设计基础 · 实训资料" />
      <input v-model="course" class="field" placeholder="课程/归属（可留空）" />
      <select v-model="visibility" class="field">
        <option value="private">仅本人可见</option>
        <option value="public">全校可见</option>
      </select>
      <div class="acts">
        <AppButton size="sm" :disabled="busy || name.trim().length < 2" @click="create">创建</AppButton>
        <span class="hint">新建默认不公开，确认内容无误后再公开给学生。</span>
      </div>
    </details>
  </AppCard>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AppButton, AppCard } from '@superedu/ui';
import type { KbBase } from '@superedu/sdk';

defineProps<{ bases: KbBase[]; activeId: string; busy: boolean }>();
const emit = defineEmits<{
  pick: [baseId: string];
  toggle: [base: KbBase];
  create: [input: { name: string; course?: string; visibility: 'public' | 'private' }];
  remove: [base: KbBase];
}>();

const name = ref('');
const course = ref('');
const visibility = ref<'public' | 'private'>('private');
// 删除不可逆，用组件内确认态做二次确认，不用 window.confirm
const confirmId = ref('');

function askRemove(baseId: string): void {
  confirmId.value = baseId;
}
function cancelConfirm(): void {
  confirmId.value = '';
}
function confirmRemove(base: KbBase): void {
  emit('remove', base);
  confirmId.value = '';
}

function create(): void {
  emit('create', { name: name.value.trim(), course: course.value.trim() || undefined, visibility: visibility.value });
  name.value = '';
  course.value = '';
  visibility.value = 'private';
}
</script>

<style scoped>
.list { display: grid; gap: var(--space-2); margin: 0 0 var(--space-3); padding: 0; list-style: none; }
.item { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.item--on { border-color: var(--color-primary); }
.item__main { flex: 1; display: grid; gap: 2px; text-align: left; background: none; border: 0; cursor: pointer; color: inherit; }
.item__name { font-size: var(--font-size-sm); }
.item__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.item__confirm { flex: 1; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.add { font-size: var(--font-size-sm); }
.field { width: 100%; margin-bottom: var(--space-2); padding: var(--space-2); font-size: var(--font-size-sm);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); }
.acts { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
