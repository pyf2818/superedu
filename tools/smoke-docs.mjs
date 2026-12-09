/**
 * 文档格式冒烟（M11）：教案 → Word/PDF/PPT/Excel 真导出 + 独立回读解析 + 越界与非法组合拒绝。
 * 由 smoke-api.mjs 调用；断言只看真实字节与真实回读结果，不听工具自述。
 */
import { readDocx, readPdfText, readPptx, readXlsx, extractFromBytes } from '../agent-runtime/src/index.ts';

const ZIP_MAGIC = 'PK';
const PDF_MAGIC = '%PDF-';

async function exportArtifact(ctx, source, format) {
  const res = await ctx.json('/artifacts/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source, format }),
  });
  return { status: res.status, name: res.body?.item?.name ?? '', note: res.body?.note ?? res.body?.message ?? '' };
}

async function fetchRaw(ctx, name) {
  if (!name) return { ok: false, bytes: new Uint8Array(), type: '', disposition: '' };
  const res = await ctx.authFetch('/artifacts/' + encodeURIComponent(name) + '/raw');
  return {
    ok: res.ok,
    bytes: res.ok ? new Uint8Array(await res.arrayBuffer()) : new Uint8Array(),
    type: res.headers.get('content-type') ?? '',
    disposition: res.headers.get('content-disposition') ?? '',
  };
}

function head(bytes, length) {
  return new TextDecoder('latin1').decode(bytes.subarray(0, length));
}

/** 导出一种格式并取回原始字节，供独立回读 */
async function exportAndFetch(ctx, source, format) {
  const result = await exportArtifact(ctx, source, format);
  const raw = result.status === 200 ? await fetchRaw(ctx, result.name) : { bytes: new Uint8Array(), type: '', disposition: '' };
  return { ...result, bytes: raw.bytes, type: raw.type, disposition: raw.disposition };
}

/** 真实备课任务产出的教案 Markdown（不手工塞文件，避免绕过真实链路） */
async function prepareSource(ctx) {
  const submitted = await ctx.json('/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'teacher', prompt: '为《函数与模块》生成一份教案', role: 'teacher' }),
  });
  await ctx.readStream(submitted.body?.taskId);
  const snapshot = await ctx.json('/tasks/' + submitted.body?.taskId);
  const md = (snapshot.body?.artifacts ?? []).find((a) => String(a.fileName ?? '').endsWith('.md'));
  ctx.record('备课任务产出 Markdown 教案（导出源）', Boolean(md), md?.fileName ?? 'none');

  const list = await ctx.json('/artifacts');
  const item = (list.body?.items ?? []).find((i) => i.name === md?.fileName);
  ctx.record('产物列表标注 Markdown 的可导格式', JSON.stringify(item?.exportable ?? []) === JSON.stringify(['pdf', 'docx', 'pptx', 'xlsx']),
    JSON.stringify(item?.exportable ?? []));
  return md?.fileName ?? '';
}

async function checkWord(ctx, source) {
  const out = await exportAndFetch(ctx, source, 'docx');
  const read = head(out.bytes, 2) === ZIP_MAGIC ? readDocx(out.bytes) : null;
  ctx.record('Word 导出为合法 OOXML 包并可按字节下载（附件头齐全）',
    out.status === 200 && head(out.bytes, 2) === ZIP_MAGIC
      && out.type.startsWith('application/vnd.openxmlformats-officedocument.wordprocessingml')
      && out.disposition.includes('attachment'),
    'status=' + out.status + ' bytes=' + out.bytes.length + ' type=' + out.type);
  ctx.record('独立回读 Word 内容与教案一致（标题 + 教学目的小节）',
    Boolean(read && read.markdown.includes('教学目标') && read.markdown.includes('函数与模块')),
    'paras=' + (read?.paragraphs ?? 0) + ' tables=' + (read?.tables ?? 0));
  return out;
}

async function checkSlides(ctx, source) {
  const out = await exportAndFetch(ctx, source, 'pptx');
  const read = head(out.bytes, 2) === ZIP_MAGIC ? readPptx(out.bytes) : null;
  ctx.record('PPT 导出为合法演示文稿包且至少 1 页',
    out.status === 200 && Boolean(read) && read.slideCount >= 1,
    'status=' + out.status + ' slides=' + (read?.slideCount ?? 0) + ' bytes=' + out.bytes.length);
  ctx.record('PPT 首页标题与要点可按页回读', Boolean(read?.slides?.[0]?.title), JSON.stringify(read?.slides?.[0] ?? {}));
}

async function checkSheet(ctx, source) {
  const out = await exportAndFetch(ctx, source, 'xlsx');
  const read = head(out.bytes, 2) === ZIP_MAGIC ? readXlsx(out.bytes) : null;
  ctx.record('Excel 导出为合法工作表包且可回读行列',
    out.status === 200 && Boolean(read) && read.header.length >= 1 && read.maxRows >= 1,
    'status=' + out.status + ' header=' + JSON.stringify(read?.header ?? []) + ' rows=' + (read?.maxRows ?? 0));
  return out;
}

async function checkPdf(ctx, source) {
  const out = await exportAndFetch(ctx, source, 'pdf');
  if (out.status !== 200) {
    ctx.record('PDF 导出：本机无可用浏览器时如实失败（不产出空壳文件）',
      out.status === 502 && String(out.note).includes('浏览器'), 'status=' + out.status + ' note=' + out.note);
    return out;
  }
  const text = readPdfText(out.bytes);
  ctx.record('PDF 由真实浏览器排版导出，且可按字节下载',
    head(out.bytes, 5) === PDF_MAGIC && out.bytes.length > 10000 && out.type === 'application/pdf',
    'status=' + out.status + ' bytes=' + out.bytes.length + ' pages=' + text.pages);
  ctx.record('PDF 抽出的正文含教案关键词（不是靠文件头糊弄）',
    text.text.length > 20 && (text.text.includes('教学目标') || text.text.includes('函数与模块')),
    'chars=' + text.text.length + ' note=' + text.note);
  return out;
}

async function checkRejections(ctx, source, docxName) {
  const badFormat = await exportArtifact(ctx, source, 'txt');
  ctx.record('非法目标格式被拒绝', badFormat.status === 400, 'status=' + badFormat.status + ' ' + badFormat.note);

  const escape = await exportArtifact(ctx, '../../app.ts', 'docx');
  ctx.record('导出源越界被拒绝（只认产物目录内的文件名）', escape.status === 404, 'status=' + escape.status);

  const wrongKind = await exportArtifact(ctx, docxName, 'pptx');
  ctx.record('Word 产物不再二次导出（能力边界如实回绝）', wrongKind.status === 400, 'status=' + wrongKind.status + ' ' + wrongKind.note);
}

/** 文档格式链路（M11）：导出 → 回读 → 拒绝非法请求 */
export async function documentFlow(ctx) {
  console.log('\n== 9. 文档格式：Word/PDF/PPT/Excel 导出与解析（M11） ==');
  const source = await prepareSource(ctx);
  if (!source) return;

  const docxOut = await checkWord(ctx, source);
  await checkSlides(ctx, source);
  const sheetOut = await checkSheet(ctx, source);
  await checkPdf(ctx, source);
  await checkRejections(ctx, source, docxOut.name);

  const docxExtract = extractFromBytes(docxOut.bytes, docxOut.name);
  const sheetExtract = extractFromBytes(sheetOut.bytes, source.replace(/\.md$/, '.xlsx'));
  ctx.record('office 读取链：Word 段落与 Excel 单元格都能解析',
    docxExtract.text.includes('函数与模块') && (sheetExtract.rows ?? []).length >= 1,
    'docx=' + docxExtract.text.length + '字 xlsx=' + (sheetExtract.rows?.length ?? 0) + '行');
}