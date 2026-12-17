/**
 * 脚手架护栏：`npm run scaffold` 会用 M1 时期的模板覆盖全部源码。
 * 仓库已经跑到 Phase 5，模板与现状差得很远——一次误跑就把几个月的工作抹平。
 *
 * 规则：
 *   - 默认拦截并说明原因（退出码 0，不算失败）；
 *   - 确知要重置（例如从零重建工程）时，显式设置 SUPEREDU_SCAFFOLD_FORCE=1 再跑各生成器。
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const forced = process.env.SUPEREDU_SCAFFOLD_FORCE === '1';

// 生成器会覆盖的目录：只要里面有真实代码，就说明工程已经不是「脚手架初期」
const GENERATED_ROOTS = [
  'agent-runtime/src',
  'services/api/src',
  'apps/teacher-web/src',
  'apps/student-web/src',
  'apps/admin-web/src',
  'packages/ui/src',
  'packages/sdk/src',
];

const touched = GENERATED_ROOTS.filter((rel) => existsSync(join(ROOT, rel)));

if (forced) {
  console.log('[scaffold] SUPEREDU_SCAFFOLD_FORCE=1：按模板覆盖生成，产物以模板为准（请自行确认已备份）');
  process.exit(0);
}

if (touched.length) {
  console.log('[scaffold] 已拦截：脚手架生成器会用早期模板覆盖现有源码（检测到 ' + touched.length + ' 个已生成目录）。');
  console.log('[scaffold] 现有实现已经走到 Phase 5，模板与现状不一致；误跑会回退全部改动。');
  console.log('[scaffold] 确需重置时：设置 SUPEREDU_SCAFFOLD_FORCE=1 后再逐个执行 tools/scaffold/*.mjs。');
  process.exit(0);
}

console.log('[scaffold] 未检测到已生成的源码目录，可安全执行生成器。');
