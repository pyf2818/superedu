/** 遥控器的文案与状态映射：状态名、语气、动作摘要都在这里算，组件只负责长什么样 */
import type { ComputerChannelState, ComputerInputAction } from '@superedu/sdk';

export const STATE_LABEL: Record<string, string> = {
  ready: '就绪',
  agent_missing: '代理未启动',
  agent_error: '代理异常',
  agent_stopped: '已停止',
  load_failed: '读取失败',
};

/** 只有 ready 是绿：其余三种都必须显眼，因为它们都意味着「现在点不动」 */
export function stateTone(state: string): 'success' | 'warning' | 'danger' {
  if (state === 'ready') return 'success';
  if (state === 'agent_stopped') return 'warning';
  return 'danger';
}

export function stateLabelOf(state: string): string {
  return STATE_LABEL[state] ?? '未知';
}

/** 动作摘要：说人话，且把关键参数（坐标、文字、按键）原样带上，方便用户核对后再确认 */
export function describeAction(action: ComputerInputAction): string {
  if (action.kind === 'type') return '键入「' + (action.text ?? '').slice(0, 12) + '」';
  if (action.kind === 'key') return '按 ' + (action.key ?? '');
  if (action.kind === 'wheel') return '滚动 ' + (action.amount ?? 0);
  if (action.kind === 'click') return (action.button === 'right' ? '右键' : '左键') + '点击 (' + action.x + ', ' + action.y + ')';
  return '移动到 (' + action.x + ', ' + action.y + ')';
}

export const KIND_LABEL: Record<string, string> = {
  move: '移动', click: '点击', type: '键入', key: '单键', wheel: '滚轮',
};

export function fallbackState(status: { state: ComputerChannelState } | null, loadError: string): string {
  if (loadError) return 'load_failed';
  return status?.state ?? 'agent_missing';
}