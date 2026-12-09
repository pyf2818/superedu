/** 表格解析与聚合：零依赖 CSV/TSV（后续可换 xlsx 解析器，接口不变）；产物与源数据都能回读核对 */
export interface Table { header: string[]; rows: string[][] }

/** 分隔符按首行出现次数推断：逗号 / 制表符 / 分号，兼容 Excel 导出的 TSV */
export function parseDelimited(text: string): Table {
  const first = text.split('\n')[0] ?? '';
  const counts = [',', '\t', ';'].map((d) => ({ d, n: first.split(d).length }));
  const best = counts.slice().sort((a, b) => b.n - a.n)[0];
  const delimiter = best && best.n > 1 ? best.d : ',';
  const lines = text.split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.trim().length > 0);
  const cells = (line: string): string[] =>
    line.split(delimiter).map((c) => c.trim().replace(/^"(.*)"$/, '$1').replace(/""/g, '"'));
  const header = cells(lines[0] ?? '');
  const rows = lines.slice(1).map(cells).filter((r) => r.some((c) => c.length));
  return { header, rows };
}

export function toCsv(table: Table): string {
  const line = (cells: string[]): string => cells.map((c) => (/[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c)).join(',');
  return [line(table.header), ...table.rows.map(line)].join('\n');
}

/** 列名匹配：先精确再包含，容忍「姓名」「学生姓名」这类同义列头 */
export function colIndex(header: string[], name: string): number {
  const exact = header.findIndex((h) => h === name);
  if (exact >= 0) return exact;
  return header.findIndex((h) => h.length > 0 && (h.includes(name) || (name.length > 1 && name.includes(h))));
}

export function numeric(value: string | undefined): number {
  if (!value) return 0;
  const cleaned = value.replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export interface AutoColumns { key: string; value: string; reason: string }

/** 自动识别：分组列取「基数低且有重复」的文本列，数值列取「数值占比最高」的列；识别结果会写进回执 */
export function autoColumns(table: Table): AutoColumns | null {
  if (table.header.length < 2 || !table.rows.length) return null;
  const distinct = table.header.map((_, i) => new Set(table.rows.map((r) => (r[i] ?? '').trim()).filter(Boolean)).size);
  const numericRatio = table.header.map((_, i) => {
    const cells = table.rows.map((r) => (r[i] ?? '').trim()).filter(Boolean);
    if (!cells.length) return 0;
    return cells.filter((c) => /^\d[\d.,]*$/.test(c) || /^-?\d+\.\d+$/.test(c)).length / cells.length;
  });
  let valueIdx = -1;
  let bestRatio = 0.6;
  numericRatio.forEach((ratio, i) => { if (ratio >= bestRatio && ratio > 0) { bestRatio = ratio; valueIdx = i; } });
  const keyIdx = distinct.findIndex((n, i) => i !== valueIdx && n >= 2 && n <= Math.max(2, Math.floor(table.rows.length * 0.8)));
  if (valueIdx < 0 || keyIdx < 0) return null;
  return {
    key: table.header[keyIdx] ?? '',
    value: table.header[valueIdx] ?? '',
    reason: '分组列「' + (table.header[keyIdx] ?? '') + '」基数 ' + distinct[keyIdx] + '，数值列「' + (table.header[valueIdx] ?? '') + '」数值占比 ' + Math.round(bestRatio * 100) + '%',
  };
}

export interface GroupSum { header: string[]; rows: string[][]; total: number; unmatched: number }

export function groupSum(table: Table, key: string, value: string): GroupSum {
  const ki = colIndex(table.header, key);
  const vi = colIndex(table.header, value);
  const map = new Map<string, number>();
  let unmatched = 0;
  if (ki < 0 || vi < 0) return { header: [key, value], rows: [], total: 0, unmatched: table.rows.length };
  for (const row of table.rows) {
    const k = (row[ki] ?? '').trim() || '未标注';
    const v = numeric(row[vi]);
    if (!(row[vi] ?? '').trim()) unmatched += 1;
    map.set(k, (map.get(k) ?? 0) + v);
  }
  const rows = [...map.entries()].map(([k, v]) => [k, String(Number(v.toFixed(2)))]);
  const total = Number(rows.reduce((acc, r) => acc + Number(r[1] ?? 0), 0).toFixed(2));
  return { header: [key, value + '合计'], rows, total, unmatched };
}

export interface Comparison { onlyLeft: string[]; onlyRight: string[]; both: number }

/** 两表按关键列比对：用于「报名表 vs 名单」「两版名单」这类核对场景 */
export function compareKeys(left: Table, right: Table, key: string): Comparison {
  const li = colIndex(left.header, key);
  const ri = colIndex(right.header, key);
  const setOf = (t: Table, i: number): Set<string> =>
    new Set(t.rows.map((r) => (r[i] ?? '').trim()).filter(Boolean));
  const leftSet = setOf(left, li);
  const rightSet = setOf(right, ri);
  const onlyLeft = [...leftSet].filter((k) => !rightSet.has(k));
  const onlyRight = [...rightSet].filter((k) => !leftSet.has(k));
  const both = [...leftSet].filter((k) => rightSet.has(k)).length;
  return { onlyLeft, onlyRight, both };
}
