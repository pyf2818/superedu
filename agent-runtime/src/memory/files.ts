/** 项目记忆文件：文件即记忆（可人工编辑、可版本化），优于把偏好塞进向量库 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const TEMPLATE = [
  '# 项目记忆（Project Memory）',
  '',
  '## 学校与专业',
  '- 学校：待填写；专业：待填写；学制：三年制高职',
  '',
  '## 教学偏好',
  '- 教案模板：目标 → 重难点 → 教学过程 → 评价 → 课后任务',
  '- 单次课时长：45 分钟（两节连排按 90 分钟处理）',
  '',
  '## 输出约定',
  '- 课件一律产出单文件 HTML，可离线打开',
  '- 引用教材必须标注《文档名》与片段',
].join('\n') + '\n';

export function readProjectMemory(workspaceRoot: string): string {
  const p = join(workspaceRoot, 'PROJECT.md');
  if (!existsSync(p)) {
    writeFileSync(p, TEMPLATE, 'utf8');
    return TEMPLATE;
  }
  return readFileSync(p, 'utf8');
}
