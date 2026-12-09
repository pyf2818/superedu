/**
 * Word（.docx）读写：写出的文件是标准 OOXML 包（Office/WPS 可直接打开），
 * 读入时把段落与表格还原成 Markdown 文本，供检索与后续 Agent 使用。
 */
import { inlineText, parseMarkdown, splitTitle, type MdBlock } from './markdown.ts';
import { escapeXml, firstInner, innerOf, stripTags, tagSlices, unescapeXml } from './xml.ts';
import { zipBuild, zipRead, zipText } from './zip.ts';

const DOC_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
  + '<Default Extension="xml" ContentType="application/xml"/>'
  + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
  + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
  + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
  + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
  + '</Types>';

const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
  + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
  + '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>'
  + '</Relationships>';

const DOC_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
  + '</Relationships>';

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<w:styles xmlns:w="' + DOC_NS + '">'
  + '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="宋体" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>'
  + '<w:style w:type="paragraph" w:styleId="Normal" w:default="1"><w:name w:val="Normal"/></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/><w:spacing w:before="200" w:after="100"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:pPr><w:ind w:left="420"/></w:pPr></w:style>'
  + '</w:styles>';

function coreProps(title: string, now: Date): string {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"'
    + ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
    + '<dc:title>' + escapeXml(title) + '</dc:title><dc:creator>教学工作站平台</dc:creator>'
    + '<cp:lastModifiedBy>教学工作站平台</cp:lastModifiedBy>'
    + '<dcterms:created xsi:type="dcterms:W3CDTF">' + now.toISOString() + '</dcterms:created>'
    + '<dcterms:modified xsi:type="dcterms:W3CDTF">' + now.toISOString() + '</dcterms:modified>'
    + '</cp:coreProperties>';
}

const APP_PROPS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"'
  + ' xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
  + '<Application>教学工作站平台</Application></Properties>';

function paragraph(text: string, style?: string): string {
  const props = style ? '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' : '';
  return '<w:p>' + props + '<w:r><w:t xml:space="preserve">' + escapeXml(text) + '</w:t></w:r></w:p>';
}

function table(rows: string[][]): string {
  const width = Math.max(1, rows[0]?.length ?? 1);
  const cols = '<w:tblGrid>' + '<w:gridCol w:w="' + Math.floor(9026 / width) + '"/>'.repeat(width) + '</w:tblGrid>';
  const body = rows.map((cells) => {
    const tcs = cells.map((cell) => '<w:tc><w:tcPr><w:tcW w:w="' + Math.floor(9026 / width) + '" w:type="dxa"/></w:tcPr>'
      + paragraph(inlineText(cell)) + '</w:tc>').join('');
    return '<w:tr>' + tcs + '</w:tr>';
  }).join('');
  return '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="9026" w:type="dxa"/>'
    + '<w:tblBorders>'
    + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => '<w:' + side + ' w:val="single" w:sz="6" w:color="808080"/>').join('')
    + '</w:tblBorders></w:tblPr>' + cols + body + '</w:tbl>';
}

const HEADING_STYLE: Record<string, string> = { h1: 'Heading1', h2: 'Heading2', h3: 'Heading3' };

function blockXml(block: MdBlock): string {
  if (block.kind === 'table') return table(block.rows ?? []);
  if (block.kind === 'bullet') return paragraph('• ' + inlineText(block.text), 'ListParagraph');
  if (block.kind === 'quote') return paragraph('“' + inlineText(block.text) + '”', 'ListParagraph');
  if (block.kind === 'code') return paragraph(block.text, 'ListParagraph');
  const style = HEADING_STYLE[block.kind];
  return paragraph(inlineText(block.text), style);
}

export interface DocxBuild {
  bytes: Uint8Array;
  title: string;
  blocks: number;
}

export function buildDocx(markdown: string, options: { title?: string; now?: Date } = {}): DocxBuild {
  const now = options.now ?? new Date();
  const parsed = parseMarkdown(markdown);
  const { title, blocks } = splitTitle(parsed, options.title ?? '未命名文稿');
  const body = [
    paragraph(title, 'Title'),
    ...blocks.map(blockXml),
  ].join('');
  const document = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="' + DOC_NS + '"><w:body>' + body
    + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'
    + '</w:body></w:document>';
  const bytes = zipBuild([
    { name: '[Content_Types].xml', data: Buffer.from(CONTENT_TYPES, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(ROOT_RELS, 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(document, 'utf8') },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(DOC_RELS, 'utf8') },
    { name: 'word/styles.xml', data: Buffer.from(STYLES, 'utf8') },
    { name: 'docProps/core.xml', data: Buffer.from(coreProps(title, now), 'utf8') },
    { name: 'docProps/app.xml', data: Buffer.from(APP_PROPS, 'utf8') },
  ], now);
  return { bytes, title, blocks: blocks.length };
}

export interface DocxRead {
  title: string;
  markdown: string;
  paragraphs: number;
  tables: number;
  note: string;
}

/**
 * 读 docx：段落按样式还原成 #/##/###，表格还原成 Markdown 表格。
 * 已知边界：嵌套表格只按最外层切分；文本框内文字不读取——这些都会在 note 里说明，而不是静默丢内容。
 */
export function readDocx(input: Uint8Array): DocxRead {
  const entries = zipRead(input);
  const document = zipText(entries, 'word/document.xml');
  if (!document) throw new Error('不是合法的 .docx：缺少 word/document.xml');
  const core = zipText(entries, 'docProps/core.xml');
  const title = core ? unescapeXml(firstInner(core, 'dc:title')) : '';
  const body = firstInner(document, 'w:body') || document;
  const parts = body.match(/<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) ?? [];
  const lines: string[] = [];
  let paragraphs = 0;
  let tables = 0;

  for (const part of parts) {
    if (part.startsWith('<w:tbl')) {
      tables += 1;
      const rows = tagSlices(part, 'w:tr').map((row) => tagSlices(row, 'w:tc').map((cell) => {
        return innerOf(cell, 'w:t').map((t) => unescapeXml(stripTags(t))).join('').trim();
      }));
      const header = rows[0] ?? [];
      if (header.length) {
        lines.push(['| ' + header.join(' | ') + ' |', '| ' + header.map(() => '---').join(' | ') + ' |',
          ...rows.slice(1).map((cells) => '| ' + cells.join(' | ') + ' |')].join('\n'));
      }
      continue;
    }
    const style = firstInner(part, 'w:pStyle');
    const text = innerOf(part, 'w:t').map((t) => unescapeXml(stripTags(t))).join('').trim();
    paragraphs += 1;
    if (!text) continue;
    const level = style === 'Heading1' ? '# ' : style === 'Heading2' ? '## ' : style === 'Heading3' ? '### ' : '';
    lines.push((level || '') + text.replace(/^•\s*/, '- '));
  }

  return {
    title,
    markdown: lines.filter((l) => l !== '').join('\n\n'),
    paragraphs,
    tables,
    note: '段落与表格已还原为 Markdown；嵌套表格按最外层切分，文本框内文字不读取。',
  };
}