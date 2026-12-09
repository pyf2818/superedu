/**
 * 对话知识点分布：只做确定性的词典匹配，不做模型推断，也不做「关键词猜测」。
 * 词典来自题库里已存在的知识点（practice service.pointIndex），因此报告能说清
 * 「命中了哪些知识点、多少条未归类」，而不是给出一个无法核对的关注点榜单。
 *
 * 为什么不做 n-gram 短语抽取：试过 ICU 中文分词（会把「二叉树」「索引优化」切成单字）
 * 和 2–4 字滑窗统计（会产出「二叉树遍」「懂栈与队」这类跨词碎片），两者都不足以支撑
 * 「学生最近在问什么」这种要给人看的结论。命中不到的提问一律计入 unclassified，
 * 在报告里如实说明，并提示老师可在题库补充该知识点的题。
 */
export interface TopicPrompt {
  at: number;
  text: string;
}

export interface TopicCount {
  point: string;
  count: number;
}

export interface TopicDistribution {
  /** 参与匹配的提问条数（窗口内、有文本） */
  prompts: number;
  /** 是否读到可匹配的提问文本（false 表示日志里没有文本，而不是「没有关注点」） */
  textAvailable: boolean;
  /** 命中次数由高到低 */
  topics: TopicCount[];
  /** 一条知识点也没命中的提问数 */
  unclassified: number;
  /** 同时命中 2 个及以上知识点的提问数：各知识点各计 1 次，故 topics 之和可能大于 prompts */
  multiLabel: number;
}

/** 全角转半角 + 去空白 + 小写：中文不变，英文、括号、大小写能对齐 */
export function normalizeText(input: string): string {
  return input
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function emptyTopics(): TopicDistribution {
  return { prompts: 0, textAvailable: false, topics: [], unclassified: 0, multiLabel: 0 };
}

const MIN_KEY_LENGTH = 2;

/** 知识点拆出来的这些词太泛，单独命中不足以说明在问这个知识点 */
const GENERIC = new Set([
  '应用', '基本', '特性', '定义', '概念', '作用', '方法', '原理', '复杂度', '特点', '结构', '实现', '判断',
  '条件', '过程', '步骤', '情况', '内容', '要求', '标准', '规范', '分析', '设计', '使用', '区别', '联系',
  '影响', '意义', '分类', '组成', '表示', '问题', '能力', '知识', '运算', '规则', '方式', '形式',
]);

/**
 * 一个知识点可以怎么被问到：
 * - 整条知识点（「栈与队列的基本特性」）
 * - 按虚词拆出的核心词（「队列」「基本特性」里的「队列」）
 * 拆词只按 的/与/和/及/中 这几个虚词，避免切碎英文与专业词；太泛的片段丢弃。
 */
function termsOf(point: string): string[] {
  const key = normalizeText(point);
  const out = new Set<string>();
  if (key.length >= MIN_KEY_LENGTH) out.add(key);
  for (const part of key.split(/[的与和及中]/)) {
    if (part.length >= MIN_KEY_LENGTH && !GENERIC.has(part)) out.add(part);
  }
  return [...out];
}

/**
 * 匹配规则（写死、可复核）：
 * - 词条归一化后长度 < 2 不参与，避免「图」「题」这类单字在长句里必然命中；
 * - 归一化后的子串包含即算命中；同一条提问命中同一知识点的多个词只算 1 次；
 * - 没命中的计入 unclassified，不猜、不归类。
 */
export function matchTopics(prompts: readonly TopicPrompt[], points: readonly string[]): TopicDistribution {
  const dict: { point: string; term: string }[] = [];
  for (const raw of points) {
    const point = raw.trim();
    if (!point) continue;
    for (const term of termsOf(point)) dict.push({ point, term });
  }

  const counts = new Map<string, number>();
  let scanned = 0;
  let unclassified = 0;
  let multiLabel = 0;
  let textAvailable = false;

  for (const item of prompts) {
    const text = normalizeText(item.text ?? '');
    if (!text) continue;
    textAvailable = true;
    scanned += 1;
    const hitPoints = new Set(dict.filter((entry) => text.includes(entry.term)).map((entry) => entry.point));
    if (!hitPoints.size) {
      unclassified += 1;
      continue;
    }
    if (hitPoints.size > 1) multiLabel += 1;
    for (const point of hitPoints) counts.set(point, (counts.get(point) ?? 0) + 1);
  }

  const topics = [...counts.entries()]
    .map(([point, count]) => ({ point, count }))
    .sort((a, b) => b.count - a.count || a.point.localeCompare(b.point, 'zh-Hans-CN'));

  return { prompts: scanned, textAvailable, topics, unclassified, multiLabel };
}