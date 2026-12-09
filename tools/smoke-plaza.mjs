/**
 * 用户广场冒烟（M5）：发布 → 点赞/收藏 → 评论 → 关注 → 筛选 → 权限与校验。
 * 原则：只断言测试自己发布的内容；清理阶段只删自己创建的帖子，不动种子公告。
 */
const TAG = 'M5冒烟';

export async function plazaFlow(ctx) {
  const { record, json } = ctx;
  console.log('\n== 9. 用户广场：发布 / 点赞 / 评论 / 收藏 / 关注（M5） ==');

  const list0 = await json('/plaza/posts?role=teacher');
  record('广场列表可用', list0.status === 200 && Array.isArray(list0.body?.items), '已有 ' + (list0.body?.items?.length ?? 0) + ' 条');
  record('服务端下发当前身份', !!list0.body?.me?.id && Array.isArray(list0.body?.me?.following));

  const created = await json('/plaza/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'student',
      title: '冒烟测试：可变对象与形参指向的关系',
      body: '这是自动化冒烟测试写入的内容，用于校验发布、互动与权限链路，不是真实教学讨论。',
      tags: [TAG, 'Python'],
      visibility: 'public',
    }),
  });
  const post = created.body?.post;
  record('学生发布成功', created.status === 201 && !!post?.id, 'postId=' + post?.id);
  record('作者身份由服务端判定', post?.author?.id === 'u-student-001' && post?.author?.role === 'student', JSON.stringify(post?.author ?? {}));

  const spoof = await json('/plaza/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'student', title: '冒烟测试：冒名发布尝试', body: '测试用正文，尝试指定作者字段以冒名发布，期望被忽略。', author: { id: 'u-teacher-001', name: '陈老师' } }),
  });
  record('请求体里的作者字段被忽略', spoof.body?.post?.author?.id === 'u-student-001', '实际作者=' + spoof.body?.post?.author?.id);
  // 这条也是测试内容，测完立刻撤回，不给演示状态留下冒烟残留
  await json('/plaza/posts/' + spoof.body?.post?.id + '/remove', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'student' }),
  });

  const bad = await json('/plaza/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'student', title: '短', body: '太短' }),
  });
  record('过短内容被拒', bad.status === 400, 'status=' + bad.status);

  const liked = await json('/plaza/posts/' + post?.id + '/like', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });
  record('教师点赞生效', liked.body?.post?.likedByMe === true && liked.body?.post?.likeCount === 1, 'likeCount=' + liked.body?.post?.likeCount);
  const unliked = await json('/plaza/posts/' + post?.id + '/like', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });
  record('再次点击取消点赞', unliked.body?.post?.likedByMe === false && unliked.body?.post?.likeCount === 0);
  await json('/plaza/posts/' + post?.id + '/like', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });

  const fav = await json('/plaza/posts/' + post?.id + '/favorite', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });
  record('收藏生效', fav.body?.post?.favoritedByMe === true);
  const favList = await json('/plaza/posts?role=teacher&onlyFavorites=1');
  record('我的收藏筛选命中', (favList.body?.items ?? []).some((p) => p.id === post?.id));

  const cm = await json('/plaza/posts/' + post?.id + '/comments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', body: '冒烟测试评论：形参指向同一对象，append 改的是对象本身。' }),
  });
  record('评论成功', cm.status === 201 && !!cm.body?.comment?.id, 'commentId=' + cm.body?.comment?.id);
  const cmBad = await json('/plaza/posts/' + post?.id + '/comments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher', body: 'x' }),
  });
  record('过短评论被拒', cmBad.status === 400, 'status=' + cmBad.status);

  // 关注是切换语义：先把历史状态归零，再断言「关注生效」，避免依赖前一次运行留下的状态
  const meBefore = await json('/plaza/me?role=teacher');
  if ((meBefore.body?.me?.following ?? []).includes('u-student-001')) {
    await json('/plaza/users/u-student-001/follow', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
    });
  }
  const follow = await json('/plaza/users/u-student-001/follow', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });
  const following = follow.body?.me?.following ?? [];
  record('关注生效', following.includes('u-student-001'), '关注数=' + following.length);
  const selfFollow = await json('/plaza/users/u-teacher-001/follow', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });
  record('不允许关注自己', selfFollow.status === 400, 'status=' + selfFollow.status);
  const followList = await json('/plaza/posts?role=teacher&onlyFollowing=1');
  record('我关注的筛选命中', (followList.body?.items ?? []).some((p) => p.author?.id === 'u-student-001'));

  const searchByTag = await json('/plaza/posts?role=teacher&tag=' + encodeURIComponent(TAG));
  record('按标签检索命中', (searchByTag.body?.items ?? []).some((p) => p.id === post?.id), '标签=' + TAG);

  const detail = await json('/plaza/posts/' + post?.id + '?role=teacher');
  record('详情返回评论', detail.status === 200 && (detail.body?.comments ?? []).length >= 1, 'comments=' + (detail.body?.comments ?? []).length);

  const missing = await json('/plaza/posts/post-not-exist/like', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });
  record('对不存在帖子操作返回 404', missing.status === 404, 'status=' + missing.status);

  // 清理：归零关注、撤回测试内容，保持演示状态干净
  await json('/plaza/users/u-student-001/follow', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });
  await json('/plaza/posts/' + post?.id + '/favorite', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });
  const cleaned = await json('/plaza/posts/' + post?.id + '/remove', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'student' }),
  });
  record('作者可撤回自己的内容', cleaned.status === 200, 'status=' + cleaned.status);
  const afterRemove = await json('/plaza/posts/' + post?.id + '?role=teacher');
  record('撤回后详情不可访问', afterRemove.status === 404, 'status=' + afterRemove.status);
  const favAfter = await json('/plaza/posts?role=teacher&onlyFavorites=1');
  record('撤回后收藏列表不再含死链', !(favAfter.body?.items ?? []).some((p) => p.id === post?.id), '收藏数=' + (favAfter.body?.items ?? []).length);
  const spoofRemove = await json('/plaza/posts/' + post?.id + '/remove', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'student' }),
  });
  record('重复撤回返回 404', spoofRemove.status === 404, 'status=' + spoofRemove.status);
}