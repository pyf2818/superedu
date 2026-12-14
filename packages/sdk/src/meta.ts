/** 服务元信息：健康检查是设置页「关于与诊断」的唯一数据源，不在这里另编一份状态 */
import { api } from './api.ts';

export interface HealthInfo {
  ok: boolean;
  uptimeSeconds: number;
  /** 服务端实际使用的工作区根目录 */
  workspace: string;
  /** 当前生效模型标签 */
  model: string;
}

export function fetchHealth(): Promise<HealthInfo> {
  return api.get('/health');
}