/**
 * PowerPoint（.pptx）生成：把讲义/课件大纲写成标准 OOXML 演示文稿。
 * 版式只用「标题 + 正文」两种占位符，保证在 PowerPoint / WPS / 在线预览里都能直接打开。
 */
import { escapeXml } from './xml.ts';
import { inlineText, parseMarkdown } from './markdown.ts';
import { zipBuild, zipRead, zipText } from './zip.ts';
import {
  PPT_CONTENT_TYPES, PPT_LAYOUT, PPT_LAYOUT_RELS, PPT_MASTER, PPT_MASTER_RELS, PPT_RELS, PPT_ROOT_RELS, PPT_THEME,
} from './pptx-parts.ts';

const { P, A, R } = PPT_RELS;
const MAX_BULLETS = 8;

export interface PptSlide { title: string; bullets: string[] }

function run(text: string, size: number): string {
  return '<a:r><a:rPr lang="zh-CN" sz="' + size + '"/><a:t>' + escapeXml(text) + '</a:t></a:r>';
}

function paragraphs(lines: string[], size: number, level = 0): string {
  return lines.map((line) => '<a:p><a:pPr lvl="' + level + '"/>' + run(line, size) + '</a:p>').join('');
}

function slideXml(slide: PptSlide): string {
  const title = '<p:sp><p:nvSpPr><p:cNvPr id="2" name="标题"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>'
    + '<p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>'
    + '<p:spPr><a:xfrm><a:off x="838200" y="365125"/><a:ext cx="10515600" cy="1325563"/></a:xfrm></p:spPr>'
    + '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="zh-CN" sz="3200" b="1"/>'
    + '<a:t>' + escapeXml(slide.title) + '</a:t></a:r></a:p></p:txBody></p:sp>';
  const body = slide.bullets.length
    ? '<p:sp><p:nvSpPr><p:cNvPr id="3" name="正文"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>'
      + '<p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>'
      + '<p:spPr><a:xfrm><a:off x="838200" y="1825625"/><a:ext cx="10515600" cy="4351338"/></a:xfrm></p:spPr>'
      + '<p:txBody><a:bodyPr/><a:lstStyle/>' + paragraphs(slide.bullets, 1800) + '</p:txBody></p:sp>'
    : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<p:sld xmlns:p="' + P + '" xmlns:a="' + A + '" xmlns:r="' + R + '"><p:cSld><p:spTree>'
    + '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
    + '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
    + title + body + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
}

const SLIDE_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + '<Relationship Id="rId1" Type="' + R + '/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'
  + '</Relationships>';

function coreProps(title: string, now: Date): string {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"'
    + ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
    + '<dc:title>' + escapeXml(title) + '</dc:title><dc:creator>教学工作站平台</dc:creator>'
    + '<dcterms:created xsi:type="dcterms:W3CDTF">' + now.toISOString() + '</dcterms:created>'
    + '<dcterms:modified xsi:type="dcterms:W3CDTF">' + now.toISOString() + '</dcterms:modified>'
    + '</cp:coreProperties>';
}

export interface PptxBuild { bytes: Uint8Array; slides: number; title: string }

export function buildPptx(slides: PptSlide[], options: { title?: string; now?: Date } = {}): PptxBuild {
  const now = options.now ?? new Date();
  const title = options.title || slides[0]?.title || '课件';
  const safe = slides.length ? slides : [{ title, bullets: [] }];
  const presentation = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<p:presentation xmlns:p="' + P + '" xmlns:a="' + A + '" xmlns:r="' + R + '">'
    + '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
    + '<p:sldIdLst>' + safe.map((_s, i) => '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 2) + '"/>').join('') + '</p:sldIdLst>'
    + '<p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>';
  const presentationRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="' + R + '/slideMaster" Target="slideMasters/slideMaster1.xml"/>'
    + safe.map((_s, i) => '<Relationship Id="rId' + (i + 2) + '" Type="' + R + '/slide" Target="slides/slide' + (i + 1) + '.xml"/>').join('')
    + '</Relationships>';
  const entries = [
    { name: '[Content_Types].xml', data: Buffer.from(PPT_CONTENT_TYPES.replace('</Types>',
      safe.map((_s, i) => '<Override PartName="/ppt/slides/slide' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').join('') + '</Types>'), 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(PPT_ROOT_RELS, 'utf8') },
    { name: 'ppt/presentation.xml', data: Buffer.from(presentation, 'utf8') },
    { name: 'ppt/_rels/presentation.xml.rels', data: Buffer.from(presentationRels, 'utf8') },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: Buffer.from(PPT_MASTER, 'utf8') },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: Buffer.from(PPT_MASTER_RELS, 'utf8') },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: Buffer.from(PPT_LAYOUT, 'utf8') },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: Buffer.from(PPT_LAYOUT_RELS, 'utf8') },
    { name: 'ppt/theme/theme1.xml', data: Buffer.from(PPT_THEME, 'utf8') },
    { name: 'docProps/core.xml', data: Buffer.from(coreProps(title, now), 'utf8') },
    ...safe.map((slide, i) => ({ name: 'ppt/slides/slide' + (i + 1) + '.xml', data: Buffer.from(slideXml(slide), 'utf8') })),
    ...safe.map((_slide, i) => ({ name: 'ppt/slides/_rels/slide' + (i + 1) + '.xml.rels', data: Buffer.from(SLIDE_RELS, 'utf8') })),
  ];
  return { bytes: zipBuild(entries, now), slides: safe.length, title };
}

/** 从 Markdown 大纲派生幻灯片：h1 作封面标题，h2 开新页，h3/列表作要点，超长自动拆页 */
export function outlineToSlides(markdown: string, fallbackTitle: string): { title: string; slides: PptSlide[] } {
  const blocks = parseMarkdown(markdown);
  const h1 = blocks.find((b) => b.kind === 'h1');
  const title = h1 ? inlineText(h1.text) : fallbackTitle;
  const slides: PptSlide[] = [{ title, bullets: [] }];
  let current = slides[0]!;
  const push = (text: string): void => {
    if (current.bullets.length >= MAX_BULLETS) {
      current = { title: current.title + '（续）', bullets: [] };
      slides.push(current);
    }
    current.bullets.push(text);
  };
  for (const block of blocks) {
    if (block.kind === 'h1') continue;
    if (block.kind === 'h2') {
      if (current.bullets.length || slides.length > 1) {
        current = { title: inlineText(block.text), bullets: [] };
        slides.push(current);
      } else {
        current.title = inlineText(block.text);
      }
      continue;
    }
    if (block.kind === 'table') {
      push((block.rows ?? []).map((cells) => cells.join(' / ')).join('；'));
      continue;
    }
    push(inlineText(block.text));
  }
  return { title, slides: slides.filter((s) => s.bullets.length > 0 || s === slides[0]) };
}

/** 读 pptx：按页取标题与正文，用于回读核对 */
export function readPptx(input: Uint8Array): { slideCount: number; slides: PptSlide[] } {
  const entries = zipRead(input);
  const slides: PptSlide[] = [];
  const names = [...entries.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.replace(/\D+/g, '')) - Number(b.replace(/\D+/g, '')));
  for (const name of names) {
    const xml = zipText(entries, name) ?? '';
    const texts = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => m[1] ?? '');
    if (!texts.length) continue;
    slides.push({ title: texts[0] ?? '', bullets: texts.slice(1) });
  }
  return { slideCount: slides.length, slides };
}