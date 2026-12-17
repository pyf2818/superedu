export interface StageSuggestion {
  label: string;
  prompt: string;
  icon?: 'search' | 'tasks' | 'clipboard' | 'trophy' | 'grid';
}

/** 竞赛舞台的引导文案：放这里，视图里不再堆一层常量 */
export const TAGLINE = '给我一句目标：我去官方入口铺源采集、抽取带证据的赛程节点，再落成时间轴与规程文件。';
export const PLACEHOLDER = '例如：铺开官方信息源，采集省赛的赛程与报名时间，生成时间轴';
export const SUGGESTIONS: StageSuggestion[] = [
  { label: '铺开信息源', prompt: '帮我铺开这条赛道的官方信息源（官网、通知、公众号入口），并说明每个源的用途', icon: 'search' },
  { label: '采集赛程', prompt: '采集这项比赛今年的报名时间、校赛/省赛/国赛节点，整理成时间轴', icon: 'tasks' },
  { label: '整理规程', prompt: '把这项比赛的参赛资格、组别、作品要求整理成一份规程要点文档', icon: 'clipboard' },
  { label: '核对赛程与规程', prompt: '核对时间轴与规程要点是否一致：节点、组别、材料是否逐项对得上，列出出入', icon: 'trophy' },
];