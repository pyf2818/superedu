<!-- 用户广场：发布 / 点赞 / 评论 / 收藏 / 关注；筛选只作用于列表，不改动数据 -->
<template>
  <AppPage :title="'用户广场'" :subtitle="'提问、讨论与学习资料分享；师生共用，老师与同学发的内容都在这里'">
    <div class="cols">
      <div class="main">
        <PostComposer ref="composer" :busy="busy" @submit="publish" />
        <div class="filters">
          <input v-model="keyword" class="filters__input" placeholder="搜索标题或正文" @keyup.enter="reload" />
          <AppButton size="sm" variant="outline" @click="reload">搜索</AppButton>
          <AppButton size="sm" :variant="onlyFavorites ? 'primary' : 'outline'" @click="toggleFavorites">我的收藏</AppButton>
          <AppButton size="sm" :variant="onlyFollowing ? 'primary' : 'outline'" @click="toggleFollowing">我关注的</AppButton>
          <span v-for="t in tags" :key="t" class="tag" :class="{ 'tag--on': activeTag === t }" @click="pickTag(t)">{{ t }}</span>
        </div>
        <p v-if="message" class="hint">{{ message }}</p>
        <ReportDialog
          :open="Boolean(reportTarget)"
          :target-title="reportTarget?.title ?? ''"
          :busy="busy"
          @submit="submitReport"
          @cancel="reportTarget = null"
        />
        <PostDetailDialog
          v-if="detailTarget"
          :post="detailTarget"
          :comments="commentsMap[detailTarget.id] ?? []"
          :me="me"
          :busy="busy"
          @close="closeDetail"
          @like="(id) => act('like', id)"
          @favorite="(id) => act('favorite', id)"
          @follow="follow"
          @comment="(id, body) => comment(id, { body })"
          @work="openWork"
          @fork="forkWork"
          @report="(p) => (reportTarget = { id: p.id, title: p.title })"
        />
        <WorkPreview
          :open="Boolean(previewTarget)"
          :title="previewTarget ? previewTarget.title : ''"
          :subtitle="previewSubtitle"
          :src="previewTarget ? plazaWorkPreviewUrl(previewTarget.id) : ''"
          :busy="busy"
          :notice="forkNotice"
          @close="closePreview"
          @fork="forkWork(previewTarget)"
        />
        <p v-if="!posts.length" class="hint">没有匹配的内容。可以换个关键词，或清空筛选后再看。</p>
        <PostCard v-for="p in posts" :key="p.id" :post="p" :comments="commentsMap[p.id]" :busy="busy" :viewer-id="me.id"
          :loading-comments="loadingComments === p.id"
          :comment-done="commentDone[p.id] ?? 0"
          @like="act('like', p.id)" @favorite="act('favorite', p.id)" @follow="follow(p.author.id)"
          @load-comments="loadComments(p.id)" @comment="(c) => comment(p.id, c)"
          @preview="openDetail(p)" @fork="forkWork(p)"
          @report="(id, title) => (reportTarget = { id, title })" />
      </div>
      <aside class="side">
        <AppCard title="我在广场">
          <p class="hint">{{ me.name }} · {{ me.role === 'teacher' ? '教师' : '学生' }}</p>
          <p class="hint">关注 {{ me.following.length }} 人 · 收藏 {{ me.favorites.length }} 条</p>
          <p class="hint">提问建议写清课程、进度和已尝试的做法，便于同学与老师回复。</p>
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
import { computed, onMounted, reactive, ref } from 'vue';
import { AppButton, AppCard, AppPage, PostCard, PostComposer, ReportDialog, WorkPreview } from '@superedu/ui';
import PostDetailDialog from './PostDetailDialog.vue';
import {
  addPlazaComment, createPlazaPost, fetchPlazaPost, fetchPlazaPosts, forkPlazaPost, plazaWorkPreviewUrl,
  reportPlazaContent, togglePlazaFavorite, togglePlazaFollow, togglePlazaLike,
  type PlazaComment, type PlazaMe, type PlazaPost,
} from '@superedu/sdk';

const posts = ref<PlazaPost[]>([]);
const tags = ref<string[]>([]);
const me = ref<PlazaMe>({ id: '', name: '我', role: 'student', following: [], favorites: [] });
const commentsMap = reactive<Record<string, PlazaComment[]>>({});
/** 每篇帖子评论成功一次的计数：给 PostCard 的 comment-done 用，成功才收草稿 */
const commentDone = reactive<Record<string, number>>({});
/** 发布器：发布成功才 clear()，失败保留原文 */
const composer = ref<{ markSent: (text: string) => void; clear: () => void } | null>(null);
const busy = ref(false);
const message = ref('');
const keyword = ref('');
const activeTag = ref('');
const onlyFavorites = ref(false);
const onlyFollowing = ref(false);
const reportTarget = ref<{ id: string; title: string } | null>(null);
const previewTarget = ref<PlazaPost | null>(null);
/** 文章详情（全文 + 评论）：与作品沙箱预览分开，纯文字帖也有地方读全文 */
const detailTarget = ref<PlazaPost | null>(null);
const forkNotice = ref('');
const loadingComments = ref('');

/** 作品预览的副标题：作者与体积，让人知道自己在看谁的东西 */
const previewSubtitle = computed(() => {
  const target = previewTarget.value;
  if (!target?.work) return '';
  return target.author.name + ' · ' + Math.max(1, Math.round(target.work.bytes / 1024)) + 'KB · 沙箱运行';
});

/** 打开全文：顺手把评论拉一次，面板里不用再等 */
function openDetail(post: PlazaPost): void {
  detailTarget.value = post;
  if (!commentsMap[post.id]) void loadComments(post.id);
}

function closeDetail(): void {
  detailTarget.value = null;
}

/** 作品沙箱预览：从详情里点进来，关掉预览回到详情而不是直接回列表 */
function openWork(post: PlazaPost): void {
  forkNotice.value = '';
  previewTarget.value = post;
}

function closePreview(): void {
  previewTarget.value = null;
  forkNotice.value = '';
}

/** 一键 Fork：作品源码复制进本人工作区产物目录，原样保留、不执行 */
async function forkWork(target: PlazaPost | null): Promise<void> {
  if (!target?.work) return;
  busy.value = true;
  try {
    const res = await forkPlazaPost(target.id);
    forkNotice.value = res.note;
    message.value = '已 Fork：' + res.fork.artifactName;
  } catch (err) {
    forkNotice.value = 'Fork 失败：' + (err as Error).message;
    message.value = forkNotice.value;
  } finally {
    busy.value = false;
  }
}

/** 举报：登记入队，不下架；服务端返回是否命中内容安全词表，如实回显 */
async function submitReport(reason: string): Promise<void> {
  const target = reportTarget.value;
  if (!target) return;
  busy.value = true;
  try {
    const result = await reportPlazaContent({ targetType: 'post', targetId: target.id, reason });
    message.value = '举报已受理（复核单 ' + result.reviewId + '）：' + result.note;
    reportTarget.value = null;
  } catch (err) {
    message.value = '举报失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function reload(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchPlazaPosts({
      q: keyword.value.trim(), tag: activeTag.value,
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

async function publish(payload: { title: string; body: string; tags: string[]; visibility: 'public' | 'course'; workHtml?: string; images?: string[] }): Promise<void> {
  busy.value = true;
  try {
    await createPlazaPost({ ...payload });
    // 服务端确认落库才收走发布器表单；失败保留原文让用户重试
    composer.value?.clear();
    message.value = payload.workHtml ? '已发布交互式作品' : '已发布';
    await reload();
  } catch (err) {
    message.value = '发布失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function act(kind: 'like' | 'favorite', id: string): Promise<void> {
  const call = kind === 'like' ? togglePlazaLike : togglePlazaFavorite;
  try {
    const res = await call(id);
    const idx = posts.value.findIndex((p) => p.id === id);
    if (idx >= 0) posts.value[idx] = res.post;
    // 详情面板读的是自己那份对象：动作成功后同步，避免面板里的数字停在旧值
    if (detailTarget.value?.id === id) detailTarget.value = res.post;
  } catch (err) {
    message.value = (kind === 'like' ? '点赞' : '收藏') + '失败：' + (err as Error).message;
  }
}

async function follow(userId: string): Promise<void> {
  if (userId === me.value.id) {
    message.value = '不能关注自己';
    return;
  }
  try {
    const res = await togglePlazaFollow(userId);
    me.value = res.me;
    message.value = me.value.following.includes(userId) ? '已关注' : '已取消关注';
  } catch (err) {
    message.value = '关注失败：' + (err as Error).message;
  }
}

async function loadComments(id: string): Promise<void> {
  loadingComments.value = id;
  try {
    const detail = await fetchPlazaPost(id);
    commentsMap[id] = detail.comments;
  } catch (err) {
    message.value = '评论加载失败：' + (err as Error).message;
  } finally {
    if (loadingComments.value === id) loadingComments.value = '';
  }
}

async function comment(id: string, payload: { body: string; parentId?: string }): Promise<void> {
  if (payload.body.trim().length < 2) {
    message.value = '评论至少 2 个字';
    return;
  }
  try {
    await addPlazaComment({ postId: id, body: payload.body.trim(), parentId: payload.parentId });
    await loadComments(id);
    const idx = posts.value.findIndex((p) => p.id === id);
    if (idx >= 0) posts.value[idx] = { ...posts.value[idx]!, commentCount: (commentsMap[id] ?? []).length };
    // 评论成功才通知对应卡片收走草稿；失败保留原文让用户重试
    commentDone[id] = (commentDone[id] ?? 0) + 1;
    message.value = '已评论';
  } catch (err) {
    message.value = '评论失败：' + (err as Error).message;
  }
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
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); font-size: var(--font-size-sm); }
.tag { padding: 2px 8px; border-radius: 999px; border: 1px solid var(--color-border);
  font-size: var(--font-size-xs); color: var(--color-text-secondary); cursor: pointer; }
.tag--on { border-color: var(--color-primary); color: var(--color-primary); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
