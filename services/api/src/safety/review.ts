/** 人工复核队列：高风险直接拦截、观察词只标记排队；是否放行由人决定，模型不参与裁决 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { initialLexicon, scan, type LexiconRule, type LexiconState } from './lexicon.ts';

export type ReviewKind = 'kb-document' | 'practice-set' | 'plaza-post' | 'plaza-comment';
export type ReviewVerdict = 'blocked' | 'flagged';
export type ReviewStatus = 'pending' | 'approved' | 'rejected';
/** precheck＝词表自动入队；report＝用户举报入队（举报理由由人给，模型不参与裁决） */
export type ReviewSource = 'precheck' | 'report';

export interface ReviewHit { word: string; level: string; reason: string }

export interface ReviewItem {
  id: string;
  kind: ReviewKind;
  title: string;
  ownerId: string;
  role: string;
  verdict: ReviewVerdict;
  hits: ReviewHit[];
  excerpt: string;
  at: number;
  status: ReviewStatus;
  decidedBy?: string;
  decidedAt?: number;
  note?: string;
  /** 被举报对象的 id（举报入队时必有）：复核驳回后按它下架对象 */
  refId?: string;
  source?: ReviewSource;
  reporterId?: string;
  reportReason?: string;
}

export interface ReviewState { lexicon: LexiconState; items: ReviewItem[] }

export type PrecheckAction = 'allow' | 'review' | 'block';

export interface PrecheckResult { action: PrecheckAction; hits: ReviewHit[]; item?: ReviewItem }

export interface PrecheckInput { kind: ReviewKind; title: string; ownerId: string; role: string; text: string }

export interface ReviewFilter { status?: ReviewStatus; kind?: ReviewKind; limit?: number }

export interface SafetySummary {
  pending: number;
  blocked: number;
  flagged: number;
  approved: number;
  rejected: number;
  rules: number;
  watchThreshold: number;
  topWords: { word: string; count: number }[];
}

export interface SafetyStore {
  state: ReviewState;
  save(): void;
  list(filter?: ReviewFilter): ReviewItem[];
  decide(id: string, status: 'approved' | 'rejected', actorId: string, note?: string): ReviewItem | undefined;
  addRule(rule: LexiconRule): { ok: boolean; message?: string };
  removeRule(word: string): boolean;
  setThreshold(value: number): number;
  summary(): SafetySummary;
  /** 用户举报入队：顺带跑一次词表扫描作为旁证，未命中也会入队（举报本身必须留痕） */
  enqueueReport(input: ReportInput): ReviewItem;
}

export interface ReportInput {
  kind: 'plaza-post' | 'plaza-comment';
  refId: string;
  title: string;
  ownerId: string;
  role: string;
  text: string;
  reporterId: string;
  reason: string;
}

let seq = 0;

/** 读盘容错：坏文件不阻断启动，回到出厂词表并把队列清空（宁可少判，不可乱判） */
function load(file: string): ReviewState {
  if (!existsSync(file)) return { lexicon: initialLexicon(), items: [] };
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<ReviewState>;
    return {
      lexicon: parsed.lexicon ?? initialLexicon(),
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch {
    return { lexicon: initialLexicon(), items: [] };
  }
}

function filterItems(items: ReviewItem[], filter: ReviewFilter): ReviewItem[] {
  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
  return items
    .filter((i) => (!filter.status || i.status === filter.status) && (!filter.kind || i.kind === filter.kind))
    .sort((a, b) => b.at - a.at)
    .slice(0, limit);
}

export function summarize(state: ReviewState): SafetySummary {
  const counts = new Map<string, number>();
  for (const item of state.items) {
    for (const hit of item.hits) counts.set(hit.word, (counts.get(hit.word) ?? 0) + 1);
  }
  return {
    pending: state.items.filter((i) => i.status === 'pending').length,
    blocked: state.items.filter((i) => i.verdict === 'blocked').length,
    flagged: state.items.filter((i) => i.verdict === 'flagged').length,
    approved: state.items.filter((i) => i.status === 'approved').length,
    rejected: state.items.filter((i) => i.status === 'rejected').length,
    rules: state.lexicon.rules.length,
    watchThreshold: state.lexicon.watchThreshold,
    topWords: [...counts.entries()]
      .map(([word, count]) => ({ word, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
  };
}

export function createSafetyStore(file: string): SafetyStore {
  mkdirSync(dirname(file), { recursive: true });
  const state = load(file);
  const save = (): void => {
    writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');
  };
  save();
  return {
    state,
    save,
    list: (filter = {}) => filterItems(state.items, filter),
    decide(id, status, actorId, note) {
      const item = state.items.find((i) => i.id === id);
      if (!item) return undefined;
      item.status = status;
      item.decidedBy = actorId;
      item.decidedAt = Date.now();
      if (note) item.note = note;
      save();
      return item;
    },
    addRule(rule) {
      const word = rule.word.trim();
      if (word.length < 2) return { ok: false, message: '词条至少 2 个字' };
      if (state.lexicon.rules.some((r) => r.word === word)) return { ok: false, message: '词条已存在' };
      state.lexicon.rules.push({ word, level: rule.level, reason: rule.reason.trim() || '管理员新增' });
      save();
      return { ok: true };
    },
    removeRule(word) {
      const before = state.lexicon.rules.length;
      state.lexicon.rules = state.lexicon.rules.filter((r) => r.word !== word);
      const changed = state.lexicon.rules.length !== before;
      if (changed) save();
      return changed;
    },
    setThreshold(value) {
      const next = Math.min(Math.max(Math.floor(value), 1), 9);
      state.lexicon.watchThreshold = next;
      save();
      return next;
    },
    enqueueReport(input) {
      seq += 1;
      const hits = scan(input.text, state.lexicon.rules);
      const item: ReviewItem = {
        id: 'rv-' + Date.now().toString(36) + '-' + seq,
        kind: input.kind,
        title: input.title.slice(0, 60),
        ownerId: input.ownerId,
        role: input.role,
        verdict: hits.some((h) => h.level === 'block') ? 'blocked' : 'flagged',
        hits,
        excerpt: input.text.replace(/\s+/g, ' ').slice(0, 120),
        at: Date.now(),
        status: 'pending',
        refId: input.refId,
        source: 'report',
        reporterId: input.reporterId,
        reportReason: input.reason.slice(0, 200),
      };
      state.items.unshift(item);
      save();
      return item;
    },
    summary: () => summarize(state),
  };
}

/** 预审：block 命中即拦截，watch 命中达到阈值才排队；两者都会入队留痕 */
export function precheck(store: SafetyStore, input: PrecheckInput): PrecheckResult {
  const hits = scan(input.text, store.state.lexicon.rules);
  if (!hits.length) return { action: 'allow', hits: [] };
  const blocks = hits.filter((h) => h.level === 'block');
  const watches = hits.filter((h) => h.level === 'watch');
  if (!blocks.length && watches.length < store.state.lexicon.watchThreshold) {
    return { action: 'allow', hits };
  }
  seq += 1;
  const item: ReviewItem = {
    id: 'rv-' + Date.now().toString(36) + '-' + seq,
    kind: input.kind,
    title: input.title.slice(0, 60),
    ownerId: input.ownerId,
    role: input.role,
    verdict: blocks.length ? 'blocked' : 'flagged',
    hits,
    excerpt: input.text.replace(/\s+/g, ' ').slice(0, 120),
    at: Date.now(),
    status: 'pending',
  };
  store.state.items.unshift(item);
  store.save();
  return { action: blocks.length ? 'block' : 'review', hits, item };
}
