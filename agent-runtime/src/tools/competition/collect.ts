/** 采集编排：http 源抓公开页面、local 源用登记正文；单源失败不影响其他源，产出可追溯 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { extractAttachments, extractNodes, type Attachment, type AwardItem, type RawSource, type TimelineNode } from './extract.ts';
import { extractNodesWithLlm, type LlmExtract } from './extract-llm.ts';
import { extractAwards, nodesFromAttachment, parseAttachment } from './attachment-text.ts';
import { compDir, readState, sortNodes, sourceTextPath, writeState } from './store.ts';
import { isOutboundSafe } from './outbound-safety.ts';
import { cleanPageText, discoverLinks, htmlToText } from './crawl.ts';

/** 采集器标识：便于站点方识别来源，也提醒抓取行为是只读的 */
const UA = 'SupereduBot/0.1 (teaching-workstation; read-only competition digest)';
const MAX_ATTACHMENTS = 5;
/** 除源页面本身外，再跟一层同站页面（公告列表、通知详情、赛程页） */
const MAX_FOLLOW_PAGES = 6;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

async function fetchPage(url: string, timeoutMs = 8000): Promise<{ ok: true; html: string } | { ok: false; error: string }> {
  // 抓取前再过一道出网安全闸：登记时校验过，抓取时再拒一次，防「登记后 DNS 被改指内网」
  const safe = await isOutboundSafe(url);
  if (!safe.ok) return { ok: false, error: safe.error };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: 'follow', headers: { 'user-agent': UA } });
    if (!res.ok) return { ok: false, error: 'HTTP ' + res.status };
    return { ok: true, html: await res.text() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

export async function addSource(
  root: string,
  input: { name: string; kind: 'http' | 'local'; url?: string; text?: string },
): Promise<{ ok: true; source: RawSource } | { ok: false; error: string }> {
  const name = input.name.trim();
  if (!name) return { ok: false, error: '请填写信息源名称' };
  if (input.kind === 'http') {
    if (!input.url || !/^https?:\/\//i.test(input.url)) return { ok: false, error: 'http 源必须填写 http(s) 网址' };
    // 出网地址安全闸：登记时先拒内网/保留地址，抓取时 fetchPage 还会再拒一次
    const safe = await isOutboundSafe(input.url);
    if (!safe.ok) return { ok: false, error: safe.error };
  } else if (!input.text || input.text.trim().length < 20) {
    return { ok: false, error: 'local 源请粘贴不少于 20 字的官方原文内容' };
  }
  const state = readState(root);
  const id = 'src-' + Date.now().toString(36) + '-' + (state.sources.length + 1);
  const source: RawSource = {
    id,
    name,
    kind: input.kind,
    ...(input.url ? { url: input.url } : {}),
    ...(input.text ? { text: input.text } : {}),
    createdAt: new Date().toISOString(),
    lastStatus: 'never',
  };
  state.sources.push(source);
  writeState(root, state);
  return { ok: true, source };
}

/** 返回文件字节，供下载后立刻解析正文；失败时返回 null 并给出原因 */
async function downloadAttachment(
  dir: string,
  attachment: { name: string; url: string },
): Promise<{ record: Attachment; bytes: Uint8Array | null }> {
  // 附件链接出自页面正文，可能是内网地址：下载前也过出网闸
  const safe = await isOutboundSafe(attachment.url);
  if (!safe.ok) {
    return { record: { name: attachment.name, url: attachment.url, status: 'failed', error: safe.error }, bytes: null };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(attachment.url, { signal: controller.signal, headers: { 'user-agent': UA } });
    if (!res.ok) return { record: { ...attachment, status: 'failed', error: 'HTTP ' + res.status }, bytes: null };
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength > MAX_ATTACHMENT_BYTES) return { record: { ...attachment, status: 'failed', error: '文件超过 5MB，请人工下载后上传' }, bytes: null };
    const safe = (attachment.name.replace(/[\\/:*?"<>|]/g, '_') || 'attachment').slice(0, 80);
    mkdirSync(dir, { recursive: true });
    const abs = join(dir, safe);
    writeFileSync(abs, buffer);
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    return { record: { name: safe, url: attachment.url, status: 'downloaded', size: buffer.byteLength, sha256 }, bytes: new Uint8Array(buffer) };
  } catch (err) {
    return { record: { ...attachment, status: 'failed', error: err instanceof Error ? err.message : String(err) }, bytes: null };
  } finally {
    clearTimeout(timer);
  }
}

/** 下载一个附件 → 解析正文 → 逐字抽取节点与奖项；去重后合并进状态与新增列表 */
async function ingestAttachment(
  dir: string,
  link: { name: string; url: string },
  source: RawSource,
  state: ReturnType<typeof readState>,
  addedAttachments: Attachment[],
  addedNodes: TimelineNode[],
  addedAwards: AwardItem[],
): Promise<void> {
  const saved = await downloadAttachment(dir, link);
  state.attachments.push(saved.record);
  addedAttachments.push(saved.record);
  if (saved.record.status !== 'downloaded' || !saved.bytes) return;
  const parsed = parseAttachment(saved.record.name, saved.bytes);
  saved.record.textChars = parsed.chars;
  if (!parsed.ok) { saved.record.textError = parsed.error; return; }
  if (!parsed.text.trim()) return;
  const attNodes = nodesFromAttachment(parsed.text, source, saved.record.name, extractNodes);
  for (const node of attNodes) {
    const dup = state.nodes.some((n) => n.category === node.category && n.dateText === node.dateText && n.evidence.slice(0, 20) === node.evidence.slice(0, 20));
    if (!dup) { state.nodes.push(node); addedNodes.push(node); }
  }
  const awards = extractAwards(parsed.text, source, saved.record.name);
  for (const award of awards) {
    const dup = state.awards.some((a) => a.attachment === award.attachment && a.evidence === award.evidence && a.awardText === award.awardText);
    if (!dup) { state.awards.push(award); addedAwards.push(award); }
  }
  saved.record.extractedNodes = attNodes.length;
  saved.record.extractedAwards = awards.length;
}

/** 采集主流程：返回本轮每个源的结果；节点按来源去重后合并进状态 */
export async function collect(
  root: string,
  opts: { sourceId?: string; withFiles?: boolean; extract?: LlmExtract } = {},
): Promise<{ runs: Array<{ sourceId: string; status: 'ok' | 'failed'; nodes: number; error?: string }>; nodes: TimelineNode[]; attachments: Attachment[]; awards: AwardItem[] }> {
  const state = readState(root);
  const targets = opts.sourceId ? state.sources.filter((s) => s.id === opts.sourceId) : state.sources;
  if (!targets.length) return { runs: [], nodes: [], attachments: [], awards: [] };
  const runs: Array<{ sourceId: string; status: 'ok' | 'failed'; nodes: number; error?: string }> = [];
  const addedNodes: TimelineNode[] = [];
  const addedAttachments: Attachment[] = [];
  const addedAwards: AwardItem[] = [];
  const at = new Date().toISOString();
  const filesDir = join(compDir(root), 'files');

  for (const source of targets) {
    let text = source.text ?? '';
    let html = '';
    if (source.kind === 'http') {
      const res = await fetchPage(source.url ?? '');
      if (!res.ok) {
        source.lastStatus = 'failed';
        source.lastError = res.error;
        source.lastRunAt = at;
        runs.push({ sourceId: source.id, status: 'failed', nodes: 0, error: res.error });
        continue;
      }
      html = res.html;
      // 完整抓取：源页面先拿，再跟一层同站页面（公告 / 通知 / 赛程详情），全部正文合并落盘
      // 先转纯文本再清洗：去掉站点导航/页脚/面包屑，只留正文，抽取与预览都用干净内容
      const parts: string[] = [cleanPageText(htmlToText(html))];
      const followed = discoverLinks(html, source.url ?? '', MAX_FOLLOW_PAGES);
      for (const link of followed) {
        const sub = await fetchPage(link, 6000);
        if (!sub.ok) continue;
        parts.push(cleanPageText(htmlToText(sub.html)));
        html += '\n' + sub.html;
      }
      source.pagesFetched = 1 + followed.length;
      text = parts.join('\n');
    }
    // 归一化空白：HTML 标签被替换成空格后，中文句子会被打散（如「自 2025 年 12 月 1 日」），先按行压缩再去除中文之间的空格
    text = text.split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').replace(/\s*([\u4e00-\u9fa5])\s*/g, '$1').trim()).filter(Boolean).join('\n');

    let nodes = extractNodes(text, source);
    // 规则零命中时走 LLM 容错抽取：模型可用才试，草稿逐条按原文校验，绝不编造日期
    if (!nodes.length && opts.extract && text.trim()) {
      const rescued = await extractNodesWithLlm(text, source, opts.extract, state.nodes);
      if (rescued.error) source.lastError = '规则未命中，LLM 抽取失败：' + rescued.error;
      else if (rescued.nodes.length) {
        nodes = rescued.nodes;
        source.lastError = undefined;
      }
    }
    for (const node of nodes) {
      const dup = state.nodes.some((n) => n.category === node.category && n.dateText === node.dateText && n.evidence.slice(0, 20) === node.evidence.slice(0, 20));
      if (!dup) {
        state.nodes.push(node);
        addedNodes.push(node);
      }
    }

    if (opts.withFiles && html && source.url) {
      const links = extractAttachments(html, source.url).slice(0, MAX_ATTACHMENTS);
      for (const link of links) {
        if (state.attachments.some((a) => a.url === link.url)) continue;
        await ingestAttachment(filesDir, link, source, state, addedAttachments, addedNodes, addedAwards);
      }
    } else if (source.kind === 'local' && html === '' && /\.(pdf|docx?|xlsx?)$/i.test(source.name)) {
      // 本地登记的是文档正文：正文入时间线，不产生附件记录
    }

    source.lastStatus = 'ok';
    source.lastError = undefined;
    source.lastRunAt = at;
    source.nodeCount = nodes.length;
    // 完整正文落盘：侧边栏预览看的是整页抓取内容，不是几句摘要
    if (text.trim()) {
      writeFileSync(sourceTextPath(root, source.id), text, 'utf8');
      source.contentChars = text.length;
      source.contentAt = at;
    }
    runs.push({ sourceId: source.id, status: 'ok', nodes: nodes.length });
  }

  state.runs = [...state.runs, ...runs.map((r) => ({ ...r, at }))].slice(-50);
  state.lastRunAt = at;
  for (const source of state.sources) if (source.lastStatus === undefined) source.lastStatus = 'never';
  writeState(root, state);
  return { runs, nodes: addedNodes, attachments: addedAttachments, awards: addedAwards };
}

/** 时间线文稿：四类分组 + 每条来源与证据；没有任何节点时明确写「尚无可确认节点」而不是编造 */
export function buildTimelineMarkdown(state: { nodes: TimelineNode[]; sources: RawSource[]; awards?: AwardItem[] }): string {
  const groups: Array<{ title: string; categories: string[] }> = [
    { title: '一、规程与技术文件', categories: ['规程'] },
    { title: '二、报名与名额', categories: ['报名'] },
    { title: '三、材料提交', categories: ['材料'] },
    { title: '四、比赛与选拔', categories: ['比赛'] },
    { title: '五、成绩公示', categories: ['公示'] },
  ];
  const lines = ['# 赛程时间线（自动抽取，需人工校核）', ''];
  lines.push('数据源：' + state.sources.length + ' 个；可确认节点：' + state.nodes.length + ' 条。');
  lines.push('');
  for (const group of groups) {
    const items = sortNodes(state.nodes.filter((n) => group.categories.includes(n.category)));
    lines.push('## ' + group.title);
    if (!items.length) {
      lines.push('- 尚未从已登记信息源抽到可确认节点。');
      lines.push('');
      continue;
    }
    for (const item of items) {
      lines.push('- ' + (item.date ?? item.dateText + '（缺年份，待确认）') + ' · ' + item.title + '  [' + item.sourceName + ']  ' + item.confidence);
      lines.push('  - 原文：' + item.evidence);
    }
    lines.push('');
  }
  lines.push('## 六、附件奖项（正文抽取，需人工校核）');
  const awards = state.awards ?? [];
  if (!awards.length) {
    lines.push('- 尚未从附件正文抽到带日期的奖项记录。');
  } else {
    for (const award of awards) {
      lines.push('- ' + (award.date ?? award.dateText + '（缺年份，待确认）') + ' · ' + award.winner + ' 获 ' + award.awardText + '  [' + award.attachment + ']');
      lines.push('  - 原文：' + award.evidence);
    }
  }
  lines.push('');
  lines.push('> 说明：所有节点与奖项均由规则从原文/附件正文逐字抽取，未经人工确认前不作为正式通知依据。');
  return lines.join('\n');
}
