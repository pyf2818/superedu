/**
 * 由 packages/design-tokens/tokens.json 生成：
 *   1) generated/tokens.css  —— 三层 CSS 变量（原始 / 语义 / 组件）
 *   2) generated/tokens.ts   —— 令牌名常量，供 TS 侧引用（避免拼错变量名）
 * 主题切换只改「语义层 → 原始层」的映射，组件代码零改动。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const PKG = join(process.cwd(), 'packages/design-tokens');
const tokens = JSON.parse(readFileSync(join(PKG, 'tokens.json'), 'utf8'));

function cssVars(obj, prefix = '') {
  const lines = [];
  for (const [key, value] of Object.entries(obj)) {
    if (value && typeof value === 'object') lines.push(...cssVars(value, prefix + key + '-'));
    else lines.push('  --' + prefix + key + ': ' + value + ';');
  }
  return lines;
}

function buildCss() {
  const out = [];
  out.push('/* 由 tools/build-tokens.mjs 自动生成，请勿手改；改 tokens.json 后重新构建 */');
  out.push(':root {');
  out.push(...cssVars(tokens.primitive));
  out.push('}');
  out.push(':root, [data-theme="light"] {');
  out.push(...cssVars(tokens.semantic.light));
  out.push('}');
  out.push('[data-theme="dark"] {');
  out.push(...cssVars(tokens.semantic.dark));
  out.push('}');
  out.push(':root {');
  out.push(...cssVars(tokens.component));
  out.push('}');
  return out.join('\n') + '\n';
}

function collectNames(obj, prefix = '', acc = []) {
  for (const [key, value] of Object.entries(obj)) {
    if (value && typeof value === 'object') collectNames(value, prefix + key + '-', acc);
    else acc.push('--' + prefix + key);
  }
  return acc;
}

function buildTs() {
  const names = collectNames(tokens.primitive)
    .concat(collectNames(tokens.semantic.light))
    .concat(collectNames(tokens.component));
  const uniq = Array.from(new Set(names)).sort();
  const lines = [];
  lines.push('/* 由 tools/build-tokens.mjs 自动生成，请勿手改 */');
  lines.push('export const tokenNames = [');
  uniq.forEach((n) => lines.push('  ' + JSON.stringify(n) + ','));
  lines.push('] as const;');
  lines.push('export type TokenName = (typeof tokenNames)[number];');
  lines.push('export function cssVar(name: TokenName): string {');
  lines.push('  return "var(" + name + ")";');
  lines.push('}');
  return lines.join('\n') + '\n';
}

const outDir = join(PKG, 'generated');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'tokens.css'), buildCss(), 'utf8');
writeFileSync(join(outDir, 'tokens.ts'), buildTs(), 'utf8');
console.log('OK tokens ->' , outDir);
