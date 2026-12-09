/**
 * 广场举报与人工复核冒烟（P1-1）：举报入队 → 词表旁证 → 管理裁决 → 内容下架/保留 → 审计留痕。
 * 只断言测试自己发布的内容；结束前撤回自己发的帖子，不给演示状态留残留。
 */
const TAG = '举报冒烟';

export async function plazaReportFlow(ctx) {
  const { record, json } = ctx;
  console.log('\n== 9b. 广场举报与人工复核：入队 → 词表旁证 → 裁决下架/保留 → 审计（P1） ==');

  // 1. 学生发一条含「观察词」的内容：举报时可作为词表旁证（内容本身不违规，正常可见）
  const created = await json('/plaza/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'student',
      title: '冒烟测试：举报与复核链路（含手机号示例文本）',
      body: '自动化冒烟内容：这里出现「手机号」三个字，用于验证举报时内容安全词表能否给出旁证。不是真实教学讨论。',
      tags: [TAG, 'Python'],
      visibility: 'public',
    }),
  });
  const postId = created.body?.post?.id;
  record('学生发布被举报内容（含观察词，正常可见）', created.status === 201 && !!postId, 'postId=' + postId);

  const short = await json('/plaza/reports', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', targetType: 'post', targetId: postId, reason: '差' }),
  });
  record('举报理由过短被拒（要写清问题）', short.status === 400 && short.body?.error === 'bad_reason', 'status=' + short.status);

  const missing = await json('/plaza/reports', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', targetType: 'post', targetId: 'post-not-exist', reason: '冒烟：举报不存在的内容' }),
  });
  record('举报不存在的内容返回 404', missing.status === 404, 'status=' + missing.status);

  const self = await json('/plaza/reports', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'student', targetType: 'post', targetId: postId, reason: '冒烟：作者举报自己，期望被拒' }),
  });
  record('作者举报自己被拒', self.status === 400 && self.body?.error === 'self_report', 'status=' + self.status);

  const reported = await json('/plaza/reports', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', targetType: 'post', targetId: postId, reason: '广告、刷屏或与教学无关（冒烟测试）' }),
  });
  const reviewId = reported.body?.reviewId;
  record('教师举报成功并生成复核单', reported.status === 201 && /^rv-/.test(reviewId ?? ''), 'reviewId=' + reviewId);
  record('举报时给出内容安全词表旁证（命中「手机号」）',
    Array.isArray(reported.body?.hits) && reported.body.hits.some((h) => h.word === '手机号'),
    (reported.body?.hits ?? []).map((h) => h.word).join(',') || '无命中');
  record('举报只入队不自动下架', reported.body?.report?.status === 'pending');

  const again = await json('/plaza/reports', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', targetType: 'post', targetId: postId, reason: '重复举报同一内容（冒烟测试）' }),
  });
  record('同一人重复举报被拒（防刷队列）', again.status === 400 && again.body?.error === 'duplicate_report', 'status=' + again.status);

  const mine = await json('/plaza/reports?role=teacher');
  record('举报人可查自己的举报与状态', mine.status === 200 && (mine.body?.items ?? []).some((r) => r.targetId === postId && r.status === 'pending'),
    '我的举报=' + (mine.body?.count ?? 0) + ' 待处理=' + (mine.body?.pending ?? 0));
  const all = await json('/plaza/reports?role=teacher&all=1');
  record('非管理角色不能查看全部举报', all.status === 403, 'status=' + all.status);

  const teacherDecide = await json('/safety/reviews/' + reviewId + '/decide', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', status: 'rejected', note: '冒烟：教师无权裁决' }),
  });
  record('教师无权裁决复核单', teacherDecide.status === 403, 'status=' + teacherDecide.status);

  const queue = await json('/safety/reviews?role=org_admin&status=pending&kind=plaza-post');
  const item = (queue.body?.items ?? []).find((i) => i.id === reviewId);
  record('复核队列出现举报项并标注来源与对象',
    Boolean(item) && item.source === 'report' && item.refId === postId && item.reporterId === 'u-teacher-001',
    'kind=' + item?.kind + ' 对象=' + item?.refId);
  record('队列项保留举报理由供人判断', typeof item?.reportReason === 'string' && item.reportReason.includes('广告'), item?.reportReason ?? '');

  const upheld = await json('/safety/reviews/' + reviewId + '/decide', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'org_admin', status: 'rejected', note: '冒烟：举报成立，下架' }),
  });
  record('管理员裁决「举报成立」成功', upheld.status === 200 && upheld.body?.item?.status === 'rejected', 'status=' + upheld.body?.item?.status);

  const detail = await json('/plaza/posts/' + postId + '?role=student');
  record('举报成立后内容被下架（详情不可访问）', detail.status === 404, 'status=' + detail.status);
  const list = await json('/plaza/posts?role=student');
  record('下架内容不再出现在广场列表', !(list.body?.items ?? []).some((p) => p.id === postId));
  const after = await json('/plaza/reports?role=teacher');
  record('举报单状态回写为「举报成立」', (after.body?.items ?? []).some((r) => r.targetId === postId && r.status === 'upheld'),
    JSON.stringify((after.body?.items ?? []).find((r) => r.targetId === postId)?.status));

  // 2. 放行路径：举报不成立时内容必须保留（不能一举报就消失）
  const kept = await json('/plaza/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', title: '冒烟测试：举报不成立时内容保留', body: '自动化冒烟内容：用于验证「举报不成立则内容保留」这条路径。', tags: [TAG] }),
  });
  const keptId = kept.body?.post?.id;
  const cm = await json('/plaza/posts/' + keptId + '/comments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'student', body: '冒烟评论：这条会被举报，但应当被判定为举报不成立。' }),
  });
  const commentId = cm.body?.comment?.id;
  const reportComment = await json('/plaza/reports', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', targetType: 'comment', targetId: commentId, reason: '人身攻击、歧视或不文明用语（冒烟测试）' }),
  });
  record('可举报评论（对象类型 comment）', reportComment.status === 201 && reportComment.body?.report?.targetType === 'comment', 'reviewId=' + reportComment.body?.reviewId);
  const dismissed = await json('/safety/reviews/' + reportComment.body?.reviewId + '/decide', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'auditor', status: 'approved', note: '冒烟：举报不成立，保留' }),
  });
  record('审计角色也能裁决（举报不成立）', dismissed.status === 200, 'status=' + dismissed.status);
  const keptDetail = await json('/plaza/posts/' + keptId + '?role=student');
  record('举报不成立时内容保留（评论仍在）', keptDetail.status === 200 && (keptDetail.body?.comments ?? []).some((c) => c.id === commentId));
  const dismissedList = await json('/plaza/reports?role=teacher');
  record('举报单状态回写为「举报不成立」', (dismissedList.body?.items ?? []).some((r) => r.targetId === commentId && r.status === 'dismissed'));

  const audit = await json('/audit?role=org_admin&days=7');
  const logged = (audit.body?.items ?? []).filter((a) => a.action === 'safety.review.decide' && a.detail?.source === 'report');
  record('裁决与来源写入审计（可追溯举报处置）', logged.length >= 2, '审计记录=' + logged.length + ' 条');

  // 清理：撤回自己创建的帖子，避免给演示状态留下冒烟残留
  await json('/plaza/posts/' + keptId + '/remove', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });
  const cleaned = await json('/plaza/posts?role=teacher');
  record('冒烟留下的帖子已撤回（列表不含）', !(cleaned.body?.items ?? []).some((p) => p.id === keptId));
}