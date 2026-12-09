/** 管理端后端访问：只读治理数据（审计、用量、组织、内容安全）；角色由会话决定，前端不声明 */
import { api } from '@superedu/sdk';

export interface AuditItem {
  at: number;
  actor: { id: string; role: string; name?: string };
  action: string;
  target?: string;
  outcome: 'ok' | 'denied' | 'error';
  detail?: Record<string, unknown>;
}

export interface AuditStats {
  total: number;
  days: number;
  byAction: { action: string; count: number }[];
  byOutcome: { outcome: string; count: number }[];
  denied: number;
}

export interface AuditPage { items: AuditItem[]; count: number; windowDays: number; stats: AuditStats }

export interface UsageReport {
  generatedAt: number;
  windowDays: number;
  tasks: { total: number; byPlatform: { platform: string; count: number }[] };
  output: { chars: number };
  tools: { calls: number; failed: number; avgLatencyMs: number; byTool: { tool: string; calls: number; avgLatencyMs: number }[] };
  daily: { date: string; tasks: number; toolCalls: number; outputChars: number }[];
  notes: string[];
}

export function fetchAudit(days: number, action = '', outcome = ''): Promise<AuditPage> {
  const query = ['days=' + days];
  if (action) query.push('action=' + encodeURIComponent(action));
  if (outcome) query.push('outcome=' + encodeURIComponent(outcome));
  return api.get('/audit?' + query.join('&'));
}

export function fetchUsage(days: number): Promise<UsageReport> {
  return api.get('/usage?days=' + days);
}
/* ---------------------------------------------------- 组织与内容安全（M8 第一批） */

export interface OrgUnit { id: string; name: string; kind: 'college' | 'major' | 'class'; parentId: string | null }
export interface OrgMember {
  id: string;
  name: string;
  account: string;
  role: 'teacher' | 'student' | 'org_admin' | 'auditor';
  unitId: string | null;
  status: 'active' | 'disabled';
  joinedAt: number;
}
export interface OrgSummary {
  units: number;
  members: number;
  byRole: { role: string; count: number }[];
  byKind: { kind: string; count: number }[];
  disabled: number;
}
export interface OrgTree { units: OrgUnit[]; colleges: OrgUnit[]; majors: OrgUnit[]; classes: OrgUnit[]; summary: OrgSummary }

export function fetchOrgTree(): Promise<OrgTree> {
  return api.get('/org/tree');
}

export function fetchOrgMembers(query: string): Promise<{ items: OrgMember[]; count: number; summary: OrgSummary }> {
  return api.get('/org/members?q=' + encodeURIComponent(query));
}

export function createOrgUnit(input: { name: string; kind: OrgUnit['kind']; parentId: string | null }): Promise<{ unit: OrgUnit; summary: OrgSummary }> {
  return api.post('/org/units', input);
}

export function setMemberRole(id: string, memberRole: OrgMember['role']): Promise<{ member: OrgMember }> {
  return api.post('/org/members/' + encodeURIComponent(id) + '/role', { memberRole });
}

export function setMemberStatus(id: string, memberStatus: OrgMember['status']): Promise<{ member: OrgMember }> {
  return api.post('/org/members/' + encodeURIComponent(id) + '/status', { memberStatus });
}

export interface LexiconRuleView { word: string; level: 'block' | 'watch'; reason: string }

export interface SafetySummary {
  pending: number;
  blocked: number;
  flagged: number;
  approved: number;
  rejected: number;
  topWords: { word: string; count: number }[];
  rules: number;
}

export interface ReviewItemView {
  id: string;
  kind: 'kb-document' | 'practice-set' | 'plaza-post' | 'plaza-comment';
  title: string;
  ownerId: string;
  role: string;
  verdict: 'blocked' | 'flagged';
  hits: { word: string; level: string; reason: string }[];
  excerpt: string;
  at: number;
  status: 'pending' | 'approved' | 'rejected';
  decidedBy?: string;
  decidedAt?: number;
  note?: string;
  /** 举报入队项：被举报对象 id、举报人、举报理由 */
  refId?: string;
  source?: 'precheck' | 'report';
  reporterId?: string;
  reportReason?: string;
}

export function fetchLexicon(): Promise<{ rules: LexiconRuleView[]; watchThreshold: number; note: string }> {
  return api.get('/safety/lexicon');
}

export function addLexiconRule(input: { word: string; level: LexiconRuleView['level']; reason: string }): Promise<{ ok: boolean; rules: LexiconRuleView[] }> {
  return api.post('/safety/lexicon', input);
}

export function removeLexiconRule(word: string): Promise<{ ok: boolean; rules: LexiconRuleView[] }> {
  return api.post('/safety/lexicon/remove', { word });
}

export function setWatchThreshold(watchThreshold: number): Promise<{ ok: boolean; watchThreshold: number }> {
  return api.post('/safety/threshold', { watchThreshold });
}

export function fetchReviews(status: 'pending' | 'approved' | 'rejected' = 'pending'): Promise<{ items: ReviewItemView[]; count: number; status: string; summary: SafetySummary }> {
  return api.get('/safety/reviews?status=' + status);
}

export function decideReview(id: string, status: 'approved' | 'rejected', note: string): Promise<{ item: ReviewItemView; summary: SafetySummary }> {
  return api.post('/safety/reviews/' + encodeURIComponent(id) + '/decide', { status, note });
}

export function fetchSafetySummary(): Promise<SafetySummary> {
  return api.get('/safety/summary');
}