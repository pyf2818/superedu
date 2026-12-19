/**
 * 关联资料自测：入参校验（脏数据、上限、截断）+ 上下文注入（模型真的读到正文）。
 * 跑法：node tools/materials-test.mjs
 */
import { asMaterials, MATERIAL_MAX_CHARS, MATERIAL_MAX_COUNT } from '../services/api/src/routes/task-materials.ts';
import { buildContext } from '../agent-runtime/src/core/context.ts';

let pass = 0;
let fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass += 1; console.log('  ✓ ' + name); }
  else { fail += 1; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')); }
}

console.log('\n[1] 入参校验');
ok('非数组当空处理', asMaterials('x').length === 0);
ok('正常资料收下', asMaterials([{ name: '课程标准.pdf', text: '正文' }])[0]?.text === '正文');
ok('缺 name 丢弃', asMaterials([{ text: '正文' }]).length === 0);
ok('空正文丢弃', asMaterials([{ name: 'a', text: '   ' }]).length === 0);
ok('非字符串正文丢弃', asMaterials([{ name: 'a', text: 42 }]).length === 0);
ok('份数封顶', asMaterials(Array.from({ length: 20 }, (_, i) => ({ name: 'f' + i, text: 't' }))).length === MATERIAL_MAX_COUNT);
ok('单份超长被截断', asMaterials([{ name: 'a', text: 'x'.repeat(MATERIAL_MAX_CHARS + 500) }])[0]?.text.length === MATERIAL_MAX_CHARS);
ok('文件名超长被截断', (asMaterials([{ name: 'n'.repeat(300), text: 't' }])[0]?.name.length ?? 0) === 120);

console.log('\n[2] 上下文注入');
const bundle = buildContext({
  input: {
    platform: 'office',
    intent: '核对口径',
    prompt: '按课程标准核一遍',
    kbBaseIds: [],
    sandbox: 'workspace-write',
    user: { id: 'u1', name: '张老师', role: 'teacher' },
    materials: [{ name: '课程标准.txt', text: '入学要求：三年制高职专科' }],
  },
  memory: '',
  citations: [],
  history: [],
  step: { id: 's1', kind: 'reason', title: '梳理材料', acceptance: '口径一致', status: 'doing' },
  maxTokens: 8000,
});
const userMsg = bundle.messages.find((m) => m.role === 'user');
const systemMsg = bundle.messages[0];
ok('正文进了上下文', Boolean(userMsg?.content.includes('入学要求：三年制高职专科')));
ok('带上了资料名', Boolean(userMsg?.content.includes('《课程标准.txt》')));
ok('系统前缀不含资料正文', !systemMsg?.content.includes('三年制高职专科'));
ok('步骤信息仍在', Boolean(userMsg?.content.includes('SUPEREDU_STEP')));

console.log('\n[3] 没有关联资料时不加段');
const bare = buildContext({
  input: {
    platform: 'office', intent: 'x', prompt: 'p', kbBaseIds: [], sandbox: 'workspace-write',
    user: { id: 'u1', name: '张老师', role: 'teacher' },
  },
  memory: '',
  citations: [],
  history: [],
  step: { id: 's1', kind: 'reason', title: 't', acceptance: 'a', status: 'doing' },
  maxTokens: 8000,
});
const bareUser = bare.messages.find((m) => m.role === 'user');
ok('不出现关联资料段', !bareUser?.content.includes('关联资料'));

console.log('\n结果：' + pass + ' 项通过，' + fail + ' 项失败');
process.exit(fail === 0 ? 0 : 1);
