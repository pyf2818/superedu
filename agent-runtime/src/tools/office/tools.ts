/**
 * 文档格式工具：把工作区里的 Markdown/HTML/表格导出成 Word/PDF/PPT/Excel 产物，
 * 也能反过来读取 Word/Excel/PPT/PDF 的正文，供检索与后续加工。
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import type { ArtifactType } from '../../../../packages/sdk/src/index.ts';
import type { ToolSpec } from '../types.ts';
import { str } from '../types.ts';
import {
  convertText, detectKind, exportableFormats, extractFromBytes, OFFICE_FORMATS, type OfficeFormat,
} from './convert.ts';

function artifactKind(kind: string, format: OfficeFormat): ArtifactType {
  if (format === 'xlsx') return 'sheet';
  if (format === 'pptx') return 'slides';
  if (kind === 'html') return 'courseware';
  if (kind === 'markdown') return 'lesson-plan';
  return 'doc';
}

function stemOf(name: string): string {
  return basename(name, extname(name)).slice(0, 60) || 'artifact';
}

export const officeTools: ToolSpec[] = [
  {
    name: 'office.export',
    description: '把工作区里的 Markdown/HTML/CSV 导出为 Word(docx)、PDF、PPT(pptx)、Excel(xlsx) 产物',
    parameters: {
      source: { type: 'string', description: '工作区内的源文件（产物名或相对路径，如 教学设计-xxx.md）', required: true },
      format: { type: 'string', description: 'docx | pdf | pptx | xlsx', required: true },
      title: { type: 'string', description: '导出文件标题（缺省用源文件名）' },
    },
    producesArtifact: true,
    async handler(args, ctx) {
      const source = str(args, 'source').trim();
      const format = str(args, 'format').trim().toLowerCase() as OfficeFormat;
      if (!source) return { ok: false, digest: '缺少 source（要导出的源文件）', error: 'params_required' };
      if (!OFFICE_FORMATS.includes(format)) {
        return { ok: false, digest: '不支持的导出格式：' + format + '（可用 docx/pdf/pptx/xlsx）', error: 'bad_format' };
      }
      let abs = '';
      try {
        abs = ctx.sandbox.resolveRead(source);
      } catch (err) {
        return { ok: false, digest: '源文件不可读：' + (err instanceof Error ? err.message : String(err)), error: 'read_denied' };
      }
      if (!existsSync(abs) || !statSync(abs).isFile()) {
        return { ok: false, digest: '工作区里没有这个文件：' + source, error: 'not_found' };
      }
      const kind = detectKind(abs);
      if (!exportableFormats(kind).includes(format)) {
        return {
          ok: false,
          digest: '「' + kind + '」源文件只能导出为：' + (exportableFormats(kind).join('/') || '（不支持导出）'),
          error: 'unsupported_convert',
        };
      }
      const text = readFileSync(abs, 'utf8');
      const title = str(args, 'title') || stemOf(abs);
      const result = await convertText({ text, name: abs, format, title, workDir: ctx.workspace.root });
      if (!result.ok) return { ok: false, digest: '导出失败：' + result.note, error: 'export_failed' };
      const fileName = stemOf(abs) + '.' + format;
      const target = join(ctx.workspace.artifacts, fileName);
      writeFileSync(target, result.bytes);
      return {
        ok: true,
        digest: '已导出 ' + fileName + '（' + result.bytes.length + ' 字节，' + result.note + '）',
        data: { path: target, fileName, format, source, bytes: result.bytes.length, note: result.note },
        artifact: {
          id: 'a-' + fileName,
          fileName,
          type: artifactKind(kind, format),
          title,
          version: 1,
          status: 'ready',
        },
      };
    },
  },
  {
    name: 'office.read',
    description: '读取 Word(docx)/Excel(xlsx)/PPT(pptx)/PDF 文件正文（PDF 为尽力抽取）',
    parameters: {
      source: { type: 'string', description: '工作区内的文件名或相对路径', required: true },
      maxChars: { type: 'number', description: '最多返回字符数（默认 8000）' },
    },
    async handler(args, ctx) {
      const source = str(args, 'source').trim();
      if (!source) return { ok: false, digest: '缺少 source（要读取的文件）', error: 'params_required' };
      let abs = '';
      try {
        abs = ctx.sandbox.resolveRead(source);
      } catch (err) {
        return { ok: false, digest: '文件不可读：' + (err instanceof Error ? err.message : String(err)), error: 'read_denied' };
      }
      if (!existsSync(abs)) return { ok: false, digest: '工作区里没有这个文件：' + source, error: 'not_found' };
      const kind = detectKind(abs);
      if (!['docx', 'xlsx', 'pptx', 'pdf'].includes(kind)) {
        return { ok: false, digest: '不支持读取「' + kind + '」：当前支持 docx/xlsx/pptx/pdf', error: 'unsupported_kind' };
      }
      const limit = Number(args.maxChars) > 0 ? Math.min(Number(args.maxChars), 40000) : 8000;
      try {
        const read = extractFromBytes(new Uint8Array(readFileSync(abs)), abs);
        const text = read.text.length > limit ? read.text.slice(0, limit) + '\n…（已截断，原文共 ' + read.text.length + ' 字符）' : read.text;
        return {
          ok: true,
          digest: '已读取 ' + basename(abs) + '：' + read.note,
          data: { kind: read.kind, text, rows: read.rows?.slice(0, 200), chars: read.text.length, truncated: read.text.length > limit, note: read.note },
        };
      } catch (err) {
        return { ok: false, digest: '读取失败：' + (err instanceof Error ? err.message : String(err)), error: 'read_failed' };
      }
    },
  },
];