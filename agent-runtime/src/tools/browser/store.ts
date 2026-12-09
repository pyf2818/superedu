/**
 * 通道运行数据的落盘：站点规则、填报计划、执行报告、证据文件、留痕审计。
 * 全部放在工作区 .channel/ 下，跟 .cockpit/.audit 一样，随时可以人工翻查原始文件。
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserEvidence, BrowserFillPlan, BrowserRunReport, BrowserRunSummary, BrowserSiteRule } from '../../../../packages/sdk/src/index.ts';
import { sha256Of } from './receipt.ts';

export function channelDir(root: string): string { return join(root, '.channel'); }
export function profileDir(root: string): string { return join(channelDir(root), 'profile'); }
export function evidenceDir(root: string): string { return join(channelDir(root), 'evidence'); }
export function runsDir(root: string): string { return join(channelDir(root), 'runs'); }
export function plansDir(root: string): string { return join(channelDir(root), 'plans'); }

function readJson<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** 学校自建站点规则：设置中心写入，通道判定时与内置规则合并 */
export function loadSchoolSites(root: string): BrowserSiteRule[] {
  const parsed = readJson<{ sites?: BrowserSiteRule[] }>(join(channelDir(root), 'sites.json'));
  const list = parsed?.sites;
  if (!Array.isArray(list)) return [];
  return list
    .filter((s) => typeof s?.host === 'string' && s.host.trim() !== '')
    .map((s) => ({
      id: String(s.id ?? ''), label: String(s.label ?? s.host), host: String(s.host).trim(),
      port: typeof s.port === 'number' ? s.port : undefined,
      pathPrefix: typeof s.pathPrefix === 'string' && s.pathPrefix ? s.pathPrefix : undefined,
      note: String(s.note ?? ''), source: 'school' as const,
    }));
}

export function saveSchoolSites(root: string, sites: BrowserSiteRule[]): void {
  mkdirSync(channelDir(root), { recursive: true });
  writeFileSync(join(channelDir(root), 'sites.json'), JSON.stringify({ sites, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
}

/** 证据落盘：写文件的同时算哈希，报告里只认哈希与字节数，不认「我截了图」这句自述 */
export function writeEvidence(root: string, runId: string, kind: BrowserEvidence['kind'], fileName: string, content: string): BrowserEvidence {
  const dir = join(evidenceDir(root), runId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, fileName), content, 'utf8');
  return { kind, file: runId + '/' + fileName, sha256: sha256Of(content), bytes: Buffer.byteLength(content, 'utf8') };
}

export function writeBinaryEvidence(root: string, runId: string, fileName: string, data: Uint8Array): BrowserEvidence {
  const dir = join(evidenceDir(root), runId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, fileName), data);
  return { kind: 'screenshot', file: runId + '/' + fileName, sha256: sha256Of(data), bytes: data.length };
}

export function evidencePath(root: string, runId: string, fileName: string): string | null {
  const safeRun = runId.replace(/[^\w.-]/g, '');
  const safeFile = fileName.replace(/[^\w.-]/g, '');
  if (!safeRun || !safeFile) return null;
  const abs = join(evidenceDir(root), safeRun, safeFile);
  return existsSync(abs) ? abs : null;
}

export function savePlan(root: string, plan: BrowserFillPlan): void {
  mkdirSync(plansDir(root), { recursive: true });
  writeFileSync(join(plansDir(root), plan.planId + '.json'), JSON.stringify(plan, null, 2), 'utf8');
}

export function readPlan(root: string, planId: string): BrowserFillPlan | null {
  const safe = planId.replace(/[^\w.-]/g, '');
  if (!safe) return null;
  return readJson<BrowserFillPlan>(join(plansDir(root), safe + '.json'));
}

export function saveRun(root: string, report: BrowserRunReport): void {
  mkdirSync(runsDir(root), { recursive: true });
  writeFileSync(join(runsDir(root), report.runId + '.json'), JSON.stringify(report, null, 2), 'utf8');
}

export function readRun(root: string, runId: string): BrowserRunReport | null {
  const safe = runId.replace(/[^\w.-]/g, '');
  if (!safe) return null;
  return readJson<BrowserRunReport>(join(runsDir(root), safe + '.json'));
}

export function listRuns(root: string, limit = 20): BrowserRunSummary[] {
  const dir = runsDir(root);
  if (!existsSync(dir)) return [];
  const out: BrowserRunSummary[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const report = readJson<BrowserRunReport>(join(dir, file));
    if (!report?.runId) continue;
    out.push({
      runId: report.runId, goal: report.goal ?? '', url: report.url ?? '', submitted: Boolean(report.submitted),
      receiptCode: report.receipt?.code ?? '', verified: Boolean(report.receipt?.verified),
      actor: report.actor ?? '', at: report.endedAt ?? String(statSync(join(dir, file)).mtimeMs),
    });
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit);
}

/** 浏览器通道留痕独立一个文件：与对外发送、桌面控制分开核查，互不混淆 */
export function appendBrowserAudit(root: string, entry: Record<string, unknown>): void {
  const dir = join(root, '.audit');
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, 'browser.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n', 'utf8');
}