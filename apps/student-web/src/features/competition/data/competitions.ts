/**
 * 赛事库：把职业院校与高校常见的赛项一次收全，界面直接展示、点击就地预览。
 * 说明：月份是「往年惯例」，不是官方承诺；卡片上明确标注，避免把推测当公告。
 */
export type CompetitionLevel = '世界级' | '国家级' | '省级' | '行业/企业';
export type CompetitionCategory = '教学能力' | '职业技能' | '创新创业' | '学科竞赛' | '设计创作';

export interface CompetitionStage {
  name: string;
  when: string;
  note: string;
}

export interface CompetitionItem {
  id: string;
  name: string;
  short: string;
  level: CompetitionLevel;
  category: CompetitionCategory;
  organizer: string;
  site: string;
  cycle: string;
  /** 往年启动月份，1-12 */
  months: number[];
  stages: CompetitionStage[];
  intro: string;
  fit: string;
}

export const COMPETITIONS: CompetitionItem[] = [
  {
    id: 'wvsc', name: '世界职业院校技能大赛', short: '世校赛',
    level: '世界级', category: '职业技能', organizer: '教育部等部委', site: 'https://www.wvsc.org.cn',
    cycle: '每年 8–11 月，国内设多个赛区', months: [8, 9, 10, 11],
    stages: [
      { name: '赛项发布', when: '6–7 月', note: '公布赛项规程与考核要点' },
      { name: '省级选拔', when: '7–9 月', note: '各省组队、集训' },
      { name: '总决赛', when: '9–11 月', note: '分赛区同期举行，含争夺赛与冠军赛' },
    ],
    intro: '由教育部等部委共同主办，面向职业院校学生的世界级赛事，赛项按产业链岗位群设计，近年新增人工智能、数字化设计与制造等方向。',
    fit: '适合已有技能大赛基础的团队冲国际级成果',
  },
  {
    id: 'nvcsc', name: '全国职业院校技能大赛', short: '国赛',
    level: '国家级', category: '职业技能', organizer: '教育部等 35 个部门', site: 'https://www.chinaskills-jsw.org',
    cycle: '每年 4–8 月，分省赛与国赛两级', months: [4, 5, 6, 7, 8],
    stages: [
      { name: '赛项规程发布', when: '3–4 月', note: '含竞赛内容、评分标准、设备清单' },
      { name: '省级选拔赛', when: '4–6 月', note: '省赛成绩决定国赛名额' },
      { name: '全国总决赛', when: '6–8 月', note: '按赛项分散在承办院校' },
    ],
    intro: '职业院校最高规格的技能赛事，赛项覆盖装备制造、电子信息、财经商贸、文化艺术等大类，赛题紧贴岗位真实任务。',
    fit: '教学成果与学生技能水平的硬指标',
  },
  {
    id: 'nvsc-teach', name: '全国职业院校技能大赛教学能力比赛', short: '教学能力',
    level: '国家级', category: '教学能力', organizer: '教育部', site: 'https://www.chinaskills-jsw.org',
    cycle: '每年 5–11 月，校赛→省赛→国赛', months: [5, 6, 9, 10, 11],
    stages: [
      { name: '校级选拔', when: '4–5 月', note: '组建教学团队、选定课程模块' },
      { name: '省级比赛', when: '6–9 月', note: '提交教案、课堂实录、教学实施报告' },
      { name: '国赛网评与现场', when: '10–11 月', note: '网评入围后现场决赛' },
    ],
    intro: '面向职业院校教师团队的教学设计赛事，重点考察课程内容重构、教学实施与反思改进，材料以教案、实录视频和实施报告为主。',
    fit: '教师个人与团队成长的主赛道',
  },
  {
    id: 'cie', name: '中国国际大学生创新大赛', short: '互联网+',
    level: '国家级', category: '创新创业', organizer: '教育部等', site: 'https://cy.ncss.cn',
    cycle: '每年 3–10 月，校赛→省赛→国赛', months: [3, 4, 5, 6, 7, 8, 9, 10],
    stages: [
      { name: '报名与校赛', when: '3–5 月', note: '提交商业计划书与项目材料' },
      { name: '省级复赛决赛', when: '6–8 月', note: '路演答辩' },
      { name: '全国总决赛', when: '9–10 月', note: '金奖争夺与冠军争夺赛' },
    ],
    intro: '规模最大的大学生创新创业赛事，分高教主赛道、职教赛道、产业命题赛道等，评审看项目真实性与成长性。',
    fit: '有真实落地项目、想拿综合类大奖的团队',
  },
  {
    id: 'brics-skills', name: '金砖国家职业技能大赛', short: '金砖赛',
    level: '世界级', category: '职业技能', organizer: '金砖国家工商理事会等', site: 'https://www.brics-skills.org',
    cycle: '每年 5–11 月，含国内选拔', months: [5, 6, 7, 8, 9, 10, 11],
    stages: [
      { name: '赛项征集与发布', when: '2–4 月', note: '公布赛项清单与技术文件' },
      { name: '国内选拔赛', when: '5–8 月', note: '按赛项在各地举办' },
      { name: '国际总决赛', when: '9–11 月', note: '线上线下结合' },
    ],
    intro: '面向金砖及新兴市场国家的职业技能赛事，赛项偏数字化与新技术应用，企业深度参与命题与设备支持。',
    fit: '想在国际赛项与新技术方向同时露面',
  },
  {
    id: 'mcm', name: '全国大学生数学建模竞赛', short: '数模',
    level: '国家级', category: '学科竞赛', organizer: '中国工业与应用数学学会', site: 'https://www.mcm.edu.cn',
    cycle: '每年 9 月开赛，3 天 3 夜', months: [6, 7, 9],
    stages: [
      { name: '报名', when: '5–8 月', note: '以校为单位统一报名' },
      { name: '竞赛', when: '9 月中旬', note: '连续 72 小时完成建模与论文' },
      { name: '省级与国家级评阅', when: '10–11 月', note: '先省评后全国评' },
    ],
    intro: '国内影响力最大的数学建模赛事，题目来自工程与管理实际，评审看模型合理性、求解过程与论文表达。',
    fit: '适合数学与编程基础扎实的三人团队',
  },
  {
    id: 'lanqiao', name: '蓝桥杯全国软件和信息技术专业人才大赛', short: '蓝桥杯',
    level: '国家级', category: '学科竞赛', organizer: '工业和信息化部人才交流中心', site: 'https://dasai.lanqiao.cn',
    cycle: '每年 12 月报名，次年 3–6 月比赛', months: [3, 4, 5, 6],
    stages: [
      { name: '报名', when: '上年 12 月–当年 3 月', note: '分软件、电子、数字创新等赛道' },
      { name: '省赛', when: '4 月', note: '机试，按成绩划定省奖' },
      { name: '国赛', when: '5–6 月', note: '省赛优胜者参加' },
    ],
    intro: '面向高校学生的软件与信息技术赛事，机试为主，题目覆盖算法、数据结构、Web 开发、嵌入式等方向。',
    fit: '新生打基础、积累机试经验的首选',
  },
  {
    id: 'cdc', name: '中国大学生计算机设计大赛', short: '计设赛',
    level: '国家级', category: '设计创作', organizer: '教育部高校计算机类专业教指委等', site: 'https://jsjds.blcu.edu.cn',
    cycle: '每年 3–8 月，校赛→省赛→国赛', months: [3, 4, 5, 6, 7, 8],
    stages: [
      { name: '作品提交与校赛', when: '3–4 月', note: '按大类提交作品与说明文档' },
      { name: '省级赛', when: '5 月', note: '推优进入国赛' },
      { name: '国赛决赛', when: '7–8 月', note: '现场答辩与作品演示' },
    ],
    intro: '面向本科与高职学生的计算机设计类赛事，设软件应用、数媒设计、人工智能应用等多个大类，重视作品完成度与原创性。',
    fit: '有完整作品、想拿设计创作类成果的团队',
  },
  {
    id: 'adc', name: '全国大学生广告艺术大赛', short: '大广赛',
    level: '国家级', category: '设计创作', organizer: '全国高校广告教育研究会等', site: 'https://www.sun-ada.net',
    cycle: '每年 3–11 月，命题随季节发布', months: [3, 5, 6, 9, 10, 11],
    stages: [
      { name: '命题发布', when: '3 月起分批', note: '品牌命题与公益命题' },
      { name: '校赛与省赛', when: '5–7 月', note: '按赛区评审' },
      { name: '全国评审', when: '9–11 月', note: '公布等级奖' },
    ],
    intro: '规模最大的高校广告创意赛事，命题来自真实品牌，作品形式含平面、视频、策划案、文案等。',
    fit: '设计、传媒与营销类专业的高性价比赛事',
  },
  {
    id: 'nemc', name: '全国大学生电子设计竞赛', short: '电赛',
    level: '国家级', category: '学科竞赛', organizer: '教育部、工信部', site: 'https://www.nuedc-training.com.cn',
    cycle: '奇数年 8 月，4 天 3 夜封闭赛', months: [5, 6, 8],
    stages: [
      { name: '报名与培训', when: '4–6 月', note: '校内选拔、器件准备' },
      { name: '竞赛', when: '8 月', note: '限时完成硬件设计与软件调试' },
      { name: '测评与复测', when: '8–9 月', note: '按赛区组织测试' },
    ],
    intro: '电子信息类最具含金量的学科竞赛之一，强调真实硬件实现与现场指标测试。',
    fit: '电子、自动化、通信类团队',
  },
  {
    id: 'mechanical', name: '全国大学生机械创新设计大赛', short: '机创赛',
    level: '国家级', category: '设计创作', organizer: '教育部高校机械类专业教指委', site: 'https://umic.njtu.edu.cn',
    cycle: '每两年一届，逢双数年', months: [3, 4, 5, 6, 7],
    stages: [
      { name: '主题发布', when: '前一年', note: '公布设计主题与规则' },
      { name: '省赛', when: '4–5 月', note: '作品实物与答辩' },
      { name: '国赛', when: '6–7 月', note: '现场展示与评审' },
    ],
    intro: '机械类学生的重要赛事，要求做出能实际运行的实物样机，评审看创新性、结构与工艺。',
    fit: '有加工条件与实物制作能力的团队',
  },
  {
    id: 'challenge-cup', name: '"挑战杯"全国大学生课外学术科技作品竞赛', short: '挑战杯',
    level: '国家级', category: '创新创业', organizer: '共青团中央、中国科协、教育部等', site: 'https://www.tiaozhanbei.net',
    cycle: '每两年一届，分课外学术作品与创业计划两赛', months: [3, 4, 5, 6, 9, 10, 11],
    stages: [
      { name: '校赛', when: '3–5 月', note: '作品申报与校内评审' },
      { name: '省赛', when: '5–7 月', note: '推报国赛作品' },
      { name: '国赛终审', when: '10–11 月', note: '公开答辩与展览' },
    ],
    intro: '高校综合性创新赛事，学术作品赛道看研究深度与成果支撑，创业计划赛道看商业逻辑与团队。',
    fit: '有科研成果或成熟创业项目的团队',
  },
  {
    id: 'graduate-cup', name: '中国研究生创新实践系列大赛', short: '研究生赛',
    level: '国家级', category: '学科竞赛', organizer: '教育部学位与研究生教育发展中心', site: 'https://cpipc.acge.org.cn',
    cycle: '全年多主题并行', months: [3, 4, 5, 6, 7, 8, 9, 10],
    stages: [
      { name: '主题赛事发布', when: '3–5 月', note: '含电子设计、智慧城市、公共管理等主题' },
      { name: '初赛评审', when: '6–8 月', note: '线上提交与函评' },
      { name: '决赛', when: '9–10 月', note: '现场路演与答辩' },
    ],
    intro: '面向研究生的系列主题赛事，强调科研与产业问题结合，参赛门槛与作品完整度要求较高。',
    fit: '研究生团队与导师课题组',
  },
  {
    id: 'edu-info', name: '全国师生信息素养提升实践活动', short: '信息素养',
    level: '国家级', category: '教学能力', organizer: '教育部教育技术与资源发展中心', site: 'https://www.ncet.edu.cn',
    cycle: '每年 3–11 月，含教师与学生项目', months: [3, 4, 5, 9, 10, 11],
    stages: [
      { name: '通知与作品征集', when: '3–5 月', note: '含课件、微课、融合创新案例' },
      { name: '省级推荐', when: '6–9 月', note: '按项目类别推优' },
      { name: '全国交流展示', when: '10–11 月', note: '现场展示与研讨' },
    ],
    intro: '面向教师与学生的教育技术类活动，作品以课件、微课、教学案例为主，适合把日常教学成果转成参赛作品。',
    fit: '想低成本产出教学类成果的一线教师',
  },
  {
    id: 'ai-challenge', name: '中国高校计算机大赛—人工智能创意赛', short: 'AI 创意赛',
    level: '国家级', category: '学科竞赛', organizer: '教育部高校计算机类专业教指委等', site: 'https://aic.genomics.cn',
    cycle: '每年 4–11 月', months: [4, 5, 6, 7, 8, 9, 10, 11],
    stages: [
      { name: '报名与初赛', when: '4–6 月', note: '提交创意方案与技术路线' },
      { name: '复赛', when: '7–9 月', note: '提交可运行原型' },
      { name: '决赛', when: '10–11 月', note: '现场演示与答辩' },
    ],
    intro: '聚焦人工智能应用的团队赛，鼓励把大模型、视觉、语音等技术落到具体场景。',
    fit: 'AI 方向课程作业想升级成作品的团队',
  },
  {
    id: 'mathorcup', name: 'MathorCup 高校数学建模挑战赛', short: 'MathorCup',
    level: '行业/企业', category: '学科竞赛', organizer: '中国优选法统筹法与经济数学研究会', site: 'https://www.mathorcup.org',
    cycle: '每年 4 月与 10 月两场', months: [4, 10],
    stages: [
      { name: '报名', when: '赛前 1–2 月', note: '线上组队报名' },
      { name: '正式赛', when: '4 月 / 10 月', note: '限时完成论文' },
      { name: '评审与公示', when: '赛后 1–2 月', note: '公布奖项' },
    ],
    intro: '企业与学会联合主办的建模类赛事，题源偏工程与商业数据，节奏比国赛更密。',
    fit: '想练手或错过国赛时间的建模队伍',
  },
  {
    id: 'provincial-skills', name: '省级职业院校技能大赛', short: '省赛',
    level: '省级', category: '职业技能', organizer: '省教育厅等', site: '',
    cycle: '每年 3–6 月，作为国赛选拔', months: [3, 4, 5, 6],
    stages: [
      { name: '赛项与规程发布', when: '2–3 月', note: '以省厅通知为准' },
      { name: '省赛举办', when: '4–6 月', note: '按赛项在承办院校进行' },
      { name: '国赛推荐', when: '6–7 月', note: '按名额上报' },
    ],
    intro: '各省组织的职业院校技能赛事，是进入国赛的必经环节，赛项设置与国赛大体对应。',
    fit: '所有准备冲国赛的团队',
  },
];

/** 12 个月的中文标签，时间轴按这个顺序铺 */
export const MONTHS = ['1 月', '2 月', '3 月', '4 月', '5 月', '6 月', '7 月', '8 月', '9 月', '10 月', '11 月', '12 月'];

export const LEVELS: CompetitionLevel[] = ['世界级', '国家级', '省级', '行业/企业'];
export const CATEGORIES: CompetitionCategory[] = ['职业技能', '教学能力', '创新创业', '学科竞赛', '设计创作'];