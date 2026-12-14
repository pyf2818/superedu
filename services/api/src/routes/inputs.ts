/** 数据文件路由：办公 Agent 的源表网关。只接收 CSV/TSV 文本，落盘在 workspace/uploads，agent 端只读 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Router } from '../http/router.ts';
import type { Identity } from '../auth/service.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import type { AuditStore } from '../audit/store.ts';

const MAX_BYTES = 2 * 1024 * 1024;
/** 文件名白名单：禁止路径分隔符与回退层级，只允许 csv/tsv，避免被写出工作区 */
const NAME_RE = /^[\w\u4e00-\u9fa5.-]+\.(csv|tsv)$/i;

function uploadsDir(root: string): string {
  const dir = join(root, 'uploads');
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** 只做结构画像（列名/行数），业务解读交给办公 Agent 的工具链 */
function profile(text: string): { header: string[]; rows: number } {
  const lines = text.split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.trim().length > 0);
  const first = lines[0] ?? '';
  const delimiter = first.includes('\t') ? '\t' : ',';
  return { header: (first ? first.split(delimiter) : []).map((c) => c.trim()), rows: Math.max(0, lines.length - 1) };
}

export type WorkspacePicker = (identity: Identity | null) => string;

export function registerInputRoutes(router: Router, rootFor: WorkspacePicker, audit: AuditStore): void {
  router.get('/api/v1/inputs', ({ res, identity }) => {
    const dir = uploadsDir(rootFor(identity));
    const items = readdirSync(dir)
      .filter((f) => NAME_RE.test(f))
      .map((f) => {
        const abs = join(dir, f);
        const text = readFileSync(abs, 'utf8').slice(0, 200000);
        return {
          name: f,
          size: statSync(abs).size,
          updatedAt: statSync(abs).mtime.toISOString(),
          ...profile(text),
        };
      })
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    sendJson(res, 200, { items, dir: 'workspace/uploads' });
  });

  router.post('/api/v1/inputs/files', async ({ req, res, identity }) => {
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch (err) {
      sendJson(res, 400, { error: 'bad_request', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const raw = asString(body.name).trim();
    const name = basename(raw);
    const text = asString(body.text);
    if (raw !== name || /[\\/:]/.test(raw)) {
      sendJson(res, 400, { error: 'bad_name', message: '文件名不允许包含路径分隔符或目录跳转' });
      return;
    }
    if (!NAME_RE.test(name)) {
      sendJson(res, 400, { error: 'bad_name', message: '文件名只允许中英文、数字、点、短横线，后缀为 .csv 或 .tsv' });
      return;
    }
    if (!text.trim()) {
      sendJson(res, 400, { error: 'empty_content', message: '文件内容为空' });
      return;
    }
    if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) {
      sendJson(res, 413, { error: 'too_large', message: '单文件上限 2MB；更大的表请先在本地拆分' });
      return;
    }
    const abs = join(uploadsDir(rootFor(identity)), name);
    // 先判定是否覆盖，再写文件——否则「是否覆盖」永远是 true（写之前文件还不存在）
    const existed = existsSync(abs);
    writeFileSync(abs, text.replace(/\r?\n/g, '\n'), 'utf8');
    const info = profile(text);
    audit.record({
      actor: { id: identity?.userId ?? 'anonymous', role: identity?.role ?? 'anonymous', name: identity?.name ?? '' },
      action: 'input.upload',
      target: name,
      outcome: 'ok',
      detail: {
        size: statSync(abs).size, rows: info.rows, columns: info.header.length, overwritten: existed,
        ...(identity?.guest ? { trial: true, trialId: identity.trialId } : {}),
      },
    });
    sendJson(res, 201, { name, size: statSync(abs).size, ...info, overwritten: existed });
  });
}

/** 首次启动写入示例数据：让办公 Agent 的表格链路开箱可用（已存在则不覆盖用户文件） */
export function seedInputFiles(workspaceRoot: string): void {
  const dir = uploadsDir(workspaceRoot);
  const samples: Array<[string, string[]]> = [
    ['技能大赛报名表.csv', [
      '姓名,班级,参赛项目,总分',
      '张伟,计应2301,Web应用开发,86',
      '李娜,计应2301,Web应用开发,92',
      '王强,软件2302,软件测试,78',
      '赵敏,软件2302,软件测试,88',
      '陈晨,计应2301,软件测试,95',
      '刘洋,网络2303,网络系统管理,81',
      '孙悦,网络2303,网络系统管理,90',
      '周航,软件2302,Web应用开发,73',
    ]],
    ['实训成绩汇总.csv', [
      '学号,姓名,班级,实训成绩',
      '2301001,张伟,计应2301,88',
      '2301002,李娜,计应2301,91',
      '2302003,王强,软件2302,76',
      '2302004,赵敏,软件2302,84',
      '2303005,刘洋,网络2303,79',
    ]],
  ];
  for (const [name, lines] of samples) {
    const abs = join(dir, name);
    if (!existsSync(abs)) writeFileSync(abs, lines.join('\n') + '\n', 'utf8');
  }
}
