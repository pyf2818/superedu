/**
 * 资料库自测：列表分区、搜索正文、新建、上传、收藏、分组、回收站、对外链接。
 * 运行：node tools/library-test.mjs
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listLibrary, parseId } from '../services/api/src/library/items.ts';
import {
  createGroup, createLibraryItem, deleteGroup, markOpened, purgeItem, renameGroup,
  restoreItem, setFavorite, setGroup, trashItem, uploadLibraryFile,
} from '../services/api/src/library/actions.ts';
import { createShare, listShares, readShared, revokeShare } from '../services/api/src/library/shares.ts';
import { mutateIndex } from '../services/api/src/library/store.ts';

let pass = 0;
const fails = [];
function ok(cond, name, detail = '') {
  if (cond) pass += 1;
  else fails.push(name + (detail ? '（' + detail + '）' : ''));
}

const owner = { id: 'u-teacher', name: '张老师' };
const root = mkdtempSync(join(tmpdir(), 'library-'));
mkdirSync(join(root, 'artifacts'), { recursive: true });
mkdirSync(join(root, 'uploads'), { recursive: true });
writeFileSync(join(root, 'artifacts', '函数教案.md'), '# 函数教案\n\n## 教学目标\n理解函数定义与调用\n', 'utf8');
writeFileSync(join(root, 'artifacts', '课件.html'), '<html><body>函数动画</body></html>', 'utf8');
writeFileSync(join(root, 'uploads', '报名表.csv'), '姓名,班级\n张伟,计应2301\n', 'utf8');

// ---------- 列表与分区 ----------
const recent = listLibrary(root, {});
ok(recent.items.length === 3 && recent.counts.all === 3, '默认列出全部资料', JSON.stringify(recent.counts));
ok(recent.items[0].name !== undefined && recent.items.every((i) => i.kind !== 'binary'), '列出的都是可管理的文本类资料');
ok(recent.counts.docs === 3 && recent.counts.artifacts === 2 && recent.counts.uploads === 1, '文档/产物/上传计数正确');
ok(recent.section === 'recent' && recent.note.includes('最近'), '默认分区是最近，并给出排序口径');

const byName = listLibrary(root, { q: '函数' });
ok(byName.items.length >= 1 && byName.items.some((i) => i.name === '函数教案.md'), '按文件名搜索命中');
const byBody = listLibrary(root, { q: '教学目标' });
ok(byBody.items.some((i) => i.name === '函数教案.md'), '搜索会看正文，不只文件名');
const noHit = listLibrary(root, { q: '不存在的词' });
ok(noHit.items.length === 0, '搜不到就返回空，不返回全量糊弄');

const sheets = listLibrary(root, { type: 'sheet' });
ok(sheets.items.length === 1 && sheets.items[0].kind === 'sheet', '按类型筛选生效');

// ---------- 新建 ----------
const created = createLibraryItem(root, 'doc', '会议纪要.md', owner);
ok('item' in created && created.item.name === '会议纪要.md', '新建文档成功');
ok('item' in created && readFileSync(join(root, 'artifacts', '会议纪要.md'), 'utf8').includes('# 会议纪要'), '新建文档带可写骨架');
const dup = createLibraryItem(root, 'doc', '会议纪要.md', owner);
ok('item' in dup && dup.item.name === '会议纪要-2.md', '同名新建自动改名，不覆盖已有文件');
const sheet = createLibraryItem(root, 'sheet', '待办清单.csv', owner);
ok('item' in sheet && sheet.item.kind === 'sheet', '新建多维表格（CSV）成功');
const badCreate = createLibraryItem(root, 'doc', '纪要.exe', owner);
ok('error' in badCreate, '非法后缀新建被拒');

// ---------- 上传 ----------
const up = uploadLibraryFile(root, '课堂小测.csv', '学号,成绩\n2301001,88\n', owner);
ok('item' in up && up.overwritten === false, '上传新文件成功');
const upAgain = uploadLibraryFile(root, '课堂小测.csv', '学号,成绩\n2301001,90\n', owner);
ok('item' in upAgain && upAgain.overwritten === true, '同名上传如实标记覆盖');
const upEmpty = uploadLibraryFile(root, '空.csv', '   ', owner);
ok('error' in upEmpty && upEmpty.code === 'empty_content', '空内容上传被拒');
const upBig = uploadLibraryFile(root, '大.csv', 'a'.repeat(2 * 1024 * 1024 + 10), owner);
ok('error' in upBig && upBig.code === 'too_large', '超过 2MB 上传被拒');
const upBad = uploadLibraryFile(root, '../逃逸.csv', 'a,b\n', owner);
ok('error' in upBad, '带路径的上传名被拒');

// ---------- 收藏 ----------
ok(setFavorite(root, 'artifacts:函数教案.md', true), '收藏成功');
const favs = listLibrary(root, { section: 'favorite' });
ok(favs.items.length === 1 && favs.items[0].name === '函数教案.md', '收藏分区只列收藏项');
ok(setFavorite(root, 'artifacts:不存在.md', true) === false, '收藏不存在的文件返回失败');

// ---------- 分组 ----------
ok('name' in createGroup(root, '学期资料'), '新建分组');
ok(setGroup(root, 'artifacts:函数教案.md', '学期资料'), '文件归入分组');
const grouped = listLibrary(root, { section: 'group', group: '学期资料' });
ok(grouped.items.length === 1 && grouped.groups.some((g) => g.name === '学期资料' && g.count === 1), '分组分区与计数正确');
ok(renameGroup(root, '学期资料', '本学期'), '分组重命名');
ok(listLibrary(root, { section: 'group', group: '本学期' }).items.length === 1, '重命名后文件跟随');
deleteGroup(root, '本学期');
ok(listLibrary(root, { section: 'group', group: '本学期' }).items.length === 0, '删除分组后文件回到未分组');

// ---------- 回收站 ----------
ok(trashItem(root, 'uploads:报名表.csv'), '移入回收站');
const trashed = listLibrary(root, { section: 'trash' });
ok(trashed.items.length === 1 && trashed.items[0].trashed && trashed.counts.trash === 1, '回收站分区可见');
ok(!listLibrary(root, {}).items.some((i) => i.name === '报名表.csv'), '回收后不再出现在最近');
ok(restoreItem(root, 'uploads:报名表.csv'), '从回收站还原');
ok(listLibrary(root, {}).items.some((i) => i.name === '报名表.csv'), '还原后回到列表');
ok(purgeItem(root, 'uploads:报名表.csv') === false, '未进回收站的文件不能被永久删除');
trashItem(root, 'uploads:报名表.csv');
ok(purgeItem(root, 'uploads:报名表.csv'), '回收站里的文件可永久删除');
ok(listLibrary(root, { section: 'trash' }).items.length === 0, '永久删除后回收站清空');

// ---------- 对外链接 ----------
const share = createShare(root, 'artifacts:函数教案.md', 7);
ok('token' in share && share.token.length >= 12, '创建对外链接拿到 token');
const shares = listShares(root, 'artifacts:函数教案.md');
ok(shares.length === 1 && shares[0].active, '链接列表标注有效');
const shared = readShared(root, share.token);
ok('text' in shared && shared.text.includes('教学目标'), '通过链接读到原文');
ok(revokeShare(root, share.token), '撤销链接');
const afterRevoke = readShared(root, share.token);
ok('error' in afterRevoke && afterRevoke.code === 'revoked', '撤销后如实报错');
const expired = createShare(root, 'artifacts:课件.html', 1);
mutateIndex(root, (index) => {
  const hit = index.shares.find((s) => s.token === expired.token);
  if (hit) hit.expiresAt = Date.now() - 1000;
});
const expiredRead = readShared(root, expired.token);
ok('error' in expiredRead && expiredRead.code === 'expired', '过期链接如实报错');
ok('error' in createShare(root, 'uploads:逃逸.csv', 0), '不存在文件不能创建链接');

// ---------- 最近打开排序 ----------
markOpened(root, 'artifacts:课件.html');
ok(listLibrary(root, {}).items[0].name === '课件.html', '最近打开的排在最前');

// ---------- 安全边界 ----------
ok(parseId('artifacts:../secret.md') === null, '带路径穿越的 id 被拒');
ok(parseId('etc:passwd.md') === null, '非受管目录的 id 被拒');

rmSync(root, { recursive: true, force: true });
if (fails.length) {
  console.error('✗ 失败 ' + fails.length + ' 项 / 通过 ' + pass + ' 项');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.warn('✓ 资料库自测通过（' + pass + '/' + (pass + fails.length) + '）');