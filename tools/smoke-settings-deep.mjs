/**
 * 设置中心深化冒烟（M40）：壁纸 / 能力位路由 / 路由探针 / 系统自检 / 回滚覆盖新分区。
 * 原则：不做假成功——探针不通就如实报不通，自检有异常就如实报异常。
 */
export async function settingsDeepFlow(ctx) {
  const { record, json } = ctx;
  console.log('\n== 10b. 设置中心深化：壁纸 / 能力位路由 / 系统自检（M40） ==');

  // 1. 壁纸预设
  const wall = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { appearance: { wallpaper: { mode: 'preset', preset: 'dawn', url: '', dim: 40 } } } }),
  });
  const wallPref = wall.body?.prefs?.appearance?.wallpaper ?? {};
  record('壁纸预设保存生效', wall.status === 200 && wallPref.mode === 'preset' && wallPref.preset === 'dawn' && wallPref.dim === 40,
    JSON.stringify(wallPref));
  record('偏好里带回了壁纸字段', wall.body?.prefs?.appearance?.wallpaper !== undefined);

  // 2. 非法壁纸地址被拒（不静默丢弃）
  const badWall = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { appearance: { wallpaper: { mode: 'custom', preset: 'none', url: 'javascript:alert(1)', dim: 10 } } } }),
  });
  record('非白名单壁纸地址被拒', badWall.status === 400 && badWall.body?.error === 'bad_wallpaper', 'status=' + badWall.status + ' error=' + (badWall.body?.error ?? ''));

  // 3. 未知预设 id 回落到当前值
  const badPreset = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { appearance: { wallpaper: { mode: 'preset', preset: 'evil-css', url: '', dim: 40 } } } }),
  });
  record('未知预设回落为已存在的预设', badPreset.status === 200 && badPreset.body?.prefs?.appearance?.wallpaper?.preset === 'dawn',
    'preset=' + (badPreset.body?.prefs?.appearance?.wallpaper?.preset ?? '-'));

  // 4. 遮罩浓度被收敛到 0–100
  const clamp = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { appearance: { wallpaper: { mode: 'preset', preset: 'dawn', url: '', dim: 999 } } } }),
  });
  record('遮罩浓度被收敛到 100 以内', clamp.body?.prefs?.appearance?.wallpaper?.dim === 100, 'dim=' + clamp.body?.prefs?.appearance?.wallpaper?.dim);

  // 5. 能力位路由：配置完整才生效
  const route = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { routing: { 'doc.office': { source: 'custom', model: 'qwen2.5:7b', baseUrl: 'http://127.0.0.1:11434/v1', kind: 'local' } } } }),
  });
  const docRoute = route.body?.prefs?.routing?.['doc.office'] ?? {};
  record('能力位路由保存生效', route.status === 200 && docRoute.source === 'custom' && docRoute.model === 'qwen2.5:7b', JSON.stringify(docRoute));
  record('未指派的能力位仍跟随主模型', route.body?.prefs?.routing?.['fast.chat']?.source === 'default');

  // 6. 配置不全的路由回落成 default（不能把能力位打成空的）
  const partial = await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: { routing: { 'code.generation': { source: 'custom', model: 'only-model', baseUrl: '', kind: 'remote' } } } }),
  });
  record('配置不全的专属路由回落为跟随主模型', partial.body?.prefs?.routing?.['code.generation']?.source === 'default',
    JSON.stringify(partial.body?.prefs?.routing?.['code.generation'] ?? {}));

  // 7. 路由探针：结论如实（不通就是不通）
  const probe = await json('/settings/route-test', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', capability: 'doc.office' }),
  });
  record('能力位探针返回结论', probe.status === 200 && ['ok', 'failed', 'skipped'].includes(probe.body?.result?.status),
    'status=' + (probe.body?.result?.status ?? '-') + ' target=' + (probe.body?.target ?? '-'));
  record('探针说明自己探的是哪条路由', typeof probe.body?.routed === 'boolean' && typeof probe.body?.note === 'string', probe.body?.note ?? '');

  const badCap = await json('/settings/route-test', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', capability: 'not-a-capability' }),
  });
  record('非法能力位被拒', badCap.status === 400 && badCap.body?.error === 'bad_capability', 'status=' + badCap.status);

  // 8. 系统自检
  const diag = await json('/settings/diagnose?role=teacher');
  const checks = diag.body?.checks ?? [];
  record('自检返回逐项结论', diag.status === 200 && checks.length >= 8, '检查项=' + checks.length);
  record('每项自检都有结论与说明', checks.every((c) => c.id && c.label && c.status && c.detail),
    checks.slice(0, 3).map((c) => c.id + ':' + c.status).join(' '));
  record('自检给出汇总与整体结论', typeof diag.body?.summary?.ok === 'number'
    && ['healthy', 'degraded', 'broken'].includes(diag.body?.verdict), 'verdict=' + diag.body?.verdict);
  record('自检不含密钥明文', !/sk-[A-Za-z0-9]{8,}/.test(JSON.stringify(diag.body ?? {})));

  const anon = await fetch((ctx.base ?? '') + '/settings/diagnose');
  record('未登录访问自检被拒', anon.status === 401, 'status=' + anon.status);

  // 9. 新分区纳入版本历史与回滚
  const versions = await json('/settings/versions?role=teacher');
  const list = versions.body?.versions ?? [];
  record('壁纸与路由的改动记进版本历史', list.some((v) => (v.changed ?? []).includes('appearance') || (v.changed ?? []).includes('routing')),
    list.slice(0, 3).map((v) => 'v' + v.version + '[' + (v.changed ?? []).join('|') + ']').join(' '));

  const oldest = list.at(-1);
  const rolled = await json('/settings/rollback', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', version: oldest?.version }),
  });
  record('回滚不丢新分区字段', rolled.status === 200 && rolled.body?.prefs?.appearance?.wallpaper !== undefined
    && rolled.body?.prefs?.routing !== undefined,
    'appearance=' + JSON.stringify(rolled.body?.prefs?.appearance?.wallpaper ?? null));

  // 收尾：把教师偏好恢复到默认，别给演示环境留半成品配置
  await json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', patch: {
      appearance: { wallpaper: { mode: 'none', preset: 'none', url: '', dim: 30 } },
      routing: { 'doc.office': { source: 'default', baseUrl: '', model: '', kind: 'remote' } },
    } }),
  });
}
