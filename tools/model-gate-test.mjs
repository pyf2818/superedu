/**
 * 「没有假模型」回归测试：证明产品里不存在内置脚本模型，且没配模型时如实拒绝。
 *
 * 断言分四层：
 *   1) 代码层：运行时里没有 scripted/离线模型实现，路由无兜底；
 *   2) 端口层：未注入模型时 /health 如实报未就绪、/tasks 拒收（409）、不产生任何任务；
 *   3) 计划层：模型给出不可用的计划时抛 plan_invalid，而不是退回内置模板；
 *   4) 注入层：显式注入测试替身后链路才可跑通（说明能力来自模型，不来自产品内置）。
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const checks = [];
function record(name, ok, detail = '') {
  checks.push({ name, ok });
  console.log((ok ? '  \u2713 ' : '  \u2717 ') + name + (detail ? '  — ' + detail : ''));
}

const BASE_PORT = Number(process.env.SUPEREDU_GATE_PORT ?? 8901);
const WORKSPACE = resolve('.tmp', 'model-gate-workspace');

function bootServer(port, extraEnv) {
  const child = spawn(process.execPath, ['services/api/src/server.ts'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, SUPEREDU_WORKSPACE: WORKSPACE, SUPEREDU_PORT: String(port), ...extraEnv },
  });
  child.stderr.on('data', (b) => process.stderr.write('[api] ' + String(b)));
  return child;
}

async function waitHealth(base) {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(base + '/health');
      if (res.ok) return await res.json();
    } catch { /* 等就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('服务未就绪');
}

async function login(base) {
  const res = await fetch(base + '/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account: 'zhang.teacher', password: 'Teach@2026' }),
  });
  return (res.headers.get('set-cookie') ?? '').split(';')[0];
}

function checkSourceLayer() {
  console.log('\n== 1. 代码层：产品内不存在内置模型 ==');
  record('脚本模型实现已从运行时删除', !existsSync('agent-runtime/src/models/scripted.ts'));
  const router = readFileSync('agent-runtime/src/models/router.ts', 'utf8');
  record('模型路由不再兜底任何替身', !/createScriptedProvider|scripted/.test(router), 'router.ts 无 scripted 引用');
  const pkgFiles = ['agent-runtime/src/index.ts', 'services/api/src/app.ts', 'services/api/src/model-providers.ts'];
  const leaked = pkgFiles.filter((f) => /离线脚本模型|createScriptedProvider/.test(readFileSync(f, 'utf8')));
  record('装配层不再提「离线脚本模型」', leaked.length === 0, leaked.join(','));
  const plannerGone = !existsSync('agent-runtime/src/core/planner.ts');
  record('规则计划模板已移出产品（计划改由模型产出）', plannerGone);
}

async function checkNoModel() {
  console.log('\n== 2. 端口层：未配模型时如实拒绝 ==');
  const port = BASE_PORT;
  const base = 'http://localhost:' + port + '/api/v1';
  const child = bootServer(port, { SUPEREDU_MODEL_MODULE: '', SUPEREDU_MODEL_BASE_URL: '', SUPEREDU_MODEL_NAME: '' });
  try {
    const health = await waitHealth(base);
    record('/health 如实报模型未就绪', health.modelState?.ready === false, 'model=' + health.model);
    record('对外不再出现「离线脚本模型」字样', !/离线脚本/.test(JSON.stringify(health)));
    const models = await (await fetch(base + '/models', { headers: { Cookie: await login(base) } })).json();
    record('/models 返回 ready=false 且无可挂载模型', models.ready === false && (models.items ?? []).length === 0,
      'items=' + (models.items ?? []).length);
    const cookie = await login(base);
    const submit = await fetch(base + '/tasks', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ platform: 'teaching', prompt: '为函数参数传递生成一份教案', role: 'teacher' }),
    });
    const body = await submit.json();
    record('未配模型时任务被拒（409 model_required）', submit.status === 409 && body.error === 'model_required',
      'status=' + submit.status + ' error=' + body.error);
    record('拒绝理由给出可执行的下一步（指引去设置）', /设置/.test(body.hint ?? ''), String(body.hint ?? '').slice(0, 26));
    const list = await (await fetch(base + '/tasks', { headers: { Cookie: cookie } })).json();
    record('拒收后没有产生任何「假装跑过」的任务', (list.items ?? []).length === 0, '任务数=' + (list.items ?? []).length);
  } finally {
    child.kill();
  }
}

async function checkPlanGuard() {
  console.log('\n== 3. 计划层：模型计划不可用就如实失败 ==');
  const { planWithModel, createModelRouter } = await import('../agent-runtime/src/index.ts');
  const input = {
    platform: 'teaching', intent: 'lesson-plan', prompt: '为函数参数传递生成一份教案',
    kbBaseIds: [], sandbox: 'workspace-write', user: { id: 'u-teacher-001', name: '张老师', role: 'teacher' },
  };
  const empty = createModelRouter([]);
  record('无模型时路由不返回 provider（也不会造一个）', empty.pick('reasoning.long') === undefined && empty.ready() === false);
  let missingCode = '';
  try {
    await planWithModel({ provider: undefined, capability: 'reasoning.long', input });
  } catch (err) {
    missingCode = err.code ?? '';
  }
  record('无模型时计划直接抛 model_required', missingCode === 'model_required', missingCode);
  const garbage = {
    id: 'garbage', label: '胡说模型', kind: 'remote', capabilities: ['reasoning.long'],
    available: () => true,
    async *stream() {
      yield { type: 'delta', text: '好的，我这就开始（这里没有 JSON）' };
      yield { type: 'done', reason: 'stop' };
    },
  };
  let invalidCode = '';
  try {
    await planWithModel({ provider: garbage, capability: 'reasoning.long', input });
  } catch (err) {
    invalidCode = err.code ?? '';
  }
  record('模型给不出结构化计划时抛 plan_invalid（不退回模板）', invalidCode === 'plan_invalid', invalidCode);
}

async function checkInjected() {
  console.log('\n== 4. 注入层：显式注入替身后链路才跑通 ==');
  const port = BASE_PORT + 1;
  const base = 'http://localhost:' + port + '/api/v1';
  const child = bootServer(port, { SUPEREDU_MODEL_MODULE: resolve('tools/fixtures/model-stub.cjs') });
  try {
    const health = await waitHealth(base);
    record('注入后 /health 报就绪，并标明是测试替身', health.modelState?.ready === true && /测试替身/.test(health.model), health.model);
    const cookie = await login(base);
    const submit = await fetch(base + '/tasks', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ platform: 'teaching', prompt: '为函数参数传递生成一份教案', role: 'teacher' }),
    });
    const { taskId } = await submit.json();
    let status = '';
    for (let i = 0; i < 120; i += 1) {
      const snap = await (await fetch(base + '/tasks/' + taskId, { headers: { Cookie: cookie } })).json();
      status = snap.status ?? '';
      if (status === 'completed' || status === 'failed') break;
      await new Promise((r) => setTimeout(r, 250));
    }
    record('有模型时任务能跑到终态', status === 'completed', 'status=' + status);
    const snap = await (await fetch(base + '/tasks/' + taskId, { headers: { Cookie: cookie } })).json();
    record('产物由工具真实落盘（不是自述）', (snap.artifacts ?? []).length > 0, '产物=' + (snap.artifacts ?? []).length);
  } finally {
    child.kill();
  }
}

rmSync(join(WORKSPACE), { recursive: true, force: true });
checkSourceLayer();
await checkNoModel();
await checkPlanGuard();
await checkInjected();

const passed = checks.filter((c) => c.ok).length;
console.log('\n===== 结果：' + passed + '/' + checks.length + ' 项通过 =====');
process.exit(passed === checks.length ? 0 : 1);