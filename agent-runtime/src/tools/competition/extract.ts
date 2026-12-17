/** 赛事信息抽取：只做「有日期 + 有类目关键词」的句子级抽取，产出一律附原文片段作为证据 */
export type NodeCategory = '规程' | '报名' | '材料' | '比赛' | '公示' | '其他';

export interface TimelineNode {
  id: string;
  category: NodeCategory;
  title: string;
  /** ISO 日期（YYYY-MM-DD）；只有「月日」而无年份时为 null，保留 dateText 供人工确认 */
  date: string | null;
  dateText: string;
  sourceId: string;
  sourceName: string;
  sourceUrl?: string;
  evidence: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface RawSource {
  id: string;
  name: string;
  kind: 'http' | 'local';
  url?: string;
  /** local 源保存的正文（教师粘贴/上传的官方原文） */
  text?: string;
  createdAt: string;
  lastRunAt?: string;
  lastStatus?: 'ok' | 'failed' | 'never';
  lastError?: string;
  nodeCount?: number;
  /** 上次采集抓到的完整正文规模（正文落独立文件，state.json 不存全文） */
  contentChars?: number;
  contentAt?: string;
  /** 上次采集一共抓了几页（源页面 + 同站跟进页） */
  pagesFetched?: number;
}

export interface Attachment {
  name: string;
  url: string;
  status: 'downloaded' | 'pending' | 'failed';
  size?: number;
  sha256?: string;
  error?: string;
  /** 正文解析结果：字符数、抽到的节点/奖项条数；未解析或失败时留空 */
  textChars?: number;
  extractedNodes?: number;
  extractedAwards?: number;
  textError?: string;
}

/** 奖项条目：每条都必须能在附件正文里逐字找到 evidence 与 awardText，绝不凭标题猜奖 */
export interface AwardItem {
  id: string;
  sourceId: string;
  sourceName: string;
  attachment: string;
  /** 奖项原话（如「一等奖」） */
  awardText: string;
  /** 获奖对象原话（如「XX职业技术学院代表队」） */
  winner: string;
  /** 同一句里的日期（可能是 null，保留 dateText 供人工确认） */
  date: string | null;
  dateText: string;
  /** 完整原文片段，逐字来自附件正文 */
  evidence: string;
  confidence: 'high' | 'medium';
}

/** 类目关键词：按「越具体越优先」排序，报名/材料在比赛之前判定，避免「报名比赛」被误判 */
const CATEGORY_RULES: Array<{ category: NodeCategory; keywords: string[] }> = [
  { category: '规程', keywords: ['规程', '技术文件', '赛项方案', '竞赛方案', '样题', '制度汇编', '竞赛指南'] },
  { category: '材料', keywords: ['材料', '报名表', '盖章', '汇总表', '提交', '报送'] },
  { category: '报名', keywords: ['报名', '注册', '报名系统', '名额'] },
  { category: '公示', keywords: ['公示', '公布', '成绩', '名单', '表彰'] },
  { category: '比赛', keywords: ['比赛', '竞赛', '开赛', '决赛', '省赛', '国赛', '校赛', '选拔', '举办', '赛事'] },
];

/** 日期识别：完整日期（年-月-日 / 年月日）优先，其次月日；返回 ISO 与原文 */
export function parseDate(line: string): { iso: string | null; text: string } | null {
  const full = line.match(/(20\d{2})\s*[-年./]\s*(\d{1,2})\s*[-月./]\s*(\d{1,2})\s*日?/);
  if (full) {
    const [, y, m, d] = full;
    const iso = [y, String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('-');
    return { iso, text: full[0] };
  }
  const short = line.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (short) return { iso: null, text: short[0] };
  const range = line.match(/(20\d{2})\s*年\s*(\d{1,2})\s*月/);
  if (range) return { iso: null, text: range[0] };
  return null;
}

function classify(line: string): NodeCategory {
  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((k) => line.includes(k))) return rule.category;
  }
  return '其他';
}

/** 句子切分：中文句号/分号/换行 + 列表符号，保留可读片段；过长片段截断但保留起点不丢信息 */
export function splitSentences(text: string): string[] {
  return text.replace(/\r/g, '').split(/[。；\n]+/).map((s) => s.replace(/^[\s-•·*_>]+/, '').trim())
    .filter((s) => s.length >= 6);
}

export function extractNodes(text: string, source: { id: string; name: string; url?: string }): TimelineNode[] {
  const nodes: TimelineNode[] = [];
  const sentences = splitSentences(text.slice(0, 80000));
  // 官方列表页常见「标题一行、日期一行」，因此把相邻两行拼成候选单元，避免漏掉通知类节点
  const units: string[] = [];
  for (let i = 0; i < sentences.length; i += 1) {
    const current = sentences[i] as string;
    units.push(current);
    const next = sentences[i + 1];
    // 只在「本行是标题（有类目词、无日期）、下一行是日期」时拼接；反向拼接会把上一行的日期错配到下一行标题
    if (next && !parseDate(current) && classify(current) !== '其他' && parseDate(next)) units.push(current + ' ' + next);
  }
  for (const sentence of units) {
    const date = parseDate(sentence);
    if (!date) continue;
    const category = classify(sentence);
    if (category === '其他') continue;
    const title = sentence.length > 60 ? sentence.slice(0, 60) + '\u2026' : sentence;
    const key = category + '|' + (date.iso ?? date.text) + '|' + source.id;
    const existing = nodes.findIndex((n) => n.category + '|' + (n.date ?? n.dateText) + '|' + n.sourceId === key);
    const evidence = sentence.length > 160 ? sentence.slice(0, 160) + '\u2026' : sentence;
    const candidate: Omit<TimelineNode, "id"> = {
      category,
      title,
      date: date.iso,
      dateText: date.text,
      sourceId: source.id,
      sourceName: source.name,
      ...(source.url ? { sourceUrl: source.url } : {}),
      evidence,
      confidence: date.iso ? 'high' : 'medium',
    };
    if (existing >= 0) {
      const kept = nodes[existing] as TimelineNode;
      if (evidence.length < kept.evidence.length) nodes[existing] = { ...candidate, id: kept.id };
      continue;
    }
  nodes.push({ ...candidate, id: 'n-' + source.id + '-' + nodes.length });
  }
  return nodes;
}

/** 附件链接抽取：只认文档后缀，相对地址按源站补全；下载与否由调用方决定 */
export function extractAttachments(html: string, baseUrl: string): Array<{ name: string; url: string }> {
  const out: Array<{ name: string; url: string }> = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]{0,80}?)<\/a>/gi;
  for (const match of html.matchAll(re)) {
    const href = match[1] ?? '';
    if (!/\.(pdf|docx?|xlsx?|zip|rar)$/i.test(href)) continue;
    let url = href;
    try { url = new URL(href, baseUrl).toString(); } catch { continue; }
    if (seen.has(url)) continue;
    seen.add(url);
    const label = (match[2] ?? '').replace(/<[^>]+>/g, '').trim();
    const name = label || decodeURIComponent(url.split('/').pop() ?? '附件');
    out.push({ name, url });
  }
  return out;
}
