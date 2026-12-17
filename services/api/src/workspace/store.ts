/**
 * 工作空间绑定：用户把 Agent 的工作区指到自己真实的本机目录。
 * 这里只做三件事——校验路径、按用户存取、失效即作废；不做任何「猜目录」的兜底。
 */
import { accessSync, constants, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, parse, resolve } from 'node:path';

export interface BindingRecord { path: string; boundAt: number }

export interface WorkspaceView {
  path: string;
  bound: boolean;
  defaultPath: string;
  writable: boolean;
  reason?: string;
}

export type BindOutcome = { ok: true; view: WorkspaceView } | { ok: false; code: string; message: string };

/** 盘符根、系统目录、用户主目录本身都不当工作区：写进去没有边界，误删代价太大 */
const DENY_EXACT = new Set(['c:\\windows', 'c:\\program files', 'c:\\program files (x86)', 'c:\\programdata', '/', '/etc', '/usr', '/bin', '/sys', '/proc']);

/**
 * 绑定策略的「路径前缀黑名单」：精确匹配挡不住这些目录下的任意子目录
 * （C:\Windows\System32、C:\Users\别人、D:\ 根下的系统目录），一律按前缀拒。
 * 注意：Windows 大小写与分隔符不敏感，统一转小写再比。
 */
const DENY_PREFIXES: string[] = [
  'c:\\windows',
  'c:\\program files',
  'c:\\program files (x86)',
  'c:\\programdata',
  'c:\\programdata\\',
  'c:\\users\\',
  'c:\\$recycle.bin',
  'c:\\system volume information',
  'c:\\recovery',
  'c:\\perflogs',
  'c:\\windowsapps',
  '/etc',
  '/etc/',
  '/usr',
  '/usr/',
  '/bin',
  '/bin/',
  '/sbin',
  '/sbin/',
  '/sys',
  '/sys/',
  '/proc',
  '/proc/',
  '/boot',
  '/boot/',
  '/var',
  '/var/',
  '/dev',
  '/dev/',
  '/root',
  '/root/',
];

/** 环境变量：额外放开可绑定的根目录（逗号分隔）。空 = 只允许当前用户主目录子树 */
const EXTRA_ROOTS_ENV = 'SUPEREDU_WORKSPACE_ROOTS';

/**
 * 安全优先的取舍（明确写清，不再隐含）：
 *  - 默认只允许绑定「当前用户主目录下的子目录」：工作区是 Agent 可写的真实目录，
 *    放开到任意路径等于把整台机器的读写权交给一个会话，误删/越权代价远大于便利；
 *  - 教师要把工作区放到 D 盘课题目录这类「非主目录路径」，必须显式配置
 *    SUPEREDU_WORKSPACE_ROOTS（如 `D:\\课题,E:\\教学`）放行额外根目录，
 *    配置即授权，没配就按安全默认收口；
 *  - 黑名单在前，额外根目录在后：黑名单命中的路径即使配置了也拒绝，
 *    防止配置里误写 `C:\` 就把整盘放开。
 */
export function normalizeDir(input: string): string {
  const trimmed = input.trim().replace(/^"(.*)"$/, '$1').trim();
  if (!trimmed) return '';
  return resolve(trimmed);
}

/** 额外允许绑定的根目录（环境变量展开；未配置返回空数组） */
export function extraBindRoots(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = (env[EXTRA_ROOTS_ENV] ?? '').trim();
  return raw ? raw.split(',').map((s) => normalizeDir(s)).filter(Boolean) : [];
}

function isUnderHome(path: string, home: string): boolean {
  const h = home.replace(/\/+$/, '').toLowerCase();
  const p = path.replace(/\/+$/, '').toLowerCase();
  return p === h || p.startsWith(h + '\\') || p.startsWith(h + '/');
}

/** 绑定策略判定：用户主目录子树放行；前缀黑名单（系统目录、他人用户目录）拒绝；配置根目录放行；其余拒绝 */
export function checkBindPolicy(path: string, env: NodeJS.ProcessEnv = process.env): string | null {
  try {
    const home = homedir();
    // 默认安全区：当前用户主目录的子目录（主目录本身不算，绑定整个 profile 太宽）
    if (isUnderHome(path, home) && path.toLowerCase() !== home.toLowerCase()) return null;
  } catch {
    /* 拿不到主目录就按黑名单 + 配置根目录判定 */
  }
  const lower = path.replace(/\\/g, '/').toLowerCase();
  for (const denied of DENY_PREFIXES) {
    const d = denied.replace(/\\/g, '/');
    if (lower === d || lower.startsWith(d + '/')) return '系统/受限目录不能当工作区：' + path;
  }
  for (const root of extraBindRoots(env)) {
    if (isUnderRoot(path, root)) return null;
  }
  return '默认只允许把工作区绑定在用户主目录下的子目录；需要绑定其它目录请配置 ' + EXTRA_ROOTS_ENV;
}

function isUnderRoot(path: string, root: string): boolean {
  const r = root.replace(/\/+$/, '').toLowerCase();
  const p = path.replace(/\/+$/, '').toLowerCase();
  return p === r || p.startsWith(r + '\\') || p.startsWith(r + '/');
}

/** 目录本身是否可当工作区：存在、是目录、非盘符根、非精确系统目录、可写 */
export function validateDir(raw: string): { ok: true; path: string } | { ok: false; code: string; message: string } {
  const path = normalizeDir(raw);
  if (!path) return { ok: false, code: 'path_required', message: '请选择一个目录' };
  if (!isAbsolute(path)) return { ok: false, code: 'not_absolute', message: '需要本机绝对路径（例如 D:\\工作\\课题）' };
  if (!existsSync(path)) return { ok: false, code: 'missing', message: '目录不存在：' + path };
  if (!statSync(path).isDirectory()) return { ok: false, code: 'not_dir', message: '这不是目录：' + path };
  const root = parse(path).root;
  if (path.length <= root.length + 1) return { ok: false, code: 'drive_root', message: '盘符根目录不能当工作区，请选它下面的具体文件夹' };
  if (DENY_EXACT.has(path.toLowerCase())) return { ok: false, code: 'system_dir', message: '系统目录不能当工作区：' + path };
  try {
    accessSync(path, constants.W_OK);
  } catch {
    return { ok: false, code: 'not_writable', message: '这个目录当前不可写：' + path };
  }
  return { ok: true, path };
}

/** 绑定校验：先查目录本身可用（存在/是目录/非盘符根/非系统目录），再套绑定策略；顺序保证基础错误码优先 */
export function validateBind(raw: string, env: NodeJS.ProcessEnv = process.env): { ok: true; path: string } | { ok: false; code: string; message: string } {
  const checked = validateDir(raw);
  if (!checked.ok) return checked;
  const denied = checkBindPolicy(checked.path, env);
  if (denied) return { ok: false, code: 'policy_denied', message: denied };
  return checked;
}

/** 绑定表：一个用户一条；文件不存在就是「没绑过」，不预置任何默认值 */
export function createBindingStore(file: string) {
  function load(): Record<string, BindingRecord> {
    if (!existsSync(file)) return {};
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, BindingRecord>) : {};
    } catch {
      return {};
    }
  }

  function save(data: Record<string, BindingRecord>): void {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  }

  return {
    get(userId: string): BindingRecord | undefined {
      return load()[userId];
    },
    set(userId: string, record: BindingRecord): void {
      const data = load();
      data[userId] = record;
      save(data);
    },
    clear(userId: string): void {
      const data = load();
      delete data[userId];
      save(data);
    },
    file: () => file,
  };
}

/** 绑定目录下的产物目录：和默认工作区同名，界面与文档路由不用为「绑定态」写第二套路径 */
export function artifactsOf(root: string): string {
  return join(root, 'artifacts');
}