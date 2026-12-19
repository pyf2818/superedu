/**
 * 重要词着色：把一段「已转义的纯文本」切成 [文本 | 高亮] 的分段数组，
 * 渲染层拿到的是结构化分段而不是 HTML 字符串，杜绝 XSS 注入面。
 * 识别范围：数字/百分比、文件路径、结论性词、中英文引号与书名号内的关键名词。
 * 不处理反引号代码（Markdown 渲染层已单独放行），也不进代码块内部。
 */
export type HighlightKind = 'num' | 'path' | 'conclusion' | 'risk' | 'quoted';

export interface HighlightSegment {
  text: string;
  kind?: HighlightKind;
}

/** 结论性与风险性词表：单独配色，让「必须/不能/注意」一眼可见 */
const CONCLUSION_WORDS = [
  '必须', '务必', '一定要', '切记', '建议', '推荐', '注意', '重点', '核心', '关键',
  '结论', '综上', '总之', '完成', '已完成', '通过', '支持', '优先',
];
const RISK_WORDS = [
  '不能', '不可以', '禁止', '不要', '避免', '严禁', '风险', '错误', '失败', '危险',
  '警告', '注意安全', '超时', '失效', '无效', '不通过',
];

/** 词表按长度降序合并成一条可选分支，避免短词截断长词（「不能」先于「不」） */
function wordBranch(words: string[]): string {
  return words.slice().sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
}

const CONCLUSION_RE = new RegExp('(?:' + wordBranch(CONCLUSION_WORDS) + ')');
const RISK_RE = new RegExp('(?:' + wordBranch(RISK_WORDS) + ')');

/**
 * 分段规则（单条正则按优先级依次匹配，命中即整段消费）：
 * 0. 链接 URL 整段跳过（不动配色，否则 span 会注进 href 把链接弄坏）
 * 1. 数字与百分比/带单位数值：52%、1.5万、第 3 步、200ms
 * 2. 文件路径：report.md、src/agent/highlight.ts、C:\data\log.json
 * 3. 风险词 > 结论词（风险优先，避免「不能通过」被拆成两段两个色）
 * 4. 书名号/中文引号/英文双引号（转义后是 &quot;）内的关键名词
 */
const SEGMENT_RE = new RegExp(
  [
    'https?:\\/\\/[^\\s)]*',
    '[A-Za-z]:[\\\\/][^\\s，。；、&<>""\'"]*|(?<![&\\w-])\\/[^\\s，。；、&<>""\'"]+(?!&gt;)|[\\w\\-.]+(?:\\/[\\w\\-.]+)+\\.[A-Za-z]{1,8}|[\\w\\-]+(?:\\/[\\w\\-]+)+\\/?',
    '\\d+(?:\\.\\d+)?(?:%|万|亿|px|ms|s|kg|km|元|分|秒|人|条|次|步|层|天|月|年|号)?',
    RISK_RE.source,
    CONCLUSION_RE.source,
    '[《「][^》」]{1,24}[》」]|&quot;[^&\\n]{1,32}&quot;',
  ].join('|'),
  'g',
);

/** 判断一段命中文本该归哪种语义色；URL 不给色，原样透传 */
function kindOf(hit: string): HighlightKind | undefined {
  if (/^https?:\/\//.test(hit)) return undefined;
  if (/^[\d.]/.test(hit)) return 'num';
  if (/^[A-Za-z]:/.test(hit) || hit.includes('/')) return 'path';
  // 书名号/引号整段优先归「引述」，不再按内部含的结论词拆分语义
  if (/^(&quot;|[《「])/.test(hit)) return 'quoted';
  if (RISK_RE.test(hit)) return 'risk';
  if (CONCLUSION_RE.test(hit)) return 'conclusion';
  return 'quoted';
}

/** 纯函数入口：进原文，出分段。任何输入都不抛错，最长扫描 4000 字防大正文卡顿 */
export function segmentHighlights(source: string): HighlightSegment[] {
  const text = (source ?? '').slice(0, 4000);
  if (!text) return [];
  const out: HighlightSegment[] = [];
  let last = 0;
  SEGMENT_RE.lastIndex = 0;
  for (let m = SEGMENT_RE.exec(text); m; m = SEGMENT_RE.exec(text)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    const kind = kindOf(m[0]);
    out.push(kind ? { text: m[0], kind } : { text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** 高亮是否应该启用：低于阈值不渲染（碎片短句不值得分段开销） */
export function shouldHighlight(source: string): boolean {
  return source.length >= 16 && source.length <= 4000;
}

/**
 * 把分段转成 HTML：输入必须是已转义的文本（调用方先 escapeHtml），
 * 输出的 span 是组件自己生成的白名单标签，不会再引入注入面。
 */
export function applyHighlight(escaped: string): string {
  if (escaped.length < 16 || escaped.length > 4000) return escaped;
  const segs = segmentHighlights(escaped);
  if (!segs.some((s) => s.kind)) return escaped;
  let out = '';
  for (const s of segs) out += s.kind ? '<span class="hl hl--' + s.kind + '">' + s.text + '</span>' : s.text;
  return out;
}
