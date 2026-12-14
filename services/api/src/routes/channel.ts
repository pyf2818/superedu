/**
 * 浏览器通道路由：通道状态、站点白名单、填报计划。
 * 能力不按角色切：每个 Agent 都能用浏览器通道；安全由站点白名单、红线字段与 L3 审批守，
 * 而白名单的新增/删除仍只对管理角色开放（这是治理动作，不是能力配额）。
 */
import type { BrowserFieldPlan } from '../../../../packages/sdk/src/index.ts';
import {
  buildFillPlan, evidenceDir, loadSchoolSites, probeBrowser, profileDir, redlines, savePlan, siteRules,
} from '../../../../agent-runtime/src/index.ts';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';
import { addSchoolSite, listSites, removeSchoolSite } from '../channels/sites.ts';

const TEACHING_ROLES = ['teacher', 'student', 'org_admin', 'auditor'] as const;

function parseFieldPlans(raw: unknown): BrowserFieldPlan[] {
  if (!Array.isArray(raw)) return [];
  const out: BrowserFieldPlan[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const name = asString(rec.name).trim();
    if (!name) continue;
    out.push({ name, value: asString(rec.value), source: asString(rec.source, '用户给定') });
  }
  return out;
}

export function registerChannelRoutes(router: Router, workspaceRoot: string, audit: AuditStore): void {
  /** 通道状态：浏览器是真的探测出来的；探不到就如实标注不可用 */
  router.get('/api/v1/channel/browser/status', async ({ res }) => {
    const probe = await probeBrowser();
    sendJson(res, 200, {
      state: probe.binary ? 'ready' : 'browser_missing',
      backend: 'local-cdp',
      browser: probe.version,
      engine: probe.binary?.engine ?? 'none',
      profile: profileDir(workspaceRoot),
      evidenceDir: evidenceDir(workspaceRoot),
      sites: listSites(workspaceRoot),
      redlines: redlines(),
      note: probe.binary
        ? '本机浏览器可用于真实填报与提交：填报为 L2（不提交），提交为 L3（需人工确认计划指纹后执行）'
        : '本机未检测到可驱动的浏览器：填报与提交会如实拒绝，不会假装成功（可用 SUPEREDU_BROWSER_PATH 指定浏览器）',
    });
  }, { roles: [...TEACHING_ROLES] });

  router.get('/api/v1/channel/browser/sites', ({ res }) => {
    const items = listSites(workspaceRoot);
    sendJson(res, 200, {
      items, count: items.length,
      builtin: items.filter((s) => s.source === 'builtin').length,
      school: items.filter((s) => s.source === 'school').length,
      note: '内置规则为全国性公开信息源，不可删除；省厅/校级平台由学校管理员按需添加',
    });
  }, { roles: [...TEACHING_ROLES] });

  /** 新增学校规则：管理角色专属，写入前做格式校验，落 .channel/sites.json */
  router.post('/api/v1/channel/browser/sites', async ({ req, res, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const result = addSchoolSite(workspaceRoot, {
      id: asString(body.id), label: asString(body.label), host: asString(body.host),
      port: body.port, pathPrefix: asString(body.pathPrefix), note: asString(body.note),
    });
    if (!result.ok) {
      sendJson(res, 400, { error: result.error, message: result.message });
      return;
    }
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'org_admin', name: identity?.name ?? '' },
      action: 'channel.site.add', target: result.rule.id, outcome: 'ok',
      detail: { host: result.rule.host, port: result.rule.port, pathPrefix: result.rule.pathPrefix },
    });
    sendJson(res, 201, { rule: result.rule, message: '已加入站点白名单：' + result.rule.label });
  }, { roles: ['org_admin'] });

  router.post('/api/v1/channel/browser/sites/:id/remove', ({ res, params, identity }) => {
    const result = removeSchoolSite(workspaceRoot, params.id ?? '');
    if (!result.ok) {
      sendJson(res, 404, { error: 'not_found', message: result.message });
      return;
    }
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'org_admin', name: identity?.name ?? '' },
      action: 'channel.site.remove', target: params.id ?? '', outcome: 'ok', detail: {},
    });
    sendJson(res, 200, { removed: true, message: result.message });
  }, { roles: ['org_admin'] });

  /** 生成填报计划：先固定字段与目标站点，人工核对后才允许提交 */
  router.post('/api/v1/channel/browser/plans', async ({ req, res, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const fields = parseFieldPlans(body.fields);
    const built = buildFillPlan({
      goal: asString(body.goal), url: asString(body.url).trim(), fields,
      rules: siteRules(loadSchoolSites(workspaceRoot)),
    });
    if (!built.ok) {
      sendJson(res, 400, { error: built.error, message: built.message });
      return;
    }
    savePlan(workspaceRoot, built.plan);
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'teacher', name: identity?.name ?? '' },
      action: 'channel.plan.create', target: built.plan.planId, outcome: 'ok',
      detail: { url: built.plan.url, fields: built.plan.fields.length, skipped: built.skipped },
    });
    sendJson(res, 201, {
      plan: built.plan,
      skipped: built.skipped,
      confirmHint: '请逐项核对字段与目标站点；确认无误后调用 /channel/browser/runs 并带回 planId 与 planHash 才会真正提交',
    });
  }, { roles: [...TEACHING_ROLES] });
}