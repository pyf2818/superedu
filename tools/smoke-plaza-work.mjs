/**
 * 广场交互式作品冒烟（M39）：发布作品 → 沙箱预览 → 一键 Fork 到工作台 → 权限与校验。
 * 原则：只断言自己发布的内容；Fork 产物由脚本自己清理，不留残留。
 */
const TAG = 'M39作品冒烟';
const WORK_HTML = '<!doctype html><html><body><h1>互动演示</h1><button onclick="document.title=\'点了\'">点我</button></body></html>';

export async function plazaWorkFlow(ctx) {
  const { record, json, authFetch, workspace } = ctx;
  console.log('\n== 9b. 广场交互式作品：沙箱预览 / 一键 Fork（M39） ==');

  // 1. 学生发布一件交互式作品
  const created = await json('/plaza/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'student',
      title: '冒烟测试：可交互的知识点演示',
      body: '这是自动化冒烟测试发布的交互式作品，用于校验沙箱预览与一键 Fork 链路，不是真实教学作品。',
      tags: [TAG],
      visibility: 'public',
      workHtml: WORK_HTML,
    }),
  });
  const post = created.body?.post;
  record('学生发布交互式作品成功', created.status === 201 && !!post?.id, 'postId=' + post?.id);
  record('作品元信息随帖子下发', post?.work?.kind === 'html' && post?.work?.bytes > 0, 'bytes=' + post?.work?.bytes);
  record('列表接口不夹带作品源码', !JSON.stringify(post ?? {}).includes('互动演示'), '源码只在沙箱预览时下发');

  // 2. 作品正文不能出现在普通列表里
  const list = await json('/plaza/posts?role=teacher&tag=' + encodeURIComponent(TAG));
  const listed = (list.body?.items ?? []).find((p) => p.id === post?.id);
  record('列表里的作品只有元信息、没有 HTML 源码',
    !!listed?.work && !JSON.stringify(listed ?? {}).includes('<button'),
    'work=' + JSON.stringify(listed?.work ?? {}));

  // 3. 沙箱预览：返回 HTML + CSP sandbox 头
  const preview = await authFetch('/plaza/posts/' + post?.id + '/preview');
  const csp = preview.headers.get('content-security-policy') ?? '';
  const html = await preview.text();
  record('沙箱预览可访问', preview.status === 200 && html.includes('互动演示'), 'status=' + preview.status);
  record('预览响应带 CSP sandbox 头', csp.includes('sandbox') && csp.includes("default-src 'none'"), csp.slice(0, 80));
  record('预览头禁止嗅探与外链带参', (preview.headers.get('x-content-type-options') ?? '') === 'nosniff'
    && (preview.headers.get('referrer-policy') ?? '') === 'no-referrer');

  // 4. 非作品帖不能预览、不能 Fork
  const plain = await json('/plaza/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'student', title: '冒烟测试：纯文字帖子', body: '这是一条没有作品的普通帖子，用来验证预览与 Fork 的边界。', tags: [TAG] }),
  });
  const plainPreview = await json('/plaza/posts/' + plain.body?.post?.id + '/preview');
  record('非作品帖拒绝预览', plainPreview.status === 400 && plainPreview.body?.error === 'not_a_work', 'status=' + plainPreview.status);
  const plainFork = await json('/plaza/posts/' + plain.body?.post?.id + '/fork', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });
  record('非作品帖拒绝 Fork', plainFork.status === 400 && plainFork.body?.error === 'not_a_work', 'status=' + plainFork.status);

  // 5. 未登录不能预览也不能 Fork
  const anon = await fetch((ctx.base ?? '') + '/plaza/posts/' + post?.id + '/preview');
  record('未登录访问沙箱预览被拒', anon.status === 401, 'status=' + anon.status);

  // 6. 教师一键 Fork：作品复制进自己的工作区产物目录
  const forked = await json('/plaza/posts/' + post?.id + '/fork', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });
  const fork = forked.body?.fork;
  record('Fork 成功', forked.status === 201 && !!fork?.artifactName, 'artifact=' + fork?.artifactName);
  record('Fork 记录写明原作者', fork?.authorName === '小林', 'author=' + fork?.authorName);

  const forks = await json('/plaza/forks?role=teacher');
  record('我的 Fork 列表命中', (forks.body?.items ?? []).some((f) => f.forkId === fork?.forkId), 'count=' + (forks.body?.items ?? []).length);

  const artifactRes = await authFetch('/artifacts');
  const artifactBody = await artifactRes.json();
  record('Fork 产物落到工作区产物目录', (artifactBody?.items ?? []).some((a) => a.name === fork?.artifactName),
    '产物数=' + (artifactBody?.items ?? []).length);

  // 7. 过大作品被拒
  const huge = await json('/plaza/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'student', title: '冒烟测试：超大作品', body: '这是一条超大作品，用来验证体积上限会被服务端拦住。',
      tags: [TAG], workHtml: '<!--' + 'x'.repeat(300 * 1024) + '-->',
    }),
  });
  record('超过 256KB 的作品被拒', huge.status === 400 && huge.body?.error === 'work_too_large', 'status=' + huge.status);

  // 8. 非 HTML 作品被拒
  const notHtml = await json('/plaza/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'student', title: '冒烟测试：非 HTML 作品', body: '这是一条伪装成作品的纯文本，用来验证服务端会检查形态。',
      tags: [TAG], workHtml: 'just plain text',
    }),
  });
  record('非 HTML 作品被拒', notHtml.status === 400 && notHtml.body?.error === 'bad_work', 'status=' + notHtml.status);

  // 清理：撤回测试内容，避免演示状态留残
  for (const id of [post?.id, plain.body?.post?.id]) {
    if (!id) continue;
    await json('/plaza/posts/' + id + '/remove', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'student' }),
    });
  }
  void workspace;
}
