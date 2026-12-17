/**
 * 广场作品：交互式 HTML 的沙箱预览 + 一键 Fork 到工作台。
 *
 * 安全口径：作品是别人写的 HTML，一律当不可信输入。
 * 预览走 CSP sandbox（不含 allow-same-origin，内容落在 opaque origin 里），
 * 外加 default-src 'none' 掐断一切外部请求；Fork 只把源码复制到本人产物目录，不执行。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Router } from '../http/router.ts';
import type { Identity } from '../auth/service.ts';
import { sendJson, sendText } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import { find, load, save, MAX_WORK_BYTES, type PlazaFork, type StoredPost } from './plaza-store.ts';
import { viewerOf } from './plaza-identity.ts';

export type WorkspacePicker = (identity: Identity | null) => string;

/** 作品沙箱策略：可执行脚本但拿不到同源能力，禁止表单外发、禁止被嵌套 */
const WORK_CSP = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "script-src 'unsafe-inline'",
  "img-src data:",
  "font-src data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join('; ');

function requireWork(post: StoredPost | undefined, res: Parameters<typeof sendJson>[0]): StoredPost | null {
  if (!post) {
    sendJson(res, 404, { error: 'not_found', message: '帖子不存在' });
    return null;
  }
  if (!post.work) {
    sendJson(res, 400, { error: 'not_a_work', message: '这条帖子不是交互式作品，没有可预览的内容' });
    return null;
  }
  return post;
}

/** 文件名安全化：去掉路径非法字符与控制字符，其余（含中文）保留，避免乱码文件名 */
export function safeFileName(raw: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\p{Cc}/gu, '')
    .replace(/\s+/g, '-')
    .replace(/^[.-]+/, '')
    .slice(0, 40);
  return cleaned || 'work';
}

export function registerPlazaWorkRoutes(router: Router, workspaceRoot: string, rootFor: WorkspacePicker): void {
  // 沙箱预览：直接下发 HTML，靠响应头把内容关进沙箱
  router.get('/api/v1/plaza/posts/:id/preview', ({ res, params, identity }) => {
    if (!identity) {
      sendJson(res, 401, { error: 'unauthenticated', message: '会话缺失或已过期，请重新登录' });
      return;
    }
    const state = load(workspaceRoot);
    const post = requireWork(find(state, params.id ?? ''), res);
    if (!post?.work) return;
    sendText(res, 200, post.work.html, 'text/html; charset=utf-8', {
      'Content-Security-Policy': WORK_CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    });
  });

  // 一键 Fork：把作品源码复制进本人工作区的产物目录，原样保留、不执行
  router.post('/api/v1/plaza/posts/:id/fork', ({ res, params, identity }) => {
    const scope = scopedOrReject(identity, res, { role: null });
    if (!scope) return;
    const viewerRef = viewerOf(scope.identity, res);
    if (!viewerRef) return;
    const state = load(workspaceRoot);
    const post = requireWork(find(state, params.id ?? ''), res);
    if (!post?.work) return;

    const html = post.work.html;
    const bytes = Buffer.byteLength(html, 'utf8');
    if (bytes > MAX_WORK_BYTES) {
      sendJson(res, 400, { error: 'work_too_large', message: '作品体积超过 256KB，无法 Fork' });
      return;
    }

    const stamp = Date.now().toString(36);
    const artifactName = 'fork-' + safeFileName(post.title) + '-' + stamp + '.html';
    const dir = join(rootFor(scope.identity), 'artifacts');
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, artifactName), withAttribution(html, post, viewerRef.name), 'utf8');
    } catch (err) {
      console.error('[plaza-work] fork write failed', err);
      sendJson(res, 500, { error: 'fork_write_failed', message: '写入工作区失败，请稍后重试' });
      return;
    }

    const fork: PlazaFork = {
      id: 'fork-' + stamp,
      postId: post.id,
      postTitle: post.title,
      authorId: post.author.id,
      authorName: post.author.name,
      forkerId: viewerRef.id,
      forkerName: viewerRef.name,
      artifactName,
      bytes,
      at: Date.now(),
    };
    state.forks.unshift(fork);
    save(workspaceRoot, state);

    sendJson(res, 201, {
      fork: {
        forkId: fork.id,
        postId: fork.postId,
        postTitle: fork.postTitle,
        authorName: fork.authorName,
        artifactName: fork.artifactName,
        bytes: fork.bytes,
        forkedAt: fork.at,
      },
      note: '已复制到你的工作区产物目录（' + artifactName + '），源码原样保留、未执行；请按授权范围使用并注明来源。',
    });
  });

  // 我的 Fork 记录：只回自己复制过的
  router.get('/api/v1/plaza/forks', ({ res, identity }) => {
    if (!identity) {
      sendJson(res, 401, { error: 'unauthenticated', message: '会话缺失或已过期，请重新登录' });
      return;
    }
    const state = load(workspaceRoot);
    const items = state.forks
      .filter((f) => f.forkerId === identity.userId)
      .map((f) => ({
        forkId: f.id,
        postId: f.postId,
        postTitle: f.postTitle,
        authorName: f.authorName,
        artifactName: f.artifactName,
        bytes: f.bytes,
        forkedAt: f.at,
      }));
    sendJson(res, 200, { items, count: items.length });
  });
}

/**
 * 附上来源头：广场约定要求引用他人内容注明来源，Fork 出来的文件自带出处，
 * 免得二次传播后没人知道原帖是谁的。
 */
function commentSafe(text: string): string {
  return String(text).replace(/[\r\n]+/g, ' ').replace(/--/g, '—').replace(/>/g, '＞').slice(0, 120);
}

function withAttribution(html: string, post: StoredPost, forkerName: string): string {
  const note = [
    '<!--',
    '  来源：教学工作站用户广场 · 《' + commentSafe(post.title) + '》',
    '  原作者：' + commentSafe(post.author.name) + (post.author.subLabel ? '（' + commentSafe(post.author.subLabel) + '）' : ''),
    '  Fork 人：' + commentSafe(forkerName) + ' · ' + new Date().toISOString(),
    '  说明：源码原样复制，未执行；使用前请确认已获授权。',
    '-->',
  ].join('\n');
  return note + '\n' + html;
}
