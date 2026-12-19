/**
 * 设置中心冒烟（M5）：偏好读写 → 主题与通知校验 → 密钥掩码 → 模型连通性探针 → 服务端不回落明文。
 * 原则：不做任何“假成功”。未配置外部模型时必须如实返回 skipped；不可达地址必须返回 failed。
 */
import { readFileSync } from 'node:fs';
const SECRET = 'sk-probe-m5-abcdefghijklmnop';

export async function settingsFlow(ctx) {
  const { record, json, workspace } = ctx;
  console.log('\n== 10. 设置中心：偏好 / 密钥掩码 / 模型探针（M5） ==');

  const before = await json('/settings/prefs?role=teacher');
  const p0 = before.body?.prefs;
  record('读取偏好可用', before.status === 200 && !!p0?.theme, 'theme=' + p0?.theme);
  record('返回当前生效模型', typeof before.body?.status?.activeLabel === 'string' && before.body.status.activeLabel.length > 0, before.body?.status?.activeLabel);
  record('未配置密钥时如实标记', p0?.model?.hasKey === false && !('apiKey' in (p0?.model ?? {})), 'hasKey=' + p0?.model?.hasKey);

  const badTheme = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { theme: 'neon' } }),
  });
  record('非法主题被拒', badTheme.status === 400, 'status=' + badTheme.status);

  const badRole = await json('/settings/prefs?role=admin');
  record('非师生角色被拒（角色与会话不符直接 403）', badRole.status === 403, 'status=' + badRole.status + ' error=' + (badRole.body?.error ?? ''));

  const saved = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { theme: 'dark', notifications: { plazaReply: false, competitionDeadline: true } } }),
  });
  record('偏好保存生效', saved.body?.prefs?.theme === 'dark' && saved.body?.prefs?.notifications?.plazaReply === false);

  const reread = await json('/settings/prefs?role=teacher');
  record('偏好持久化可回读', reread.body?.prefs?.theme === 'dark', 'theme=' + reread.body?.prefs?.theme);
  record('学生偏好与教师隔离', reread.body?.prefs?.role === 'teacher');
  const student = await json('/settings/prefs?role=student');
  record('学生读取到独立偏好', student.status === 200 && student.body?.prefs?.role === 'student', 'theme=' + student.body?.prefs?.theme);

  // 工作台偏好（设置窗口「通用」分区）：默认值、非法值拒收、落盘、版本可见
  record('工作台偏好带默认值', reread.body?.prefs?.workbench?.startPage === 'home'
    && reread.body?.prefs?.workbench?.defaultSandbox === 'workspace-write'
    && typeof reread.body?.prefs?.workbench?.sessionListSize === 'number',
    JSON.stringify(reread.body?.prefs?.workbench ?? null));

  const badStart = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { workbench: { startPage: 'nowhere' } } }),
  });
  record('非法启动页被拒（不静默改默认值）', badStart.status === 400, 'status=' + badStart.status + ' error=' + (badStart.body?.error ?? ''));

  const badSandbox = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { workbench: { defaultSandbox: 'root' } } }),
  });
  record('非法写权限被拒', badSandbox.status === 400, 'status=' + badSandbox.status);

  const wbSaved = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { workbench: {
      startPage: 'teaching', defaultSandbox: 'read-only', sessionListSize: 20, compactSidebar: true, autoOpenArtifact: false,
    } } }),
  });
  const wb = wbSaved.body?.prefs?.workbench ?? {};
  record('工作台偏好保存生效', wbSaved.status === 200 && wb.startPage === 'teaching' && wb.defaultSandbox === 'read-only'
    && wb.sessionListSize === 20 && wb.compactSidebar === true && wb.autoOpenArtifact === false, JSON.stringify(wb));

  const wbBack = await json('/settings/prefs?role=teacher');
  record('工作台偏好持久化可回读', wbBack.body?.prefs?.workbench?.startPage === 'teaching', 'startPage=' + wbBack.body?.prefs?.workbench?.startPage);

  const wbClamp = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { workbench: { sessionListSize: 9999 } } }),
  });
  const clamped = wbClamp.body?.prefs?.workbench?.sessionListSize;
  record('会话列表条数被收敛到可选范围', clamped === 20, 'sessionListSize=' + clamped);

  // 为回滚测试铺一条已知版本：工作台 startPage=home，后面把 startPage 改掉再回滚到它。
  // 不依赖「上一条版本碰巧是什么」：冒烟工作区跨轮复用，上一条可能是任何状态。
  const homeVersion = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { workbench: { startPage: 'home' } } }),
  });
  const homeTarget = (await json('/settings/versions?role=teacher')).body?.versions?.[0];
  record('已铺好一条工作台为 home 的版本', homeVersion.status === 200 && homeTarget?.workbench?.startPage === 'home',
    'v' + homeTarget?.version + ' startPage=' + homeTarget?.workbench?.startPage);
  const awayVersion = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { workbench: { startPage: 'teaching' } } }),
  });
  record('回滚前工作台偏好已改为 teaching', awayVersion.body?.prefs?.workbench?.startPage === 'teaching',
    'startPage=' + awayVersion.body?.prefs?.workbench?.startPage);

  const shortKey = await json('/settings/model-key', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', action: 'set', apiKey: 'short' }),
  });
  // 密钥长度与空白不再受限：产品口径是「密钥不做限制」，只拒绝空字符串
  record('短密钥可保存（密钥不做限制）', shortKey.status === 200, 'status=' + shortKey.status);

  // 空白字符也原样保存：曾经按「含空白就是复制不完整」裁剪掉首尾，导致真实的带空白密钥被改坏
  const SPACE_KEY = 'sk-with space  inside ';
  const spaceKey = await json('/settings/model-key', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', action: 'set', apiKey: SPACE_KEY }),
  });
  record('含空白的密钥原样保存', spaceKey.status === 200, 'status=' + spaceKey.status);
  const spaceMasked = spaceKey.body?.model?.keyMasked ?? '';
  record('掩码按未裁剪的原值计算', spaceMasked.endsWith('de ') && spaceMasked.startsWith('sk-'),
    'masked=' + spaceMasked);

  const setKey = await json('/settings/model-key', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', action: 'set', apiKey: SECRET }),
  });
  record('密钥保存后只回掩码', setKey.body?.model?.hasKey === true && /…/.test(setKey.body?.model?.keyMasked ?? ''), 'masked=' + setKey.body?.model?.keyMasked);
  record('响应体不含明文密钥', !JSON.stringify(setKey.body).includes(SECRET));
  const keyEcho = await json('/settings/prefs?role=teacher');
  record('读取偏好也不含明文密钥', !JSON.stringify(keyEcho.body).includes(SECRET));

  const offline = await json('/settings/model-test', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher' }),
  });
  const offlineStatus = offline.body?.result?.status;
  record('离线脚本模型不做假连通性结论', offlineStatus === 'skipped', offlineStatus + ' · ' + String(offline.body?.result?.detail ?? '').slice(0, 40));

  const unreachable = await json('/settings/model-test', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', provider: 'openai-compat', model: 'probe-model', baseUrl: 'http://127.0.0.1:9/v1' }),
  });
  record('不可达地址如实报失败', unreachable.body?.result?.status === 'failed', String(unreachable.body?.result?.detail ?? '').slice(0, 60));

  const noBase = await json('/settings/model-test', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', provider: 'ollama', model: 'qwen2.5:7b', baseUrl: '' }),
  });
  record('缺接口地址时明确 skipped 并给出原因', noBase.body?.result?.status === 'skipped' && /接口地址/.test(String(noBase.body?.result?.detail ?? '')), String(noBase.body?.result?.detail ?? '').slice(0, 40));

  const clear = await json('/settings/model-key', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', action: 'clear' }),
  });
  record('密钥可删除', clear.body?.model?.hasKey === false);

  const secretsFile = workspace + '/.data/prefs/secrets.json';
  let rawSecrets = '';
  try {
    rawSecrets = readFileSync(secretsFile, 'utf8');
  } catch {
    rawSecrets = '';
  }
  record('删除后落盘文件不再保留密钥', !rawSecrets.includes(SECRET), 'secrets 文件字节数=' + rawSecrets.length);

  // 版本历史与回滚：每次保存/密钥变更都留一条版本；密钥明文永不进历史
  const history = await json('/settings/versions?role=teacher');
  const versions = history.body?.versions ?? [];
  record('设置版本历史可读', history.status === 200 && Array.isArray(versions) && versions.length >= 3, '版本数=' + versions.length);
  record('版本记录标注动作与变更字段', versions.some((v) => v.action === 'key-set') && versions.some((v) => v.action === 'save'),
    versions.slice(0, 4).map((v) => 'v' + v.version + ':' + v.action + '[' + (v.changed ?? []).join('|') + ']').join(' '));
  record('版本历史不含密钥明文', !JSON.stringify(history.body).includes(SECRET));
  record('历史落盘文件同样不含密钥明文', !readFileSync(workspace + '/.data/prefs/history/u-teacher-001.json', 'utf8').includes(SECRET));

  const badVersion = await json('/settings/rollback', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', version: 9999 }),
  });
  record('回滚到不存在的版本返回 404', badVersion.status === 404, 'status=' + badVersion.status);

  // 回滚目标取上面铺好的 home 版本：冒烟工作区跨轮复用、版本只留最近 20 条，不能假设「最旧一条」是什么状态
  const targetVersion = homeTarget;
  record('回滚前工作台偏好是本轮写入的值', (await json('/settings/prefs?role=teacher')).body?.prefs?.workbench?.startPage === 'teaching');
  const rolled = await json('/settings/rollback', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', version: targetVersion?.version }),
  });
  record('回滚到历史版本成功', rolled.status === 200 && rolled.body?.restored?.fromVersion === targetVersion?.version,
    '从 v' + targetVersion?.version + '(' + targetVersion?.theme + ') 回到 theme=' + rolled.body?.prefs?.theme);
  const afterRollback = await json('/settings/prefs?role=teacher');
  record('回滚结果已落盘可回读', afterRollback.body?.prefs?.theme === targetVersion?.theme, 'theme=' + afterRollback.body?.prefs?.theme);
  record('回滚不恢复已删除的密钥（密钥需重新填写）', afterRollback.body?.prefs?.model?.hasKey === false);
  record('回滚一并恢复工作台偏好', afterRollback.body?.prefs?.workbench?.startPage === 'home',
    'startPage=' + afterRollback.body?.prefs?.workbench?.startPage);
  record('回滚本身也记为一条新版本（可继续回溯）', rolled.body?.restored?.fromVersion === targetVersion?.version
    && rolled.body?.restored?.version > targetVersion?.version,
    '新版本=v' + rolled.body?.restored?.version + ' 来源=v' + rolled.body?.restored?.fromVersion);
  const historyAfter = await json('/settings/versions?role=teacher');
  record('回滚后历史可继续往前回溯', (historyAfter.body?.versions ?? []).some((v) => v.action === 'rollback'),
    '最新=' + (historyAfter.body?.versions?.[0]?.action ?? '-'));

  const studentHistory = await json('/settings/versions?role=student');
  record('版本按账号隔离（学生看不到教师版本）', (studentHistory.body?.versions ?? []).every((v) => v.action !== 'key-set'), '学生版本数=' + (studentHistory.body?.versions?.length ?? 0));

  // 收尾：把教师偏好恢复为浅色，避免影响演示观感
  await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { theme: 'light', notifications: { plazaReply: true } } }),
  });
}