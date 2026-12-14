/** 模型层错误：区分「没配模型」「模型调用失败」「模型给的计划不可用」，让上层如实说明原因而不是造一份结果 */
export type ModelErrorCode = 'model_required' | 'model_error' | 'model_timeout' | 'model_rate_limit' | 'plan_invalid';

export class AgentModelError extends Error {
  code: ModelErrorCode;
  retriable: boolean;
  hint: string;

  constructor(code: ModelErrorCode, message: string, hint = '', retriable = false) {
    super(message);
    this.name = 'AgentModelError';
    this.code = code;
    this.hint = hint;
    this.retriable = retriable;
  }
}

export const MODEL_REQUIRED_HINT =
  '本产品不自带任何内置模型或脚本替身：请到「设置 → 模型与算力」填写模型名与接口地址，保存后重启后端服务再重试。';