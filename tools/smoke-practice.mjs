/**
 * 练习与错题冒烟（M7）：取题不下发答案 → 服务端判定 → 错题记账与销账 → 学习报告口径 → 教师建集/删除保护。
 * 用独立学生身份 u-student-smoke 做验证，避免污染演示学生 u-student-001 的练习历史与报告。
 */
const SMOKE_STUDENT = 'u-student-smoke';
const SMOKE_TEACHER = 'u-teacher-001';

function post(json, path, body) {
  return json(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

/** 本地自然日（与后端报告口径一致，不能用 UTC） */
function localToday() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function attemptBody(setId, answers) {
  return { role: 'student', ownerId: SMOKE_STUDENT, setId, answers, elapsedMs: 1500 };
}

export async function practiceFlow(ctx) {
  const { record, json } = ctx;
  console.log('\n== 12. 练习与错题 / 学习报告（M7） ==');

  const sets = await json('/practice/sets?role=student&ownerId=' + SMOKE_STUDENT);
  const list = sets.body?.items ?? [];
  record('题目集列表可用且含内置题库', sets.status === 200 && list.length >= 3, '题目集=' + list.length);

  const target = list.find((s) => s.id === 'ps-ds-stack') ?? list[0];
  const detail = await json('/practice/sets/' + target.id + '?role=student&ownerId=' + SMOKE_STUDENT);
  const questions = detail.body?.questions ?? [];
  record('能取到题目', detail.status === 200 && questions.length >= 5, '题数=' + questions.length);
  record('取题不下发答案与解析（前端无法偷看）',
    questions.length > 0 && questions.every((q) => !('answer' in q) && !('explanation' in q)));

  const empty = await post(json, '/practice/attempts', attemptBody(target.id, []));
  record('空作答被拒绝', empty.status === 400 && empty.body?.error === 'empty_answers', 'status=' + empty.status);

  const badOwner = await json('/practice/sets?role=student&ownerId=' + encodeURIComponent("x' or 1=1"));
  record('非法 ownerId 无法冒名（身份不匹配 403）',
    badOwner.status === 403 && badOwner.body?.error === 'identity_mismatch', 'status=' + badOwner.status);

  // 第一次：全部用不存在的选项作答，拿到服务端判定结果（同时验证判分在服务端）
  const firstAttempt = await post(json, '/practice/attempts', attemptBody(target.id, questions.map((q) => ({ questionId: q.id, choice: ['Z'] }))));
  const first = firstAttempt.body?.result;
  record('全错提交得 0 分且回传正确答案与解析',
    firstAttempt.status === 201 && first?.score === 0 &&
    (first?.items ?? []).length === questions.length &&
    (first?.items ?? []).every((i) => Array.isArray(i.answer) && i.answer.length > 0 && i.explanation.length > 0),
    '得分=' + first?.score);

  const wrongs = await json('/practice/wrong?role=student&ownerId=' + SMOKE_STUDENT);
  record('答错的题自动进错题本', (wrongs.body?.items ?? []).length >= questions.length,
    '错题=' + (wrongs.body?.items?.length ?? 0));
  record('错题携带知识点与「错 N 次」计数',
    (wrongs.body?.items ?? []).every((w) => w.knowledgePoint && w.occurrences >= 1));

  // 第二次：每题挑一个干扰项，验证错因归因来自题目标注（不是随机编的）
  const distractor = (questions).map((q, idx) => {
    const item = first.items[idx];
    const wrongId = q.options.map((o) => o.id).find((id) => !item.answer.includes(id));
    return { questionId: q.id, choice: wrongId ? [wrongId] : ['Z'] };
  });
  const secondAttempt = await post(json, '/practice/attempts', attemptBody(target.id, distractor));
  const second = secondAttempt.body?.result;
  record('选择干扰项被判错', secondAttempt.status === 201 && second.score === 0);
  record('干扰项标注能给出具体错因', (second?.items ?? []).some((i) => typeof i.reason === 'string' && i.reason.length > 0),
    '带错因题数=' + (second?.items ?? []).filter((i) => i.reason).length);

  // 第三次：按第一次回传的正确答案作答，验证 100 分与错题销账
  const correctAttempt = await post(json, '/practice/attempts',
    attemptBody(target.id, (first.items ?? []).map((i) => ({ questionId: i.questionId, choice: i.answer }))));
  record('全对提交得 100 分', correctAttempt.status === 201 && correctAttempt.body?.result?.score === 100,
    '得分=' + correctAttempt.body?.result?.score);

  const resolved = await json('/practice/wrong?role=student&ownerId=' + SMOKE_STUDENT + '&includeResolved=true');
  const resolvedItems = resolved.body?.items ?? [];
  record('重练答对后错题自动销账', resolvedItems.length > 0 && resolvedItems.every((w) => w.resolved === true),
    '已订正=' + resolvedItems.filter((w) => w.resolved).length);

  const openAfter = await json('/practice/wrong?role=student&ownerId=' + SMOKE_STUDENT);
  record('销账后不再是待订正状态', (openAfter.body?.items ?? []).length === 0, '待订正=' + (openAfter.body?.items?.length ?? 0));

  const setsAfter = await json('/practice/sets?role=student&ownerId=' + SMOKE_STUDENT);
  const summary = (setsAfter.body?.items ?? []).find((s) => s.id === target.id);
  record('题目集回写练习进度与最好成绩',
    (summary?.attempted ?? 0) >= 3 && summary?.bestScore === 100, '次数=' + summary?.attempted + ' 最好=' + summary?.bestScore);

  const report = await json('/practice/report?role=student&ownerId=' + SMOKE_STUDENT);
  const body = report.body ?? {};
  record('报告按真实作答汇总（次数/题数/正确率）',
    report.status === 200 && body.practice?.attempts >= 3 && body.practice?.questions >= questions.length * 3 && body.practice?.accuracy > 0,
    '次数=' + body.practice?.attempts + ' 题数=' + body.practice?.questions + ' 正确率=' + body.practice?.accuracy);
  record('报告知识点掌握度均有真实样本',
    (body.knowledge ?? []).length > 0 && (body.knowledge ?? []).every((k) => k.total > 0));
  record('报告活动窗口为 14 天且包含今天',
    (body.activity ?? []).length === 14 && (body.activity ?? [])[13]?.date === localToday(),
    '末日=' + (body.activity ?? [])[13]?.date);
  record('报告对话次数来自任务日志（有标注可用性）',
    typeof body.tutor?.questions === 'number' && (body.notes ?? []).length >= 3, '对话=' + body.tutor?.questions);

  // 变式训练：同题目集 + 同知识点的同类题（来自题库，可判定、可对账）
  const probeQuestionId = (first?.items ?? [])[0]?.questionId;
  const variants = await json('/practice/variants?questionId=' + probeQuestionId);
  const variantQuestions = variants.body?.questions ?? [];
  record('可取得同知识点同类题', variants.status === 200 && variantQuestions.length >= 1,
    '知识点=' + variants.body?.knowledgePoint + ' 同类题=' + variantQuestions.length);
  record('同类题限定同知识点且不下发答案',
    variantQuestions.every((q) => q.knowledgePoint === variants.body?.knowledgePoint
      && !('answer' in q) && !('explanation' in q)));
  record('同类题带口径说明（不是模型现编题）', typeof variants.body?.note === 'string' && variants.body.note.includes('题库'));
  const unknownVariant = await json('/practice/variants?questionId=not-a-question');
  record('不存在的题返回 404', unknownVariant.status === 404, 'status=' + unknownVariant.status);

  const subsetIds = variantQuestions.slice(0, 2).map((q) => q.id);
  const subset = await post(json, '/practice/attempts', {
    role: 'student', ownerId: SMOKE_STUDENT, setId: target.id, elapsedMs: 500,
    questionIds: subsetIds, answers: subsetIds.map((id) => ({ questionId: id, choice: ['Z'] })),
  });
  record('变式练习按子集计分（不牵连整卷）',
    subset.status === 201 && subset.body?.result?.total === subsetIds.length,
    '计分题数=' + subset.body?.result?.total + ' / 子集=' + subsetIds.length);

  const crossScope = await post(json, '/practice/attempts', {
    role: 'student', ownerId: SMOKE_STUDENT, setId: target.id, questionIds: ['ps-py-list-q1'],
    answers: [{ questionId: 'ps-py-list-q1', choice: ['A'] }],
  });
  record('跨题目集的 questionIds 被拒绝（防挑简单题刷分）',
    crossScope.status === 400 && crossScope.body?.error === 'bad_scope', 'error=' + crossScope.body?.error);

  // 教师侧：建集校验 + 删除保护
  const created = await post(json, '/practice/sets', {
    role: 'teacher', ownerId: SMOKE_TEACHER, course: '数据结构与算法', title: '冒烟题集 ' + Date.now().toString(36),
    questions: [1, 2, 3].map((n) => ({
      type: 'single', stem: '冒烟题干 ' + n + '：下列哪一项是栈的特性？',
      options: [{ id: 'A', text: '后进先出' }, { id: 'B', text: '先进先出', reason: '这是队列的特性' }],
      answer: ['A'], explanation: '栈在栈顶插入删除，故后进先出。', knowledgePoint: '栈与队列的基本特性',
    })),
  });
  const createdId = created.body?.set?.id;
  record('教师可创建题目集', created.status === 201 && Boolean(createdId), 'setId=' + createdId);

  const badSet = await post(json, '/practice/sets', {
    role: 'teacher', ownerId: SMOKE_TEACHER, course: '数据结构与算法', title: '答案越界题集',
    questions: [
      { type: 'single', stem: '合规题干：栈的进出顺序是？', options: [{ id: 'A', text: '后进先出' }, { id: 'B', text: '先进先出' }], answer: ['A'], explanation: '栈顶插入删除。', knowledgePoint: '测试' },
      { type: 'single', stem: '合规题干：队列的进出顺序是？', options: [{ id: 'A', text: '后进先出' }, { id: 'B', text: '先进先出' }], answer: ['B'], explanation: '队尾入队、队头出队。', knowledgePoint: '测试' },
      { type: 'single', stem: '越界题干：答案指向不存在的选项', options: [{ id: 'A', text: '甲' }, { id: 'B', text: '乙' }], answer: ['D'], explanation: '解析', knowledgePoint: '测试' },
    ],
  });
  record('答案越界的题目集被拒绝', badSet.status === 400 && badSet.body?.error === 'bad_answer',
    'status=' + badSet.status + ' error=' + badSet.body?.error);

  const tooFew = await post(json, '/practice/sets', {
    role: 'teacher', ownerId: SMOKE_TEACHER, course: '数据结构与算法', title: '题量不足集',
    questions: [{ type: 'single', stem: '只有一道题的题目集', options: [{ id: 'A', text: '甲' }, { id: 'B', text: '乙' }], answer: ['A'], explanation: '解析', knowledgePoint: '测试' }],
  });
  record('少于 3 题的题目集被拒绝', tooFew.status === 400 && tooFew.body?.error === 'too_few_questions',
    'error=' + tooFew.body?.error);

  const studentCreate = await post(json, '/practice/sets', { role: 'student', ownerId: SMOKE_STUDENT, course: 'x', title: 'y' });
  record('学生不能创建题目集', studentCreate.status === 403, 'status=' + studentCreate.status);

  if (createdId) {
    const detailCreated = await json('/practice/sets/' + createdId + '?role=student&ownerId=' + SMOKE_STUDENT);
    record('新建题目集可被学生取到且不含答案',
      detailCreated.status === 200 && (detailCreated.body?.questions ?? []).length === 3 &&
      (detailCreated.body?.questions ?? []).every((q) => !('answer' in q)));
    const removed = await post(json, '/practice/sets/' + createdId + '/remove', { role: 'teacher', ownerId: SMOKE_TEACHER });
    record('无作答记录的题目集可删除', removed.status === 200 && removed.body?.removed === true, 'status=' + removed.status);
  }

  const removeSeeded = await post(json, '/practice/sets/' + target.id + '/remove', { role: 'teacher', ownerId: SMOKE_TEACHER });
  record('已有作答记录的题目集禁止删除（保住历史可对账）',
    removeSeeded.status === 403 && removeSeeded.body?.reason === 'has_attempts', 'reason=' + removeSeeded.body?.reason);
}