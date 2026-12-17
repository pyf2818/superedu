/** 办公 Agent 的文案与起手卡片：与 CompetitionView 的 copy.ts 同一口径，视图只留逻辑 */
import type { StageSuggestion } from '@superedu/ui';

export const TAGLINE = '表格汇总、两表比对、公文起草都在本机工作区里完成：能读源表、能改文件，对外提交前一定先问你。';
export const PLACEHOLDER = '例如：按班级汇总技能大赛报名表总分，并核对这份表能不能直接用于报送';

export const SUGGESTIONS: StageSuggestion[] = [
  { label: '汇总报名表总分并核对能否报送', prompt: '按班级汇总技能大赛报名表的总分，并核对这份表能不能直接用于报送', icon: 'chart' },
  { label: '两表比对，找出只在一张表里的记录', prompt: '把实训成绩汇总表和技能大赛报名表按班级做比对，列出只在其中一张表出现的记录', icon: 'grid' },
  { label: '起草技能大赛报名通知', prompt: '起草一份关于技能大赛报名的通知，说明对象、时间、材料与联系人', icon: 'clipboard' },
  { label: '把汇总结果报送教务处（需确认）', prompt: '把技能大赛报名汇总结果报送教务处，并生成一份报送说明', icon: 'shield' },
];
