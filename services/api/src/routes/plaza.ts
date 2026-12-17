/** 用户广场：发布 / 点赞 / 评论 / 收藏 / 关注；数据落工作区 .data/plaza/state.json
 * 身份口径：作者/点赞人/收藏人一律取会话身份，请求里带的 role 只能与会话一致 */
import type { Router } from '../http/router.ts';
import { asString, asStringArray, readBody, sendJson } from '../http/respond.ts';
import { scopedOrReject } from '../http/identity.ts';
import type { PlazaComment } from '../../../../packages/sdk/src/index.ts';
import { find, load, me, project, save, MAX_WORK_BYTES, type StoredPost } from './plaza-store.ts';
import { authorOf, viewerOf } from './plaza-identity.ts';

export function registerPlazaRoutes(router: Router, workspaceRoot: string): void {
  router.get('/api/v1/plaza/posts', ({ res, query, identity }) => {
    const scope = scopedOrReject(identity, res, { role: query.get('role') });
    if (!scope) return;
    const viewerRef = viewerOf(scope.identity, res);
    if (!viewerRef) return;
    const state = load(workspaceRoot);
    const viewer = me(state, viewerRef); void viewer;
    const tag = query.get('tag') ?? '';
    const text = (query.get('q') ?? '').trim().toLowerCase();
    const authorId = query.get('authorId') ?? '';
    const onlyFavorites = query.get('onlyFavorites') === '1';
    const onlyFollowing = query.get('onlyFollowing') === '1';

    const items = state.posts
      .filter((p) => (onlyFavorites ? viewer.favorites.includes(p.id) : true))
      .filter((p) => (onlyFollowing ? viewer.following.includes(p.author.id) : true))
      .filter((p) => (authorId ? p.author.id === authorId : true))
      .filter((p) => (tag ? p.tags.includes(tag) : true))
      .filter((p) => (text ? (p.title + ' ' + p.body).toLowerCase().includes(text) : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => project(state, p, viewer));

    const tags = Array.from(new Set(state.posts.flatMap((p) => p.tags))).slice(0, 20);
    sendJson(res, 200, { items, tags, me: viewer });
  });

  router.get('/api/v1/plaza/me', ({ res, query, identity }) => {
    const scope = scopedOrReject(identity, res, { role: query.get('role') });
    if (!scope) return;
    const viewerRef = viewerOf(scope.identity, res);
    if (!viewerRef) return;
    const state = load(workspaceRoot);
    sendJson(res, 200, { me: me(state, viewerRef) });
  });

  router.get('/api/v1/plaza/posts/:id', ({ res, params, query, identity }) => {
    const scope = scopedOrReject(identity, res, { role: query.get('role') });
    if (!scope) return;
    const viewerRef = viewerOf(scope.identity, res);
    if (!viewerRef) return;
    const state = load(workspaceRoot);
    const viewer = me(state, viewerRef);
    const post = find(state, params.id ?? '');
    if (!post) {
      sendJson(res, 404, { error: 'not_found', message: '帖子不存在或已删除' });
      return;
    }
    const comments = state.comments.filter((c) => c.postId === post.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    sendJson(res, 200, { post: project(state, post, viewer), comments });
  });

  router.post('/api/v1/plaza/posts', async ({ req, res, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const viewerRef = viewerOf(scope.identity, res);
    if (!viewerRef) return;
    const title = asString(body.title).trim();
    const text = asString(body.body).trim();
    const tags = asStringArray(body.tags).map((t) => t.trim()).filter(Boolean).slice(0, 6);
    const visibility = asString(body.visibility) === 'course' ? 'course' : 'public';
    // 作品正文：给了就算交互式作品。校验只看体积与基本形态，安全由沙箱头兜住
    const workHtml = asString(body.workHtml).trim();
    // 配图：内联 data URL，本地直接入库；只收图片类型，最多 6 张、合计约 3MB
    const imageUrls = asStringArray(body.images)
      .filter((u) => /^data:image\/(png|jpeg|jpg|gif|webp|bmp);base64,/i.test(u))
      .slice(0, 6);
    const imageBytes = imageUrls.reduce((n, u) => n + u.length, 0);

    if (title.length < 4) {
      sendJson(res, 400, { error: 'bad_title', message: '标题至少 4 个字，便于他人检索' });
      return;
    }
    if (text.length < 10) {
      sendJson(res, 400, { error: 'bad_body', message: '正文至少 10 个字；只写标题的帖子没有讨论价值' });
      return;
    }
    if (text.length > 8000) {
      sendJson(res, 400, { error: 'body_too_long', message: '正文超过 8000 字，请拆成多条或改用知识库文档' });
      return;
    }
    if (workHtml.length > 0) {
      const bytes = Buffer.byteLength(workHtml, 'utf8');
      if (bytes > MAX_WORK_BYTES) {
        sendJson(res, 400, { error: 'work_too_large', message: '作品正文超过 256KB，请精简后再发布' });
        return;
      }
      if (!/<[a-z!]/i.test(workHtml)) {
        sendJson(res, 400, { error: 'bad_work', message: '作品正文看起来不是 HTML，无法沙箱预览' });
        return;
      }
    }

    if (imageBytes > 3 * 1024 * 1024) {
      sendJson(res, 400, { error: 'image_too_large', message: '配图合计约 2MB 以上，请压缩后再发布' });
      return;
    }

    const state = load(workspaceRoot);
    const post: StoredPost = {
      id: 'post-' + Date.now().toString(36),
      title,
      body: text,
      tags,
      visibility,
      author: authorOf(viewerRef),
      createdAt: new Date().toISOString(),
      likeCount: 0,
      likedBy: [],
      favoriteCount: 0,
      favoritedByMe: false,
      likedByMe: false,
      commentCount: 0,
      ...(workHtml.length > 0
        ? { work: { kind: 'html' as const, html: workHtml, bytes: Buffer.byteLength(workHtml, 'utf8') } }
        : {}),
      ...(imageUrls.length > 0
        ? { images: imageUrls.map((url, i) => ({ id: 'img-' + (i + 1), name: '图片 ' + (i + 1), url })) }
        : {}),
    };
    state.posts.unshift(post);
    save(workspaceRoot, state);
    sendJson(res, 201, { post: project(state, post, me(state, viewerRef)) });
  });

  router.post('/api/v1/plaza/posts/:id/like', async ({ req, res, params, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const viewerRef = viewerOf(scope.identity, res);
    if (!viewerRef) return;
    const state = load(workspaceRoot);
    const post = find(state, params.id ?? '');
    if (!post) {
      sendJson(res, 404, { error: 'not_found', message: '帖子不存在' });
      return;
    }
    const viewer = me(state, viewerRef);
    post.likedBy ??= [];
    const at = post.likedBy.indexOf(viewer.id);
    if (at >= 0) post.likedBy.splice(at, 1);
    else post.likedBy.push(viewer.id);
    save(workspaceRoot, state);
    sendJson(res, 200, { post: project(state, post, viewer) });
  });

  router.post('/api/v1/plaza/posts/:id/favorite', async ({ req, res, params, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const viewerRef = viewerOf(scope.identity, res);
    if (!viewerRef) return;
    const state = load(workspaceRoot);
    const post = find(state, params.id ?? '');
    if (!post) {
      sendJson(res, 404, { error: 'not_found', message: '帖子不存在' });
      return;
    }
    const viewer = me(state, viewerRef);
    const at = viewer.favorites.indexOf(post.id);
    if (at >= 0) viewer.favorites.splice(at, 1);
    else viewer.favorites.push(post.id);
    save(workspaceRoot, state);
    sendJson(res, 200, { post: project(state, post, viewer) });
  });

  router.post('/api/v1/plaza/posts/:id/remove', async ({ req, res, params, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const viewerRef = viewerOf(scope.identity, res);
    if (!viewerRef) return;
    const state = load(workspaceRoot);
    const post = find(state, params.id ?? '');
    if (!post) {
      sendJson(res, 404, { error: 'not_found', message: '帖子不存在' });
      return;
    }
    const viewer = me(state, viewerRef);
    // 只有作者本人能撤回；平台公告（org）不可撤回，避免误删规则说明
    if (post.author.id !== viewer.id) {
      sendJson(res, 403, { error: 'forbidden', message: '只能撤回自己发布的内容' });
      return;
    }
    state.posts = state.posts.filter((p) => p.id !== post.id);
    state.comments = state.comments.filter((c) => c.postId !== post.id);
    // 撤回后同步清理所有人的收藏，避免收藏列表里留下死链
    for (const user of Object.values(state.users)) user.favorites = user.favorites.filter((id) => id !== post.id);
    save(workspaceRoot, state);
    sendJson(res, 200, { removed: true, postId: post.id });
  });

  router.post('/api/v1/plaza/posts/:id/comments', async ({ req, res, params, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const viewerRef = viewerOf(scope.identity, res);
    if (!viewerRef) return;
    const text = asString(body.body).trim();
    if (text.length < 2) {
      sendJson(res, 400, { error: 'bad_comment', message: '评论至少 2 个字' });
      return;
    }
    if (text.length > 1200) {
      sendJson(res, 400, { error: 'comment_too_long', message: '评论超过 1200 字，请改为发帖' });
      return;
    }
    const state = load(workspaceRoot);
    const post = find(state, params.id ?? '');
    if (!post) {
      sendJson(res, 404, { error: 'not_found', message: '帖子不存在' });
      return;
    }
    const parentId = asString(body.parentId);
    if (parentId && !state.comments.some((c) => c.id === parentId && c.postId === post.id)) {
      sendJson(res, 400, { error: 'bad_parent', message: '被回复的评论不存在' });
      return;
    }
    const comment: PlazaComment = {
      id: 'cm-' + Date.now().toString(36),
      postId: post.id,
      ...(parentId ? { parentId } : {}),
      body: text,
      author: authorOf(viewerRef),
      createdAt: new Date().toISOString(),
    };
    state.comments.push(comment);
    save(workspaceRoot, state);
    sendJson(res, 201, { comment, post: project(state, post, me(state, viewerRef)) });
  });

  router.post('/api/v1/plaza/users/:id/follow', async ({ req, res, params, identity }) => {
    const body = await readBody(req);
    const scope = scopedOrReject(identity, res, { role: asString(body.role) || null });
    if (!scope) return;
    const viewerRef = viewerOf(scope.identity, res);
    if (!viewerRef) return;
    const targetId = params.id ?? '';
    if (targetId === authorOf(viewerRef).id) {
      sendJson(res, 400, { error: 'self_follow', message: '不能关注自己' });
      return;
    }
    const state = load(workspaceRoot);
    if (!state.posts.some((p) => p.author.id === targetId) && !state.users[targetId]) {
      sendJson(res, 404, { error: 'not_found', message: '该用户不存在' });
      return;
    }
    const viewer = me(state, viewerRef);
    const at = viewer.following.indexOf(targetId);
    if (at >= 0) viewer.following.splice(at, 1);
    else viewer.following.push(targetId);
    save(workspaceRoot, state);
    sendJson(res, 200, { me: viewer });
  });
}
