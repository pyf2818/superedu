/** 生成演示课件（看效果用） */
import { mkdirSync, writeFileSync } from 'node:fs';
import { renderVisual3D } from '../agent-runtime/src/tools/visual.ts';
import { chaptersFromMarkdown } from '../agent-runtime/src/tools/visual3d/spec.ts';

const md = [
  '## 场景导入',
  '- 岗位场景：车间设备巡检，需要在 5 分钟内判断主轴是否异常',
  '- 本节问题：凭经验听声音判断，可信度有多高',
  '## 核心概念',
  '- 振动三要素：振幅、频率、相位，任何一个偏离基线都可能是故障前兆',
  '- 基线：设备健康状态下的特征值集合，需要按工况分层建立',
  '## 动手演示',
  '- 第一步：采集 10 秒振动信号，确认采样率与量程',
  '- 第二步：做频谱分析，定位主频与倍频成分',
  '- 第三步：与基线比对，超过 2 倍标准差即报警',
  '## 检验与小结',
  '- 自测：振幅正常但倍频突增，说明什么',
  '- 小结：先建基线，再看趋势，最后才下结论',
].join('\n');

mkdirSync('generated', { recursive: true });
const html = renderVisual3D({
  title: '设备振动诊断：三维互动课件',
  preset: 'molecule',
  chapters: chaptersFromMarkdown(md, '设备振动诊断'),
});
writeFileSync('generated/visual-demo.html', html, 'utf8');
console.log('written', html.length);