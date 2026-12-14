/**
 * 冒烟用认证套件：登录、按声明身份选会话、带会话请求、以及「认证与越权防线」断言。
 * 单独成文件的原因：smoke-api.mjs 已接近体积上限，认证部分也是可独立复用的能力。
 * 用法：
 *   const kit = createAuthKit({ base: BASE });
 *   await kit.authFlow(record);          // 认证与越权防线断言
 *   const res = await kit.json('/kb/bases', undefined, 'student');
 */

/** 冒烟账号目录：与 org.json 成员目录、auth 用户目录同一批 id（u-student-smoke 为练习链路专用测试学生） */
export const ACCOUNTS = {
  teacher: { account: 'zhang.teacher', password: 'Teach@2026', userId: 'u-teacher-001' },
  teacher2: { account: 'li.teacher', password: 'Teach@2026', userId: 'u-teacher-002' },
  student: { account: 'lin.student', password: 'Study@2026', userId: 'u-student-001' },
  student2: { account: 'zhou.student', password: 'Study@2026', userId: 'u-student-002' },
  studentSmoke: { account: 'smoke.student', password: 'Study@2026', userId: 'u-student-smoke' },
  admin: { account: 'admin.ict', password: 'Admin@2026', userId: 'u-org-001' },
  auditor: { account: 'auditor.ict', password: 'Audit@2026', userId: 'u-auditor-001' },
};

/**
 * 按请求里声明的 role/ownerId/userId 选会话：测试端的便利（模拟「谁在操作」），
 * 服务端仍按会话强校验；只认顶层字段，嵌套字符串（例如伪造的 author.id）不参与选择。
 */
export function pickSession(path, init, accounts = ACCOUNTS) {
  const query = path.includes('?') ? new URLSearchParams(path.slice(path.indexOf('?') + 1)) : new URLSearchParams();
  let body = {};
  const raw = typeof init?.body === 'string' ? init.body.trim() : '';
  if (raw.startsWith('{')) {
    try { body = JSON.parse(raw); } catch { body = {}; }
  }
  const claimedOwner = String(body.ownerId ?? body.userId ?? query.get('ownerId') ?? '').trim();
  if (claimedOwner) {
    for (const [key, cred] of Object.entries(accounts)) if (cred.userId === claimedOwner) return key;
  }
  const role = String(body.role ?? query.get('role') ?? '').trim();
  if (role === 'org_admin' || role === 'admin') return 'admin';
  if (role === 'auditor') return 'auditor';
  if (role === 'student') return 'student';
  return 'teacher';
}

export function createAuthKit({ base, accounts = ACCOUNTS }) {
  const sessions = new Map();

  /** 登录一次并复用会话（真实浏览器走 HttpOnly Cookie，脚本走等价的 Cookie 头） */
  async function loginAs(key) {
    if (sessions.has(key)) return sessions.get(key);
    const cred = accounts[key];
    if (!cred) throw new Error('未知冒烟身份：' + key);
    const res = await fetch(base + '/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: cred.account, password: cred.password }),
    });
    if (!res.ok) throw new Error('登录失败（' + key + '）：HTTP ' + res.status);
    const cookie = res.headers.get('set-cookie').split(';')[0];
    sessions.set(key, cookie);
    return cookie;
  }

  /** 连接复用保险：本地服务与脚本之间偶发 ECONNRESET（旧连接被回收），只对「传输层失败」重试一次 */
  async function send(path, init) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await fetch(base + path, init);
      } catch (err) {
        const code = err?.cause?.code ?? '';
        if (attempt >= 1 || !/ECONNRESET|ECONNREFUSED|socket hang up/.test(String(code))) throw err;
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  }

  /** as 可显式指定身份：'none' 表示匿名请求（用于验证未登录必须被拦），缺省按请求声明推断 */
  async function json(path, init, as) {
    const headers = { ...(init?.headers ?? {}) };
    if (as !== 'none') {
      const key = typeof as === 'string' ? as : pickSession(path, init, accounts);
      headers.Cookie = await loginAs(key);
    }
    const res = await send(path, { ...init, headers });
    return { status: res.status, body: await res.json().catch(() => null) };
  }

  /** 资产类请求（产物预览、比赛文件下载）：浏览器由同源 Cookie 自动带上，脚本这里显式补会话 */
  async function authFetch(path, init) {
    const headers = { ...(init?.headers ?? {}), Cookie: await loginAs('teacher') };
    return send(path, { ...init, headers });
  }

  /** 认证与越权防线：未登录必拦、冒名必拒、登出即失效 */
  async function authFlow(record) {
    console.log('\n== 0. 统一认证与越权防线 ==');
    const anon = await json('/kb/bases', undefined, 'none');
    record('未登录访问业务接口被拒（401）', anon.status === 401, 'status=' + anon.status + ' error=' + (anon.body?.error ?? ''));

    const anonAudit = await json('/audit?days=7', undefined, 'none');
    record('未登录访问审计接口同样被拒', anonAudit.status === 401, 'status=' + anonAudit.status);

    const hello = await json('/auth/me');
    record('/auth/me 返回会话身份', hello.status === 200 && hello.body?.user?.userId === 'u-teacher-001',
      JSON.stringify(hello.body?.user ?? {}));

    const spoofRole = await json('/kb/bases', { headers: { 'X-Smoke': 'spoof' } }, 'student');
    const spoofEscalate = await json('/kb/bases?role=teacher', undefined, 'student');
    record('学生声明 role=teacher 被拒（身份不匹配 403）',
      spoofEscalate.status === 403 && spoofEscalate.body?.error === 'identity_mismatch',
      'status=' + spoofEscalate.status + '（学生会话自身可读：' + spoofRole.status + '）');

    const spoofOwner = await json('/kb/search?q=函数&ownerId=u-teacher-001', undefined, 'student');
    record('学生声明他人 ownerId 被拒（不能改姓查库）',
      spoofOwner.status === 403 && spoofOwner.body?.error === 'identity_mismatch', 'status=' + spoofOwner.status);

    const studentAudit = await json('/audit?role=org_admin&days=7', undefined, 'student');
    record('学生访问审计被拒（403）', studentAudit.status === 403, 'status=' + studentAudit.status + ' error=' + (studentAudit.body?.error ?? ''));

    const teacherUsage = await json('/usage?days=7', undefined, 'teacher');
    record('教师访问全平台用量被拒（只有管理/审计可读）', teacherUsage.status === 403, 'status=' + teacherUsage.status);

    // 用 student（lin.student）做口令错误验证：锁定循环专用的是 zhou.student，二者互不干扰
    const badPass = await json('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: 'lin.student', password: 'wrong-password' }),
    }, 'none');
    record('错误口令被拒且不暴露账号是否存在', badPass.status === 401 && /账号或口令/.test(badPass.body?.message ?? ''),
      'status=' + badPass.status);

    // 连续失败触发锁定：锁定期间即使用对口令也不能登录（防口令爆破）
    // 专用账号 zhou.student：跑完会被锁 5 分钟，因此不参与其他链路
    let locked = 0;
    for (let i = 0; i < 5; i += 1) {
      const res = await json('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: 'zhou.student', password: 'wrong-' + i }),
      }, 'none');
      locked = res.status;
    }
    const lockedRight = await json('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: 'zhou.student', password: accounts.student2.password }),
    }, 'none');
    record('连续失败后账号临时锁定（429），正确口令也不能登录',
      locked === 429 && lockedRight.status === 429, 'last=' + locked + ' correctWhileLocked=' + lockedRight.status);

    // 登出即失效：这条最容易「看起来对」，所以用真实请求复验
    const tempCookie = (await fetch(base + '/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: 'li.teacher', password: 'Teach@2026' }),
    })).headers.get('set-cookie').split(';')[0];
    const before = await fetch(base + '/auth/me', { headers: { Cookie: tempCookie } });
    await fetch(base + '/auth/logout', { method: 'POST', headers: { Cookie: tempCookie } });
    const after = await fetch(base + '/auth/me', { headers: { Cookie: tempCookie } });
    record('登出后原票据立即失效（401）', before.status === 200 && after.status === 401,
      'before=' + before.status + ' after=' + after.status);

    const sessionsList = await json('/auth/sessions');
    record('可查看本人在线会话并标记当前会话',
      sessionsList.status === 200 && (sessionsList.body?.items ?? []).some((s) => s.current === true),
      '会话数=' + (sessionsList.body?.items ?? []).length);
  }

  return { loginAs, json, authFetch, authFlow };
}