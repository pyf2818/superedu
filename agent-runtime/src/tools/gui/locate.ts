/**
 * 语义定位（G3）：模型说「要填姓名」「要提报名表」，由这一层把意图落到具体句柄。
 *
 * 为什么要这一层：句柄（g3-e2）稳但只在当代有效，页面一改版模型就得重新看；
 * 而「文案」是人和模型都认得的锚点。于是定位分开做：**先按语义找候选，再按句柄执行**。
 *
 * 三条边界：
 *  1. 只在本代快照里找，不跨代沿用；找不到就报 no_match，绝不给「差不多的元素」；
 *  2. 两个候选分数接近就说 ambiguous，把候选列回给模型，不替它做选择；
 *  3. 敏感字段（口令/验证码/令牌）一律不给代填，哪怕语义命中。
 */
import type { Snapshot, SnapshotEntry } from '../browser/snapshot.ts';
import { isSensitive } from '../browser/snapshot.ts';

export type LocateIntent = 'click' | 'type' | 'read';

export interface LocateTarget {
  label?: string;
  intent: LocateIntent;
  /** 期望角色（可选，给了就只在这类控件里找） */
  role?: string;
}

export interface LocateHit {
  uid: string;
  name: string;
  role: string;
  selector: string;
  score: number;
  reason: string;
}

export type LocateResult =
  | { ok: true; hit: LocateHit; candidates: LocateHit[] }
  | { ok: false; error: 'no_match' | 'ambiguous' | 'sensitive' | 'empty_target'; candidates: LocateHit[]; message: string };

/** 同义词组：只收「同一个意思的不同写法」，不做语义联想，避免把「提交」联想到「支付」 */
const SYNONYMS: string[][] = [
  ['姓名', '名字', 'name', '姓 名', '学生姓名', '联系人'],
  ['班级', '班别', '班号', '行政班', '班级名称', 'cls', 'class'],
  ['学号', '学籍号', '编号', 'studentid', 'studentidnumber'],
  ['手机', '手机号', '手机号码', '电话', '联系电话', '联系方式', 'phone', 'mobile', 'tel'],
  ['邮箱', '邮件', '电子邮箱', 'email', 'mail'],
  ['提交', '提交报名', '报名提交', '确认提交', '保存', 'submit', 'save', '提交表单'],
  ['导出', '下载', 'export', 'download'],
  ['登录', '登入', '登陆', 'signin', 'login'],
  ['搜索', '查询', '检索', 'search', 'query'],
  ['确定', '确认', 'ok', 'confirm'],
];

const TYPE_ROLES = ['input', 'textarea', 'select'];
const CLICK_ROLES = ['button', 'link', 'option', 'summary', 'input', 'image', 'cell', 'row'];

/** 归一化：全角转半角、去空白与必填星号、去标点、小写。模型写「姓 名」和页面写「姓名」应视为同一个 */
export function normalizeLabel(raw: string): string {
  return raw
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/[\s\u3000]+/g, '')
    .replace(/[*＊:：·•]/g, '')
    .toLowerCase();
}

function synonymsOf(label: string): Set<string> {
  const out = new Set<string>([label]);
  for (const group of SYNONYMS) {
    const normalized = group.map(normalizeLabel);
    if (normalized.some((word) => word === label || word.includes(label) || label.includes(word))) {
      for (const word of normalized) out.add(word);
    }
  }
  return out;
}

/** 二元组 Dice 相似度：处理「报名表提交」vs「提交报名」这类语序不同但仍是同一个按钮的情况 */
export function diceCoefficient(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const grams = (s: string): Map<string, number> => {
    const map = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i += 1) {
      const gram = s.slice(i, i + 2);
      map.set(gram, (map.get(gram) ?? 0) + 1);
    }
    return map;
  };
  const left = grams(a);
  const right = grams(b);
  let overlap = 0;
  for (const [gram, count] of left) overlap += Math.min(count, right.get(gram) ?? 0);
  return (2 * overlap) / (a.length - 1 + b.length - 1);
}

/** 目标词组覆盖率：目标里的二元组有多少出现在候选里（语序无关），用于抗改版写法 */
export function coverageOf(target: string, candidate: string): number {
  if (target.length < 2 || candidate.length < 2) return 0;
  let hit = 0;
  const total = target.length - 1;
  for (let i = 0; i < total; i += 1) {
    if (candidate.includes(target.slice(i, i + 2))) hit += 1;
  }
  return hit / total;
}

function scoreOf(target: Set<string>, rawName: string): { score: number; reason: string } | null {
  const name = normalizeLabel(rawName);
  if (!name) return null;
  let best: { score: number; reason: string } | null = null;
  for (const word of target) {
    if (!word) continue;
    if (name === word) return { score: 1, reason: '与目标同名' };
    if (word.length >= 2 && (name.includes(word) || word.includes(name))) {
      const score = Math.min(name.length, word.length) / Math.max(name.length, word.length) * 0.9;
      if (!best || score > best.score) best = { score, reason: '包含目标关键词' };
      continue;
    }
    const coverage = coverageOf(word, name);
    if (coverage >= 0.6 && (!best || coverage * 0.8 > best.score)) best = { score: coverage * 0.8, reason: '关键词基本齐全（语序不同）' };
    const dice = diceCoefficient(name, word);
    if (dice >= 0.5 && (!best || dice * 0.75 > best.score)) best = { score: dice * 0.75, reason: '字形高度相近' };
  }
  return best;
}

function roleAllowed(intent: LocateIntent, entry: SnapshotEntry): boolean {
  if (intent === 'read') return true;
  const role = entry.role.toLowerCase();
  return intent === 'type' ? TYPE_ROLES.includes(role) : CLICK_ROLES.includes(role);
}

/** 敏感字段判定：快照里已标注 sensitive 或者名字命中敏感词，都不给代填 */
function looksSensitive(entry: Pick<SnapshotEntry, 'name' | 'role' | 'note'>): boolean {
  if (entry.note?.includes('敏感')) return true;
  return isSensitive({ name: entry.name, tag: entry.role, type: entry.role });
}

export function locateBySnapshot(snapshot: Snapshot, target: LocateTarget): LocateResult {
  const label = normalizeLabel(target.label ?? '');
  if (!label) return { ok: false, error: 'empty_target', candidates: [], message: '没有给出要找的目标文案' };
  if (target.intent === 'type' && isSensitive({ name: label, tag: 'input', type: 'text' })) {
    return { ok: false, error: 'sensitive', candidates: [], message: '目标是敏感字段（口令/验证码/令牌类），按红线不代填：' + target.label };
  }
  const words = synonymsOf(label);

  const scored: LocateHit[] = [];
  for (const entry of snapshot.entries) {
    if (!roleAllowed(target.intent, entry)) continue;
    if (target.role && entry.role.toLowerCase() !== target.role.toLowerCase()) continue;
    const got = scoreOf(words, entry.name);
    if (!got) continue;
    scored.push({ uid: entry.uid, name: entry.name, role: entry.role, selector: entry.selector, score: got.score, reason: got.reason });
  }

  const hits = scored.filter((hit) => hit.score >= 0.5).sort((a, b) => b.score - a.score);
  if (hits.length === 0) {
    return {
      ok: false,
      error: 'no_match',
      candidates: [],
      message: '这一代快照里没有与「' + target.label + '」匹配的控件（页面可能已改版，请重新观察）',
    };
  }
  const [first, second] = hits;
  if (first && second && first.score - second.score < 0.06) {
    return {
      ok: false,
      error: 'ambiguous',
      candidates: hits.slice(0, 3),
      message: '「' + target.label + '」命中多个同样合适的控件，请指明其中一个',
    };
  }
  if (!first) return { ok: false, error: 'no_match', candidates: [], message: '没有匹配的控件' };
  if (target.intent === 'type' && looksSensitive(first)) {
    return {
      ok: false,
      error: 'sensitive',
      candidates: hits,
      message: '定位到的是敏感字段（口令/验证码类），按红线不代填：' + first.name,
    };
  }
  return { ok: true, hit: first, candidates: hits };
}
