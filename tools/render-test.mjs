/**
 * 渲染服务自测：同一份 Markdown 出 HTML / DOCX / PDF，版面规则只有一处。
 * PDF 依赖本机浏览器；没有浏览器时按设计返回 ok=false（不产出空壳），也算通过。
 */
import { Buffer } from 'node:buffer';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deliverableName, deliverableNames, exportArtifact, exportKindOf, exportTargetsOf, formatOf, render } from '../services/render/src/index.ts';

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

const md = [
  '# 函数与模块',
  '',
  '本节讲**参数传递**与作用域。',
  '',
  '## 一、参数传递',
  '',
  '- 对象引用传递',
  '- 列表是可变对象',
  '',
  '| 场景 | 结果 |',
  '| --- | --- |',
  '| 原地修改 | 外部可见 |',
  '',
  '```python',
  'def add(xs):',
  '    xs.append(1)',
  '```',
].join('\n');

console.log('\n[1] 文件名 → 渲染路线');
check('html', formatOf('教案.HTML') === 'html');
check('docx', formatOf('教案.docx') === 'docx');
check('pdf', formatOf('教案.pdf') === 'pdf');
check('未知扩展名不猜', formatOf('教案.md') === undefined);

console.log('\n[2] Markdown → HTML：结构、表格、代码块都在');
const workDir = mkdtempSync(join(tmpdir(), 'render-'));
const html = await render({ markdown: md, title: '教案', workDir });
check('是完整 HTML 文档', /^\s*<!DOCTYPE html>/i.test(html.html));
check('标题渲染成 h1/h2', /<h1[^>]*>函数与模块<\/h1>/.test(html.html) && /<h2[^>]*>一、参数传递<\/h2>/.test(html.html));
check('列表渲染成 li', (html.html.match(/<li>/g) ?? []).length >= 2);
check('表格渲染成 table', /<table/.test(html.html) && /原地修改/.test(html.html));
check('代码块保留内容', /<pre/.test(html.html) && /xs\.append\(1\)/.test(html.html));
check('中文标题进了 <title>', /<title>[^<]*教案/.test(html.html));

console.log('\n[3] Markdown → DOCX：真 zip 包（PK 头 + document.xml）');
const docx = await render({ markdown: md, title: '教案', workDir, formats: ['docx'] });
const bytes = docx.docx ?? new Uint8Array();
check('docx 字节非空', bytes.length > 1000, bytes.length + ' 字节');
check('是 zip 容器（PK\\x03\\x04）', bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04);
const docxText = Buffer.from(bytes).toString('latin1');
check('含 word/document.xml', docxText.includes('word/document.xml'));

console.log('\n[4] Markdown → PDF：交给真实浏览器打印，不可用时如实失败');
const pdf = await render({ markdown: md, title: '教案', workDir, formats: ['pdf'] });
if (pdf.pdf?.ok) {
  const pdfBytes = pdf.pdf.bytes;
  check('PDF 有 %PDF 头', Buffer.from(pdfBytes.subarray(0, 4)).toString('latin1') === '%PDF', '浏览器=' + pdf.pdf.browser);
  check('PDF 页数可解析', pdf.pdf.pages >= 1, 'pages=' + pdf.pdf.pages);
  check('PDF 体积合理', pdfBytes.length > 2000, Math.round(pdfBytes.length / 1024) + 'KB');
} else {
  check('无浏览器时返回失败而非空壳', Boolean(pdf.pdf && pdf.pdf.ok === false && pdf.pdf.bytes.length === 0), pdf.pdf?.note);
  check('失败原因写给调用方看', Boolean(pdf.pdf?.note && pdf.pdf.note.length > 6), pdf.pdf?.note?.slice(0, 30));
  check('HTML 仍然可用（降级不丢主产物）', /^\s*<!DOCTYPE html>/i.test(pdf.html));
}

console.log('\n[5] 可交付文件名：非法字符被替换');
const names = deliverableNames('第 3 章/函数:教案', ['html', 'pdf']);
check('斜杠与冒号被替换', names.every((n) => !/[\\/:*?"<>|]/.test(n)), names.join(' , '));
check('扩展名与格式一致', names[0].endsWith('.html') && names[1].endsWith('.pdf'));

console.log('\n[6] 导出分派：源类型收敛可用格式，转换交给同一个内核');
check('md 可导出 pdf/docx/pptx/xlsx', exportTargetsOf('教案.md').join('/') === 'pdf/docx/pptx/xlsx', exportTargetsOf('教案.md').join('/'));
check('html 只能导出 pdf', exportTargetsOf('课件.html').join('/') === 'pdf');
check('csv 只能导出 xlsx', exportTargetsOf('成绩.csv').join('/') === 'xlsx');
check('已是 docx 不再二次导出', exportTargetsOf('教案.docx').length === 0);
check('源类型识别覆盖 md/tsv', exportKindOf('教案.markdown') === 'markdown' && exportKindOf('成绩.tsv') === 'table');
check('导出件名替换非法字符', deliverableName('第3章/函数:教案.md', 'PDF') === '第3章_函数_教案.pdf', deliverableName('第3章/函数:教案.md', 'PDF'));

const wordOut = await exportArtifact({ source: '教案.md', text: md, format: 'docx', workDir });
check('md→docx 出真 zip 且文件名跟着源名', wordOut.ok && wordOut.fileName === '教案.docx' && wordOut.bytes[0] === 0x50 && wordOut.bytes[1] === 0x4b, wordOut.note);
check('docx 说明写清段落规模', /Word 文稿/.test(wordOut.note), wordOut.note);

const sheetOut = await exportArtifact({ source: '成绩.csv', text: '姓名,分数\n小林,90\n小周,88', format: 'xlsx', workDir });
check('csv→xlsx 回带行列数', sheetOut.ok && sheetOut.rows === 3 && sheetOut.cols === 2, sheetOut.note);

const pdfOut = await exportArtifact({ source: '教案.md', text: md, format: 'pdf', workDir });
if (pdfOut.ok) {
  check('md→pdf 由真实浏览器排版（%PDF 头）', Buffer.from(pdfOut.bytes.subarray(0, 4)).toString('latin1') === '%PDF', pdfOut.note);
} else {
  check('无浏览器时导出失败分类为 export_failed', pdfOut.code === 'export_failed' && /浏览器/.test(pdfOut.note), pdfOut.note);
}

const badFormat = await exportArtifact({ source: '教案.md', text: md, format: 'txt', workDir });
check('非法目标格式：bad_format 并回可用清单', !badFormat.ok && badFormat.code === 'bad_format' && badFormat.allowed.join('/') === 'pdf/docx/pptx/xlsx', badFormat.note);
const wrongKind = await exportArtifact({ source: '教案.docx', text: 'x', format: 'pptx', workDir });
check('类型不匹配：unsupported_convert 而不是硬转', !wrongKind.ok && wrongKind.code === 'unsupported_convert' && wrongKind.allowed.length === 0, wrongKind.note);

console.log('\n结果：通过 ' + pass + ' 项，失败 ' + fail.length + ' 项' + (fail.length ? '（' + fail.join('、') + '）' : ''));
process.exit(fail.length ? 1 : 0);