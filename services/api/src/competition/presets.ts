/**
 * 竞赛信息源预设目录：只收公开的官方 / 主管部门入口，用来一键铺开采集面。
 * 两点口径：①`verified` 表示地址来自官方站点或政府网站栏目页，可直接登记；
 * ②标 false 的是按部门名称推断的主域，导入后必须先人工打开核对，别当成已确认。
 */
export interface CompPreset {
  id: string;
  name: string;
  url: string;
  scope: '国家级' | '省级' | '行业' | '国际';
  note: string;
  verified: boolean;
}

export const COMPETITION_PRESETS: CompPreset[] = [
  {
    id: 'vcsc', name: '职业院校技能大赛官网', url: 'https://www.vcsc.org.cn/', scope: '国家级',
    note: '世校赛 / 国赛通知、赛道规程、报名与获奖公示的主入口', verified: true,
  },
  {
    id: 'nvsc', name: '全国职业院校技能大赛网', url: 'https://www.nvsc.com.cn/', scope: '国家级',
    note: '赛项设置、规程赛题、赛区安排的历史归档站', verified: true,
  },
  {
    id: 'wsc-cn', name: '世界技能大赛中国组委会', url: 'https://www.worldskillschina.cn/', scope: '国际',
    note: '世赛选拔、集训、参赛与成果转化通知', verified: true,
  },
  {
    id: 'worldskills', name: '世界技能组织（WorldSkills）', url: 'https://worldskills.org/', scope: '国际',
    note: '国际赛项技术说明、竞赛规则与日程', verified: true,
  },
  {
    id: 'moe', name: '教育部', url: 'http://www.moe.gov.cn/', scope: '国家级',
    note: '职教政策、赛项批复与年度赛事通知', verified: true,
  },
  {
    id: 'mohrss', name: '人力资源社会保障部', url: 'https://www.mohrss.gov.cn/', scope: '国家级',
    note: '技能人才政策、职业技能竞赛与表彰', verified: true,
  },
  {
    id: 'fj-jyt', name: '福建省教育厅 · 技能大赛专栏', url: 'https://jyt.fujian.gov.cn/ztzl/fjszyjsjyzx/jnds', scope: '省级',
    note: '省赛通知、竞赛指南、赛道与承办院校名单（福建口径）', verified: true,
  },
  {
    id: 'fj-hosting', name: '福建职业教育网 · 省赛报名', url: 'http://www.fjzyjy.com/sai/stuskill/', scope: '省级',
    note: '省赛报名入口，报名/比赛时间以本页公告为准', verified: true,
  },
  {
    id: 'fj-rst', name: '福建省人力资源和社会保障厅', url: 'http://rst.fujian.gov.cn/', scope: '省级',
    note: '省级职业技能竞赛、技工院校赛项通知（主域待核对栏目）', verified: false,
  },
  {
    id: 'chinazy', name: '中国职业技术教育学会', url: 'https://www.chinazy.org/', scope: '行业',
    note: '行业赛、教学能力比赛的组织与评审信息（地址待核对）', verified: false,
  },
];

export const PRESET_SCOPES = Array.from(new Set(COMPETITION_PRESETS.map((p) => p.scope)));