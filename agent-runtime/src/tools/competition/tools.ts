/** 比赛 Agent 的工具：列源 → 采集 → 生成时间线产物；全部可追溯，采集失败按源报告 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolSpec } from '../types.ts';
import { bool, num, str } from '../types.ts';
import { buildTimelineMarkdown, collect } from './collect.ts';
import { readState, sortNodes } from './store.ts';

export const competitionTools: ToolSpec[] = [
  {
    name: 'comp.sources',
    description: '列出已登记的赛事信息源及其最近采集状态（只读）',
    producesArtifact: false,
    parameters: {},
    async handler(_args, ctx) {
      const state = readState(ctx.workspace.root);
      if (!state.sources.length) {
        return { ok: false, digest: '还没有登记赛事信息源，请先在比赛工作台登记官方页面或粘贴官方原文', error: 'no_source' };
      }
      const lines = state.sources.map((s) => {
        const kindText = s.kind === 'http' ? '官网页面' : '登记原文';
        const status = s.lastStatus ?? 'never';
        return s.name + '(' + kindText + ') ' + status + (s.nodeCount ? ' / ' + s.nodeCount + ' 节点' : '');
      });
      return { ok: true, digest: '共 ' + state.sources.length + ' 个信息源：' + lines.join('；'), data: { sources: state.sources } };
    },
  },
  {
    name: 'comp.collect',
    description: '采集已登记信息源（http 源抓公开页面、local 源用登记正文），抽取带证据的赛程节点；按源隔离失败',
    producesArtifact: false,
    parameters: {
      sourceId: { type: 'string', description: '只采集指定信息源，留空采集全部' },
      withFiles: { type: 'boolean', description: '是否同时下载页面上的规程/名单等附件（最多 5 个）' },
    },
    async handler(args, ctx) {
      const state = readState(ctx.workspace.root);
      if (!state.sources.length) {
        return { ok: false, digest: '没有可采集的信息源，请先在比赛工作台登记', error: 'no_source' };
      }
      const sourceId = str(args, 'sourceId');
      const result = await collect(ctx.workspace.root, { ...(sourceId ? { sourceId } : {}), withFiles: bool(args, 'withFiles', false) });
      const okRuns = result.runs.filter((r) => r.status === 'ok');
      const failed = result.runs.filter((r) => r.status === 'failed');
      const digest = '采集完成：成功 ' + okRuns.length + ' 个源，新增 ' + result.nodes.length + ' 个节点' + (failed.length ? '；失败 ' + failed.length + ' 个源（' + failed.map((f) => f.error ?? '未知错误').join('、') + '）' : '') + (result.attachments.length ? '；下载附件 ' + result.attachments.length + ' 个' : '');
      if (!okRuns.length) return { ok: false, digest, error: 'collect_failed', data: result };
      return { ok: true, digest, data: result };
    },
  },
  {
    name: 'comp.timeline',
    description: '把已抽取节点整理成时间线文稿产物（含来源与原文证据），同时同步结构化时间线数据',
    producesArtifact: true,
    parameters: {
      title: { type: 'string', description: '文稿标题' },
      maxNodes: { type: 'number', description: '最多纳入节点数，默认 40' },
    },
    async handler(args, ctx) {
      const state = readState(ctx.workspace.root);
      if (!state.nodes.length) {
        return { ok: false, digest: '时间线为空：请先采集信息源，或补充登记官方原文后再试', error: 'no_node' };
      }
      const title = str(args, 'title', '赛程时间线');
      const max = num(args, 'maxNodes', 40);
      const capped = { sources: state.sources, nodes: sortNodes(state.nodes).slice(0, max) };
      const markdown = buildTimelineMarkdown(capped);
      const fileName = 'timeline-' + Date.now().toString(36) + '.md';
      writeFileSync(join(ctx.workspace.artifacts, fileName), markdown, 'utf8');
      return {
        ok: true,
        digest: '时间线已生成：' + capped.nodes.length + ' 个节点（' + state.sources.length + ' 个信息源），全部附来源与原文片段 → ' + fileName,
        artifact: { id: 'a-' + fileName, fileName, type: 'timeline', title, version: 1, status: 'ready' },
        citations: capped.nodes.slice(0, 8).map((n) => ({ docId: n.sourceId, docTitle: n.sourceName + ' · ' + (n.date ?? n.dateText), snippet: n.evidence })),
        data: { nodes: capped.nodes.length, sources: state.sources.length, fileName },
      };
    },
  },
];

