<!-- 设置版本历史：每次保存/密钥变更都留档，可回滚到某一版；密钥明文不参与回滚 -->
<template>
  <AppCard title="设置版本与回滚" :description="'最近 ' + versions.length + ' 条版本记录 · 回滚只恢复偏好，密钥需重新填写'">
    <ul class="list">
      <li v-for="v in versions" :key="v.version" class="item">
        <div class="item__main">
          <span class="item__ver">v{{ v.version }}</span>
          <span class="item__time">{{ new Date(v.at).toLocaleString() }}</span>
          <span class="item__act">{{ ACTION_LABELS[v.action] ?? v.action }}</span>
          <span class="item__sum">{{ v.theme }} · {{ v.provider }} · {{ v.hasKey ? '已有密钥' : '无密钥' }}</span>
          <span class="item__chg">{{ v.changed.length ? '变更：' + v.changed.join('、') : '无字段变化' }}</span>
        </div>
        <AppButton size="sm" variant="ghost" :disabled="busy" @click="emit('rollback', v.version)">回滚到此版本</AppButton>
      </li>
    </ul>
    <p v-if="!versions.length" class="empty">还没有版本记录：保存一次设置后就会出现。</p>
  </AppCard>
</template>

<script setup lang="ts">
import AppButton from '../primitives/AppButton.vue';
import AppCard from '../primitives/AppCard.vue';
import type { PrefsVersionView } from '@superedu/sdk';

defineProps<{ versions: PrefsVersionView[]; busy?: boolean }>();
const emit = defineEmits<{ rollback: [version: number] }>();

const ACTION_LABELS: Record<string, string> = { save: '保存偏好', 'key-set': '保存密钥', 'key-clear': '删除密钥', rollback: '回滚' };
</script>

<style scoped>
.list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.item { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2);
  padding: var(--space-2) 0; border-top: 1px solid var(--color-border); }
.item__main { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: baseline; min-width: 0; }
.item__ver { font-weight: 600; font-size: var(--font-size-sm); }
.item__time { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.item__act { font-size: var(--font-size-xs); color: var(--color-primary); }
.item__sum { font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.item__chg { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.empty { padding: var(--space-2) 0; font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
</style>