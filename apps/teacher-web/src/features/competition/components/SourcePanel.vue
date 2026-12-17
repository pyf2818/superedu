<!-- 信息源面板：登记官方页面或粘贴官方原文；采集状态与失败原因直接可见 -->
<template>
  <AppCard title="信息源">
    <p class="hint">支持两类源：官方页面 URL（只读抓取）与官方原文粘贴（网络受限时使用）。采集只读取公开内容，写入工作区用于展示。</p>
    <ul class="list">
      <li v-for="item in sources" :key="item.id" class="list__item">
        <div class="list__body">
          <span class="list__name">{{ item.name }}</span>
          <span class="list__meta">
            {{ item.kind === 'http' ? '官方页面' : '登记原文' }} · {{ statusText(item) }}
          </span>
          <a v-if="item.url" class="list__url" :href="item.url" target="_blank" rel="noreferrer">{{ item.url }}</a>
          <span v-if="item.lastError" class="list__err">采集失败：{{ item.lastError }}</span>
        </div>
        <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('collect', item.id)">采集</AppButton>
      </li>
    </ul>
    <p v-if="!sources.length" class="hint">还没有信息源：请登记赛事官网页面，或把官方通知原文粘贴到下面。</p>

    <details class="add" open>
      <summary>登记信息源</summary>
      <div class="add__row">
        <input v-model="kind" type="radio" value="http" id="src-http" /><label for="src-http">官方页面</label>
        <input v-model="kind" type="radio" value="local" id="src-local" /><label for="src-local">粘贴原文</label>
      </div>
      <input v-model="name" class="add__input" placeholder="源名称，例如 全国职业院校技能大赛 · 官网通知" />
      <input v-if="kind === 'http'" v-model="url" class="add__input" placeholder="https:// 官方页面地址" />
      <textarea v-else v-model="text" class="add__text" rows="6" placeholder="粘贴官方通知/规程原文（不少于 20 字，含日期与报名、材料、比赛、公示等关键节点）"></textarea>
      <div class="add__acts">
        <AppButton size="sm" :disabled="busy || !name.trim()" @click="save">保存信息源</AppButton>
        <span v-if="message" class="add__msg">{{ message }}</span>
      </div>
    </details>
  </AppCard>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { AppButton, AppCard } from '@superedu/ui';
import type { CompSource } from '../../../app/api-client.ts';

defineProps<{ sources: CompSource[]; busy: boolean }>();
const emit = defineEmits<{
  add: [payload: { name: string; kind: 'http' | 'local'; url?: string; text?: string }];
  collect: [sourceId: string];
}>();

const kind = ref<'http' | 'local'>('http');
const name = ref('');
const url = ref('');
const text = ref('');
const message = ref('');

function statusText(item: CompSource): string {
  if (item.lastStatus === 'never') return '尚未采集';
  if (item.lastStatus === 'failed') return '采集失败';
  return '最近采集 ' + (item.lastRunAt ? item.lastRunAt.slice(0, 16).replace('T', ' ') : '') + ' · ' + item.nodeCount + ' 节点';
}

function save(): void {
  const payload: { name: string; kind: 'http' | 'local'; url?: string; text?: string } = { name: name.value.trim(), kind: kind.value };
  if (kind.value === 'http') payload.url = url.value.trim();
  else payload.text = text.value;
  emit('add', payload);
  message.value = '已提交登记：' + payload.name;
  name.value = '';
  url.value = '';
  text.value = '';
}
</script>

<style scoped>
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.list { display: grid; gap: var(--space-2); margin: var(--space-2) 0; padding: 0; list-style: none; }
.list__item { display: flex; align-items: flex-start; gap: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.list__body { flex: 1; display: grid; gap: 2px; min-width: 0; }
.list__name { font-size: var(--font-size-sm); }
.list__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.list__url { font-size: var(--font-size-xs); color: var(--color-primary); word-break: break-all; }
.list__err { font-size: var(--font-size-xs); color: var(--color-danger); }
.add { font-size: var(--font-size-sm); }
.add__row { display: flex; align-items: center; gap: var(--space-2); margin: var(--space-2) 0; font-size: var(--font-size-xs); }
.add__input, .add__text { width: 100%; margin-bottom: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); }
.add__text { font-family: var(--font-family-mono); font-size: var(--font-size-xs); }
.add__acts { display: flex; align-items: center; gap: var(--space-3); }
.add__msg { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
