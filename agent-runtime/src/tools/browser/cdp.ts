/**
 * 最小 CDP 客户端：只用 Node 原生能力（fetch + 全局 WebSocket）驱动真实浏览器，
 * 不引入 Playwright 之类重依赖，也不做任何「假装驱动」的兜底——连不上就如实报错。
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';

export type BrowserEngine = 'msedge' | 'chrome' | 'custom';

export interface BrowserBinary { engine: BrowserEngine; label: string; path: string }

const CANDIDATES: Array<{ engine: BrowserEngine; path: string }> = [
  { engine: 'msedge', path: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
  { engine: 'msedge', path: 'C:/Program Files/Microsoft/Edge/Application/msedge.exe' },
  { engine: 'chrome', path: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
  { engine: 'chrome', path: 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe' },
  { engine: 'chrome', path: '/usr/bin/google-chrome' },
  { engine: 'chrome', path: '/usr/bin/chromium' },
  { engine: 'chrome', path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
];

/** 浏览器探测：可用 SUPEREDU_BROWSER_PATH 指定；探不到就返回 null，由上层如实报告不可用 */
export function findBrowser(env: Record<string, string | undefined> = process.env): BrowserBinary | null {
  const custom = env.SUPEREDU_BROWSER_PATH;
  if (custom && existsSync(custom)) return { engine: 'custom', label: '指定的浏览器', path: custom };
  for (const c of CANDIDATES) {
    if (existsSync(c.path)) {
      return { engine: c.engine, label: c.engine === 'msedge' ? 'Microsoft Edge' : 'Google Chrome', path: c.path };
    }
  }
  return null;
}

/** 通道状态用得上的一句话版本：跑一次 --version，不启动正式实例 */
export async function probeBrowser(env: Record<string, string | undefined> = process.env): Promise<{ binary: BrowserBinary | null; version: string }> {
  const binary = findBrowser(env);
  if (!binary) return { binary: null, version: '' };
  const version = await new Promise<string>((resolve) => {
    const proc = spawn(binary.path, ['--version'], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    const timer = setTimeout(() => { proc.kill(); resolve(''); }, 4000);
    proc.stdout.on('data', (buf: Buffer) => { out += String(buf); });
    proc.on('close', () => { clearTimeout(timer); resolve(out.trim()); });
    proc.on('error', () => { clearTimeout(timer); resolve(''); });
  });
  return { binary, version };
}

export async function freePort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitDevtools(port: number, timeoutMs: number): Promise<string> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/json/version');
      if (res.ok) {
        const body = (await res.json()) as { Browser?: string };
        return body.Browser ?? 'unknown';
      }
    } catch {
      /* 尚未就绪 */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('浏览器调试端口未就绪（' + port + '）：浏览器可能未能启动，或被上一次残留的实例接管了 profile');
}

export interface LaunchedBrowser {
  binary: BrowserBinary;
  version: string;
  port: number;
  profileDir: string;
  close(): Promise<void>;
}

/** 启动隔离实例：独立 profile 目录（既不带用户日常 Cookie，也不污染用户浏览器设置） */
export async function launchBrowser(opts: { profileDir: string; binary: BrowserBinary; timeoutMs?: number }): Promise<LaunchedBrowser> {
  // 路径必须绝对化：相对路径会被浏览器解析到它自己的默认用户目录下，导致「接手」用户正在用的实例而拿不到调试端口
  const profileRoot = resolve(opts.profileDir);
  mkdirSync(profileRoot, { recursive: true });
  sweepStaleProfiles(profileRoot);
  // 每次实例独占一个子目录：固定目录一旦被上次残留的浏览器进程占着，浏览器会「转交」给老实例后立刻退出，调试端口永远打不开
  const profileDir = mkdtempSync(join(profileRoot, 'run-'));
  const port = await freePort();
  const args = [
    '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--disable-extensions', '--disable-sync', '--remote-debugging-port=' + port,
    '--user-data-dir=' + profileDir, 'about:blank',
  ];
  const proc: ChildProcess = spawn(opts.binary.path, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let version = '';
  try {
    version = await waitDevtools(port, opts.timeoutMs ?? 20000);
  } catch (err) {
    killTree(proc);
    dropProfile(profileDir);
    throw err;
  }
  return {
    binary: opts.binary, version, port, profileDir,
    async close() {
      // 先让浏览器自己优雅退出（会连带回收渲染进程），再按进程树强杀兜底，避免留下占着 profile 的残留实例
      try {
        const info = await fetch('http://127.0.0.1:' + port + '/json/version').then((r) => r.json()) as { webSocketDebuggerUrl?: string };
        if (info.webSocketDebuggerUrl) {
          const session = await connectCdp(info.webSocketDebuggerUrl);
          await session.send('Browser.close', {}, 2000).catch(() => undefined);
          session.close();
        }
      } catch {
        /* 忽略：实例本来就可能已经退出 */
      }
      await new Promise((r) => setTimeout(r, 300));
      killTree(proc);
      await new Promise((r) => setTimeout(r, 200));
      dropProfile(profileDir);
    },
  };
}

/** 删掉本实例的临时 profile：删不掉（进程还没完全退出）就留给下一次启动时清扫 */
function dropProfile(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* 残留目录由 sweepStaleProfiles 兜底清理 */
  }
}

/** 清掉一天前遗留的 profile 目录：只在浏览器异常退出时才会留下，不及时清理会一直吃磁盘 */
function sweepStaleProfiles(root: string): void {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  try {
    for (const name of readdirSync(root)) {
      if (!name.startsWith('run-')) continue;
      const full = join(root, name);
      try {
        if (statSync(full).mtimeMs < cutoff) rmSync(full, { recursive: true, force: true });
      } catch {
        /* 单个目录删不掉不影响本次启动 */
      }
    }
  } catch {
    /* 目录还不存在或不可读：启动流程继续 */
  }
}

/** 结束整棵进程树：Windows 上用 taskkill /T，其它平台退回 kill */
function killTree(proc: ChildProcess): void {
  const pid = proc.pid;
  if (!pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' }).on('error', () => undefined);
    return;
  }
  try { proc.kill('SIGKILL'); } catch { /* 已退出 */ }
}

export async function openTarget(port: number, url: string): Promise<{ targetId: string; wsUrl: string }> {
  const res = await fetch('http://127.0.0.1:' + port + '/json/new?' + encodeURIComponent(url), { method: 'PUT' });
  if (!res.ok) throw new Error('创建页面失败：HTTP ' + res.status);
  const target = (await res.json()) as { id?: string; webSocketDebuggerUrl?: string };
  if (!target.id || !target.webSocketDebuggerUrl) throw new Error('创建页面失败：调试地址缺失');
  return { targetId: target.id, wsUrl: target.webSocketDebuggerUrl };
}

export async function closeTarget(port: number, targetId: string): Promise<void> {
  try {
    await fetch('http://127.0.0.1:' + port + '/json/close/' + targetId);
  } catch {
    /* 关闭失败不影响结论：实例随 run 结束一并回收 */
  }
}

export interface CdpSession {
  send(method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<unknown>;
  evalValue<T>(expression: string, timeoutMs?: number): Promise<T>;
  close(): void;
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return (value as Record<string, unknown>)[key];
}

export async function connectCdp(wsUrl: string): Promise<CdpSession> {
  if (typeof WebSocket !== 'function') throw new Error('当前 Node 运行时不带 WebSocket，无法驱动浏览器');
  const socket = new WebSocket(wsUrl);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('连接浏览器调试端口超时')), 8000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('连接浏览器调试端口失败')); });
  });
  let seq = 0;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  socket.addEventListener('message', (ev: MessageEvent) => {
    const msg = JSON.parse(String(ev.data)) as { id?: number; result?: unknown; error?: { message?: string } };
    if (typeof msg.id !== 'number') return;
    const slot = pending.get(msg.id);
    if (!slot) return;
    pending.delete(msg.id);
    if (msg.error) slot.reject(new Error(msg.error.message ?? 'CDP 调用失败'));
    else slot.resolve(msg.result);
  });
  function send(method: string, params: Record<string, unknown> = {}, timeoutMs = 20000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      seq += 1;
      const id = seq;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (pending.has(id)) { pending.delete(id); reject(new Error('CDP 调用超时：' + method)); }
      }, timeoutMs);
    });
  }
  return {
    send,
    async evalValue<T>(expression: string, timeoutMs = 20000): Promise<T> {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
      const details = field(result, 'exceptionDetails');
      if (details) throw new Error('页面脚本执行失败：' + JSON.stringify(details).slice(0, 200));
      return field(result, 'result') === undefined
        ? (undefined as T)
        : (field(field(result, 'result'), 'value') as T);
    },
    close() { socket.close(); },
  };
}let browserLock: Promise<unknown> = Promise.resolve();

/**
 * 浏览器实例与隔离 profile 不能并发占用：所有真实浏览器任务（表单填报、PDF 导出等）在这里排队，
 * 后来的请求等待前一个跑完，而不是互相抢 profile 锁后一起失败。
 */
export function withBrowserLock<T>(task: () => Promise<T>): Promise<T> {
  const next = browserLock.then(task);
  browserLock = next.catch(() => undefined);
  return next;
}

/** 要打印成 PDF 的页面：用 CDP 设置文档内容，再由浏览器自己排版（不在 Node 里手写 PDF） */
export async function printHtmlToPdf(session: CdpSession, html: string, options: { timeoutMs?: number } = {}): Promise<Uint8Array> {
  await session.send('Page.enable');
  const tree = await session.send('Page.getFrameTree');
  const frameId = field(field(field(tree, 'frameTree'), 'frame'), 'id');
  if (typeof frameId !== 'string') throw new Error('无法取得页面主框架，PDF 导出中止');
  await session.send('Page.setDocumentContent', { frameId, html });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const printed = await session.send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true }, options.timeoutMs ?? 30000);
  const data = field(printed, 'data');
  if (typeof data !== 'string' || !data) throw new Error('浏览器未返回 PDF 数据');
  return new Uint8Array(Buffer.from(data, 'base64'));
}