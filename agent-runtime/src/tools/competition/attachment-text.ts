/**
 * 附件正文抽取（M37）：下载的 PDF/Word 不再只登记文件名，而是真正解析正文、
 * 抽日期节点与奖项，并且每条结果都必须能在正文里逐字找到证据。
 *
 * 防编造两条红线：
 *  1. awardText / winner / evidence 必须逐字出现在正文里（只做空白归一化，不补全、不翻译）；
 *  2. dateText 必须逐字出现且能被 parseDate 识别；识别不出就 date=null + dateText 留原话，绝不猜年份。
 * 扫描件 PDF 可能抽不到文字：如实返回 empty，不编造内容。
 */
import { readDocx } from '../office/docx.ts';
import { readPdfText } from '../office/pdf-text.ts';
import { parseDate, splitSentences, type AwardItem, type TimelineNode } from './extract.ts';

export interface ParsedAttachment {
  ok: boolean;
  text: string;
  chars: number;
  format: 'pdf' | 'docx' | 'doc' | 'text' | 'unknown';
  error?: string;
}

/** 按扩展名选解析器；不认识的格式不猜、不假装解析成功 */
export function parseAttachment(name: string, bytes: Uint8Array): ParsedAttachment {
  const lower = name.toLowerCase();
  try {
    if (lower.endsWith('.docx')) {
      const doc = readDocx(bytes);
      const text = doc.markdown || '';
      return { ok: Boolean(text.trim()), text, chars: text.length, format: 'docx', ...(text.trim() ? {} : { error: '文档正文为空（可能是纯图片）' }) };
    }
    if (lower.endsWith('.pdf')) {
      const pdf = readPdfText(bytes);
      const text = String((pdf as { text?: string }).text ?? '');
      return { ok: Boolean(text.trim()), text, chars: text.length, format: 'pdf', ...(text.trim() ? {} : { error: (pdf as { note?: string }).note || '可能是扫描件，未抽到文字层' }) };
    }
    if (/\.(txt|md|csv|html?)$/.test(lower)) {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      return { ok: Boolean(text.trim()), text, chars: text.length, format: 'text' };
    }
    if (lower.endsWith('.doc')) return { ok: false, text: '', chars: 0, format: 'doc', error: '旧版 .doc 需人工转换为 .docx 后再解析' };
    return { ok: false, text: '', chars: 0, format: 'unknown', error: '不支持的附件格式：' + name };
  } catch (err) {
    return { ok: false, text: '', chars: 0, format: 'unknown', error: '正文解析失败：' + (err instanceof Error ? err.message : String(err)) };
  }
}

/** 归一空白用于「逐字出现」判定：只去连续空白与全角空格，不做任何语义改写 */
export function normalizeForEvidence(text: string): string {
  return String(text ?? '').replace(/[\s\u3000]+/g, ' ').trim();
}

const AWARD_WORDS = [
  '特等奖', '一等奖', '二等奖', '三等奖', '优秀奖', '优胜奖', '入围奖',
  '金奖', '银奖', '铜奖', '冠军', '亚军', '季军', '第一名', '第二名', '第三名',
];

/** 奖项抽取：句子级扫描，每项都必须逐字来自原文 */
export function extractAwards(
  text: string,
  source: { id: string; name: string; url?: string },
  attachment: string,
): AwardItem[] {
  const body = normalizeForEvidence(text);
  const out: AwardItem[] = [];
  for (const sentence of splitSentences(body)) {
    const awardText = AWARD_WORDS.find((word) => sentence.includes(word));
    if (!awardText) continue;
    const date = parseDate(sentence);
    if (!date) continue; // 没有日期的奖项不进时间线，避免串到别的赛程
    const evidence = sentence.slice(0, 160);
    if (!body.includes(evidence)) continue; // 逐字校验：抽取过程没造字
    // 获奖对象取奖项词之前、去掉日期后的紧邻片段。句子常以日期开头，
    // 「2026年5月10日 XX学院 获 一等奖」里 XX学院才是对象，不能取日期。
    const before = sentence.slice(0, sentence.indexOf(awardText));
    const winner = before
      .replace(/(20\d{2}\s*[-年./]\s*\d{1,2}\s*[-月./]\s*\d{1,2}\s*日?|\d{1,2}\s*月\s*\d{1,2}\s*日)/g, ' ')
      .replace(/[，,。；;:：]/g, ' ')
      .split(/\s+/).map((s) => s.trim())
      .filter((s) => s && !/^(获|获得|荣获|荣获|被授予|授予|取得)$/.test(s)) // 动词不是获奖对象
      .pop() ?? '';
    if (!winner || !body.includes(winner)) continue;
    out.push({
      id: 'aw-' + source.id + '-' + out.length,
      sourceId: source.id,
      sourceName: source.name,
      attachment,
      awardText,
      winner: winner.slice(0, 40),
      date: date.iso,
      dateText: date.text,
      evidence,
      confidence: date.iso ? 'high' : 'medium',
    });
  }
  return out;
}

/** 附件正文产出的时间线节点：复用主抽取器，来源名标注附件，证据同样是原文逐字 */
export function nodesFromAttachment(
  text: string,
  source: { id: string; name: string; url?: string },
  attachment: string,
  fallback: (text: string, source: { id: string; name: string; url?: string }) => TimelineNode[],
): TimelineNode[] {
  const body = normalizeForEvidence(text);
  return fallback(body, { ...source, name: source.name + ' · 附件「' + attachment + '」' })
    .filter((node) => body.includes(node.evidence) && body.includes(node.dateText))
    .map((node, i) => ({ ...node, id: 'n-att-' + source.id + '-' + i, confidence: 'medium' as const }));
}
