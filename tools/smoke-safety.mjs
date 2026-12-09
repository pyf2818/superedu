/**
 * 组织治理与内容安全冒烟（M8 第一批）：验证「命中即拦、观察词排队、裁决留痕、权限收口」。
 * 原则：
 *   1. 拦截必须发生在服务端链路上（资料上传、题目集创建），不是只做一个查询接口；
 *   2. 归一化要真的起作用：把违规词拆成「代 写」也必须命中；
 *   3. 正常内容不许误伤，观察词只排队不阻断；
 *   4. 冒烟自带清理，不给演示面留脏数据。
 */
export async function orgSafetyFlow(ctx) {
  const { record, json } = ctx;
  console.log('\n== 14. 组织与成员 + 内容安全（M8 第一批） ==');

  const treeAsTeacher = await json('/org/tree?role=teacher');
  record('教师角色读组织目录被拒（403）', treeAsTeacher.status === 403, 'status=' + treeAsTeacher.status);

  const tree = await json('/org/tree?role=org_admin');
  const units = tree.body?.units ?? [];
  const majors = tree.body?.majors ?? [];
  record('管理角色可读组织树（院系→专业→班级）', tree.status === 200 && units.length >= 5, '节点=' + units.length);
  record('组织树按层级标注 kind', units.length > 0 && units.every((u) => ['college', 'major', 'class'].includes(u.kind)), '');
  record('摘要给出角色分布与停用数', (tree.body?.summary?.byRole ?? []).length >= 3, JSON.stringify(tree.body?.summary?.byRole ?? []).slice(0, 70));

  const members = await json('/org/members?role=org_admin');
  record('成员目录含既有演示身份', members.status === 200 && (members.body?.items ?? []).some((m) => m.id === 'u-teacher-001'), '成员=' + (members.body?.items?.length ?? 0));

  const parentId = majors[0]?.id ?? null;
  const unitName = 'M8 冒烟班级';
  const newUnit = await json('/org/units', {
    method: 'POST',
    body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', name: unitName, kind: 'class', parentId }),
  });
  const createdId = newUnit.body?.unit?.id;
  const treeAgain = createdId ? null : await json('/org/tree?role=org_admin');
  const unitId = createdId ?? (treeAgain?.body?.classes ?? []).find((c) => c.name === unitName)?.id;
  record('管理角色可新建班级节点（重复运行复用同名节点）', Boolean(unitId), 'id=' + unitId);

  const badKind = await json('/org/units', {
    method: 'POST',
    body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', name: 'X', kind: 'school' }),
  });
  record('非法层级被拒绝（400）', badKind.status >= 400, 'error=' + badKind.body?.error);

  const created = await json('/org/members', {
    method: 'POST',
    body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', name: '冒烟学生', account: 'smoke.m8', memberRole: 'student', unitId }),
  });
  const memberId = created.body?.member?.id;
  record('新增成员默认 student 且带班级', created.status === 201 && created.body?.member?.role === 'student', 'id=' + memberId);

  const roleChanged = await json('/org/members/' + memberId + '/role', {
    method: 'POST',
    body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', memberRole: 'teacher' }),
  });
  record('角色可变更为 teacher', roleChanged.status === 200 && roleChanged.body?.member?.role === 'teacher', 'role=' + roleChanged.body?.member?.role);

  const disabled = await json('/org/members/' + memberId + '/status', {
    method: 'POST',
    body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', memberStatus: 'disabled' }),
  });
  record('成员可停用（离职/毕业）', disabled.status === 200 && disabled.body?.member?.status === 'disabled', 'status=' + disabled.body?.member?.status);

  const lex = await json('/safety/lexicon');
  const rules = lex.body?.rules ?? [];
  record('词表对所有角色可读（规则公开才谈合规自查）', lex.status === 200 && rules.length >= 8, '词条=' + rules.length);
  record('词表区分 block 与 watch 两级', ['block', 'watch'].every((lv) => rules.some((r) => r.level === lv)), '');

  const byTeacher = await json('/safety/lexicon', { method: 'POST', body: JSON.stringify({ role: 'teacher', word: '测试词', level: 'watch' }) });
  record('教师不能改词表（403）', byTeacher.status === 403, 'status=' + byTeacher.status);

  const added = await json('/safety/lexicon', {
    method: 'POST',
    body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', word: '冒烟违规词', level: 'block', reason: '冒烟用例' }),
  });
  record('管理角色可新增词条', added.status === 201 && (added.body?.rules ?? []).some((r) => r.word === '冒烟违规词'), '');

  const dup = await json('/safety/lexicon', {
    method: 'POST',
    body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', word: '冒烟违规词', level: 'block' }),
  });
  record('重复词条被拒绝（400）', dup.status === 400, 'error=' + dup.body?.error);

  const th = await json('/safety/threshold', { method: 'POST', body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', watchThreshold: 2 }) });
  record('观察词阈值可配置', th.status === 200 && th.body?.watchThreshold === 2, 'threshold=' + th.body?.watchThreshold);
  const thHigh = await json('/safety/threshold', { method: 'POST', body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', watchThreshold: 99 }) });
  record('越界阈值被夹到上限 9（不静默生效）', thHigh.body?.watchThreshold === 9, 'threshold=' + thHigh.body?.watchThreshold);
  await json('/safety/threshold', { method: 'POST', body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', watchThreshold: 1 }) });

  const blockedDoc = await json('/kb/documents', {
    method: 'POST',
    body: JSON.stringify({ role: 'student', ownerId: 'u-student-001', title: '冒烟资料', text: '这份材料可以帮你 代 写 作业，还能包 过。' }),
  });
  record('资料命中不可放行词条被拦下（含空格绕过）', blockedDoc.status === 409 && blockedDoc.body?.error === 'content_blocked', 'status=' + blockedDoc.status);
  record('拦截时返回复核单号与命中词', Boolean(blockedDoc.body?.reviewId) && (blockedDoc.body?.hits ?? []).length > 0, 'reviewId=' + blockedDoc.body?.reviewId);

  const flaggedDoc = await json('/kb/documents', {
    method: 'POST',
    body: JSON.stringify({ role: 'student', ownerId: 'u-student-001', title: '冒烟观察词资料', text: '请在群里不要发手机号，避免骚扰。' }),
  });
  record('观察词命中仍入库但标记待复核', flaggedDoc.status === 201 && flaggedDoc.body?.review?.status === 'pending', 'review=' + (flaggedDoc.body?.review?.id ?? '无'));

  const cleanDoc = await json('/kb/documents', {
    method: 'POST',
    body: JSON.stringify({ role: 'student', ownerId: 'u-student-001', title: '冒烟正常资料', text: '这是一段正常的学习笔记，用于回归验证内容安全不误伤。' }),
  });
  record('正常内容不受影响（不误伤）', cleanDoc.status === 201 && !cleanDoc.body?.review, 'status=' + cleanDoc.status);

  const q = (stem) => ({ type: 'single', stem, options: [{ id: 'A', text: '选项A' }, { id: 'B', text: '选项B' }], answer: ['A'], explanation: '解析说明', knowledgePoint: '冒烟知识点' });
  const badSet = await json('/practice/sets', {
    method: 'POST',
    body: JSON.stringify({ role: 'teacher', ownerId: 'u-teacher-001', course: '冒烟课程', title: '冒烟违规题目集', questions: [q('关于包过承诺的题目？'), q('第二题题干'), q('第三题题干')] }),
  });
  record('题目集命中不可放行词条被拦下（409）', badSet.status === 409 && badSet.body?.error === 'content_blocked', 'status=' + badSet.status);

  const reviewsAsTeacher = await json('/safety/reviews?role=teacher');
  record('教师不能读复核队列（403）', reviewsAsTeacher.status === 403, 'status=' + reviewsAsTeacher.status);

  const pending = await json('/safety/reviews?role=org_admin&status=pending');
  const items = pending.body?.items ?? [];
  record('复核队列含刚被拦下的两项', pending.status === 200 && items.length >= 2, '待复核=' + items.length);
  record('队列项带命中词与判定等级', items.length > 0 && items.every((i) => Array.isArray(i.hits) && i.hits.length > 0 && (i.verdict === 'blocked' || i.verdict === 'flagged')), '');

  const target = items.find((i) => i.kind === 'kb-document') ?? items[0];
  const rejected = await json('/safety/reviews/' + target.id + '/decide', {
    method: 'POST',
    body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', status: 'rejected', note: '冒烟：确认不放行' }),
  });
  record('复核可驳回并记录裁决人与理由', rejected.status === 200 && rejected.body?.item?.status === 'rejected' && rejected.body?.item?.decidedBy === 'u-org-001', 'by=' + rejected.body?.item?.decidedBy);

  const approved = await json('/safety/reviews/' + target.id + '/decide', {
    method: 'POST',
    body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', status: 'approved', note: '冒烟：改为放行' }),
  });
  record('同一单可改判（保留最近结论）', approved.status === 200 && approved.body?.item?.status === 'approved', 'status=' + approved.body?.item?.status);

  const missing = await json('/safety/reviews/rv-not-exist/decide', {
    method: 'POST',
    body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', status: 'approved' }),
  });
  record('不存在的复核单返回 404', missing.status === 404, 'status=' + missing.status);

  const summary = await json('/safety/summary?role=org_admin');
  record('摘要给出待复核数与命中词 Top', summary.status === 200 && typeof summary.body?.pending === 'number' && (summary.body?.topWords ?? []).length > 0, JSON.stringify(summary.body?.topWords ?? []).slice(0, 60));

  const audit = await json('/audit?role=org_admin&days=1&limit=200');
  const actions = new Set((audit.body?.items ?? []).map((i) => i.action));
  record('组织写操作已留痕', ['org.unit.create', 'org.member.upsert', 'org.member.role', 'org.member.status'].every((a) => actions.has(a)), [...actions].filter((a) => a.startsWith('org.')).join(','));
  record('词表与复核裁决已留痕', ['safety.lexicon.add', 'safety.review.decide'].every((a) => actions.has(a)), [...actions].filter((a) => a.startsWith('safety.')).join(','));

  const cleaned = await json('/safety/lexicon/remove', {
    method: 'POST',
    body: JSON.stringify({ role: 'org_admin', actorId: 'u-org-001', word: '冒烟违规词' }),
  });
  record('冒烟词条可回收（不留脏数据）', cleaned.status === 200 && (cleaned.body?.rules ?? []).every((r) => r.word !== '冒烟违规词'), '');
}