/**
 * 资源面冒烟（M6）：知识库可见性闭环、文档入库与检索权限、产物中心、任务与空间。
 * 原则：建库用固定名字复用（幂等）；收尾把测试库收回私有、删掉测试文档，不给演示面留脏数据。
 */
const PROBE_BASE = 'kb-mine-u-teacher-001';
const SEED_TITLE = 'M6 冒烟：可见性验证文档';

export async function libraryFlow(ctx) {
  const { record, json } = ctx;
  console.log('\n== 11. 知识库可见性闭环 / 产物中心 / 任务与空间（M6） ==');

  const before = await json('/kb/bases?role=teacher');
  record('知识库列表可用', before.status === 200 && Array.isArray(before.body?.items), '库数=' + (before.body?.items?.length ?? 0));

  // 用教师个人库做闭环：它本来就会存在（默认私有），不会在演示状态里留下测试库
  const marker = 'M6探针术语' + Date.now().toString(36);
  const uploaded = await json('/kb/documents', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', title: SEED_TITLE, text: '# ' + marker + '\n\n本文档用于验证「公开后学生可检索、收回后学生不可检索」这条链路。' }),
  });
  const docId = uploaded.body?.docId;
  const baseId = uploaded.body?.baseId;
  record('教师个人库按需创建并接收文档', uploaded.status === 201 && baseId === PROBE_BASE, 'baseId=' + baseId + ' chunks=' + uploaded.body?.chunks);

  const published = await json('/kb/bases/' + baseId + '/visibility', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', visibility: 'public' }),
  });
  record('库主可公开自己的库', published.body?.base?.visibility === 'public', String(published.body?.base?.visibility));

  const hijack = await json('/kb/bases/' + baseId + '/visibility', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'student', visibility: 'private' }),
  });
  record('非库主改可见性被拒', hijack.status === 403, 'status=' + hijack.status);

  const studentBases = await json('/kb/bases?role=student');
  record('学生能看到已公开的库', (studentBases.body?.items ?? []).some((b) => b.id === baseId), '学生可见库数=' + (studentBases.body?.items?.length ?? 0));

  const searchPublic = await json('/kb/search?role=student&q=' + encodeURIComponent(marker));
  record('公开后学生能检索到该库内容', (searchPublic.body?.items ?? []).length >= 1, '命中=' + (searchPublic.body?.items?.length ?? 0));

  const revoked = await json('/kb/bases/' + baseId + '/visibility', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'teacher', visibility: 'private' }),
  });
  const searchAfter = await json('/kb/search?role=student&q=' + encodeURIComponent(marker));
  record('收回后学生检索不到（权限在检索阶段生效）', (searchAfter.body?.items ?? []).length === 0, '命中=' + (searchAfter.body?.items?.length ?? 0));
  record('收回后学生端库列表也不再含该库', !(await json('/kb/bases?role=student')).body?.items?.some((b) => b.id === baseId));
  void revoked;

  const studentDocRead = await json('/kb/documents?role=student&baseId=' + baseId);
  record('学生读私有库文档列表被过滤', (studentDocRead.body?.items ?? []).length === 0, '条数=' + (studentDocRead.body?.items?.length ?? 0));

  const stolenRemove = await json('/kb/documents/' + docId + '/remove', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'student' }),
  });
  record('非库主删文档被拒', stolenRemove.status === 403, 'status=' + stolenRemove.status);

  const cleaned = await json('/kb/documents/' + docId + '/remove', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'teacher' }),
  });
  record('库主可删自己库的文档', cleaned.body?.removed === true, JSON.stringify(cleaned.body?.stats ?? {}));

  const artifacts = await json('/artifacts');
  const firstArtifact = artifacts.body?.items?.[0];
  record('产物中心列表可用', artifacts.status === 200 && Array.isArray(artifacts.body?.items), '产物数=' + (artifacts.body?.items?.length ?? 0));
  if (firstArtifact) {
    const raw = await json('/artifacts/' + encodeURIComponent(firstArtifact.name) + '/raw');
    record('产物可直接读取内容', raw.status === 200, '首个产物=' + firstArtifact.name);
  } else {
    record('产物列表为空时如实为空（未制造假产物）', artifacts.body?.items?.length === 0, 'items=0');
  }

  const tasks = await json('/tasks');
  record('任务列表可用', tasks.status === 200 && Array.isArray(tasks.body?.items), '任务数=' + (tasks.body?.items?.length ?? 0));
  const missing = await json('/tasks/task-does-not-exist');
  record('不存在的任务返回 404', missing.status === 404, 'status=' + missing.status);
}