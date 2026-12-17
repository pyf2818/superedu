<!-- 帖子卡片：点赞/收藏/关注/评论；评论按需展开，未展开时不假装已有内容 -->
<template>
  <AppCard>
    <div class="head">
      <div class="who">
        <span class="name">{{ post.author.name }}</span>
        <span class="sub">{{ post.author.subLabel ?? '用户' }}</span>
      </div>
      <div class="meta">
        <AppTag tone="neutral">{{ post.visibility === 'public' ? '全校可见' : '课程内' }}</AppTag>
        <span class="time">{{ post.createdAt.slice(0, 16).replace('T', ' ') }}</span>
      </div>
    </div>

    <button type="button" class="title" :title="'查看全文：' + post.title" @click="emit('preview')">{{ post.title }}</button>
    <p class="body">{{ post.body }}</p>
    <div v-if="post.images && post.images.length" class="imgs" :class="'imgs--' + Math.min(post.images.length, 3)">
      <img v-for="img in post.images" :key="img.id" class="imgs__img" :src="img.url" :alt="img.name" loading="lazy" />
    </div>
    <div v-if="post.tags.length" class="tags">
      <AppTag v-for="t in post.tags" :key="t" tone="neutral">{{ t }}</AppTag>
    </div>
    <div v-if="post.work" class="work">
      <AppTag tone="neutral">交互式作品 · {{ Math.max(1, Math.round(post.work.bytes / 1024)) }}KB</AppTag>
      <span v-if="post.work.forkedFrom" class="work__origin">Fork 自 {{ post.work.forkedFrom.authorName }} 的《{{ post.work.forkedFrom.title }}》</span>
    </div>

    <div class="acts">
      <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('preview')">
        查看全文
      </AppButton>
      <AppButton v-if="post.work" size="sm" variant="primary" :disabled="busy" @click="emit('preview')">
        沙箱预览
      </AppButton>
      <AppButton v-if="post.work" size="sm" variant="outline" :disabled="busy" @click="emit('fork')">
        Fork 到工作台
      </AppButton>
      <button
        type="button" class="react react--like" :class="{ 'is-on': post.likedByMe }"
        :disabled="busy" :aria-pressed="post.likedByMe" :title="post.likedByMe ? '取消点赞' : '点赞'" @click="emit('like')"
      >
        <AppIcon name="heart" :size="14" />
        <span>点赞 {{ post.likeCount }}</span>
      </button>
      <button
        type="button" class="react react--fav" :class="{ 'is-on': post.favoritedByMe }"
        :disabled="busy" :aria-pressed="post.favoritedByMe" :title="post.favoritedByMe ? '取消收藏' : '收藏'" @click="emit('favorite')"
      >
        <AppIcon name="bookmark" :size="14" />
        <span>{{ post.favoritedByMe ? '已收藏' : '收藏' }}</span>
      </button>
      <AppButton size="sm" variant="ghost" :disabled="busy" @click="toggleComments">
        评论 {{ post.commentCount }}
      </AppButton>
      <AppButton
        v-if="post.author.role !== 'org'"
        size="sm" variant="ghost" :disabled="busy"
        @click="emit('follow', post.author.id)"
      >
        {{ following ? '已关注' : '关注作者' }}
      </AppButton>
      <AppButton
        v-if="post.author.role !== 'org' && !isMine"
        size="sm" variant="ghost" :disabled="busy"
        @click="emit('report', post.id, post.title)"
      >举报</AppButton>
    </div>

    <div v-if="commentsOpen" class="comments">
      <ul v-if="list.length" class="clist">
        <li v-for="c in list" :key="c.id" class="citem">
          <span class="cwho">{{ c.author.name }}<span v-if="c.parentId" class="creply">（回复）</span></span>
          <span class="cbody">{{ c.body }}</span>
          <span class="ctime">{{ c.createdAt.slice(0, 16).replace('T', ' ') }}</span>
          <button class="clink" type="button" @click="replyTo = c.id">回复</button>
        </li>
      </ul>
      <p v-else class="cempty">还没有评论。</p>
      <div class="cbox">
        <input v-model="draft" class="cinput" :placeholder="replyTo ? '回复这条评论…' : '写点具体的建议或问题…'" />
        <AppButton size="sm" :disabled="busy || draft.trim().length < 2" @click="send">发送</AppButton>
        <AppButton v-if="replyTo" size="sm" variant="ghost" @click="replyTo = ''">取消回复</AppButton>
      </div>
    </div>
    <p v-if="commentsOpen && loadingComments" class="cempty">正在加载评论…</p>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppButton from '../primitives/AppButton.vue';
import AppCard from '../primitives/AppCard.vue';
import AppTag from '../primitives/AppTag.vue';
import AppIcon from '../primitives/AppIcon.vue';
import type { PlazaComment, PlazaPost } from '@superedu/sdk';

const props = defineProps<{
  post: PlazaPost;
  comments?: PlazaComment[];
  commentsOpen?: boolean;
  following?: boolean;
  busy?: boolean;
  /** 评论是否正在加载：拉取还没回来时先说「正在加载」，不假装已经加载完 */
  loadingComments?: boolean;
  /** 当前登录用户 id：用于隐藏「举报自己」入口（服务端也会拒） */
  viewerId?: string;
  /** 父级确认「评论成功」的信号（自增计数）：变了才收走草稿，失败时保留原文 */
  commentDone?: number;
}>();

const emit = defineEmits<{
  like: [];
  favorite: [];
  follow: [authorId: string];
  /** 展开评论区并向父级要一次评论数据 */
  loadComments: [];
  comment: [payload: { body: string; parentId?: string }];
  report: [postId: string, title: string];
  /** 打开作品的沙箱预览 */
  preview: [];
  /** 一键把作品复制进自己的工作区 */
  fork: [];
}>();

const isMine = computed(() => Boolean(props.viewerId) && props.viewerId === props.post.author.id);

const draft = ref('');
const replyTo = ref('');
const opened = ref(false);

/** 展开状态：父级显式给了 commentsOpen 就听父级的，否则自己管 */
const commentsOpen = computed(() => props.commentsOpen ?? opened.value);

function toggleComments(): void {
  const next = !commentsOpen.value;
  opened.value = next;
  if (next) emit('loadComments');
}

function send(): void {
  const text = draft.value.trim();
  if (text.length < 2) return;
  // 不在这里清空：评论可能失败，清了就等于把用户写的东西弄丢。
  // 父组件确认成功后把 commentDone 加一，watch 到变化才收走草稿。
  emit('comment', replyTo.value ? { body: text, parentId: replyTo.value } : { body: text });
}

/** 父级评论成功后自增 commentDone：这时才清空草稿与回复目标 */
watch(() => props.commentDone, () => {
  draft.value = '';
  replyTo.value = '';
});

const list = computed(() => props.comments ?? []);
</script>

<style scoped>
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-2); }
.who { display: grid; gap: 2px; }
.name { font-size: var(--font-size-sm); font-weight: 600; }
.sub { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.meta { display: flex; align-items: center; gap: var(--space-2); }
.time { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.title {
  display: block; width: 100%; margin: var(--space-2) 0; padding: 0;
  font: inherit; font-size: var(--font-size-base); font-weight: 600; text-align: left;
  color: var(--color-text-primary); background: none; border: 0; cursor: pointer;
}
.title:hover { color: var(--color-primary); }
.body { margin: 0 0 var(--space-2); font-size: var(--font-size-sm); color: var(--color-text-secondary); white-space: pre-wrap; }
.tags { display: flex; gap: var(--space-1); flex-wrap: wrap; }
.work { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; margin: 0 0 var(--space-2); }
.work__origin { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.acts { display: flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-3); }
/* 点赞（心形·红）与收藏（书签·琥珀）用不同图标与颜色：选中态一眼能分开 */
.react {
  display: inline-flex; align-items: center; gap: 4px; height: var(--button-height-sm); padding: 0 var(--space-3);
  border: 1px solid var(--color-border-strong); border-radius: var(--button-radius);
  background: transparent; color: var(--color-text-secondary); font-size: var(--font-size-sm);
  cursor: pointer; white-space: nowrap;
  transition: background var(--duration-fast) ease, color var(--duration-fast) ease, border-color var(--duration-fast) ease;
}
.react:hover:not(:disabled) { background: var(--color-surface-hover); color: var(--color-text-primary); }
.react:disabled { opacity: .5; cursor: not-allowed; }
.react--like.is-on { border-color: var(--color-danger); background: color-mix(in srgb, var(--color-danger) 14%, transparent); color: var(--color-danger); }
.react--fav.is-on { border-color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 16%, transparent); color: var(--color-warning); }
.react--like.is-on svg { fill: currentColor; }
.react--fav.is-on svg { fill: currentColor; }
.comments { margin-top: var(--space-3); border-top: 1px solid var(--color-border); padding-top: var(--space-2); }
.clist { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-2); }
.citem { display: grid; gap: 2px; font-size: var(--font-size-xs); }
.cwho { color: var(--color-text-secondary); }
.creply { color: var(--color-text-tertiary); }
.cbody { color: var(--color-text-primary); }
.ctime { color: var(--color-text-tertiary); }
.clink { justify-self: start; border: 0; background: transparent; color: var(--color-primary);
  font-size: var(--font-size-xs); cursor: pointer; padding: 0; }
.cempty { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.cbox { display: flex; gap: var(--space-2); margin-top: var(--space-2); flex-wrap: wrap; }
.cinput { flex: 1; min-width: 180px; padding: var(--space-2); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text-primary); font-size: var(--font-size-sm); }

/* plaza-images */
.imgs { display: grid; gap: 6px; margin: 8px 0 4px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.imgs--1 { grid-template-columns: minmax(0, 320px); }
.imgs--2 { grid-template-columns: repeat(2, minmax(0, 220px)); }
.imgs__img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: var(--radius-sm); border: 1px solid var(--color-border); background: var(--color-surface); display: block; }
</style>
