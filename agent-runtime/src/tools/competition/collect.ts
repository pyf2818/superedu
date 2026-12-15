/** 采集编排：http 源抓公开页面、local 源用登记正文；单源失败不影响其他源，产出可追溯 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { extractAttachments, extractNodes, type Attachment, type RawSource, type TimelineNode } from './extract.ts';
import { extractNodesWithLlm, type LlmExtract } from './extract-llm.ts';
import { compDir, readState, sortNodes, writeState } from './store.ts';

/** 采集器标识：便于站点方识别来源，也提醒抓取行为是只读的 */
const UA = 'SupereduBot/0.1 (teaching-workstation; read-only competition digest)';
const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

async function fetchPage(url: string, timeoutMs = 8000): Promise<{ ok: true; html: string } | { ok: false; error: string }> {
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

export function addSource(
  root: string,
  input: { name: string; kind: 'http' | 'local'; url?: string; text?: string },
): { ok: true; source: RawSource } | { ok: false; error: string } {
  const name = input.name.trim();
  if (!name) return { ok: false, error: '请填写信息源名称' };
  if (input.kind === 'http') {
    if (!input.url || !/^https?:\/\//i.test(input.url)) return { ok: false, error: 'http 源必须填写 http(s) 网址' };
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

async function downloadAttachment(
  dir: string,
  attachment: { name: string; url: string },
): Promise<Attachment> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(attachment.url, { signal: controller.signal, headers: { 'user-agent': UA } });
    if (!res.ok) return { ...attachment, status: 'failed', error: 'HTTP ' + res.status };
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength > MAX_ATTACHMENT_BYTES) return { ...attachment, status: 'failed', error: '文件超过 5MB，请人工下载后上传' };
    const safe = (attachment.name.replace(/[\\/:*?"<>|]/g, '_') || 'attachment').slice(0, 80);
    mkdirSync(dir, { recursive: true });
    const abs = join(dir, safe);
    writeFileSync(abs, buffer);
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    return { name: safe, url: attachment.url, status: 'downloaded', size: buffer.byteLength, sha256 };
  } catch (err) {
    return { ...attachment, status: 'failed', error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

/** 采集主流程：返回本轮每个源的结果；节点按来源去重后合并进状态 */
export async function collect(
  root: string,
  opts: { sourceId?: string; withFiles?: boolean; extract?: LlmExtract } = {},
): Promise<{ runs: Array<{ sourceId: string; status: 'ok' | 'failed'; nodes: number; error?: string }>; nodes: TimelineNode[]; attachments: Attachment[] }> {
  const state = readState(root);
  const targets = opts.sourceId ? state.sources.filter((s) => s.id === opts.sourceId) : state.sources;
  if (!targets.length) return { runs: [], nodes: [], attachments: [] };
  const runs: Array<{ sourceId: string; status: 'ok' | 'failed'; nodes: number; error?: string }> = [];
  const addedNodes: TimelineNode[] = [];
  const addedAttachments: Attachment[] = [];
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
      text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ');
      text = text.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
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
        const exists = state.attachments.some((a) => a.url === link.url);
        if (exists) continue;
        const saved = await downloadAttachment(filesDir, link);
        state.attachments.push(saved);
        addedAttachments.push(saved);
      }
    } else if (source.kind === 'local' && html === '' && /\.(pdf|docx?|xlsx?)$/i.test(source.name)) {
      // 本地登记的是文档正文：正文入时间线，不产生附件记录
    }

    source.lastStatus = 'ok';
    source.lastError = undefined;
    source.lastRunAt = at;
    source.nodeCount = nodes.length;
    runs.push({ sourceId: source.id, status: 'ok', nodes: nodes.length });
  }

  state.runs = [...state.runs, ...runs.map((r) => ({ ...r, at }))].slice(-50);
  state.lastRunAt = at;
  for (const source of state.sources) if (source.lastStatus === undefined) source.lastStatus = 'never';
  writeState(root, state);
  return { runs, nodes: addedNodes, attachments: addedAttachments };
}

/** 时间线文稿：四类分组 + 每条来源与证据；没有任何节点时明确写「尚无可确认节点」而不是编造 */
export function buildTimelineMarkdown(state: { nodes: TimelineNode[]; sources: RawSource[] }): string {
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
  lines.push('> 说明：所有节点均由规则从原文抽取，未经人工确认前不作为正式通知依据。');
  return lines.join('\n');
}
