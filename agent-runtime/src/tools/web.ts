/** 外部只读抓取：用于公文/竞赛信息引用官方页面；只读、限时、去除脚本与样式 */
import type { ToolSpec } from './types.ts';
import { num, str } from './types.ts';

function plainText(html: string): string {
  return html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s{2,}/g, ' ').trim();
}

export const webTools: ToolSpec[] = [
  {
    name: 'web.fetch',
    description: '抓取公开网页并抽取正文（只读，不提交任何数据），用于引用官方文件与通知原文',
    producesArtifact: false,
    parameters: {
      url: { type: 'string', description: 'http/https 网址', required: true },
      maxChars: { type: 'number', description: '正文最大字符数，默认 4000' },
    },
    async handler(args) {
      const url = str(args, 'url');
      if (!/^https?:\/\//i.test(url)) return { ok: false, digest: '只允许抓取 http/https 公开页面：' + url, error: 'bad_url' };
      const maxChars = num(args, 'maxChars', 4000);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(url, { signal: controller.signal, redirect: 'follow' });
        const html = await res.text();
        const text = plainText(html).slice(0, maxChars);
        if (!res.ok) return { ok: false, digest: '抓取失败：HTTP ' + res.status + ' ' + url, error: 'fetch_failed' };
        const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim() || url;
        return {
          ok: true,
          digest: '已抓取「' + title.slice(0, 40) + '」约 ' + Math.round(text.length / 1000) + ' 千字（只读，不提交数据）',
          data: { url, title, text },
          citations: [{ docId: url, docTitle: title, snippet: text.slice(0, 160) }],
        };
      } catch (err) {
        return { ok: false, digest: '抓取失败：' + (err instanceof Error ? err.message : String(err)), error: 'fetch_failed' };
      } finally {
        clearTimeout(timer);
      }
    },
  },
];
