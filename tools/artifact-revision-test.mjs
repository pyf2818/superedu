/**
 * 自修闭环验证：验真失败后模型重做产物，必须替换同一产物的旧失败版，
 * 而不是累加成两份——否则 Stop 门禁会看到旧的 needs_revision，把整个任务拖住。
 *
 * 用法：node tools/artifact-revision-test.mjs
 */
import { stageArtifact } from '../agent-runtime/src/core/artifact-revision.ts';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyProduced } from '../agent-runtime/src/core/loop-step.ts';

let pass = 0;
const fails = [];
function ok(cond, name) {
  if (cond) pass += 1;
  else fails.push(name);
}
function artifact(id, status, version = 1, title = '交互课件') {
  return { id, type: 'courseware', title, version, status, fileName: id + '.html' };
}

// 1. 同名同型的失败版会被替换：复用 id、version+1，清单里只留一份
const artifacts = [];
const produced = [];
const old = artifact('a-old', 'needs_revision');
artifacts.push(old);
produced.push({ artifact: old, path: '/tmp/old.html' });

const dir = mkdtempSync(join(tmpdir(), 'artifact-rev-'));
const realHtml = join(dir, 'new.html');
writeFileSync(realHtml, '<!DOCTYPE html><html lang="zh"><head><style>body{height:800px}</style></head><body>' + '课件正文 '.repeat(80) + '<script>window.ok=1</script></body></html>', 'utf8');
const fixed = stageArtifact(artifacts, produced, artifact('a-new', 'ready'), realHtml);
ok(artifacts.length === 1 && produced.length === 1, '替换后清单里只有一份产物');
ok(fixed.id === 'a-old' && fixed.version === 2, '复用旧版 id 并递增 version');
ok(artifacts[0] === fixed && produced[0].artifact === fixed, '清单指向的是修订版');
ok(!artifacts.some((a) => a.status === 'needs_revision'), '旧失败版不再留在清单里');

// 2. Stop 门禁：替换后 verifyProduced 不再报告待修订
const emitted = [];
const revisions = verifyProduced(produced, 't-1', (e) => emitted.push(e));
ok(revisions.length === 0, '替换成功后无待修订项（任务可判 completed）');
ok(emitted.some((e) => e.type === 'hook.verify' && e.ok), '发出验真通过事件');

// 3. 已 ready 的同名产物不作为替换目标（用户再次生成是独立版本）
const readyList = [];
const readyProduced = [];
const ready = artifact('a-ready', 'ready', 1, '同名课件');
readyList.push(ready);
readyProduced.push({ artifact: ready, path: '/tmp/ready.html' });
const second = stageArtifact(readyList, readyProduced, artifact('a-second', 'ready', 1, '同名课件'));
ok(second.id === 'a-second' && readyList.length === 2, '已就绪的同名产物保留为独立版本');

// 4. 不同标题的产物互不干扰
const mixed = [];
const mixedProduced = [];
const failed = artifact('a-f', 'needs_revision', 1, '第一章');
mixed.push(failed);
mixedProduced.push({ artifact: failed, path: '/tmp/f.html' });
const other = stageArtifact(mixed, mixedProduced, artifact('a-o', 'ready', 1, '第二章'));
ok(other.id === 'a-o' && mixed.length === 2, '不同标题的产物不触发替换');

if (fails.length) {
  console.error('✘ 失败 ' + fails.length + ' 项：\n' + fails.map((f) => '  - ' + f).join('\n'));
  process.exitCode = 1;
} else {
  console.log('✓ 产物自修替换验证通过（' + pass + '/' + pass + '）');
}
