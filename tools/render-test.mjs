/**
 * 渲染服务自测：同一份 Markdown 出 HTML / DOCX / PDF，版面规则只有一处。
 * PDF 依赖本机浏览器；没有浏览器时按设计返回 ok=false（不产出空壳），也算通过。
 */
import { Buffer } from 'node:buffer';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deliverableNames, formatOf, render } from '../services/render/src/index.ts';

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

console.log('\n结果：通过 ' + pass + ' 项，失败 ' + fail.length + ' 项' + (fail.length ? '（' + fail.join('、') + '）' : ''));
process.exit(fail.length ? 1 : 0);