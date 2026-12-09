/** 表格工具：读取 → 汇总/比对（写旁证 JSON）→ 回读重算核对，三步全部可解释、可回溯 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ToolContext } from '../core/types.ts';
import type { ToolSpec } from './types.ts';
import { str } from './types.ts';
import { autoColumns, compareKeys, groupSum, parseDelimited, toCsv, type Table } from './table.ts';

interface Source { name: string; abs: string; table: Table }

/** 沙箱内定位源表：优先 uploads（用户上传），其次 artifacts（上一轮产物），最后按沙箱只读解析 */
function readSource(ctx: ToolContext, path: string): Source | null {
  const name = basename(path);
  const candidates = [join(ctx.workspace.uploads, name), join(ctx.workspace.artifacts, name)];
  let abs: string | undefined = candidates.find((p) => existsSync(p));
  if (!abs) { try { abs = ctx.sandbox.resolveRead(path); } catch { abs = undefined; } }
  if (!abs || !existsSync(abs)) return null;
  return { name: basename(abs), abs, table: parseDelimited(readFileSync(abs, 'utf8')) };
}

/** 产物文件名 → 旁证 JSON：记录「用哪张源表、按哪两列、算出多少」，供核验与追问 */
function sidecarPath(dir: string, fileName: string): string {
  return join(dir, fileName.replace(/\.csv$/, '') + '.json');
}

/** 没指定产物名时取最近一份汇总产物：与 explain.build 取最近 Markdown 的策略一致 */
function latestSummary(dir: string): string | null {
  try {
    const files = readdirSync(dir).filter((f) => /^summary-.*\.csv$/.test(f));
    if (!files.length) return null;
    const newest = files.map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t)[0];
    return newest ? newest.f : null;
  } catch {
    return null;
  }
}

export const sheetTools: ToolSpec[] = [
  {
    name: 'sheet.read',
    description: '读取沙箱内的 CSV/TSV 表格，返回列名、行数、样例行与自动识别到的分组列/数值列（只读）',
    producesArtifact: false,
    parameters: {
      path: { type: 'string', description: '表格文件名（默认在 uploads 下查找）', required: true },
    },
    async handler(args, ctx) {
      const path = str(args, 'path');
      const source = readSource(ctx, path);
      if (!source) return { ok: false, digest: '未找到表格：' + path + '（请先在「数据文件」里上传）', error: 'file_not_found' };
      const { table } = source;
      const auto = autoColumns(table);
      const preview = table.rows.slice(0, 3).map((r) => r.join(' | '));
      return {
        ok: true,
        digest: '读取 ' + source.name + '：' + table.rows.length + ' 行 / ' + table.header.length + ' 列（' + table.header.join('、') + '）' + (auto ? '；识别为按「' + auto.key + '」汇总「' + auto.value + '」' : '；未能自动识别分组列，请显式指定'),
        data: { file: source.name, header: table.header, rowCount: table.rows.length, preview, auto: auto ?? null },
      };
    },
  },
  {
    name: 'sheet.transform',
    description: '分组汇总或两表按关键列比对，输出 CSV 产物与旁证 JSON（源表只读，结果另存）',
    producesArtifact: true,
    parameters: {
      path: { type: 'string', description: '源表文件名', required: true },
      op: { type: 'string', description: 'group-sum | compare，默认 group-sum' },
      key: { type: 'string', description: '分组列名，留空则自动识别' },
      value: { type: 'string', description: '数值列名，留空则自动识别' },
      path2: { type: 'string', description: 'compare 时的第二张表' },
      title: { type: 'string', description: '产物标题' },
    },
    async handler(args, ctx) {
      const path = str(args, 'path');
      const op = str(args, 'op', 'group-sum');
      const title = str(args, 'title', '表格处理结果');
      const source = readSource(ctx, path);
      if (!source) return { ok: false, digest: '未找到表格：' + path + '（请先上传数据文件）', error: 'file_not_found' };
      const stamp = Date.now().toString(36);
      const fileName = 'summary-' + stamp + '.csv';
      mkdirSync(ctx.workspace.artifacts, { recursive: true });
      const abs = join(ctx.workspace.artifacts, fileName);

      if (op === 'compare') {
        const path2 = str(args, 'path2', path);
        const second = readSource(ctx, path2);
        if (!second) return { ok: false, digest: '未找到第二张表：' + path2, error: 'file_not_found' };
        const key = str(args, 'key', source.table.header[0] ?? '');
        const cmp = compareKeys(source.table, second.table, key);
        const out: Table = {
          header: [key, '比对结果'],
          rows: [...cmp.onlyLeft.map((k) => [k, '仅在前表']), ...cmp.onlyRight.map((k) => [k, '仅在后表'])],
        };
        writeFileSync(abs, toCsv(out), 'utf8');
        writeFileSync(sidecarPath(ctx.workspace.artifacts, fileName), JSON.stringify({
          kind: 'compare', source: source.name, source2: second.name, key, both: cmp.both,
          onlyLeft: cmp.onlyLeft.length, onlyRight: cmp.onlyRight.length, at: stamp,
        }, null, 2), 'utf8');
        return {
          ok: true,
          digest: '比对完成：共同 ' + cmp.both + ' 条，仅前表 ' + cmp.onlyLeft.length + ' 条，仅后表 ' + cmp.onlyRight.length + ' 条 → ' + fileName,
          artifact: { id: 'a-' + fileName, fileName, type: 'sheet', title, version: 1, status: 'ready' },
          data: { fileName, both: cmp.both, onlyLeft: cmp.onlyLeft.slice(0, 20), onlyRight: cmp.onlyRight.slice(0, 20) },
        };
      }

      const auto = autoColumns(source.table);
      const key = str(args, 'key') || (auto ? auto.key : '');
      const value = str(args, 'value') || (auto ? auto.value : '');
      if (!key || !value) return { ok: false, digest: '未能识别分组/数值列，请显式指定 key 与 value', error: 'column_not_found' };
      const sum = groupSum(source.table, key, value);
      if (!sum.rows.length) return { ok: false, digest: '未匹配到列「' + key + '」或「' + value + '」', error: 'column_not_found' };
      writeFileSync(abs, toCsv({ header: sum.header, rows: sum.rows }), 'utf8');
      writeFileSync(sidecarPath(ctx.workspace.artifacts, fileName), JSON.stringify({
        kind: 'group-sum', source: source.name, key, value, total: sum.total, groups: sum.rows.length,
        unmatched: sum.unmatched, at: stamp,
      }, null, 2), 'utf8');
      return {
        ok: true,
        digest: '按「' + key + '」汇总「' + value + '」：' + sum.rows.length + ' 组，合计 ' + sum.total + '（' + (auto && !str(args, 'key') ? auto.reason : '按指定列') + '）→ ' + fileName,
        artifact: { id: 'a-' + fileName, fileName, type: 'sheet', title, version: 1, status: 'ready' },
        data: { fileName, groups: sum.rows.length, total: sum.total, unmatched: sum.unmatched, key, value },
      };
    },
  },
  {
    name: 'sheet.verify',
    description: '回读源表与产物，按旁证记录的策略重新计算并比对合计/分组数（不通过时任务标记为需复核）',
    producesArtifact: false,
    parameters: {
      fileName: { type: 'string', description: '待核对产物 CSV 文件名，留空取最近一份 summary-*.csv' },
      path: { type: 'string', description: '源表文件名（留空则按旁证记录回溯）' },
    },
    async handler(args, ctx) {
      const fileName = str(args, 'fileName') || latestSummary(ctx.workspace.artifacts);
      if (!fileName) return { ok: false, digest: '没有可核对的汇总产物', error: 'file_not_found' };
      const artifactAbs = join(ctx.workspace.artifacts, basename(fileName));
      if (!existsSync(artifactAbs)) return { ok: false, digest: '产物不存在：' + fileName, error: 'file_not_found' };
      const sidecarAbs = sidecarPath(ctx.workspace.artifacts, basename(fileName));
      if (!existsSync(sidecarAbs)) return { ok: false, digest: '缺少旁证记录，无法核对：' + fileName, error: 'no_sidecar' };
      let note: { kind?: string; source?: string; source2?: string; key?: string; value?: string } = {};
      try { note = JSON.parse(readFileSync(sidecarAbs, 'utf8')) as typeof note; } catch { note = {}; }
      const source = readSource(ctx, str(args, 'path') || (note.source ?? ''));
      if (!source) return { ok: false, digest: '核验失败：源表不可读（' + (note.source ?? '未记录') + '）', error: 'file_not_found' };
      const produced = parseDelimited(readFileSync(artifactAbs, 'utf8'));
      if (note.kind === 'compare') {
        const second = readSource(ctx, note.source2 ?? '');
        if (!second) return { ok: false, digest: '核验失败：第二张表不可读', error: 'file_not_found' };
        const cmp = compareKeys(source.table, second.table, note.key ?? '');
        const expected = cmp.onlyLeft.length + cmp.onlyRight.length;
        if (produced.rows.length !== expected) return { ok: false, digest: '核对不通过：产物 ' + produced.rows.length + ' 行 vs 重算 ' + expected + ' 行', error: 'verify_mismatch' };
        return { ok: true, digest: '核对通过：' + fileName + ' 的差异行数与重算一致（' + expected + ' 行）', data: { rows: expected } };
      }
      const recomputed = groupSum(source.table, note.key ?? '', note.value ?? '');
      const producedTotal = Number(produced.rows.reduce((acc, r) => acc + Number(r[1] ?? 0), 0).toFixed(2));
      const mismatch: string[] = [];
      if (Math.abs(producedTotal - recomputed.total) > 0.01) mismatch.push('合计不符：产物 ' + producedTotal + ' vs 重算 ' + recomputed.total);
      if (produced.rows.length !== recomputed.rows.length) mismatch.push('分组数不符：产物 ' + produced.rows.length + ' vs 重算 ' + recomputed.rows.length);
      if (mismatch.length) return { ok: false, digest: '核对不通过：' + mismatch.join('；'), error: 'verify_mismatch' };
      return {
        ok: true,
        digest: '核对通过：' + fileName + ' 的 ' + produced.rows.length + ' 组合计 ' + recomputed.total + ' 与源表重算一致（源表 ' + source.name + '）',
        data: { groups: produced.rows.length, total: recomputed.total, source: source.name },
      };
    },
  },
];
