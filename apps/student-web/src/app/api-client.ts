/** 学生端后端访问层：身份由会话决定（服务端按会话过滤可见性），协议类型全部来自 @superedu/sdk */
import { api, subscribeTaskEvents } from '@superedu/sdk';
import type { AgentEvent, ArtifactRef, CapabilityCatalog, Citation, PlanStep, Platform, RiskLevel, TaskStatus } from '@superedu/sdk';

export { subscribeTaskEvents };
export type { AgentEvent };

export interface TaskSnapshot {
  id: string;
  platform: Platform;
  intent: string;
  prompt: string;
  status: TaskStatus;
  plan: PlanStep[];
  artifacts: ArtifactRef[];
  summary?: string;
  revisions: string[];
  model?: string;
  approval?: { approvalId: string; level: RiskLevel; action: string; preview: string };
}

export type ApprovalDecision = 'approve' | 'approve_session' | 'reject' | 'read_only';

export interface SubmitInput {
  platform: Platform;
  prompt: string;
  kbBaseIds: string[];
  planApprovalRequired?: boolean;
  sandbox?: 'read-only' | 'workspace-write' | 'full-access';
  /** 多智能体协作开关：不填由服务端按任务复杂度决定 */
  multiAgent?: boolean;
  /** 联网搜索开关：开＝本轮直接可用 WebSearch / WebFetch 取外部公开信息 */
  webSearch?: boolean;
  /** 模型推理强度：与教师端对齐，输入器上的「快速/均衡/高推理」才真的生效 */
  reasoningEffort?: 'low' | 'medium' | 'high';
  /** 执行模式：auto 只问 L3 危险操作；semi 计划先确认+L3 问；manual 每个非只读都问 */
  execMode?: 'auto' | 'semi' | 'manual';
}

export function submitTask(input: SubmitInput): Promise<{ taskId: string; intent: string; model?: string }> {
  return api.post('/tasks', input);
}

export function fetchTask(taskId: string): Promise<TaskSnapshot> {
  return api.get('/tasks/' + taskId);
}

export function decideApproval(taskId: string, approvalId: string, decision: ApprovalDecision): Promise<unknown> {
  return api.post('/tasks/' + taskId + '/approvals/' + approvalId, { decision });
}

export function cancelTask(taskId: string): Promise<unknown> {
  return api.post('/tasks/' + taskId + '/cancel');
}

export interface KbBase { id: string; name: string; visibility: 'public' | 'private'; course?: string }
export interface KbStats { bases: number; docs: number; chunks: number }

export function fetchKbBases(): Promise<{ items: KbBase[]; stats: KbStats }> {
  return api.get('/kb/bases');
}

export interface KbDoc { id: string; baseId: string; title: string; mime: string; size: number; preview: string }

export function fetchKbDocs(baseId?: string): Promise<{ items: KbDoc[] }> {
  const suffix = baseId ? '?baseId=' + encodeURIComponent(baseId) : '';
  return api.get('/kb/documents' + suffix);
}

/** 单篇原文（全文，按可见性过滤） */
export function fetchKbDoc(docId: string): Promise<{ doc: { id: string; baseId: string; title: string; mime: string; size: number; text: string } }> {
  return api.get('/kb/documents/' + encodeURIComponent(docId));
}

export function removeKbDoc(docId: string): Promise<{ removed: boolean }> {
  return api.post('/kb/documents/' + encodeURIComponent(docId) + '/remove');
}

export function uploadMaterial(input: { title: string; text: string; mime?: string }): Promise<{ docId: string; chunks: number; baseId: string; stats: KbStats }> {
  return api.post('/kb/documents', input);
}

export function searchKb(query: string, baseIds: string[] = []): Promise<{ items: Citation[]; scopedBases: string[] }> {
  const params = '?q=' + encodeURIComponent(query)
    + (baseIds.length ? '&baseIds=' + encodeURIComponent(baseIds.join(',')) : '');
  return api.get('/kb/search' + params);
}

const API_BASE = (globalThis as { __SUPEREDU_API__?: string }).__SUPEREDU_API__ ?? '/api/v1';

/** 产物预览地址：文件名由服务端事件给出（ArtifactRef.fileName），前端不猜路径 */
export function artifactUrl(fileName: string): string {
  return API_BASE + '/artifacts/' + encodeURIComponent(fileName) + '/raw';
}

/* ------------------------------------------------ 内核能力目录 */

/** 学生端 Agent 与教师端同一套内核：工具、通道、分级都从这份目录来；学生侧只拿学习 Agent 那一份 */
export function fetchCapabilities(platform?: NonNullable<CapabilityCatalog['platform']>): Promise<CapabilityCatalog> {
  return api.get('/meta/capabilities' + (platform ? '?platform=' + encodeURIComponent(platform) : ''));
}
