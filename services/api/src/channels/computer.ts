/**
 * 电脑控制通道（服务端侧）：负责「授权」与「下发」，不负责执行。
 *
 * 分工是刻意的：
 *   - 授权在服务端做（有身份、有审计、有指纹核对），一次授权只对应一个动作、5 分钟内有效；
 *   - 执行在本机代理做（services/local-agent），它自己有 token、一次性 nonce、停止开关与频率上限。
 * 这样「服务端被冒用」和「本机端口被直连」都不能单独把桌面点坏。
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateInput, type InputAction } from '../../../../agent-runtime/src/tools/computer/input.ts';

export interface AgentEnv {
  url: string;
  token: string;
}

export interface AgentStatus {
  state: 'ready' | 'agent_missing' | 'unauthorized' | 'agent_stopped' | 'agent_error';
  url: string;
  input: boolean;
  stopped: boolean;
  foreground: string;
  foregroundHwnd?: number;
  allowKinds: string[];
  blockedKeys: string[];
  message: string;
}

export interface PendingAction {
  id: string;
  action: InputAction;
  expectTitle: string;
  fingerprint: string;
  actor: string;
  createdAt: number;
  expiresAt: number;
  usedAt?: number;
  outcome?: string;
}

export interface ComputerStore {
  pending: PendingAction[];
}

const TTL_MS = 5 * 60_000;

export function agentEnv(env: Record<string, string | undefined> = process.env): AgentEnv {
  return {
    url: (env.SUPEREDU_LOCAL_AGENT_URL ?? 'http://127.0.0.1:8791').replace(/\/+$/, ''),
    token: (env.SUPEREDU_LOCAL_AGENT_TOKEN ?? '').trim(),
  };
}

function storePath(workspaceRoot: string): string {
  return join(workspaceRoot, '.channel', 'computer', 'pending.json');
}

function load(workspaceRoot: string): ComputerStore {
  const abs = storePath(workspaceRoot);
  if (!existsSync(abs)) return { pending: [] };
  try {
    const parsed = JSON.parse(readFileSync(abs, 'utf8')) as Partial<ComputerStore>;
    return { pending: Array.isArray(parsed.pending) ? parsed.pending : [] };
  } catch {
    return { pending: [] };
  }
}

function save(workspaceRoot: string, store: ComputerStore): void {
  const abs = storePath(workspaceRoot);
  mkdirSync(join(workspaceRoot, '.channel', 'computer'), { recursive: true });
  // 只留最近 50 条：这是「待执行/刚执行」的台账，不是长期审计（长期审计在 .audit）
  const pending = store.pending.slice(-50);
  writeFileSync(abs, JSON.stringify({ pending }, null, 2), 'utf8');
}

/** 指纹：动作内容 + 预期前台窗口。改一个像素或改窗口都要重新授权 */
export function fingerprintOf(action: InputAction, expectTitle: string): string {
  const canonical = JSON.stringify({
    action: {
      amount: action.amount ?? null, button: action.button ?? null, key: action.key ?? null,
      kind: action.kind, text: action.text ?? null, x: action.x ?? null, y: action.y ?? null,
    },
    expectTitle: expectTitle.trim(),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export async function callAgent(config: AgentEnv, path: string, body: Record<string, unknown>, timeoutMs = 3000): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(config.url + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-agent-token': config.token },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    parsed = { raw: text.slice(0, 200) };
  }
  return { status: res.status, json: parsed };
}

/** 通道状态：代理没起、token 不对、被停止，三种情况必须分开说，不要笼统说「不可用」 */
export async function computerAgentStatus(env?: Record<string, string | undefined>): Promise<AgentStatus> {
  const config = agentEnv(env);
  const base: AgentStatus = {
    state: 'agent_missing', url: config.url, input: false, stopped: false, foreground: '',
    allowKinds: [], blockedKeys: [], message: '',
  };
  if (!config.token) {
    return { ...base, message: '后端未配置 SUPEREDU_LOCAL_AGENT_TOKEN：无法与教师机代理通信（这不是通道故障，是没配置）' };
  }
  try {
    const res = await fetch(config.url + '/health', { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return { ...base, state: 'agent_error', message: '代理健康检查返回 HTTP ' + res.status };
    const health = (await res.json()) as Record<string, unknown>;
    const stopped = health.stopped === true;
    return {
      ...base,
      state: stopped ? 'agent_stopped' : 'ready',
      input: health.input === true,
      stopped,
      foreground: String(health.foreground ?? ''),
      ...(Number.isFinite(health.foregroundHwnd) && (health.foregroundHwnd as number) > 0 ? { foregroundHwnd: Number(health.foregroundHwnd) } : {}),
      allowKinds: Array.isArray(health.allowKinds) ? health.allowKinds.map(String) : [],
      blockedKeys: Array.isArray(health.blockedKeys) ? health.blockedKeys.map(String) : [],
      message: stopped
        ? '本机代理处于停止状态：需人工恢复后才接受动作'
        : health.input === true ? '本机代理在线，键鼠通道可用（每个动作需逐次授权）' : '本机代理在线，但当前平台不支持键鼠注入（只读观察仍可用）',
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ...base, message: '连不上本机代理（' + config.url + '）：' + message + '；请先在教师机启动 node services/local-agent/src/main.ts' };
  }
}

export type AuthorizeResult = { ok: true; pending: PendingAction } | { ok: false; code: string; message: string };

/** 生成一条待执行授权：只登记，不执行；执行必须带同一指纹再来一次 */
export function authorizeAction(workspaceRoot: string, actor: string, input: { action: InputAction; expectTitle?: string }): AuthorizeResult {
  const checked = validateInput(input.action);
  if (!checked.ok) return { ok: false, code: checked.code, message: checked.reason };
  const expectTitle = String(input.expectTitle ?? '').trim();
  const now = Date.now();
  const pending: PendingAction = {
    id: 'ca-' + now.toString(36) + '-' + randomBytes(3).toString('hex'),
    action: input.action,
    expectTitle,
    fingerprint: fingerprintOf(input.action, expectTitle),
    actor,
    createdAt: now,
    expiresAt: now + TTL_MS,
  };
  const store = load(workspaceRoot);
  store.pending.push(pending);
  save(workspaceRoot, store);
  return { ok: true, pending };
}

export function pendingOf(workspaceRoot: string, id: string): PendingAction | undefined {
  return load(workspaceRoot).pending.find((p) => p.id === id);
}

export type RunResult = { ok: boolean; code: string; message: string; pending?: PendingAction; agent?: Record<string, unknown> };

/** 执行一条已授权动作：指纹必须一致、未执行过、未过期；执行完立即标记，重放会被拒 */
export async function runAuthorizedAction(
  workspaceRoot: string,
  id: string,
  fingerprint: string,
  env?: Record<string, string | undefined>,
): Promise<RunResult> {
  const store = load(workspaceRoot);
  const item = store.pending.find((p) => p.id === id);
  if (!item) return { ok: false, code: 'not_found', message: '没有这条待执行授权：' + id };
  if (item.usedAt) return { ok: false, code: 'already_used', message: '该授权已执行过（' + new Date(item.usedAt).toLocaleString() + '），请重新授权' };
  if (item.expiresAt <= Date.now()) return { ok: false, code: 'expired', message: '授权已过期（有效期 5 分钟），请重新授权' };
  if (!fingerprint || fingerprint !== item.fingerprint) {
    return { ok: false, code: 'fingerprint_mismatch', message: '指纹不符：动作或目标窗口与授权时不一致，已拒绝执行' };
  }
  const config = agentEnv(env);
  if (!config.token) return { ok: false, code: 'agent_not_configured', message: '后端未配置 SUPEREDU_LOCAL_AGENT_TOKEN' };
  let res;
  try {
    res = await callAgent(config, '/act', {
      actionId: item.id,
      nonce: randomBytes(16).toString('hex'),
      expiresAt: Date.now() + 30_000,
      expectTitle: item.expectTitle,
      action: item.action,
    }, 30_000);
  } catch (err) {
    return { ok: false, code: 'agent_unreachable', message: '本机代理不可达：' + (err instanceof Error ? err.message : String(err)), pending: item };
  }
  item.usedAt = Date.now();
  item.outcome = String(res.json.error ?? (res.json.ok === true ? 'ok' : 'agent_error'));
  save(workspaceRoot, store);
  const ok = res.status === 200 && res.json.ok === true;
  return {
    ok,
    code: ok ? 'ok' : String(res.json.error ?? 'agent_error'),
    message: String(res.json.message ?? res.json.detail ?? ''),
    pending: item,
    agent: res.json,
  };
}

/** 停止开关：一次性关掉本机代理的全部键鼠能力（只读观察不受影响） */
export async function stopComputerAgent(env?: Record<string, string | undefined>): Promise<{ ok: boolean; message: string; stopped: boolean }> {
  const config = agentEnv(env);
  if (!config.token) return { ok: false, message: '后端未配置 SUPEREDU_LOCAL_AGENT_TOKEN', stopped: false };
  try {
    const res = await callAgent(config, '/stop', {});
    return { ok: res.status === 200, message: res.status === 200 ? '已停止本机代理的键鼠通道' : '停止失败：HTTP ' + res.status, stopped: res.json.stopped === true };
  } catch (err) {
    return { ok: false, message: '本机代理不可达：' + (err instanceof Error ? err.message : String(err)), stopped: false };
  }
}