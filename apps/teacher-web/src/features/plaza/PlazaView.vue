<!-- 用户广场：工具条（搜索 / 视角 / 领域 / 发布）+ 列表 + 右侧预览栏；视角：精选、我关注的、我的作品、我的收藏 -->
<template>
  <AppPage title="用户广场" subtitle="教学经验、备课资源与赛事交流；点条目在右侧预览详情">
    <div class="pz" :style="{ '--pz-preview-width': previewPx + 'px' }">
      <div class="pz__main">
        <div class="pz__bar">
          <input v-model="keyword" class="pz__search" placeholder="搜索标题或正文" @keyup.enter="reload" />
          <div class="pz__tabs">
            <button v-for="t in TABS" :key="t.key" type="button" class="pz__tab" :class="{ 'is-on': view === t.key }" @click="switchView(t.key)">{{ t.label }}</button>
          </div>
          <button type="button" class="pz__publish" @click="showComposer = !showComposer">{{ showComposer ? '收起发布' : '发布内容' }}</button>
          <span class="pz__me">关注 {{ me.following.length }} · 收藏 {{ me.favorites.length }}</span>
        </div>

        <div v-if="tags.length" class="pz__tags">
          <span class="pz__taglabel">领域</span>
          <span v-for="t in tags" :key="t" class="pz__tag" :class="{ 'is-on': activeTag === t }" @click="pickTag(t)">{{ t }}</span>
        </div>

        <PostComposer v-if="showComposer" ref="composer" :busy="busy" @submit="publish" />

        <p v-if="message" class="pz__msg">{{ message }}</p>

        <!-- 贡献榜放在列表上方，和参考图一致；口径只用当前列表的公开数据，不冒充全站累计 -->
        <AppCard title="本期贡献榜">
          <p class="pz__boardnote">按当前列表统计：作品 5 分、赞 3 分、评 2 分、藏 2 分</p>
          <ol v-if="board.length" class="pz__board">
            <li v-for="(row, i) in board" :key="row.id" class="pz__boardrow">
              <span class="pz__rank">{{ i + 1 }}</span>
              <span class="pz__avatar">{{ row.name.slice(0, 1) }}</span>
              <span class="pz__boardname">{{ row.name }}</span>
              <span class="pz__boardnum">{{ row.posts }}篇 {{ row.likes }}赞 {{ row.comments }}评 {{ row.favs }}藏</span>
              <span class="pz__score">{{ row.score }}</span>
            </li>
          </ol>
          <p v-else class="pz__boardnote">当前列表还没有可统计的内容。</p>
        </AppCard>

        <p v-if="!posts.length" class="pz__state">{{ emptyText }}</p>

        <ul v-else class="pz__list">
          <li v-for="p in posts" :key="p.id" class="pz__card" :class="{ 'is-on': current?.id === p.id }">
            <button type="button" class="pz__cardhit" @click="open(p)">
              <span class="pz__thumb" :class="['pz__thumb--' + (p.work ? 'work' : 'text'), { 'pz__thumb--cover': coverOf(p) }]">
                <img v-if="coverOf(p)" class="pz__cover" :src="coverOf(p)" :alt="p.title" loading="lazy" />
                <template v-else>{{ p.work ? '作品' : '帖子' }}</template>
              </span>
              <span class="pz__body">
                <span class="pz__title">{{ p.title }}</span>
                <span class="pz__excerpt">{{ excerpt(p.body) }}</span>
                <PostThumbs :images="p.images" />
                <span class="pz__metaline">
                  {{ p.author.name }}<span v-if="p.author.subLabel"> · {{ p.author.subLabel }}</span> · {{ day(p.createdAt) }}
                  <span v-if="p.tags.length"> · {{ p.tags.slice(0, 3).join(' / ') }}</span>
                </span>
              </span>
              <span class="pz__stats">
                <span>{{ p.likeCount }} 赞</span>
                <span>{{ p.commentCount }} 评</span>
                <span>{{ p.favoriteCount }} 藏</span>
                <span class="pz__go">看看 →</span>
              </span>
            </button>
          </li>
        </ul>
      </div>
      <!-- 预览栏：点击条目出现，细节与互动在组件里，窄屏收在底部；把手固定在浮层左缘，拖动即改宽度，窄屏 CSS 收起 -->
      <PostPreviewPanel v-if="current" :post="current" :comments="comments" :me="me" :busy="busy"
        @close="closePreviewPanel" @like="(id) => act('like', id)" @favorite="(id) => act('favorite', id)"
        @follow="follow" @comment="comment" @report="(post) => (reportTarget = { id: post.id, title: post.title })"
        @work="openWork" @fork="forkWork" />
      <div v-if="current" class="pz__handle">
        <PaneResizeHandle v-model:width="previewPx" storage-key="superedu:plaza-preview-width"
          :min="320" :max="720" :initial="520" edge="left" label="调整预览栏宽度" />
      </div>
    </div>

    <ReportDialog :open="Boolean(reportTarget)" :target-title="reportTarget?.title ?? ''" :busy="busy"
      @submit="submitReport" @cancel="reportTarget = null" />
    <WorkPreview :open="Boolean(previewTarget)" :title="previewTarget ? previewTarget.title : ''"
      :subtitle="previewSubtitle" :src="previewTarget ? plazaWorkPreviewUrl(previewTarget.id) : ''"
      :busy="busy" :notice="forkNotice" @close="closePreview" @fork="forkWork(previewTarget)" />
  </AppPage>
</template>

<script setup lang="ts">
type PlazaDraft = { title: string; body: string; tags: string[]; visibility: 'public' | 'course'; workHtml?: string; images?: string[] };
import { computed, nextTick, onMounted, ref } from 'vue';
import { AppCard, AppPage, PaneResizeHandle, PostComposer, ReportDialog, WorkPreview } from '@superedu/ui';
import PostPreviewPanel from './PostPreviewPanel.vue';
import PostThumbs from './PostThumbs.vue';
import { day, excerpt } from './plaza-format.ts';
import { usePlazaBoard } from './usePlazaBoard.ts';
import {
  addPlazaComment, createPlazaPost, fetchPlazaPost, fetchPlazaPosts, forkPlazaPost, plazaWorkPreviewUrl,
  reportPlazaContent, togglePlazaFavorite, togglePlazaFollow, togglePlazaLike,
  type PlazaComment, type PlazaMe, type PlazaPost,
} from '@superedu/sdk';

type ViewKey = 'featured' | 'following' | 'mine' | 'favorites';

const TABS: Array<{ key: ViewKey; label: string }> = [
  { key: 'featured', label: '精选' },
  { key: 'following', label: '我关注的' },
  { key: 'mine', label: '我的作品' },
  { key: 'favorites', label: '我的收藏' },
];

const posts = ref<PlazaPost[]>([]);
const tags = ref<string[]>([]);
const me = ref<PlazaMe>({ id: '', name: '我', role: 'teacher', following: [], favorites: [] });
const view = ref<ViewKey>('featured');
const keyword = ref('');
const activeTag = ref('');
const busy = ref(false);
const message = ref('');
const showComposer = ref(false);
const current = ref<PlazaPost | null>(null);
/** 打开预览前的滚动位置：关闭时回到这里，别把人扔回列表顶部 */
const listScrollY = ref(0);
const comments = ref<PlazaComment[]>([]);
const reportTarget = ref<{ id: string; title: string } | null>(null);
const previewTarget = ref<PlazaPost | null>(null);
const forkNotice = ref('');
const composer = ref<{ markSent: (text: string) => void; clear: () => void } | null>(null);
/** 预览浮层宽度：和列表同屏，太宽会把列表压窄，默认 520 并记住上次拖动结果 */
const previewPx = ref(520);

/** 列表封面：取帖子第一张配图；没有配图就退回原来的文字标 */
function coverOf(p: PlazaPost): string {
  return p.images?.[0]?.url ?? '';
}

const emptyText = computed(() => {
  if (keyword.value || activeTag.value) return '没有匹配的内容，换个关键词或清空筛选再看。';
  if (view.value === 'favorites') return '还没有收藏内容。';
  if (view.value === 'following') return '还没有关注的人，或关注的人尚未发布。';
  if (view.value === 'mine') return '你还没有发布内容。点右上「发布内容」开始。';
  return '广场还空着，发布第一条吧。';
});

/** 贡献榜：只看当前列表的公开数据，口径在 usePlazaBoard 里 */
const board = usePlazaBoard(posts);
const previewSubtitle = computed(() => {
  const target = previewTarget.value;
  if (!target?.work) return '';
  return target.author.name + ' · ' + Math.max(1, Math.round(target.work.bytes / 1024)) + 'KB · 沙箱运行';
});

async function reload(): Promise<void> {
  busy.value = true;
  try {
    const data = await fetchPlazaPosts({
      q: keyword.value.trim(),
      tag: activeTag.value,
      onlyFollowing: view.value === 'following',
      onlyFavorites: view.value === 'favorites',
      authorId: view.value === 'mine' ? me.value.id || undefined : undefined,
    });
    posts.value = data.items;
    tags.value = data.tags;
    me.value = data.me;
  } catch (err) {
    message.value = '加载失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

function switchView(key: ViewKey): void  { view.value = key; void reload(); }

function pickTag(tag: string): void  { activeTag.value = activeTag.value === tag ? '' : tag; void reload(); }

async function open(post: PlazaPost): Promise<void> {
  listScrollY.value = window.scrollY;
  current.value = post;
  comments.value = [];
  // 窄屏下预览栏排在列表之后：点完必须把人带过去，否则看起来像「点了没反应」
  await nextTick();
  revealPreview();
  try {
    const detail = await fetchPlazaPost(post.id);
    current.value = detail.post;
    comments.value = detail.comments;
  } catch (err) {
    message.value = '读取详情失败：' + (err as Error).message;
  }
}

/** 预览栏滚进视野：宽屏时它已在右侧可见，这里滚不动也就无副作用 */
function revealPreview(): void {
  const panel = document.querySelector('.pz__preview');
  if (!panel) return;
  const rect = panel.getBoundingClientRect();
  if (rect.top >= 0 && rect.bottom <= window.innerHeight) return;
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** 关掉预览回到点之前的位置，不把人扔回列表顶部 */
function closePreviewPanel(): void {
  current.value = null;
  comments.value = [];
  window.scrollTo({ top: listScrollY.value, behavior: 'smooth' });
}

async function act(kind: 'like' | 'favorite', id: string): Promise<void> {
  const call = kind === 'like' ? togglePlazaLike : togglePlazaFavorite;
  try {
    const res = await call(id);
    const idx = posts.value.findIndex((p) => p.id === id);
    if (idx >= 0) posts.value[idx] = res.post;
    if (current.value?.id === id) current.value = res.post;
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
  } catch (err) {
    message.value = '关注失败：' + (err as Error).message;
  }
}

async function comment(id: string, body: string): Promise<void> {
  busy.value = true;
  try {
    await addPlazaComment({ postId: id, body });
    const detail = await fetchPlazaPost(id);
    comments.value = detail.comments;
    current.value = detail.post;
    const idx = posts.value.findIndex((p) => p.id === id);
    if (idx >= 0) posts.value[idx] = detail.post;
  } catch (err) {
    message.value = '评论失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function publish(payload: PlazaDraft): Promise<void> {
  busy.value = true;
  try {
    await createPlazaPost({ ...payload });
    composer.value?.clear();
    showComposer.value = false;
    message.value = payload.workHtml ? '已发布交互式作品' : '已发布';
    await reload();
  } catch (err) {
    message.value = '发布失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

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

function openWork(post: PlazaPost): void  { forkNotice.value = ''; previewTarget.value = post; }

function closePreview(): void  { previewTarget.value = null; forkNotice.value = ''; }

/** 一键 Fork：作品源码复制进本人产物目录，原样保留、不执行 */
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

onMounted(() => { void reload(); });
</script>

<style src="./plaza.css"></style>