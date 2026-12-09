/**
 * 脚手架生成器 27 · 用户广场与设置中心视图（教师端 + 学生端）（M5）
 * 视图只做编排：取数、筛选、把事件转成 SDK 调用，渲染交给 packages/ui 的共享组件。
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

/** 两端共用的广场视图脚本：只有 role 与文案不同 */
function plazaView(role, title, subtitle, extra) {
  return `<!-- ${title}：发布 / 点赞 / 评论 / 收藏 / 关注；筛选只作用于列表，不改动数据 -->
<template>
  <AppPage :title="'${title}'" :subtitle="'${subtitle}'">
    <div class="cols">
      <div class="main">
        <PostComposer :busy="busy" @submit="publish" />
        <div class="filters">
          <input v-model="keyword" class="filters__input" placeholder="搜索标题或正文" @keyup.enter="reload" />
          <AppButton size="sm" variant="outline" @click="reload">搜索</AppButton>
          <AppButton size="sm" :variant="onlyFavorites ? 'primary' : 'outline'" @click="toggleFavorites">我的收藏</AppButton>
          <AppButton size="sm" :variant="onlyFollowing ? 'primary' : 'outline'" @click="toggleFollowing">我关注的</AppButton>
          <span v-for="t in tags" :key="t" class="tag" :class="{ 'tag--on': activeTag === t }" @click="pickTag(t)">{{ t }}</span>
        </div>
        <p v-if="message" class="hint">{{ message }}</p>
        <p v-if="!posts.length" class="hint">没有匹配的内容。可以换个关键词，或清空筛选后再看。</p>
        <PostCard v-for="p in posts" :key="p.id" :post="p" :comments="commentsMap[p.id]" :busy="busy"
          @like="act('like', p.id)" @favorite="act('favorite', p.id)" @follow="follow(p.author.id)"
          @load-comments="loadComments(p.id)" @comment="(c) => comment(p.id, c)" />
      </div>
      <aside class="side">
        <AppCard title="我在广场">
          <p class="hint">{{ me.name }} · {{ me.role === 'teacher' ? '教师' : '学生' }}</p>
          <p class="hint">关注 {{ me.following.length }} 人 · 收藏 {{ me.favorites.length }} 条</p>
          <p class="hint">${extra}</p>
        </AppCard>
        <AppCard title="广场约定">
          <p class="hint">1. 学术讨论优先，教学资料请走知识库共享。</p>
          <p class="hint">2. 不发布学生个人信息、未公开赛题与内部材料。</p>
          <p class="hint">3. 引用他人内容请注明来源与授权。</p>
        </AppCard>
      </aside>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { AppButton, AppCard, AppPage, PostCard, PostComposer } from '@superedu/ui';
import {
  addPlazaComment, createPlazaPost, fetchPlazaPost, fetchPlazaPosts, togglePlazaFavorite,
  togglePlazaFollow, togglePlazaLike, type PlazaComment, type PlazaMe, type PlazaPost,
} from '@superedu/sdk';

const ROLE = '${role}' as const;
const posts = ref<PlazaPost[]>([]);
const tags = ref<string[]>([]);
const me = ref<PlazaMe>({ id: '', name: '我', role: ROLE, following: [], favorites: [] });
const commentsMap = reactive<Record<string, PlazaComment[]>>({});
const busy = ref(false);
const message = ref('');
const keyword = ref('');
const activeTag = ref('');
const onlyFavorites = ref(false);
const onlyFollowing = ref(false);

async function reload(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchPlazaPosts({
      role: ROLE, q: keyword.value.trim(), tag: activeTag.value,
      onlyFavorites: onlyFavorites.value, onlyFollowing: onlyFollowing.value,
    });
    posts.value = data.items;
    tags.value = data.tags;
    me.value = data.me;
    message.value = '';
  } catch (err) {
    message.value = '加载失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function publish(payload: { title: string; body: string; tags: string[]; visibility: 'public' | 'course' }): Promise<void> {
  busy.value = true;
  try {
    await createPlazaPost({ role: ROLE, ...payload });
    message.value = '已发布';
    await reload();
  } catch (err) {
    message.value = '发布失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function act(kind: 'like' | 'favorite', id: string): Promise<void> {
  const call = kind === 'like' ? togglePlazaLike : togglePlazaFavorite;
  const res = await call(id, ROLE);
  const idx = posts.value.findIndex((p) => p.id === id);
  if (idx >= 0) posts.value[idx] = res.post;
}

async function follow(userId: string): Promise<void> {
  if (userId === me.value.id) {
    message.value = '不能关注自己';
    return;
  }
  const res = await togglePlazaFollow(userId, ROLE);
  me.value = res.me;
  message.value = me.value.following.includes(userId) ? '已关注' : '已取消关注';
}

async function loadComments(id: string): Promise<void> {
  const detail = await fetchPlazaPost(id, ROLE);
  commentsMap[id] = detail.comments;
}

async function comment(id: string, payload: { body: string; parentId?: string }): Promise<void> {
  if (payload.body.trim().length < 2) {
    message.value = '评论至少 2 个字';
    return;
  }
  await addPlazaComment({ postId: id, role: ROLE, body: payload.body.trim(), parentId: payload.parentId });
  await loadComments(id);
  const idx = posts.value.findIndex((p) => p.id === id);
  if (idx >= 0) posts.value[idx] = { ...posts.value[idx]!, commentCount: (commentsMap[id] ?? []).length };
  message.value = '已评论';
}

function pickTag(tag: string): void {
  activeTag.value = activeTag.value === tag ? '' : tag;
  void reload();
}

function toggleFavorites(): void {
  onlyFavorites.value = !onlyFavorites.value;
  if (onlyFavorites.value) onlyFollowing.value = false;
  void reload();
}

function toggleFollowing(): void {
  onlyFollowing.value = !onlyFollowing.value;
  if (onlyFollowing.value) onlyFavorites.value = false;
  void reload();
}

onMounted(reload);
</script>

<style scoped>
.cols { display: grid; grid-template-columns: minmax(0, 2fr) minmax(240px, 1fr); gap: var(--space-3); }
@media (max-width: 960px) { .cols { grid-template-columns: minmax(0, 1fr); } }
.main { display: grid; gap: var(--space-3); align-content: start; }
.side { display: grid; gap: var(--space-3); align-content: start; }
.filters { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.filters__input { flex: 1; min-width: 180px; padding: var(--space-2); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); font-size: var(--font-size-sm); }
.tag { padding: 2px 8px; border-radius: 999px; border: 1px solid var(--color-border);
  font-size: var(--font-size-xs); color: var(--color-text-secondary); cursor: pointer; }
.tag--on { border-color: var(--color-primary); color: var(--color-primary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
`;
}

w('apps/teacher-web/src/features/plaza/PlazaView.vue', plazaView(
  'teacher', '用户广场', '教学经验、备课资源与赛事交流；关注同行的公开分享', '发布的资源请同时登记到知识库，方便学生检索到。',
));
w('apps/student-web/src/features/plaza/PlazaView.vue', plazaView(
  'student', '用户广场', '提问、讨论与学习资料分享；只检索教师公开的内容', '提问建议写清课程、进度和已尝试的做法，便于同学与老师回复。',
));

console.log('generator 27 (plaza views) done, files: ' + files.length);/** 两端共用的设置视图：外观走本地即时生效，其余配置落服务端偏好 */
function settingsView(role, title, subtitle) {
  return `<!-- ${title}：设置中心。主题本地即时生效并同步到账户偏好；密钥只上行 -->
<template>
  <AppPage :title="'${title}'" :subtitle="'${subtitle}'">
    <p v-if="message" class="hint">{{ message }}</p>
    <SettingsSections v-if="prefs" :prefs="prefs" :status="status" :theme-mode="mode" :resolved="resolved"
      :busy="busy" :test-text="testText" @theme="applyTheme" @save="save" @key="key" @test="test" />
    <p v-else class="hint">正在读取设置…</p>
    <AppCard title="账号信息">
      <p class="hint">当前角色：{{ prefs?.role === 'teacher' ? '教师' : '学生' }}（演示身份，接入统一认证后由登录态提供）</p>
      <p class="hint">最近保存：{{ prefs?.updatedAt?.slice(0, 16).replace('T', ' ') ?? '-' }}</p>
    </AppCard>
  </AppPage>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { AppCard, AppPage, SettingsSections, useTheme } from '@superedu/ui';
import {
  fetchPrefs, savePrefs, setModelKey, testModel,
  type ModelStatus, type SettingsPatch, type UserPrefs,
} from '@superedu/sdk';

const ROLE = '${role}' as const;
const { mode, resolved, setMode } = useTheme();
const prefs = ref<UserPrefs | null>(null);
const status = ref<ModelStatus>({ activeLabel: '-', applied: true, savedProfile: false, hint: '' });
const busy = ref(false);
const message = ref('');
const testText = ref('');

async function load(): Promise<void> {
  const data = await fetchPrefs(ROLE);
  prefs.value = data.prefs;
  status.value = data.status;
}

onMounted(() => { load().catch((err: Error) => { message.value = '读取设置失败：' + err.message; }); });

async function applyTheme(next: 'system' | 'light' | 'dark'): Promise<void> {
  setMode(next);
  await save({ theme: next });
}

async function save(patch: SettingsPatch): Promise<void> {
  busy.value = true;
  try {
    const data = await savePrefs(ROLE, patch);
    prefs.value = data.prefs;
    status.value = data.status;
    message.value = '已保存';
  } catch (err) {
    message.value = '保存失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function key(payload: { action: 'set' | 'clear'; apiKey?: string }): Promise<void> {
  busy.value = true;
  try {
    const data = await setModelKey(ROLE, payload.action, payload.apiKey);
    if (prefs.value) prefs.value = { ...prefs.value, model: data.model };
    status.value = data.status;
    message.value = payload.action === 'set' ? '密钥已保存（界面只显示掩码）' : '密钥已删除';
  } catch (err) {
    message.value = '密钥操作失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function test(): Promise<void> {
  busy.value = true;
  testText.value = '正在测试…';
  try {
    const data = await testModel(ROLE);
    testText.value = data.result.status + ' · ' + data.result.detail + (data.result.latencyMs !== undefined ? '（' + data.result.latencyMs + 'ms）' : '');
  } catch (err) {
    testText.value = '测试失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-bottom: var(--space-2); }
</style>
`;
}

w('apps/teacher-web/src/features/settings/SettingsView.vue', settingsView(
  'teacher', '设置中心', '外观、模型与算力、通知与隐私；影响教师端全部工作台',
));
w('apps/student-web/src/features/settings/SettingsView.vue', settingsView(
  'student', '设置中心', '外观、模型与算力、通知与隐私；影响学生端全部学习页',
));

console.log('generator 27 done, files: ' + files.length);