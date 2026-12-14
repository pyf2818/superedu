/**
 * 文件工具自测：fs.write → fs.edit → fs.list → fs.read 全部落在真实磁盘上。
 * 断言只看磁盘事实（不是返回文案），顺便验证只读模式与越界拦截确实生效。
 */
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSandbox } from '../agent-runtime/src/policy/sandbox.ts';
import { fsTools } from '../agent-runtime/src/tools/fs.ts';

const root = mkdtempSync(join(tmpdir(), 'superedu-fs-'));
const sandbox = createSandbox(root, 'workspace-write');
const ctx = { sandbox, workspace: sandbox.paths, task: { id: 't-test' } };

const call = (name, args, useCtx = ctx) => {
  const tool = fsTools.find((t) => t.name === name);
  if (!tool) throw new Error('工具缺失：' + name);
  return tool.handler(args, useCtx);
};

let pass = 0;
const fail = [];
function check(label, ok, extra = '') {
  if (ok) { pass += 1; console.log('  ok  ' + label); }
  else { fail.push(label + (extra ? '：' + extra : '')); console.log('  FAIL ' + label + (extra ? '：' + extra : '')); }
}

console.log('[1] fs.write 真正落盘');
const w = await call('fs.write', { path: 'docs/notice.md', content: '# 通知\n\n报名截止：待定' });
check('write 返回成功', w.ok === true, w.digest);
const absFile = join(root, 'docs', 'notice.md');
check('文件存在磁盘上', existsSync(absFile));
check('内容与写入一致', existsSync(absFile) && readFileSync(absFile, 'utf8').includes('报名截止：待定'));

console.log('[2] fs.edit 就地修改');
const e1 = await call('fs.edit', { path: 'docs/notice.md', find: '报名截止：待定', replace: '报名截止：2026-12-20 17:00' });
check('edit 返回成功', e1.ok === true, e1.digest);
check('磁盘内容已改', readFileSync(absFile, 'utf8').includes('报名截止：2026-12-20 17:00'));
check('旧片段已消失', !readFileSync(absFile, 'utf8').includes('报名截止：待定'));

console.log('[3] fs.edit 拒绝不唯一/不存在的片段');
const e2 = await call('fs.edit', { path: 'docs/notice.md', find: '不存在的片段', replace: 'x' });
check('没命中就报错', e2.ok === false && e2.error === 'not_found', String(e2.error));
const doubled = await call('fs.write', { path: 'docs/dup.txt', content: 'A-A' });
check('准备多命中文件', doubled.ok === true);
const e3 = await call('fs.edit', { path: 'docs/dup.txt', find: 'A', replace: 'B' });
check('多命中拒绝修改', e3.ok === false && e3.error === 'ambiguous', String(e3.error));
check('多命中时文件未被改', readFileSync(join(root, 'docs', 'dup.txt'), 'utf8') === 'A-A');

console.log('[4] fs.list 看得见目录与文件');
const l = await call('fs.list', { path: '.', depth: 2 });
const paths = (l.data?.items ?? []).map((i) => i.path);
check('list 成功', l.ok === true, l.digest);
check('包含 docs/ 目录', paths.includes('docs/'));
check('包含 docs/notice.md', paths.includes('docs/notice.md'));

console.log('[5] fs.read 读回改后的内容');
const r = await call('fs.read', { path: 'docs/notice.md' });
check('read 成功', r.ok === true, r.digest);
check('读到新内容', String(r.data?.preview ?? '').includes('2026-12-20 17:00'));

console.log('[6] 沙箱拦截越界与只读');
const escape = await call('fs.write', { path: '../escape.txt', content: 'x' });
check('越界写入被拒', escape.ok === false, String(escape.error));
const ro = { ...ctx, sandbox: createSandbox(root, 'read-only') };
const roWrite = await call('fs.write', { path: 'docs/notice.md', content: '覆盖' }, ro);
check('只读模式拒绝写入', roWrite.ok === false, String(roWrite.error));
check('只读模式下磁盘未变', readFileSync(absFile, 'utf8').includes('2026-12-20 17:00'));

rmSync(root, { recursive: true, force: true });
console.log('\n结果：' + pass + ' 通过 / ' + fail.length + ' 失败');
if (fail.length) { fail.forEach((f) => console.log('  - ' + f)); process.exit(1); }