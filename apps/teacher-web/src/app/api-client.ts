/** 后端访问封装：只做路径与类型映射，不含 UI 状态；协议类型一律来自 @superedu/sdk */
import { api, subscribeTaskEvents } from '@superedu/sdk';
import type { AgentEvent, ArtifactRef, CapabilityCatalog, PlanStep, Platform, RiskLevel, TaskMaterial, TaskStatus } from '@superedu/sdk';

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
  /** 用户在输入框里关联的资料（知识库文件、资料库文件/文件夹）：正文随任务带进上下文 */
  materials?: TaskMaterial[];
  planApprovalRequired?: boolean;
  sandbox?: 'read-only' | 'workspace-write' | 'full-access';
  /** 多智能体协作开关：不填由服务端按任务复杂度决定 */
  multiAgent?: boolean;
  /** 联网搜索开关：开＝本轮直接可用 WebSearch / WebFetch 取外部公开信息 */
  webSearch?: boolean;
  /** 模型推理强度 */
  reasoningEffort?: 'low' | 'medium' | 'high';
  /** 执行模式：auto 只问 L3 危险操作；semi 计划先确认+L3 问；manual 每个非只读都问 */
  execMode?: 'auto' | 'semi' | 'manual';
}

/** 数据文件（办公 Agent 的输入源表）：只走文本通道，不做二进制上传 */
export interface InputFile { name: string; size: number; updatedAt: string; header: string[]; rows: number }

export function fetchInputFiles(): Promise<{ items: InputFile[]; dir: string }> {
  return api.get('/inputs');
}

/* ------------------------------------------------------ 工作区文件编辑器（办公右侧板） */

export type DocKind = 'sheet' | 'text' | 'doc' | 'html';

export interface DocMeta {
  name: string;
  kind: DocKind;
  ext: string;
  size: number;
  updatedAt: string;
  editable: boolean;
}

export interface DocView extends DocMeta {
  /** sheet：二维表；text/html/doc：原文（doc 为 Markdown 回写口径） */
  grid?: string[][];
  text?: string;
  sheetName?: string;
  note?: string;
}

export interface DocSaveResult { name: string; kind: DocKind; size: number; updatedAt: string }

export function fetchDocs(): Promise<{ items: DocMeta[]; count: number }> {
  return api.get('/docs');
}

export function fetchDoc(name: string): Promise<{ item: DocView }> {
  return api.get('/docs/item?name=' + encodeURIComponent(name));
}

export function saveDoc(input: { name: string; text?: string; grid?: string[][]; sheetName?: string }): Promise<{
  item: DocSaveResult; note: string;
}> {
  return api.post('/docs/save', input);
}

export function uploadInputFile(name: string, text: string): Promise<InputFile & { overwritten: boolean }> {
  return api.post('/inputs/files', { name, text });
}

export * from './api-library.ts';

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
  /** 上次采集抓到的完整正文规模（0/未采集时缺省） */
  contentChars?: number;
  contentAt?: string | null;
  /** 上次采集一共抓了几页（源页面 + 同站跟进页） */
  pagesFetched?: number;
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

export interface CompPreset {
  id: string; name: string; url: string; scope: '国家级' | '省级' | '行业' | '国际'; note: string; verified: boolean; imported: boolean;
}

/** 某个信息源最近一次抓到的整页原文：侧边栏预览用它，不用节点里的证据摘要 */
export interface CompSourceContent { sourceId: string; name: string; url: string | null; chars: number; contentAt: string | null; content: string }

export function fetchCompSourceContent(sourceId: string): Promise<CompSourceContent> {
  return api.get('/competition/sources/' + encodeURIComponent(sourceId) + '/content');
}

export function fetchCompPresets(): Promise<{ scopes: string[]; items: CompPreset[] }> {
  return api.get('/competition/presets');
}

export function importCompPresets(ids: string[]): Promise<{
  added: string[]; skipped: string[]; failed: Array<{ id: string; error: string }>; total: number;
}> {
  return api.post('/competition/presets/import', { ids });
}

export function fetchCompSources(): Promise<{ items: CompSource[]; lastRunAt: string | null; runs: CompRun[] }> {
  return api.get('/competition/sources');
}

export interface CompWatchView {
  config: { enabled: boolean; intervalHours: number; withFiles: boolean; lastTriggeredAt?: string; lastResult?: { at: string; okSources: number; failedSources: number; addedNodes: number; error?: string } };
  failedSources: Array<{ id: string; name: string; lastError: string | null; lastRunAt: string | null }>;
  totalSources: number;
}

/** 定时巡检状态：启用与否、上次结果、失败源；只做展示，配置变更在设置/管理入口 */
export function fetchCompWatch(): Promise<CompWatchView> {
  return api.get('/competition/watch');
}

/** 手动触发一轮巡检（教师可用），返回本轮汇总 */
export function runCompWatch(): Promise<{ result: NonNullable<CompWatchView['config']['lastResult']> }> {
  return api.post('/competition/watch/run', {});
}

export interface CompSearchHit {
  title: string;
  url: string;
  snippet: string;
  host: string;
  /** 命中官方域名后缀（gov.cn / edu.cn / org）时为 true，界面据此置顶并加标记 */
  official: boolean;
}

/** 联网检索：服务端抓公开搜索页并解析，返回候选入口，不代替人做确认 */
export function searchCompSources(query: string): Promise<{ query: string; hits: CompSearchHit[]; note: string }> {
  return api.post('/competition/search', { query });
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

export interface HealthInfo {
  ok: boolean;
  model: string;
  kb: KbStats;
  /** 模型是否真的可用：界面据此决定放不放行，而不是靠猜（后端 /health 一定会带这一段） */
  modelState?: { ready: boolean; label: string; hint?: string };
}

/** 当前身份真正落盘的工作区：游客用固定游客目录，界面标签必须说清是哪一个 */
export interface WorkspaceInfo { workspace: string; trial: boolean }

export function fetchWorkspace(): Promise<WorkspaceInfo> {
  return api.get('/meta/workspace');
}

export function fetchHealth(): Promise<HealthInfo> {
  return api.get('/health');
}

const API_BASE = (globalThis as { __SUPEREDU_API__?: string }).__SUPEREDU_API__ ?? '/api/v1';

/** 产物预览地址：文件名由服务端事件给出（ArtifactRef.fileName），前端不猜路径 */
export function artifactUrl(fileName: string): string {
  return API_BASE + '/artifacts/' + encodeURIComponent(fileName) + '/raw';
}
/* ------------------------------------------------ 内核能力目录 */

/** 能力面板的数据源：工具、通道、分级都由服务端给出，前端不另写一份「我能做什么」；platform 决定这份目录属于哪个 Agent */
export function fetchCapabilities(platform?: NonNullable<CapabilityCatalog['platform']>): Promise<CapabilityCatalog> {
  return api.get('/meta/capabilities' + (platform ? '?platform=' + encodeURIComponent(platform) : ''));
}
