/** 后端访问封装：只做路径与类型映射，不含 UI 状态；协议类型一律来自 @superedu/sdk */
import { api, subscribeTaskEvents } from '@superedu/sdk';
import type { AgentEvent, ArtifactRef, PlanStep, Platform, RiskLevel, TaskStatus } from '@superedu/sdk';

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
  /** 办公 Agent 的源表：用户在「数据文件」里选中的 CSV/TSV 文件名 */
  attachments?: string[];
  planApprovalRequired?: boolean;
  sandbox?: 'read-only' | 'workspace-write' | 'full-access';
}

/** 数据文件（办公 Agent 的输入源表）：只走文本通道，不做二进制上传 */
export interface InputFile { name: string; size: number; updatedAt: string; header: string[]; rows: number }

export function fetchInputFiles(): Promise<{ items: InputFile[]; dir: string }> {
  return api.get('/inputs');
}

export function uploadInputFile(name: string, text: string): Promise<InputFile & { overwritten: boolean }> {
  return api.post('/inputs/files', { name, text });
}

/* ------------------------------------------------------ 比赛信息中枢（M4） */

export interface CompSource {
  id: string;
  name: string;
  kind: 'http' | 'local';
  url: string | null;
  lastStatus: 'ok' | 'failed' | 'never';
  lastRunAt: string | null;
  lastError: string | null;
  nodeCount: number;
  createdAt: string;
}

export interface CompNode {
  id: string;
  category: string;
  title: string;
  date: string | null;
  dateText: string;
  sourceId: string;
  sourceName: string;
  sourceUrl?: string;
  evidence: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface CompRun { sourceId: string; at: string; status: 'ok' | 'failed'; error?: string; nodes: number }
export interface CompFile { name: string; size: number; updatedAt: string; sha256: string }
export interface CompRemoteFile { name: string; url: string; status: 'downloaded' | 'pending' | 'failed'; size?: number; sha256?: string; error?: string }

export function fetchCompSources(): Promise<{ items: CompSource[]; lastRunAt: string | null; runs: CompRun[] }> {
  return api.get('/competition/sources');
}

export function addCompSource(input: { name: string; kind: 'http' | 'local'; url?: string; text?: string }): Promise<{ source: CompSource }> {
  return api.post('/competition/sources', input);
}

export function collectCompSources(input: { sourceId?: string; withFiles?: boolean } = {}): Promise<{
  runs: CompRun[]; okSources: number; failedSources: number; addedNodes: number; addedAttachments: number; totalNodes: number;
}> {
  return api.post('/competition/collect', input);
}

export function fetchCompTimeline(): Promise<{
  nodes: CompNode[]; groups: Record<string, number>; sources: Array<{ id: string; name: string; kind: string; lastStatus: string }>;
  lastRunAt: string | null; needsReview: number;
}> {
  return api.get('/competition/timeline');
}

export function fetchCompFiles(): Promise<{ items: CompFile[]; remote: CompRemoteFile[] }> {
  return api.get('/competition/files');
}

export function uploadCompFile(name: string, text: string): Promise<{ name: string; size: number; sha256: string }> {
  return api.post('/competition/files', { name, text });
}

export function compFileUrl(name: string): string {
  return API_BASE + '/competition/files/' + encodeURIComponent(name) + '/raw';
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

export interface HealthInfo { ok: boolean; model: string; kb: KbStats }

export function fetchHealth(): Promise<HealthInfo> {
  return api.get('/health');
}

const API_BASE = (globalThis as { __SUPEREDU_API__?: string }).__SUPEREDU_API__ ?? '/api/v1';

/** 产物预览地址：文件名由服务端事件给出（ArtifactRef.fileName），前端不猜路径 */
export function artifactUrl(fileName: string): string {
  return API_BASE + '/artifacts/' + encodeURIComponent(fileName) + '/raw';
}
/* ------------------------------------------------ 电脑控制驾驶舱（M7 第二批） */

export interface CockpitEntry { id: string; label: string; kind: 'app' | 'site'; note: string }
export interface CockpitLevel { level: RiskLevel; label: string; confirm: boolean }

/** 能力边界：白名单、禁止项、分级与通道状态都由服务端给出，前端只展示不判断 */
export interface CockpitConfig {
  apps: CockpitEntry[];
  sites: CockpitEntry[];
  blocked: string[];
  channel: 'connected' | 'not_connected';
  levels: CockpitLevel[];
  note: string;
}

export interface CockpitPlanSummary { file: string; goal: string; steps: number; approvals: number; at: number }

export interface CockpitStep {
  id: string;
  title: string;
  action: { kind: string; target: string; summary: string };
  level: RiskLevel;
  reason: string;
  expected: string;
  needsApproval: boolean;
}

export interface CockpitPlan {
  goal: string;
  mode: 'demo';
  steps: CockpitStep[];
  approvals: number;
  channel: 'connected' | 'not_connected';
  note: string;
}

export interface CockpitDecision {
  recorded: boolean;
  decision: 'approve' | 'reject';
  planFile: string;
  steps: number;
  executed: boolean;
  channel: 'connected' | 'not_connected';
  message: string;
}

export function fetchCockpitConfig(): Promise<CockpitConfig> {
  return api.get('/cockpit/config');
}

export function fetchCockpitPlans(): Promise<{ items: CockpitPlanSummary[]; count: number }> {
  return api.get('/cockpit/plans');
}

export function fetchCockpitPlan(file: string): Promise<CockpitPlan> {
  return api.get('/cockpit/plans/' + encodeURIComponent(file));
}

export function decideCockpit(planFile: string, decision: 'approve' | 'reject'): Promise<CockpitDecision> {
  return api.post('/cockpit/decisions', { planFile, decision });
}