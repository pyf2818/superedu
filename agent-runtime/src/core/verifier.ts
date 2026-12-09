/** 产物验证门：不信任模型自述的「已完成」，只认可检查的证据 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

export interface VerifyIssue { level: 'error' | 'warn'; message: string }
export interface VerifyResult { status: 'ready' | 'needs_revision'; issues: VerifyIssue[] }

const MIN_DOC_SECTIONS = 3;

export function verifyArtifact(filePath: string): VerifyResult {
  const issues: VerifyIssue[] = [];
  let text = '';
  try {
    text = readFileSync(filePath, 'utf8');
  } catch {
    return { status: 'needs_revision', issues: [{ level: 'error', message: '产物文件不存在：' + basename(filePath) }] };
  }
  if (/TODO|待补充|占位符|\bTBD\b/i.test(text)) issues.push({ level: 'error', message: '存在 TODO/占位符残留' });
  if (text.trim().length < 200) issues.push({ level: 'error', message: '内容过短（< 200 字符），不足以交付' });
  if (filePath.endsWith('.html')) verifyHtml(text, issues);
  else verifyDoc(text, issues);
  return { status: issues.some((i) => i.level === 'error') ? 'needs_revision' : 'ready', issues };
}

function verifyHtml(text: string, issues: VerifyIssue[]): void {
  if (!/^\s*<!DOCTYPE html>/i.test(text)) issues.push({ level: 'error', message: '缺少 DOCTYPE，无法作为单文件课件打开' });
  if (!/<style/i.test(text)) issues.push({ level: 'warn', message: '未内联样式，离线打开可能样式丢失' });
  if (!/<script/i.test(text)) issues.push({ level: 'warn', message: '无交互脚本（课件建议至少含一个交互）' });
  if (!/lang="zh/.test(text)) issues.push({ level: 'warn', message: '未声明中文语言标记' });
}

function verifyDoc(text: string, issues: VerifyIssue[]): void {
  const sections = (text.match(/^#{1,3} /gm) ?? []).length;
  if (sections < MIN_DOC_SECTIONS) issues.push({ level: 'error', message: '结构不完整：章节数 ' + sections + ' < ' + MIN_DOC_SECTIONS });
  const citations = (text.match(/\[\d+\]/g) ?? []).length;
  if (citations === 0) issues.push({ level: 'warn', message: '未出现引用标注 [n]，请确认是否需要溯源' });
}

export function summarizeVerify(result: VerifyResult): string {
  if (result.status === 'ready') return '校验通过' + (result.issues.length ? '（' + result.issues.length + ' 条提示）' : '');
  return '校验未通过：' + result.issues.filter((i) => i.level === 'error').map((i) => i.message).join('；');
}
