/**
 * 本机代理（教师机侧）：真实键鼠动作只在这里执行。
 *
 * 三个约束缺一不可：
 *   1. 只听 127.0.0.1，默认端口 8791，不对外暴露；
 *   2. 每个请求必须带共享 token（服务端与代理各持一份，不进仓库）；
 *   3. 每个动作必须带一次性 nonce，且代理自己有停止开关与频率上限。
 * 动作合法性（白名单、系统热键）由 agent-runtime/tools/computer/input.ts 统一判定，这里不重写一套。
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import {
  BLOCKED_KEYS, INPUT_KINDS, describeInput, runInput, validateInput, type InputAction,
} from '../../../agent-runtime/src/tools/computer/input.ts';
import { captureScreen, probeDesktop } from '../../../agent-runtime/src/tools/computer/desktop.ts';
import { createGuard, maskToken, type Guard } from './guard.ts';

export interface LocalAgentOptions {
  token: string;
  dataDir: string;
  host?: string;
  now?: () => number;
}

export interface LocalAgent {
  server: Server;
  guard: Guard;
  describe: () => { service: string; token: string; dataDir: string; input: boolean };
}

interface ActBody {
  actionId?: string;
  nonce?: string;
  expiresAt?: number;
  expectTitle?: string;
  /** 窗口句柄锁：标题可能重名，句柄锁到具体窗口实例 */
  expectHwnd?: number;
  action?: InputAction;
}

function digest(text: string): Buffer {
  return createHash('sha256').update(text).digest();
}

/** 常量时间比较：token 短也不给时序侧信道留口子 */
function tokenOk(header: string | undefined, token: string): boolean {
  if (!header || !token) return false;
  return timingSafeEqual(digest(header), digest(token));
}

async function readJson(req: IncomingMessage, limit = 64 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > limit) throw new Error('请求体过大');
    chunks.push(buf);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  const parsed = JSON.parse(text) as unknown;
  if (typeof parsed !== 'object' || parsed === null) throw new Error('请求体必须是 JSON 对象');
  return parsed as Record<string, unknown>;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text) });
  res.end(text);
}

export function createLocalAgent(opts: LocalAgentOptions): LocalAgent {
  const now = opts.now ?? Date.now;
  const guard = createGuard({ dataDir: opts.dataDir, now });
  const input = process.platform === 'win32';

  async function act(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!tokenOk(req.headers['x-agent-token'] as string | undefined, opts.token)) {
      guard.audit({ action: 'act', outcome: 'denied', reason: 'token' });
      json(res, 401, { ok: false, error: 'unauthorized', message: '缺少或错误的代理 token' });
      return;
    }
    if (guard.stopped()) {
      guard.audit({ action: 'act', outcome: 'denied', reason: 'stopped' });
      json(res, 403, { ok: false, error: 'stopped', message: '本机代理处于停止状态，需人工恢复后才接受动作' });
      return;
    }
    let body: ActBody;
    try {
      body = (await readJson(req)) as ActBody;
    } catch (err) {
      json(res, 400, { ok: false, error: 'bad_body', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const action = (body.action ?? {}) as InputAction;
    const checked = validateInput(action);
    if (!checked.ok) {
      guard.audit({ action: 'act', outcome: 'denied', reason: checked.code, input: action });
      json(res, 400, { ok: false, error: checked.code, message: checked.reason });
      return;
    }
    const denial = guard.consume(String(body.nonce ?? ''), Number(body.expiresAt ?? 0));
    if (denial) {
      guard.audit({ action: 'act', outcome: 'denied', reason: denial, actionId: body.actionId ?? '' });
      json(res, 403, { ok: false, error: denial, message: denyMessage(denial) });
      return;
    }
    if (!input) {
      json(res, 501, { ok: false, error: 'unsupported_platform', message: '本机代理只在 Windows 上执行键鼠动作' });
      return;
    }
    const expect = String(body.expectTitle ?? '').trim();
    if (expect) {
      const probe = probeDesktop();
      if (!probe.available || !probe.foreground.includes(expect)) {
        guard.audit({ action: 'act', outcome: 'denied', reason: 'foreground_mismatch', expect, foreground: probe.foreground });
        json(res, 409, {
          ok: false, error: 'foreground_mismatch',
          message: '当前前台窗口是「' + (probe.foreground || '未识别') + '」，与预期「' + expect + '」不符，已中止（不做任何输入）',
        });
        return;
      }
    }
    const hwnd = body.expectHwnd;
    if (hwnd !== undefined && Number.isFinite(hwnd) && hwnd > 0) {
      const probe = probeDesktop();
      if (!probe.available || probe.foregroundHwnd !== hwnd) {
        guard.audit({ action: 'act', outcome: 'denied', reason: 'hwnd_mismatch', expect: hwnd, actual: probe.foregroundHwnd ?? null });
        json(res, 409, {
          ok: false, error: 'hwnd_mismatch',
          message: '前台窗口句柄是「' + String(probe.foregroundHwnd ?? '未识别') + '」，与授权时锁定的「' + hwnd + '」不符，已中止（窗口可能被替换）',
        });
        return;
      }
    }
    const result = runInput(action);
    const evidence = result.ok ? captureScreen(join(opts.dataDir, 'evidence', 'act-' + now().toString(36) + '.png')) : undefined;
    guard.audit({
      action: 'act', actionId: body.actionId ?? '', kind: action.kind, input: describeInput(action),
      outcome: result.ok ? 'ok' : 'failed', detail: result.detail, evidence: evidence?.ok ? evidence.path : null,
    });
    json(res, result.ok ? 200 : 500, {
      ok: result.ok,
      actionId: body.actionId ?? '',
      detail: result.detail,
      foreground: result.foreground ?? '',
      evidence: evidence?.ok ? { path: evidence.path, bytes: evidence.bytes, size: evidence.size } : null,
      at: new Date(now()).toISOString(),
      error: result.error,
    });
  }

  const server = createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    if (req.method === 'GET' && url === '/health') {
      const probe = probeDesktop();
      json(res, 200, {
        ok: true,
        service: 'superedu-local-agent',
        platform: process.platform,
        input,
        stopped: guard.stopped(),
        foreground: probe.foreground,
        ...(probe.foregroundHwnd ? { foregroundHwnd: probe.foregroundHwnd } : {}),
        allowKinds: INPUT_KINDS,
        blockedKeys: BLOCKED_KEYS,
        at: new Date(now()).toISOString(),
      });
      return;
    }
    if (req.method === 'POST' && url === '/act') {
      void act(req, res);
      return;
    }
    if (req.method === 'POST' && (url === '/stop' || url === '/resume')) {
      if (!tokenOk(req.headers['x-agent-token'] as string | undefined, opts.token)) {
        json(res, 401, { ok: false, error: 'unauthorized', message: '缺少或错误的代理 token' });
        return;
      }
      if (url === '/stop') guard.stop('服务端下发停止');
      else guard.resume();
      json(res, 200, { ok: true, stopped: guard.stopped() });
      return;
    }
    json(res, 404, { ok: false, error: 'not_found', path: url });
  });

  return {
    server,
    guard,
    describe: () => ({ service: 'superedu-local-agent', token: maskToken(opts.token), dataDir: opts.dataDir, input }),
  };
}

function denyMessage(denial: string): string {
  if (denial === 'nonce_required') return '缺少一次性 nonce：动作必须逐次授权';
  if (denial === 'nonce_expired') return '授权已过期，请重新确认该动作';
  if (denial === 'nonce_reused') return '该授权已被使用过，不允许重放';
  if (denial === 'rate_limited') return '动作过于频繁（每分钟上限），已拒绝';
  return '本机代理已停止';
}