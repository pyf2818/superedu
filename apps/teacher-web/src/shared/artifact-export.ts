/** 文档格式导出的前端访问层：可导格式与下载地址都由服务端约定，前端只按扩展名提示 */
import { api } from '@superedu/sdk';
import { artifactUrl } from '../app/api-client.ts';

export type ExportFormat = 'docx' | 'pdf' | 'pptx' | 'xlsx';

export interface ExportedArtifact { name: string; size: number; updatedAt: number; type: string; url: string; exportable: ExportFormat[] }

export interface ArtifactListItem { name: string; size: number; updatedAt: number; type: string; url: string; exportable: ExportFormat[] }

const LABELS: Record<ExportFormat, string> = { pdf: 'PDF', docx: 'Word', pptx: 'PPT', xlsx: 'Excel' };
const BINARY = ['.pdf', '.docx', '.xlsx', '.pptx'];

export function formatLabel(format: ExportFormat): string {
  return LABELS[format] ?? format;
}

/** 与后端 exportableFormats 保持同一套规则：以扩展名判断可导出目标格式 */
export function exportablesFor(fileName: string): ExportFormat[] {
  const name = fileName.toLowerCase();
  if (name.endsWith('.md') || name.endsWith('.markdown')) return ['pdf', 'docx', 'pptx', 'xlsx'];
  if (name.endsWith('.html') || name.endsWith('.htm')) return ['pdf'];
  if (name.endsWith('.csv') || name.endsWith('.tsv')) return ['xlsx'];
  return [];
}

export function isBinaryArtifact(fileName: string): boolean {
  return BINARY.some((ext) => fileName.toLowerCase().endsWith(ext));
}

export function downloadUrl(fileName: string): string {
  return artifactUrl(fileName);
}

export function exportArtifact(source: string, format: ExportFormat, title?: string): Promise<{ item: ExportedArtifact; note: string; bytes: number }> {
  return api.post('/artifacts/export', title ? { source, format, title } : { source, format });
}

export function fetchArtifacts(): Promise<{ items: ArtifactListItem[]; count: number }> {
  return api.get('/artifacts');
}