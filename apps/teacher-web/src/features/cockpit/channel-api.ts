/** 浏览器通道的前端访问层：只做路径与类型映射，协议类型来自 @superedu/sdk */
import { api } from '@superedu/sdk';
import type {
  BrowserChannelStatus, BrowserFieldPlan, BrowserFillPlan, BrowserRunAccepted, BrowserRunReport, BrowserRunSummary, BrowserSiteRule,
} from '@superedu/sdk';

const API_BASE = (globalThis as { __SUPEREDU_API__?: string }).__SUPEREDU_API__ ?? '/api/v1';

export interface ChannelSitesResponse {
  items: BrowserSiteRule[];
  count: number;
  builtin: number;
  school: number;
  note: string;
}

export interface BrowserPlanResponse {
  plan: BrowserFillPlan;
  skipped: string[];
  confirmHint: string;
}

export interface BrowserRunInput {
  url: string;
  goal: string;
  fields: BrowserFieldPlan[];
  submit: boolean;
  planId?: string;
  planHash?: string;
}

export interface BrowserRunListResponse {
  items: BrowserRunSummary[];
  count: number;
  submitted: number;
  verified: number;
}

export function fetchChannelStatus(): Promise<BrowserChannelStatus> {
  return api.get('/channel/browser/status');
}

export function fetchChannelSites(): Promise<ChannelSitesResponse> {
  return api.get('/channel/browser/sites');
}

export function addChannelSite(input: { host: string; label?: string; port?: number; pathPrefix?: string; note?: string }): Promise<{ rule: BrowserSiteRule; message: string }> {
  return api.post('/channel/browser/sites', input);
}

export function removeChannelSite(id: string): Promise<{ removed: boolean; message: string }> {
  return api.post('/channel/browser/sites/' + encodeURIComponent(id) + '/remove', {});
}

export function createBrowserPlan(input: { url: string; goal: string; fields: BrowserFieldPlan[] }): Promise<BrowserPlanResponse> {
  return api.post('/channel/browser/plans', input);
}

export function runBrowser(input: BrowserRunInput): Promise<BrowserRunAccepted> {
  return api.post('/channel/browser/runs', input);
}

export function fetchBrowserRuns(): Promise<BrowserRunListResponse> {
  return api.get('/channel/browser/runs');
}

export function fetchBrowserRun(runId: string): Promise<BrowserRunReport> {
  return api.get('/channel/browser/runs/' + encodeURIComponent(runId));
}

/** 证据文件地址：服务端按 runId/文件名 两段解析，这里不做编码以免把分隔符吃掉 */
export function browserEvidenceUrl(file: string): string {
  return API_BASE + '/channel/browser/evidence/' + file;
}