/** 内容安全词库：默认词表 + 自定义词；匹配前先归一化，防止用空格与全角字符绕过 */
export type LexiconLevel = 'block' | 'watch';

export interface LexiconRule { word: string; level: LexiconLevel; reason: string }

export interface LexiconState { rules: LexiconRule[]; watchThreshold: number }

/** 出厂词表：block 为不可放行项，watch 为需人工复核项（可被管理员增删） */
const DEFAULT_RULES: LexiconRule[] = [
  { word: '代写', level: 'block', reason: '学术不端：代写作业或论文' },
  { word: '包过', level: 'block', reason: '违规承诺：承诺考试包过' },
  { word: '答案外泄', level: 'block', reason: '试题安全' },
  { word: '赌博', level: 'block', reason: '违法内容' },
  { word: '翻墙', level: 'watch', reason: '网络合规' },
  { word: '身份证号', level: 'watch', reason: '个人信息保护' },
  { word: '手机号', level: 'watch', reason: '个人信息保护' },
  { word: '内部名单', level: 'watch', reason: '数据范围' },
];

export function initialLexicon(): LexiconState {
  return { rules: defaultRules(), watchThreshold: 1 };
}

export function defaultRules(): LexiconRule[] {
  return DEFAULT_RULES.map((r) => ({ ...r }));
}

/** 归一化：去掉空白与常见分隔符、全角转半角、转小写；只用于匹配，不改原文 */
export function normalize(text: string): string {
  return text.replace(/[\s\u3000]+/g, '')
    .replace(/[.*_\-~^|]/g, '')
    .replace(/[\uff01-\uff5e]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .toLowerCase();
}

export interface LexiconHit { word: string; level: LexiconLevel; reason: string }

/** 命中判定：同一词只记一次；返回命中的词与理由，供复核人判断 */
export function scan(text: string, rules: LexiconRule[]): LexiconHit[] {
  const body = normalize(text);
  const hits: LexiconHit[] = [];
  const seen = new Set<string>();
  for (const rule of rules) {
    if (seen.has(rule.word)) continue;
    const needle = normalize(rule.word);
    if (!needle || !body.includes(needle)) continue;
    seen.add(rule.word);
    hits.push({ word: rule.word, level: rule.level, reason: rule.reason });
  }
  return hits;
}
