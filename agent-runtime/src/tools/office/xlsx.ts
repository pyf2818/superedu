/**
 * Excel（.xlsx）读写：写出的文件是标准 SpreadsheetML 包，
 * 读入时按行列坐标还原成二维表（空单元格保持空字符串，不猜内容）。
 */
import { escapeXml, firstInner, innerOf, stripTags, tagSlices, unescapeXml, attrOf } from './xml.ts';
import { zipBuild, zipRead, zipText } from './zip.ts';

const SS_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
  + '<Default Extension="xml" ContentType="application/xml"/>'
  + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
  + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
  + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
  + '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
  + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
  + '</Types>';

const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
  + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
  + '</Relationships>';

const WB_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
  + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
  + '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>'
  + '</Relationships>';

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<styleSheet xmlns="' + SS_NS + '">'
  + '<fonts count="1"><font><sz val="11"/><name val="宋体"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>'
  + '</styleSheet>';

/** 列号换算：0 → A、25 → Z、26 → AA（读单元格坐标时同样用得到） */
export function columnName(index: number): string {
  let n = index + 1;
  let name = '';
  while (n > 0) {
    const rest = (n - 1) % 26;
    name = String.fromCharCode(65 + rest) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

export function columnIndex(name: string): number {
  let value = 0;
  for (const ch of name.toUpperCase()) {
    if (ch < 'A' || ch > 'Z') break;
    value = value * 26 + (ch.charCodeAt(0) - 64);
  }
  return value - 1;
}

function coreProps(title: string, now: Date): string {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"'
    + ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
    + '<dc:title>' + escapeXml(title) + '</dc:title><dc:creator>教学工作站平台</dc:creator>'
    + '<dcterms:created xsi:type="dcterms:W3CDTF">' + now.toISOString() + '</dcterms:created>'
    + '<dcterms:modified xsi:type="dcterms:W3CDTF">' + now.toISOString() + '</dcterms:modified>'
    + '</cp:coreProperties>';
}

export interface XlsxBuild {
  bytes: Uint8Array;
  sheet: string;
  rows: number;
  cols: number;
}

/** 写 xlsx：单元格直接用内联字符串，避免共享字符串表的索引错位 */
export function buildXlsx(rows: string[][], options: { sheet?: string; now?: Date } = {}): XlsxBuild {
  const now = options.now ?? new Date();
  const sheet = options.sheet ?? 'Sheet1';
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const sheetRows = rows.map((cells, r) => {
    const items = cells.map((cell, c) => '<c r="' + columnName(c) + (r + 1) + '" t="inlineStr"><is><t xml:space="preserve">'
      + escapeXml(String(cell)) + '</t></is></c>').join('');
    return '<row r="' + (r + 1) + '">' + items + '</row>';
  }).join('');
  const sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="' + SS_NS + '"><sheetData>' + sheetRows + '</sheetData></worksheet>';
  const workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<workbook xmlns="' + SS_NS + '" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + '<sheets><sheet name="' + escapeXml(sheet) + '" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const shared = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<sst xmlns="' + SS_NS + '" count="0" uniqueCount="0"/>';
  const bytes = zipBuild([
    { name: '[Content_Types].xml', data: Buffer.from(CONTENT_TYPES, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(ROOT_RELS, 'utf8') },
    { name: 'xl/workbook.xml', data: Buffer.from(workbook, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(WB_RELS, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheetXml, 'utf8') },
    { name: 'xl/styles.xml', data: Buffer.from(STYLES, 'utf8') },
    { name: 'xl/sharedStrings.xml', data: Buffer.from(shared, 'utf8') },
    { name: 'docProps/core.xml', data: Buffer.from(coreProps(sheet, now), 'utf8') },
  ], now);
  return { bytes, sheet, rows: rows.length, cols: width };
}

export interface XlsxRead {
  sheets: string[];
  sheet: string;
  cells: number;
  maxRows: number;
  maxCols: number;
  note: string;
}

function sharedStrings(entries: Map<string, Uint8Array>): string[] {
  const xml = zipText(entries, 'xl/sharedStrings.xml');
  if (!xml) return [];
  return innerOf(xml, 'si').map((item) => innerOf(item, 't').map((t) => unescapeXml(stripTags(t))).join(''));
}

function cellText(cellXml: string, shared: string[]): string {
  const type = attrOf(cellXml, 't');
  if (type === 's') {
    const index = Number(firstInner(cellXml, 'v'));
    return shared[index] ?? '';
  }
  const direct = innerOf(cellXml, 't').map((t) => unescapeXml(stripTags(t))).join('');
  if (direct) return direct;
  return firstInner(cellXml, 'v');
}

/** 读 xlsx：按 r/c 坐标铺进二维表，稀疏单元格保持为空字符串 */
export function readXlsx(input: Uint8Array, sheetIndex = 0): XlsxRead & { header: string[]; rows: string[][] } {
  const entries = zipRead(input);
  const workbook = zipText(entries, 'xl/workbook.xml');
  if (!workbook) throw new Error('不是合法的 .xlsx：缺少 xl/workbook.xml');
  const sheets = tagSlices(workbook, 'sheet').map((s) => attrOf(s, 'name')).filter(Boolean);
  const target = 'xl/worksheets/sheet' + (sheetIndex + 1) + '.xml';
  const sheetXml = zipText(entries, target);
  if (!sheetXml) throw new Error('工作簿里没有 ' + target);
  const shared = sharedStrings(entries);
  const grid: string[][] = [];
  let cells = 0;
  let maxCols = 0;
  for (const rowXml of tagSlices(sheetXml, 'row')) {
    const rowIndex = Number(attrOf(rowXml, 'r')) - 1;
    if (!Number.isInteger(rowIndex) || rowIndex < 0) continue;
    const row = grid[rowIndex] ?? (grid[rowIndex] = []);
    for (const cellXml of tagSlices(rowXml, 'c')) {
      const colIndex = columnIndex(attrOf(cellXml, 'r').replace(/\d+/g, ''));
      if (colIndex < 0) continue;
      const value = cellText(cellXml, shared);
      row[colIndex] = value;
      cells += 1;
      maxCols = Math.max(maxCols, colIndex + 1);
    }
  }
  const normalized = grid.map((row) => {
    const filled: string[] = [];
    for (let i = 0; i < maxCols; i += 1) filled.push(row?.[i] ?? '');
    return filled;
  });
  const header = normalized[0] ?? [];
  return {
    sheets,
    sheet: sheets[sheetIndex] ?? 'Sheet1',
    cells,
    maxRows: normalized.length,
    maxCols,
    header,
    rows: normalized,
    note: '按行列坐标还原；公式按缓存值读取，不会被重算，也不还原样式与合并单元格。',
  };
}