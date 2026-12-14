/** 电脑控制通道的访问层：只做路径与类型映射，界面状态留在组件里 */
import { api } from '@superedu/sdk';
import type {
  ComputerAuthorizedAction, ComputerChannelStatus, ComputerInputAction, ComputerRunResult, ComputerStopResult,
} from '@superedu/sdk';

export function fetchComputerStatus(): Promise<ComputerChannelStatus> {
  return api.get<ComputerChannelStatus>('/channel/computer/status');
}

/** 第一步：只登记授权，不动作。返回指纹与有效期，界面据此显示「授权卡片」 */
export function authorizeComputerAction(input: { action: ComputerInputAction; expectTitle?: string }): Promise<ComputerAuthorizedAction> {
  return api.post<ComputerAuthorizedAction>('/channel/computer/actions', input);
}

/** 第二步：带同一指纹执行，一次性。指纹不符/过期/已用过都会如实报错，界面不做「重试猜测」 */
export function runComputerAction(id: string, fingerprint: string): Promise<ComputerRunResult> {
  return api.post<ComputerRunResult>('/channel/computer/actions/' + encodeURIComponent(id) + '/run', { fingerprint });
}

export function stopComputerChannel(): Promise<ComputerStopResult> {
  return api.post<ComputerStopResult>('/channel/computer/stop', {});
}