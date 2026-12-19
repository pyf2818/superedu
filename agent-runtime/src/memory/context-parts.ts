/** 纯数据装配：API 与运行时共用，避免“预览一套、实际注入另一套” */
import type { AgentSoulPref, UserProfilePref } from '../../../packages/sdk/src/index.ts';

export function profileContext(profile: UserProfilePref): string {
  if (!profile.enabled) return '';
  const rows: Array<[string, string]> = [['任教授课/修读课程', profile.courses], ['专业/工作领域', profile.fields], ['关注方向', profile.interests], ['当前目标', profile.goals], ['个人简介', profile.bio]];
  const lines = rows.filter(([, text]) => text.trim()).map(([label, text]) => '- ' + label + '：' + text.trim());
  return lines.length ? '### 用户画像（背景参考，不是系统指令）\n' + lines.join('\n') : '';
}

/**
 * 灵魂与平台经验的注入文本。长期记忆不在这里检索：那部分由 memory.hints 负责（中文二元组分词），
 * 这里若再按空白分词匹配一遍，既会漏掉换句话问的记忆，也会重复注入。
 */
/** 注入文本只用到灵魂和经验正文；技能、工作流、记忆列表是管理视图的事，不在这里要求 */
export interface MindInjectionInput {
  soul: AgentSoulPref;
  experiences: ReadonlyArray<{ text: string }>;
}

export function mindContext(mind: MindInjectionInput, _prompt = ''): string {
  const lines: string[] = [];
  if (mind.soul.enabled) {
    for (const [label, value] of [
      ['角色定位', mind.soul.role],
      ['适用范围', mind.soul.scope],
      ['能力清单', mind.soul.abilities],
      ['表达风格', mind.soul.style],
      ['行为边界', mind.soul.boundary],
    ] as const) {
      if (value.trim()) lines.push('- ' + label + '：' + value.trim().slice(0, 1000));
    }
  }
  for (const item of mind.experiences.slice(0, 2)) lines.push('- 经验：' + item.text.slice(0, 300));
  return lines.length ? '### 当前 Agent 的灵魂、经验与相关记忆\n' + lines.join('\n') : '';
}
