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

    <h3 class="title">{{ post.title }}</h3>
    <p class="body">{{ post.body }}</p>
    <div v-if="post.tags.length" class="tags">
      <AppTag v-for="t in post.tags" :key="t" tone="neutral">{{ t }}</AppTag>
    </div>

    <div class="acts">
      <AppButton size="sm" :variant="post.likedByMe ? 'primary' : 'outline'" :disabled="busy" @click="emit('like')">
        点赞 {{ post.likeCount }}
      </AppButton>
      <AppButton size="sm" :variant="post.favoritedByMe ? 'primary' : 'outline'" :disabled="busy" @click="emit('favorite')">
        {{ post.favoritedByMe ? '已收藏' : '收藏' }}
      </AppButton>
      <AppButton size="sm" variant="ghost" :disabled="busy" @click="emit('toggleComments')">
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
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import AppButton from '../primitives/AppButton.vue';
import AppCard from '../primitives/AppCard.vue';
import AppTag from '../primitives/AppTag.vue';
import type { PlazaComment, PlazaPost } from '@superedu/sdk';

const props = defineProps<{
  post: PlazaPost;
  comments?: PlazaComment[];
  commentsOpen?: boolean;
  following?: boolean;
  busy?: boolean;
  /** 当前登录用户 id：用于隐藏「举报自己」入口（服务端也会拒） */
  viewerId?: string;
}>();

const emit = defineEmits<{
  like: [];
  favorite: [];
  follow: [authorId: string];
  toggleComments: [];
  comment: [payload: { body: string; parentId?: string }];
  report: [postId: string, title: string];
}>();

const isMine = computed(() => Boolean(props.viewerId) && props.viewerId === props.post.author.id);

const draft = ref('');
const replyTo = ref('');

function send(): void {
  const text = draft.value.trim();
  if (text.length < 2) return;
  emit('comment', replyTo.value ? { body: text, parentId: replyTo.value } : { body: text });
  draft.value = '';
  replyTo.value = '';
}

const list = computed(() => props.comments ?? []);
</script>

<style scoped>
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-2); }
.who { display: grid; gap: 2px; }
.name { font-size: var(--font-size-sm); font-weight: 600; }
.sub { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.meta { display: flex; align-items: center; gap: var(--space-2); }
.time { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.title { margin: var(--space-2) 0; font-size: var(--font-size-md); }
.body { margin: 0 0 var(--space-2); font-size: var(--font-size-sm); color: var(--color-text-secondary); white-space: pre-wrap; }
.tags { display: flex; gap: var(--space-1); flex-wrap: wrap; }
.acts { display: flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-3); }
.comments { margin-top: var(--space-3); border-top: 1px solid var(--color-border); padding-top: var(--space-2); }
.clist { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-2); }
.citem { display: grid; gap: 2px; font-size: var(--font-size-xs); }
.cwho { color: var(--color-text-secondary); }
.creply { color: var(--color-text-tertiary); }
.cbody { color: var(--color-text); }
.ctime { color: var(--color-text-tertiary); }
.clink { justify-self: start; border: 0; background: transparent; color: var(--color-primary);
  font-size: var(--font-size-xs); cursor: pointer; padding: 0; }
.cempty { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.cbox { display: flex; gap: var(--space-2); margin-top: var(--space-2); flex-wrap: wrap; }
.cinput { flex: 1; min-width: 180px; padding: var(--space-2); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); font-size: var(--font-size-sm); }
</style>
