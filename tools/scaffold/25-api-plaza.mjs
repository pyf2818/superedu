/**
 * 脚手架生成器 25 · 用户广场与设置中心后端（M5）
 * 两条硬规则：
 *  1) 广场作者取服务端推导的演示身份，不信任前端传来的作者字段（避免冒名发布）。
 *  2) 模型密钥只上行不下行：读取只返回掩码，明文写入 0600 文件且不进入任何响应体。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = process.cwd();
const files = [];
const w = (rel, content) => {
  files.push(rel);
  const abs = join(ROOT, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, 'utf8');
};

const R = 'services/api/src/';

/* --------------------------------------------------------------------- plaza.ts */
w(R + 'routes/plaza.ts', `/** 用户广场：发布 / 点赞 / 评论 / 收藏 / 关注；数据落工作区 .data/plaza/state.json */
import type { Router } from '../http/router.ts';
import { asString, asStringArray, readBody, sendJson } from '../http/respond.ts';
import type { PlazaComment } from '../../../../packages/sdk/src/index.ts';
import {
  IDENTITIES, badRole, find, load, me, project, role, save, sendBadRole, type StoredPost,
} from './plaza-store.ts';

export function registerPlazaRoutes(router: Router, workspaceRoot: string): void {
  router.get('/api/v1/plaza/posts', ({ res, query }) => {
    if (badRole(query.get('role'))) return sendBadRole(res);
    const state = load(workspaceRoot);
    const viewer = me(state, role(query.get('role') ?? 'teacher'));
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

  router.get('/api/v1/plaza/me', ({ res, query }) => {
    if (badRole(query.get('role'))) return sendBadRole(res);
    const state = load(workspaceRoot);
    sendJson(res, 200, { me: me(state, role(query.get('role') ?? 'teacher')) });
  });

  router.get('/api/v1/plaza/posts/:id', ({ res, params, query }) => {
    if (badRole(query.get('role'))) return sendBadRole(res);
    const state = load(workspaceRoot);
    const viewer = me(state, role(query.get('role') ?? 'teacher'));
    const post = find(state, params.id ?? '');
    if (!post) {
      sendJson(res, 404, { error: 'not_found', message: '帖子不存在或已删除' });
      return;
    }
    const comments = state.comments.filter((c) => c.postId === post.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    sendJson(res, 200, { post: project(state, post, viewer), comments });
  });

  router.post('/api/v1/plaza/posts', async ({ req, res }) => {
    const body = await readBody(req);
    if (badRole(asString(body.role) || null)) return sendBadRole(res);
    const who = role(asString(body.role));
    const title = asString(body.title).trim();
    const text = asString(body.body).trim();
    const tags = asStringArray(body.tags).map((t) => t.trim()).filter(Boolean).slice(0, 6);
    const visibility = asString(body.visibility) === 'course' ? 'course' : 'public';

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

    const state = load(workspaceRoot);
    const post: StoredPost = {
      id: 'post-' + Date.now().toString(36),
      title,
      body: text,
      tags,
      visibility,
      author: IDENTITIES[who],
      createdAt: new Date().toISOString(),
      likeCount: 0,
      likedBy: [],
      favoriteCount: 0,
      favoritedByMe: false,
      likedByMe: false,
      commentCount: 0,
    };
    state.posts.unshift(post);
    save(workspaceRoot, state);
    sendJson(res, 201, { post: project(state, post, me(state, who)) });
  });

  router.post('/api/v1/plaza/posts/:id/like', async ({ req, res, params }) => {
    const body = await readBody(req);
    if (badRole(asString(body.role) || null)) return sendBadRole(res);
    const who = role(asString(body.role));
    const state = load(workspaceRoot);
    const post = find(state, params.id ?? '');
    if (!post) {
      sendJson(res, 404, { error: 'not_found', message: '帖子不存在' });
      return;
    }
    const viewer = me(state, who);
    post.likedBy ??= [];
    const at = post.likedBy.indexOf(viewer.id);
    if (at >= 0) post.likedBy.splice(at, 1);
    else post.likedBy.push(viewer.id);
    save(workspaceRoot, state);
    sendJson(res, 200, { post: project(state, post, viewer) });
  });

  router.post('/api/v1/plaza/posts/:id/favorite', async ({ req, res, params }) => {
    const body = await readBody(req);
    if (badRole(asString(body.role) || null)) return sendBadRole(res);
    const who = role(asString(body.role));
    const state = load(workspaceRoot);
    const post = find(state, params.id ?? '');
    if (!post) {
      sendJson(res, 404, { error: 'not_found', message: '帖子不存在' });
      return;
    }
    const viewer = me(state, who);
    const at = viewer.favorites.indexOf(post.id);
    if (at >= 0) viewer.favorites.splice(at, 1);
    else viewer.favorites.push(post.id);
    save(workspaceRoot, state);
    sendJson(res, 200, { post: project(state, post, viewer) });
  });

  router.post('/api/v1/plaza/posts/:id/remove', async ({ req, res, params }) => {
    const body = await readBody(req);
    if (badRole(asString(body.role) || null)) return sendBadRole(res);
    const who = role(asString(body.role));
    const state = load(workspaceRoot);
    const post = find(state, params.id ?? '');
    if (!post) {
      sendJson(res, 404, { error: 'not_found', message: '帖子不存在' });
      return;
    }
    const viewer = me(state, who);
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

  router.post('/api/v1/plaza/posts/:id/comments', async ({ req, res, params }) => {
    const body = await readBody(req);
    if (badRole(asString(body.role) || null)) return sendBadRole(res);
    const who = role(asString(body.role));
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
      author: IDENTITIES[who],
      createdAt: new Date().toISOString(),
    };
    state.comments.push(comment);
    save(workspaceRoot, state);
    sendJson(res, 201, { comment, post: project(state, post, me(state, who)) });
  });

  router.post('/api/v1/plaza/users/:id/follow', async ({ req, res, params }) => {
    const body = await readBody(req);
    if (badRole(asString(body.role) || null)) return sendBadRole(res);
    const who = role(asString(body.role));
    const targetId = params.id ?? '';
    if (targetId === IDENTITIES[who].id) {
      sendJson(res, 400, { error: 'self_follow', message: '不能关注自己' });
      return;
    }
    const state = load(workspaceRoot);
    if (!state.posts.some((p) => p.author.id === targetId) && !state.users[targetId]) {
      sendJson(res, 404, { error: 'not_found', message: '该用户不存在' });
      return;
    }
    const viewer = me(state, who);
    const at = viewer.following.indexOf(targetId);
    if (at >= 0) viewer.following.splice(at, 1);
    else viewer.following.push(targetId);
    save(workspaceRoot, state);
    sendJson(res, 200, { me: viewer });
  });
}
`);

console.log('generator 25 (plaza api) done, files: ' + files.length);/* ------------------------------------------------------------------ settings.ts */
w(R + 'routes/settings.ts', `/** 设置中心：外观 / 模型与算力 / 通知 / 隐私与数据；密钥只上行、不下行 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Router } from '../http/router.ts';
import { asString, readBody, sendJson } from '../http/respond.ts';
import type { ModelPref, ModelStatus, ModelTestResult, UserPrefs } from '../../../../packages/sdk/src/index.ts';

type Role = 'teacher' | 'student';

const USER_IDS: Record<Role, string> = { teacher: 'u-teacher-001', student: 'u-student-001' };

function prefsDir(root: string): string {
  const dir = join(root, '.data', 'prefs');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function defaults(role: Role): UserPrefs {
  return {
    role,
    theme: 'system',
    locale: 'zh-CN',
    model: { provider: 'offline-script', model: 'superedu-offline-script', baseUrl: '', hasKey: false, kind: 'remote' },
    notifications: { taskDone: true, approvalNeeded: true, plazaReply: true, competitionDeadline: true },
    privacy: { plazaPublishPublic: true, kbPublicRead: true, sendDiagnostics: false },
    updatedAt: new Date().toISOString(),
  };
}

function readJson<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

function readSecrets(root: string): Record<string, string> {
  return readJson<Record<string, string>>(join(prefsDir(root), 'secrets.json')) ?? {};
}

function writeSecrets(root: string, secrets: Record<string, string>): void {
  const file = join(prefsDir(root), 'secrets.json');
  writeFileSync(file, JSON.stringify(secrets, null, 2), 'utf8');
  try { chmodSync(file, 0o600); } catch { /* Windows 可能不支持，忽略 */ }
}

function mask(key: string): string {
  return key.length <= 8 ? '****' : key.slice(0, 3) + '…' + key.slice(-4);
}

function loadPrefs(root: string, role: Role): UserPrefs {
  const base = defaults(role);
  const raw = readJson<Partial<UserPrefs>>(join(prefsDir(root), USER_IDS[role] + '.json'));
  if (!raw) return base;
  const merged: UserPrefs = {
    ...base,
    ...raw,
    role,
    model: { ...base.model, ...(raw.model ?? {}) },
    notifications: { ...base.notifications, ...(raw.notifications ?? {}) },
    privacy: { ...base.privacy, ...(raw.privacy ?? {}) },
  };
  const key = readSecrets(root)[USER_IDS[role]];
  merged.model.hasKey = Boolean(key);
  if (key) merged.model.keyMasked = mask(key);
  return merged;
}

function savePrefs(root: string, role: Role, prefs: UserPrefs): void {
  const hasKey = Boolean(readSecrets(root)[USER_IDS[role]]);
  const payload = { ...prefs, role, model: { ...prefs.model, hasKey }, updatedAt: new Date().toISOString() };
  writeFileSync(join(prefsDir(root), USER_IDS[role] + '.json'), JSON.stringify(payload, null, 2), 'utf8');
}

function pickTheme(value: string): UserPrefs['theme'] {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

function pickProvider(value: string): ModelPref['provider'] {
  return value === 'openai-compat' || value === 'ollama' || value === 'custom' ? value : 'offline-script';
}

/** 真测：配置不齐就明确 skipped，绝不假装连通；失败把原因原样带回 */
async function probeModel(model: ModelPref, key?: string): Promise<ModelTestResult> {
  if (model.provider === 'offline-script') {
    return { status: 'skipped', detail: '当前为离线脚本模型（未配置外部模型），不做连通性测试：它只验证流程，不产生教学结论。' };
  }
  if (!model.baseUrl) return { status: 'skipped', detail: '未填写接口地址（baseUrl），无法测试连通性。' };
  if (!key) return { status: 'skipped', detail: '未保存密钥：本机自建模型（如 Ollama）可留空；云服务需先保存密钥再测试。' };

  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(model.baseUrl.replace(/\\/+$/, '') + '/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: model.model || 'default', messages: [{ role: 'user', content: 'ping' }], max_tokens: 1, stream: false }),
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) return { status: 'failed', detail: 'HTTP ' + res.status + '：' + (await res.text()).slice(0, 200), latencyMs };
    await res.text();
    return { status: 'ok', detail: '连通性正常：模型返回了 1 token 探针结果。', latencyMs };
  } catch (err) {
    return { status: 'failed', detail: err instanceof Error ? err.message : String(err), latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

/** 未传 role 视为教师；非法值直接 400，避免静默串号 */
function sendBadRole(res: ServerResponse): void {
  sendJson(res, 400, { error: 'bad_role', message: 'role 只能是 teacher 或 student' });
}

function badRole(value: string | null): boolean {
  return value !== null && value !== '' && value !== 'teacher' && value !== 'student';
}

/** 状态两段式：有没有保存过外部模型档案 / 保存的档案有没有生效；不含密钥任何信息 */
function buildStatus(
  workspaceRoot: string,
  role: Role,
  activeModelLabel: () => string,
  profileApplied: () => boolean,
): ModelStatus {
  const model = loadPrefs(workspaceRoot, role).model;
  const savedProfile = model.provider !== 'offline-script' && model.baseUrl.length > 0;
  const applied = profileApplied();
  const hint = !savedProfile
    ? '尚未保存外部模型配置，当前使用离线脚本模型：只验证流程，不产生教学结论。'
    : applied
      ? '当前生效模型来自工作区保存的配置或环境变量。'
      : '保存的配置尚未生效：重启后端服务（npm run dev:api）后由启动流程读取并注入。';
  return { activeLabel: activeModelLabel(), applied, savedProfile, hint };
}

export function registerSettingsRoutes(
  router: Router,
  workspaceRoot: string,
  activeModelLabel: () => string,
  profileApplied: () => boolean,
): void {
  router.get('/api/v1/settings/prefs', ({ res, query }) => {
    if (badRole(query.get('role'))) return sendBadRole(res);
    const role = (query.get('role') === 'student' ? 'student' : 'teacher') as Role;
    sendJson(res, 200, {
      prefs: loadPrefs(workspaceRoot, role),
      status: buildStatus(workspaceRoot, role, activeModelLabel, profileApplied),
    });
  });

  router.post('/api/v1/settings/prefs', async ({ req, res }) => {
    const body = await readBody(req);
    if (badRole(asString(body.role) || null)) return sendBadRole(res);
    const role = (asString(body.role) === 'student' ? 'student' : 'teacher') as Role;
    const patch = (body.patch ?? {}) as Partial<UserPrefs>;
    if (patch.theme !== undefined && !['system', 'light', 'dark'].includes(String(patch.theme))) {
      sendJson(res, 400, { error: 'bad_theme', message: 'theme 只能是 system / light / dark' });
      return;
    }
    const current = loadPrefs(workspaceRoot, role);
    const next: UserPrefs = {
      ...current,
      theme: patch.theme ? pickTheme(String(patch.theme)) : current.theme,
      locale: patch.locale === 'en-US' ? 'en-US' : 'zh-CN',
      model: patch.model
        ? { ...current.model, ...patch.model, provider: pickProvider(String(patch.model.provider ?? current.model.provider)) }
        : current.model,
      notifications: { ...current.notifications, ...(patch.notifications ?? {}) },
      privacy: { ...current.privacy, ...(patch.privacy ?? {}) },
      updatedAt: new Date().toISOString(),
    };
    savePrefs(workspaceRoot, role, next);
    sendJson(res, 200, {
      prefs: loadPrefs(workspaceRoot, role),
      status: buildStatus(workspaceRoot, role, activeModelLabel, profileApplied),
    });
  });

  router.post('/api/v1/settings/model-key', async ({ req, res }) => {
    const body = await readBody(req);
    if (badRole(asString(body.role) || null)) return sendBadRole(res);
    const role = (asString(body.role) === 'student' ? 'student' : 'teacher') as Role;
    const secrets = readSecrets(workspaceRoot);
    const userId = USER_IDS[role];

    if (asString(body.action, 'set') === 'clear') {
      delete secrets[userId];
      writeSecrets(workspaceRoot, secrets);
      sendJson(res, 200, {
        model: loadPrefs(workspaceRoot, role).model,
        status: buildStatus(workspaceRoot, role, activeModelLabel, profileApplied),
      });
      return;
    }

    const key = asString(body.apiKey).trim();
    if (key.length < 8) {
      sendJson(res, 400, { error: 'bad_key', message: '密钥长度不足 8 位，请检查是否复制完整' });
      return;
    }
    if (/\\s/.test(key)) {
      sendJson(res, 400, { error: 'bad_key', message: '密钥中不应包含空格或换行' });
      return;
    }
    secrets[userId] = key;
    writeSecrets(workspaceRoot, secrets);
    sendJson(res, 200, {
      model: loadPrefs(workspaceRoot, role).model,
      status: buildStatus(workspaceRoot, role, activeModelLabel, profileApplied),
    });
  });

  router.post('/api/v1/settings/model-test', async ({ req, res }) => {
    const body = await readBody(req);
    if (badRole(asString(body.role) || null)) return sendBadRole(res);
    const role = (asString(body.role) === 'student' ? 'student' : 'teacher') as Role;
    const prefs = loadPrefs(workspaceRoot, role);
    // 支持“先测后存”：请求体里带了配置就用请求体，缺省回落到已保存偏好
    const probe: ModelPref = {
      ...prefs.model,
      provider: body.provider ? pickProvider(String(body.provider)) : prefs.model.provider,
      model: asString(body.model, prefs.model.model),
      baseUrl: asString(body.baseUrl, prefs.model.baseUrl),
      kind: asString(body.kind) === 'local' ? 'local' : prefs.model.kind,
    };
    const savedKey = readSecrets(workspaceRoot)[USER_IDS[role]];
    // 本机模型（Ollama 等）不校验 Authorization，允许无密钥探测；云服务无密钥则如实 skipped
    const effectiveKey = savedKey ?? (probe.provider === 'ollama' ? 'ollama-local' : undefined);
    const result = await probeModel(probe, effectiveKey);
    sendJson(res, 200, { result });
  });
}
`);

/* --------------------------------------------------------------- model-profile.ts */
w(R + 'model-profile.ts', `/** 启动期模型配置：把工作区保存的模型档案注入运行时环境（环境变量优先） */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

interface SavedModelProfile {
  provider?: string;
  model?: string;
  baseUrl?: string;
  kind?: 'remote' | 'local';
}

function readJson<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function loadSavedModelEnv(workspaceRoot: string): Record<string, string> {
  const dir = join(workspaceRoot, '.data', 'prefs');
  const env: Record<string, string> = {};
  const teacher = readJson<{ model?: SavedModelProfile }>(join(dir, 'u-teacher-001.json'));
  const student = readJson<{ model?: SavedModelProfile }>(join(dir, 'u-student-001.json'));
  const prefs = teacher ?? student;
  const model = prefs?.model;
  if (!model || model.provider === 'offline-script') return env;

  if (model.baseUrl) env.SUPEREDU_MODEL_BASE_URL = model.baseUrl;
  if (model.model) env.SUPEREDU_MODEL_NAME = model.model;
  if (model.kind === 'local') env.SUPEREDU_MODEL_KIND = 'local';

  const secrets = readJson<Record<string, string>>(join(dir, 'secrets.json'));
  const key = secrets?.['u-teacher-001'] ?? secrets?.['u-student-001'];
  if (key) env.SUPEREDU_MODEL_API_KEY = key;
  return env;
}

export function savedProfileApplied(workspaceRoot: string, env: Record<string, string | undefined>): boolean {
  const saved = loadSavedModelEnv(workspaceRoot);
  const active = env.SUPEREDU_MODEL_BASE_URL ?? '';
  return Boolean(active) && active === saved.SUPEREDU_MODEL_BASE_URL;
}
`);

console.log('generator 25 (settings api + model profile) done, files: ' + files.length);