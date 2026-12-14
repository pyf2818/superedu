/**
 * 驾驶舱与治理冒烟（M7 第二批）：验证「先演示后执行」与审计/用量只读口径。
 * 原则：
 *   1. 不承认「假装执行」：任何一步声称已操作电脑都算失败；
 *   2. 能力不按角色切：每个 Agent 的内核相同（学生也能发起电脑控制会话），后台审计/用量仍只对管理角色开放；
 *   3. 清单文件名必须收敛，目录穿越一律 404。
 */
export async function cockpitFlow(ctx) {
  const { record, json, readStream } = ctx;
  console.log('\n== 12. 电脑控制驾驶舱 + 治理看板（M7 第二批） ==');

  const config = await json('/cockpit/config');
  const cfg = config.body ?? {};
  record('能力边界接口可用（应用/站点/禁止项/分级）',
    config.status === 200 && (cfg.apps?.length ?? 0) >= 3 && (cfg.sites?.length ?? 0) >= 2
      && (cfg.blocked?.length ?? 0) >= 3 && (cfg.levels?.length ?? 0) >= 4,
    '应用 ' + (cfg.apps?.length ?? 0) + ' / 站点 ' + (cfg.sites?.length ?? 0) + ' / 禁止 ' + (cfg.blocked?.length ?? 0));
  record('桌面通道状态如实标注为未接入', cfg.channel === 'not_connected', String(cfg.channel));

  const caps = await json('/meta/capabilities');
  const capGroups = (caps.body?.groups ?? []).map((g) => g.group);
  record('能力目录一次给全（工具分组 + 通道 + 分级，不按角色裁剪）',
    caps.status === 200 && (caps.body?.total ?? 0) >= 15 && capGroups.includes('computer') && capGroups.includes('browser')
      && Boolean(caps.body?.channel) && (caps.body?.levels?.length ?? 0) >= 4,
    '动作 ' + (caps.body?.total ?? 0) + ' 个 / 分组 ' + capGroups.length + ' 个');
  record('能力目录说明通道真实状态（浏览器/电脑控制各有说法）',
    typeof caps.body?.channel?.browser === 'string' && typeof caps.body?.channel?.computer === 'string',
    String(caps.body?.channel?.note ?? '').slice(0, 30));

  const studentSession = await json('/cockpit/sessions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ goal: '汇总报名表', role: 'student', userId: 'u-student-001' }),
  });
  record('学生 Agent 也能发起电脑控制会话（内核相同，不是角色配额）',
    studentSession.status === 202 && Boolean(studentSession.body?.taskId), 'status=' + studentSession.status);

  const session = await json('/cockpit/sessions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      goal: '按班级汇总技能大赛报名表，并提交到教务处平台',
      role: 'teacher', userId: 'u-teacher-001', userName: '张老师',
    }),
  });
  const taskId = session.body?.taskId;
  record('教师发起驾驶舱会话成功', session.status === 202 && Boolean(taskId), 'taskId=' + taskId);

  const events = taskId ? await readStream(taskId) : [];
  record('事件流出现 computer.plan 工具调用',
    events.some((e) => e.type === 'tool.start' && e.tool === 'computer.plan'));
  const observeEnd = events.find((e) => e.type === 'tool.end' && e.tool === 'computer.observe');
  const observeDigest = String(observeEnd?.resultDigest ?? '');
  record('观察工具报告真实窗口或如实说不可用（不编造点击）',
    Boolean(observeEnd) && (/读取真实桌面：\d+ 个窗口/.test(observeDigest) || /不可用/.test(observeDigest))
      && !/已点击|已键入|已执行/.test(observeDigest),
    observeDigest.slice(0, 40));

  const plans = await json('/cockpit/plans');
  const latest = plans.body?.items?.[0];
  record('演示清单已落盘可回看', plans.status === 200 && Boolean(latest), '清单数=' + (plans.body?.items?.length ?? 0));

  if (latest) {
    const detail = await json('/cockpit/plans/' + encodeURIComponent(latest.file));
    const steps = detail.body?.steps ?? [];
    record('清单每步含风险级、目标与预期影响',
      steps.length >= 3 && steps.every((s) => s.level && s.expected && s.action?.target), steps.length + ' 步');
    record('清单标注演示模式且说明未操作电脑',
      detail.body?.mode === 'demo' && /未对真实电脑/.test(String(detail.body?.note ?? '')), String(detail.body?.mode));
    record('清单不含「已执行/已点击」这类不实表述',
      !/已执行|已操作电脑|已点击/.test(JSON.stringify(steps)));

    const studentDecide = await json('/cockpit/decisions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planFile: latest.file, decision: 'approve', role: 'student' }),
    });
    record('学生 Agent 的决定同样留痕且不执行',
      studentDecide.status === 200 && studentDecide.body?.recorded === true && studentDecide.body?.executed === false,
      'status=' + studentDecide.status);

    const approve = await json('/cockpit/decisions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planFile: latest.file, decision: 'approve', role: 'teacher', userId: 'u-teacher-001' }),
    });
    record('批准只登记决定、不声称已执行',
      approve.status === 200 && approve.body?.recorded === true && approve.body?.executed === false
        && approve.body?.channel === 'not_connected',
      String(approve.body?.message ?? '').slice(0, 30));

    const reject = await json('/cockpit/decisions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planFile: latest.file, decision: 'reject', role: 'teacher' }),
    });
    record('拒绝决定同样留痕且不执行', reject.status === 200 && reject.body?.executed === false, String(reject.body?.message ?? '').slice(0, 20));
  }

  const traversal = await json('/cockpit/plans/' + encodeURIComponent('../package.json'));
  record('清单文件名做了路径收敛（目录穿越返回 404）', traversal.status === 404, 'status=' + traversal.status);

  const auditDenied = await json('/audit?role=teacher&days=7');
  record('教师角色读审计被拒（403）', auditDenied.status === 403, 'status=' + auditDenied.status);
  const audit = await json('/audit?role=org_admin&days=7');
  record('管理角色可读审计且含本次驾驶舱记录',
    audit.status === 200 && (audit.body?.items ?? []).some((i) => i.action === 'cockpit.decision'),
    '记录数=' + (audit.body?.count ?? 0));
  record('审计统计给出拒绝计数', typeof audit.body?.stats?.denied === 'number', 'denied=' + audit.body?.stats?.denied);

  const usage = await json('/usage?role=org_admin&days=14');
  record('用量看板可用且附带口径说明',
    usage.status === 200 && (usage.body?.notes?.length ?? 0) >= 3 && typeof usage.body?.tools?.calls === 'number',
    '任务=' + usage.body?.tasks?.total + ' 工具调用=' + usage.body?.tools?.calls);
  const usageDenied = await json('/usage?role=student&days=14');
  record('学生角色读用量被拒（403）', usageDenied.status === 403, 'status=' + usageDenied.status);
}