/**
 * 能力目录自测：同一份事实要能被运行时、接口、前端共用。
 * 验四件事：全覆盖、风险级与分级表一致、L3 必须人工确认、产物类工具被标出来。
 */
import { createToolRegistry } from '../agent-runtime/src/tools/registry.ts';
import { buildCatalog, groupCatalog, toCapability } from '../agent-runtime/src/tools/catalog.ts';
import { classify, needsHuman } from '../agent-runtime/src/policy/levels.ts';
import { explainTools } from '../agent-runtime/src/tools/explain.ts';

let pass = 0;
const fail = [];
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log('  ✓ ' + name + (detail ? '  — ' + detail : ''));
  } else {
    fail.push(name);
    console.log('  ✗ ' + name + (detail ? '  — ' + detail : ''));
  }
}

const registry = createToolRegistry(explainTools);
const specs = registry.specs();
const catalog = buildCatalog(specs);

console.log('\n[1] 全覆盖：每个动作都能在目录里查到');
check('目录条数与注册表一致', catalog.length === specs.length, '目录=' + catalog.length + ' 注册表=' + specs.length);
check('每条都有中文标签且不留「其他能力」', catalog.every((c) => c.label && c.label !== '其他能力'),
  [...new Set(catalog.map((c) => c.label))].slice(0, 6).join('、'));
check('每条都有一句话说明（面板不能只甩英文名）', catalog.every((c) => c.desc && c.desc.trim().length >= 6),
  catalog.filter((c) => !c.desc || c.desc.trim().length < 6).map((c) => c.name).join(',') || '全部有说明');
check('说明不重复堆同一句（同一分组内各自不同）',
  groupCatalog(catalog).every((g) => new Set(g.items.map((i) => i.desc)).size === g.items.length));

console.log('\n[2] 风险级与分级表同源（不许目录自己编一套）');
const mismatch = catalog.filter((c) => c.risk !== classify(c.name, {}).level);
check('风险级逐条一致', mismatch.length === 0, mismatch.map((m) => m.name).join(',') || '全部一致');
check('需人工确认的判定与 needsHuman 一致', catalog.every((c) => c.needsApproval === needsHuman(c.risk)));

console.log('\n[3] 不可逆动作必须标记为需要人工确认');
const risky = catalog.filter((c) => c.risk === 'L3');
check('存在 L3 动作', risky.length >= 1, risky.map((c) => c.name).join(','));
check('L3 全部 needsApproval', risky.every((c) => c.needsApproval));
const danger = catalog.find((c) => c.name === 'outbound.submit');
check('对外提交被识别为 L3 且需确认', Boolean(danger && danger.risk === 'L3' && danger.needsApproval), danger?.reason);

console.log('\n[4] 产物类动作被标出来（前端据此提示“这一步会产出交付物”）');
const producers = catalog.filter((c) => c.producesArtifact).map((c) => c.name);
check('文稿/网页/讲解等产物动作在列', producers.length >= 3, producers.slice(0, 5).join(','));
check('只读检索不被标成产物动作', !producers.includes('kb.search'));

console.log('\n[5] 分组视图稳定：同分组聚在一起，顺序可复现');
const groups = groupCatalog(catalog);
check('分组数合理（不许一个工具一个分区）', groups.length >= 5 && groups.length <= 30, '分组=' + groups.length + '：' + groups.map((g) => g.group).join(','));
check('每组都有条目', groups.every((g) => g.items.length > 0));
check('每个分组都有中文名', groups.every((g) => g.label && g.label !== '其他能力'), groups.map((g) => g.label).join(' '));
check('协议能力被归进有意义的分区（不是以工具名当分区）',
  catalog.filter((c) => c.origin === 'protocol').every((c) => ['file', 'search', 'exec', 'task', 'team', 'ask', 'plan', 'session', 'worktree', 'cron', 'link'].includes(c.group)));
check('两次构建结果一致（顺序稳定）', JSON.stringify(groupCatalog(buildCatalog(specs))) === JSON.stringify(groups));
check('单项转换幂等', JSON.stringify(toCapability(specs[0])) === JSON.stringify(toCapability(specs[0])));

console.log('\n结果：通过 ' + pass + ' 项，失败 ' + fail.length + ' 项' + (fail.length ? '（' + fail.join('、') + '）' : ''));
process.exit(fail.length ? 1 : 0);