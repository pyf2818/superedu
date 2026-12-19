import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkProbeUrl } from '../services/api/src/routes/settings-url-guard.ts';
import { defaults } from '../services/api/src/routes/settings-prefs.ts';
import { requestBase } from '../services/api/src/routes/settings-providers-store.ts';
import { createOpenAiCompatProvider } from '../agent-runtime/src/models/openai-compat.ts';

const DESKTOP = '1';
const previousDesktop = process.env.SUPEREDU_DESKTOP;
try {
  process.env.SUPEREDU_DESKTOP = DESKTOP;
  assert.equal(requestBase('http://0.0.0.0:11434/v1/models'), 'http://127.0.0.1:11434/v1/models', '桌面把未指定地址改走本机回环');
  // 桌面本地模型对话：服务端真实打到的地址也必须是回环，否则「拉取成功但对话连不上」
  let requested = '';
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => { requested = String(url); return new Response('data: [DONE]\n\n', { status: 200 }); };
  try {
    const provider = createOpenAiCompatProvider({ id: 't', label: 't', baseUrl: 'http://0.0.0.0:11434/v1', model: 'local', capabilities: ['fast.chat'] });
    for await (const _chunk of provider.stream({ messages: [{ role: 'user', content: 'hi' }], tools: [], signal: undefined })) { /* 只看请求地址 */ }
  } finally { globalThis.fetch = realFetch; }
  assert.match(requested, /^http:\/\/127\.0\.0\.1:11434\/v1\/chat\/completions$/, '桌面推理请求走回环地址');
  process.env.SUPEREDU_DESKTOP = undefined;
  assert.equal(requestBase('http://0.0.0.0:11434/v1'), 'http://0.0.0.0:11434/v1', '普通服务端不改写地址');
} finally {
  if (previousDesktop === undefined) delete process.env.SUPEREDU_DESKTOP; else process.env.SUPEREDU_DESKTOP = previousDesktop;
}
import { createMemoryHub } from '../agent-runtime/src/memory/kernel.ts';

const root = mkdtempSync(join(tmpdir(), 'superedu-profile-'));
assert.equal(await checkProbeUrl('http://0.0.0.0:11434/models', { desktop: true }), null, '桌面允许未指定地址');
assert.match(await checkProbeUrl('http://0.0.0.0:11434/models'), /不允许/, '普通服务端保持限制');
assert.match(await checkProbeUrl('http://169.254.169.254/models', { desktop: true }), /不允许/, '桌面仍拒绝元数据');
assert.equal(defaults('teacher').profile.enabled, true, '画像默认启用');
const hub = createMemoryHub(root);
hub.forUser('u1').remember({ text: '用户偏好：先给课程提纲', kind: 'preference' });
hub.forUser('u1').remember({ text: '私有记忆', kind: 'fact' });
assert.equal(hub.forUser('u1').all().length, 2, '管理列表能读取全部真实长期记忆');
assert.match(hub.compose('u1', '课程提纲', root), /课程提纲/);
assert.doesNotMatch(hub.compose('u2', '私有记忆', root), /私有记忆/, '用户记忆隔离');

// 记忆注入回归：换句话问也要带上已保存的偏好；同类任务经验与会话近况不能因为加了画像/灵魂而丢失
const mem = hub.forUser('u1');
mem.remember({ text: '期末采用项目答辩评分', kind: 'fact' });
// 两次同类任务的提示词要相同：任务签名取提示词的前几个词，措辞不同会被当成两类任务、凑不够两条
mem.reflect({ platform: 'teaching', intent: 'lesson-plan', prompt: '设计一节课', ok: true, summary: '按 BOPPPS 出教案' });
mem.reflect({ platform: 'teaching', intent: 'lesson-plan', prompt: '设计一节课', ok: true, summary: '按 BOPPPS 出教案' });
const rephrased = hub.compose('u1', '这门课最后怎么考核', root, 'teaching');
assert.match(rephrased, /期末采用项目答辩评分/, '无词面重叠的追问仍能带上最近记忆（含会话近况兜底）');
assert.match(rephrased, /均较顺/, '同类任务沉淀的经验建议仍然注入');

// 画像按账号文件读取，与角色无关：学生账号保存的画像不能因为角色被写死成教师而读不到
const { savePrefs, loadPrefs } = await import('../services/api/src/routes/settings-prefs.ts');
const studentId = 'u-student-profile';
savePrefs(root, 'student', { ...loadPrefs(root, 'student', studentId), profile: { ...loadPrefs(root, 'student', studentId).profile, courses: '计算机网络' } }, studentId);
assert.match(hub.compose(studentId, '帮我复习', root, 'study'), /计算机网络/, '学生画像被注入');
assert.doesNotMatch(hub.compose('someone-else', '帮我复习', root, 'study'), /计算机网络/, '画像按账号隔离');
// 画像关闭后不再注入
savePrefs(root, 'student', { ...loadPrefs(root, 'student', studentId), profile: { ...loadPrefs(root, 'student', studentId).profile, enabled: false } }, studentId);
assert.doesNotMatch(hub.compose(studentId, '帮我复习', root, 'study'), /计算机网络/, '关闭画像注入后不再携带');
console.log('settings/profile regression: passed');
