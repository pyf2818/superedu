/** 遥控器状态机：读状态 → 授权 → 执行 → 停止。组件不直接碰 HTTP，也不自己判断「算不算成功」 */
import { computed, ref } from 'vue';
import type { ComputerChannelStatus, ComputerInputAction, ComputerPendingAction, ComputerRunResult } from '@superedu/sdk';
import { authorizeComputerAction, fetchComputerStatus, runComputerAction, stopComputerChannel } from './computer-api.ts';
import { fallbackState, stateLabelOf, stateTone } from './format.ts';

export function useComputerChannel() {
  const status = ref<ComputerChannelStatus | null>(null);
  const loadError = ref('');
  const pending = ref<ComputerPendingAction | null>(null);
  const result = ref<ComputerRunResult | null>(null);
  const notice = ref('');
  const noticeTone = ref<'ok' | 'bad'>('ok');
  const busy = ref(false);

  const state = computed(() => fallbackState(status.value, loadError.value));
  const stateLabel = computed(() => stateLabelOf(state.value));
  const tone = computed(() => stateTone(state.value));
  const statusLine = computed(() => (status.value ? status.value.url : '正在连接本机代理…'));
  const expiresText = computed(() => {
    if (!pending.value) return '';
    return Math.max(0, Math.round((pending.value.expiresAt - Date.now()) / 1000)) + ' 秒内有效';
  });

  function say(text: string, kind: 'ok' | 'bad' = 'ok'): void {
    notice.value = text;
    noticeTone.value = kind;
  }

  async function refresh(): Promise<void> {
    try {
      status.value = await fetchComputerStatus();
      loadError.value = '';
    } catch (err) {
      // 读不到状态不能假称「代理未启动」：403 与断网是两回事，如实分开说
      status.value = null;
      loadError.value = '读不到通道状态：' + (err instanceof Error ? err.message : String(err));
      notice.value = '';
    }
  }

  async function authorize(action: ComputerInputAction, expectTitle: string): Promise<void> {
    busy.value = true;
    result.value = null;
    notice.value = '';
    try {
      const out = await authorizeComputerAction({ action, expectTitle: expectTitle.trim() || undefined });
      pending.value = out.pending;
      say(out.confirmHint);
    } catch (err) {
      pending.value = null;
      say('授权被拒：' + (err instanceof Error ? err.message : String(err)), 'bad');
    } finally {
      busy.value = false;
    }
  }

  /** 执行必须带授权时的同一指纹；服务端会拒掉「改过参数」或「重复执行」的请求 */
  async function confirmRun(): Promise<void> {
    const target = pending.value;
    if (!target) return;
    busy.value = true;
    try {
      result.value = await runComputerAction(target.id, target.fingerprint);
      pending.value = null;
      say('动作已在本机执行，证据已留档');
    } catch (err) {
      say('执行请求失败：' + (err instanceof Error ? err.message : String(err)), 'bad');
    } finally {
      busy.value = false;
    }
  }

  async function stopAll(): Promise<void> {
    busy.value = true;
    try {
      const out = await stopComputerChannel();
      say(out.message || (out.ok ? '已停止' : '停止失败'), out.ok ? 'ok' : 'bad');
      await refresh();
    } catch (err) {
      say('停止请求失败：' + (err instanceof Error ? err.message : String(err)), 'bad');
    } finally {
      busy.value = false;
    }
  }

  function drop(): void {
    pending.value = null;
    say('已放弃本次授权');
  }

  return {
    status, loadError, pending, result, notice, noticeTone, busy,
    state, stateLabel, tone, statusLine, expiresText,
    refresh, authorize, confirmRun, stopAll, drop,
  };
}