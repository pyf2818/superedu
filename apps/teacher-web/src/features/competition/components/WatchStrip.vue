<template>
  <div class="watch-strip">
    <AppTag :tone="statusTone">{{ statusText }}</AppTag>
    <span v-if="lastResult" class="watch-strip__time">上次 {{ lastResult.at.slice(0, 16).replace('T', ' ') }}</span>
    <AppButton size="sm" variant="ghost" :busy="running" @click="trigger">立即巡检</AppButton>
    <span v-if="message" class="watch-strip__msg">{{ message }}</span>
    <span v-else-if="props.sources.length && !view?.config.enabled" class="watch-strip__hint">已登记 {{ props.sources.length }} 个源，可开启定时巡检</span>
  </div>

  <!-- 失败的源不再挤在顶部：右下角小窗提醒，可关闭 -->
  <Teleport to="body">
    <div v-if="failed.length && !dismissed" class="watch-toast" role="status">
      <header class="watch-toast__head">
        <span class="watch-toast__dot" aria-hidden="true" />
        <strong>巡检提醒</strong>
        <button type="button" class="watch-toast__x" aria-label="关闭提醒" @click="dismissed = true">×</button>
      </header>
      <p class="watch-toast__lead">{{ failed.length }} 个源采集失败，待人工复核</p>
      <ul class="watch-toast__list">
        <li v-for="(s, i) in failed" :key="i">{{ s.name }}</li>
      </ul>
      <p class="watch-toast__note">请打开原文核对，未编造赛程日期</p>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { AppButton, AppTag } from '@superedu/ui';
import { fetchCompWatch, runCompWatch, type CompWatchView } from '../../../app/api-client.ts';

const props = defineProps<{ sources: Array<{ id: string; name: string; lastStatus?: string; lastError?: string | null }> }>();
const view = ref<CompWatchView | null>(null);
const running = ref(false);
const message = ref('');
const dismissed = ref(false);

const lastResult = computed(() => view.value?.config.lastResult);
const failed = computed(() => view.value?.failedSources ?? []);
const statusTone = computed<'neutral' | 'primary' | 'success' | 'warning' | 'danger'>(() => {
  if (failed.value.length) return 'danger';
  if (view.value?.config.enabled) return 'success';
  return 'neutral';
});
const statusText = computed(() => {
  if (!view.value) return '巡检状态未知';
  if (failed.value.length) return '巡检 · ' + failed.value.length + ' 源失败';
  return view.value.config.enabled ? '定时巡检已开启' : '定时巡检未开启';
});

// 失败源发生变化时重新弹一次，别被上次关闭状态吃掉
watch(() => failed.value.map((s) => s.name).join('|'), () => { dismissed.value = false; });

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

.watch-toast {
  position: fixed; right: 22px; bottom: 22px; z-index: var(--z-toast, 500);
  width: min(340px, calc(100vw - 32px)); box-sizing: border-box;
  display: grid; gap: 6px; padding: 14px 16px;
  border: 1px solid color-mix(in srgb, var(--color-danger, #c0392b) 35%, var(--color-border));
  border-radius: 14px; background: var(--color-bg-elevated, var(--color-surface));
  box-shadow: 0 18px 40px rgb(0 0 0 / 26%);
  animation: watch-in .22s ease-out;
}
@keyframes watch-in { from { transform: translateY(10px); opacity: 0; } to { transform: none; opacity: 1; } }
.watch-toast__head { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--color-text-primary); }
.watch-toast__dot { width: 8px; height: 8px; border-radius: 50%; background: var(--color-danger, #c0392b); flex: none; }
.watch-toast__x {
  margin-left: auto; width: 22px; height: 22px; border: 0; border-radius: 6px; cursor: pointer;
  background: transparent; color: var(--color-text-tertiary); font-size: 15px; line-height: 1;
}
.watch-toast__x:hover { background: color-mix(in srgb, var(--color-text-primary) 8%, transparent); color: var(--color-text-primary); }
.watch-toast__lead { margin: 0; font-size: 12.5px; color: var(--color-danger, #c0392b); }
.watch-toast__list { margin: 2px 0 0; padding-left: 16px; display: grid; gap: 2px; font-size: 12px; line-height: 1.55; color: var(--color-text-secondary); max-height: 132px; overflow-y: auto; }
.watch-toast__note { margin: 2px 0 0; font-size: 11.5px; color: var(--color-text-tertiary); }
</style>