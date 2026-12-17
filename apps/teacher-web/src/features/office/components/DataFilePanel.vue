<!-- 数据文件面板：办公 Agent 的源表入口（选择已有表 / 粘贴 CSV 上传），列名与行数来自服务端画像 -->
<template>
  <AppCard title="数据文件">
    <p class="hint">源表只做读取，汇总结果另存为产物；选中文件会随任务一起提交，Agent 不需要猜路径。</p>
    <ul class="files">
      <li v-for="file in files" :key="file.name" class="files__item" :class="{ 'files__item--on': file.name === selected }">
        <button type="button" class="files__btn" @click="emit('select', file.name === selected ? '' : file.name)">
          <span class="files__name">{{ file.name }}</span>
          <span class="files__meta">{{ file.rows }} 行 · {{ file.header.length }} 列 · {{ sizeLabel(file.size) }}</span>
        </button>
        <AppTag v-if="file.name === selected" tone="primary">已选</AppTag>
      </li>
    </ul>
    <p v-if="!files.length" class="hint">还没有数据文件，可在下方粘贴 CSV 后保存。</p>

    <details class="paste">
      <summary>粘贴 CSV 保存为新文件</summary>
      <input v-model="name" class="paste__name" placeholder="文件名，例如 技能大赛报名表.csv" />
      <textarea v-model="text" class="paste__text" rows="5" placeholder="姓名,班级,总分&#10;张三,计应2301,88"></textarea>
      <div class="paste__acts">
        <AppButton size="sm" :disabled="!name.trim() || !text.trim()" @click="save">保存并刷新</AppButton>
        <span v-if="message" class="paste__msg">{{ message }}</span>
      </div>
    </details>
  </AppCard>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AppButton, AppCard, AppTag } from '@superedu/ui';
import type { InputFile } from '../../../app/api-client.ts';

defineProps<{ files: InputFile[]; selected: string }>();
const emit = defineEmits<{ select: [name: string]; upload: [payload: { name: string; text: string }] }>();

const name = ref('');
const text = ref('');
const message = ref('');

function sizeLabel(size: number): string {
  return size < 1024 ? size + ' B' : Math.round(size / 1024) + ' KB';
}

function save(): void {
  emit('upload', { name: name.value.trim(), text: text.value });
  message.value = '已提交保存：' + name.value.trim();
  text.value = '';
  name.value = '';
}
</script>

<style scoped>
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.files { display: grid; gap: var(--space-2); margin: var(--space-2) 0; padding: 0; list-style: none; }
.files__item { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.files__item--on { border-color: var(--color-primary); background: var(--color-primary-soft); }
.files__btn { flex: 1; display: grid; gap: 2px; text-align: left; background: none; border: none; cursor: pointer;
  color: var(--color-text-primary); }
.files__name { font-size: var(--font-size-sm); }
.files__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.paste { margin-top: var(--space-2); font-size: var(--font-size-sm); }
.paste__name, .paste__text { width: 100%; margin-top: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface);
  color: var(--color-text-primary); font-family: var(--font-family-mono); font-size: var(--font-size-xs); }
.paste__acts { display: flex; align-items: center; gap: var(--space-3); margin-top: var(--space-2); }
.paste__msg { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
