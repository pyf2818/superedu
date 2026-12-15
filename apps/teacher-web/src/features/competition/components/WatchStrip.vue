<!-- 巡检状态条：显示启用状态、上次结果与失败源，教师可手动触发一轮（配置变更在管理入口） -->
<template>
  <div class="watch-strip">
    <AppTag :tone="statusTone">{{ statusText }}</AppTag>
    <span v-if="lastResult" class="watch-strip__time">上次 {{ lastResult.at.slice(0, 16).replace('T', ' ') }}</span>
    <AppButton size="sm" variant="ghost" :busy="running" @click="trigger">立即巡检</AppButton>
    <span v-if="message" class="watch-strip__msg">{{ message }}</span>
    <!-- 失败源只提示去核对原文，绝不把采集不到的日期补成「推测值」 -->
    <span v-if="failed.length" class="watch-strip__warn">
      失败源：{{ failed.map((s) => s.name).join('、') }}（请打开原文核对，未编造赛程日期）
    </span>
    <span v-else-if="props.sources.length && !view?.config.enabled" class="watch-strip__hint">
      已登记 {{ props.sources.length }} 个源，可在管理设置里开启定时巡检
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { AppButton, AppTag } from '@superedu/ui';
import { fetchCompWatch, runCompWatch, type CompWatchView } from '../../../app/api-client.ts';

const props = defineProps<{ sources: Array<{ id: string; name: string; lastStatus?: string; lastError?: string | null }> }>();
const view = ref<CompWatchView | null>(null);
const running = ref(false);
const message = ref('');

const lastResult = computed(() => view.value?.config.lastResult);
const failed = computed(() => view.value?.failedSources ?? []);
const statusTone = computed<'neutral' | 'primary' | 'success' | 'warning' | 'danger'>(() => {
  if (failed.value.length) return 'danger';
  if (view.value?.config.enabled) return 'success';
  return 'neutral';
});
const statusText = computed(() => {
  if (!view.value) return '巡检状态未知';
  if (failed.value.length) return '巡检：' + failed.value.length + ' 个源失败，待人工复核';
  return view.value.config.enabled ? '定时巡检已开启' : '定时巡检未开启';
});

async function load(): Promise<void> {
  try { view.value = await fetchCompWatch(); } catch { message.value = '巡检状态读取失败'; }
}
async function trigger(): Promise<void> {
  running.value = true;
  message.value = '';
  try {
    const res = await runCompWatch();
    message.value = '巡检完成：成功 ' + res.result.okSources + ' / 失败 ' + res.result.failedSources + ' / 新增 ' + res.result.addedNodes + ' 节点';
    await load();
  } catch (err) {
    message.value = '巡检触发失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    running.value = false;
  }
}
defineExpose({ load });
</script>

<style scoped>
.watch-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; max-width: 760px; margin: 0 auto 6px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.watch-strip__time, .watch-strip__hint, .watch-strip__msg { color: var(--color-text-tertiary); }
.watch-strip__warn { flex-basis: 100%; color: var(--color-danger, #c0392b); line-height: 1.5; }
</style>
