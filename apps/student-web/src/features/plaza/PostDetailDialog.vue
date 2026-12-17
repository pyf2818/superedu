<!--
  文章详情抽屉：学生端点「查看全文」/标题就在这里读全文与评论。
  学生端没有教师端那样的右侧栏，所以用右侧抽屉承载；关掉回到列表，不丢滚动位置。
  数据全部来自父级（列表项 + 详情接口的评论），这里不做二次请求。
-->
<template>
  <div class="pd" role="dialog" aria-modal="true" :aria-label="'文章详情：' + post.title">
    <div class="pd__mask" @click="emit('close')" />
    <section class="pd__panel" :style="{ width: 'min(' + panelPx + 'px, 96vw)' }">
      <PaneResizeHandle
        v-model:width="panelPx"
        class="pd__handle"
        storage-key="superedu:plaza-post-width"
        :min="360"
        :max="860"
        :initial="560"
        edge="left"
        label="调整文章详情宽度"
      />
      <header class="pd__head">
        <div class="pd__headtext">
          <strong class="pd__title">{{ post.title }}</strong>
          <p class="pd__meta">
            {{ post.author.name }} · {{ post.author.subLabel ?? '用户' }} · {{ pretty(post.createdAt) }}
            · {{ post.visibility === 'public' ? '全校可见' : '课程内' }}
            <span v-if="post.work"> · 交互式作品 {{ Math.max(1, Math.round(post.work.bytes / 1024)) }}KB</span>
          </p>
        </div>
        <button type="button" class="pd__x" title="关闭（Esc）" @click="emit('close')">
          <AppIcon name="close" :size="14" />
        </button>
      </header>

      <div class="pd__acts">
        <button type="button" class="pd__act" :class="{ 'is-on': post.likedByMe }" @click="emit('like', post.id)">
          {{ post.likedByMe ? '已赞' : '点赞' }} {{ post.likeCount }}
        </button>
        <button type="button" class="pd__act" :class="{ 'is-on': post.favoritedByMe }" @click="emit('favorite', post.id)">
          {{ post.favoritedByMe ? '已收藏' : '收藏' }} {{ post.favoriteCount }}
        </button>
        <button type="button" class="pd__act" @click="emit('follow', post.author.id)">
          {{ me.following.includes(post.author.id) ? '取消关注' : '关注作者' }}
        </button>
        <button v-if="post.work" type="button" class="pd__act" @click="emit('work', post)">沙箱预览</button>
        <button v-if="post.work" type="button" class="pd__act" @click="emit('fork', post)">Fork 到工作台</button>
        <button type="button" class="pd__act pd__act--quiet" @click="emit('report', post)">举报</button>
      </div>

      <div class="pd__scroll">
        <p v-if="post.tags.length" class="pd__tags">
          <AppTag v-for="t in post.tags" :key="t" tone="neutral">{{ t }}</AppTag>
        </p>
        <p class="pd__body">{{ post.body }}</p>
        <div v-if="post.images && post.images.length" class="pd__imgs">
          <img v-for="img in post.images" :key="img.id" class="pd__img" :src="img.url" :alt="img.name" loading="lazy" />
        </div>

        <div class="pd__comments">
          <p class="pd__ctitle">评论 {{ comments.length }}</p>
          <p v-if="!comments.length" class="pd__hint">还没有评论。</p>
          <div v-for="c in comments" :key="c.id" class="pd__comment">
            <span class="pd__cname">{{ c.author.name }}</span>
            <span class="pd__cbody">{{ c.body }}</span>
          </div>
        </div>
      </div>

      <footer class="pd__foot">
        <input v-model="draft" class="pd__input" placeholder="说点什么（至少 2 个字）" @keyup.enter="send" />
        <AppButton size="sm" variant="primary" :disabled="busy || draft.trim().length < 2" @click="send">发表</AppButton>
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { PlazaComment, PlazaMe, PlazaPost } from '@superedu/sdk';
import { AppButton, AppIcon, AppTag, PaneResizeHandle } from '@superedu/ui';

const props = defineProps<{ post: PlazaPost; comments: PlazaComment[]; me: PlazaMe; busy: boolean }>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'like' | 'favorite', id: string): void;
  (e: 'follow', userId: string): void;
  (e: 'comment', postId: string, body: string): void;
  (e: 'report' | 'work' | 'fork', post: PlazaPost): void;
}>();

const draft = ref('');
const panelPx = ref(560);
/** 换文章就清空草稿：不把上一篇的输入带到下一篇 */
watch(() => props.post.id, () => { draft.value = ''; });

function send(): void {
  const text = draft.value.trim();
  if (text.length < 2 || props.busy) return;
  emit('comment', props.post.id, text);
  draft.value = '';
}

function pretty(iso: string): string {
  return iso ? iso.slice(0, 16).replace('T', ' ') : '';
}

function onKey(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') emit('close');
}
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
</script>

<style scoped>
.pd { position: fixed; inset: 0; z-index: var(--z-modal, 80); display: flex; justify-content: flex-end; }
.pd__mask { position: absolute; inset: 0; background: rgba(15, 23, 42, .38); }
.pd__panel {
  position: relative; display: flex; flex-direction: column; min-height: 0;
  height: 100%;
  background: var(--color-bg-elevated, var(--color-surface));
  border-left: 1px solid var(--color-border);
  box-shadow: -18px 0 40px rgba(15, 23, 42, .18);
}
.pd__handle { z-index: 3; }
.pd__head { display: flex; align-items: flex-start; gap: var(--space-3); padding: var(--space-4) var(--space-4) var(--space-2); }
.pd__headtext { flex: 1 1 auto; min-width: 0; display: grid; gap: 4px; }
.pd__title { font-size: var(--font-size-lg); line-height: 1.35; color: var(--color-text-primary); }
.pd__meta { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.pd__x {
  display: grid; place-items: center; width: 26px; height: 26px; flex: none;
  border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: transparent; color: var(--color-text-tertiary); cursor: pointer;
}
.pd__x:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.pd__acts { display: flex; gap: var(--space-2); flex-wrap: wrap; padding: 0 var(--space-4) var(--space-3); border-bottom: 1px solid var(--color-border); }
.pd__act {
  padding: 4px 10px; font-size: var(--font-size-xs); cursor: pointer;
  color: var(--color-text-secondary); background: var(--color-bg);
  border: 1px solid var(--color-border); border-radius: var(--radius-full);
}
.pd__act:hover { border-color: var(--color-primary); color: var(--color-primary); }
.pd__act.is-on { color: var(--color-primary); border-color: var(--color-primary); background: var(--color-primary-soft, rgba(47, 122, 82, .08)); }
.pd__act--quiet { margin-left: auto; color: var(--color-text-tertiary); }
.pd__scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--space-3) var(--space-4); }
.pd__tags { display: flex; gap: var(--space-1); flex-wrap: wrap; margin: 0 0 var(--space-2); }
.pd__body { margin: 0 0 var(--space-4); font-size: var(--font-size-sm); line-height: 1.75; color: var(--color-text-secondary); white-space: pre-wrap; }
.pd__comments { border-top: 1px solid var(--color-border); padding-top: var(--space-3); display: grid; gap: var(--space-2); }
.pd__ctitle { margin: 0; font-size: var(--font-size-xs); font-weight: 600; color: var(--color-text-primary); }
.pd__hint { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.pd__comment { display: grid; gap: 2px; font-size: var(--font-size-xs); }
.pd__cname { color: var(--color-text-primary); font-weight: 600; }
.pd__cbody { color: var(--color-text-secondary); white-space: pre-wrap; }
.pd__foot { display: flex; gap: var(--space-2); padding: var(--space-3) var(--space-4); border-top: 1px solid var(--color-border); }
/* 窄屏：输入框独占一行、按钮换到下一行，并给右下角模型提醒让出位置，别把「发表」压在提醒下面 */
@media (max-width: 720px) {
  .pd__foot { flex-wrap: wrap; padding-bottom: 68px; }
  .pd__input { flex-basis: 100%; }
}
.pd__input {
  flex: 1 1 auto; min-width: 0; padding: 8px 10px; font-size: var(--font-size-sm);
  color: var(--color-text-primary); background: var(--color-bg);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm);
}
.pd__input:focus { outline: 2px solid var(--color-primary); outline-offset: -1px; }

/* plaza-images */
.pd__imgs { display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); margin: 8px 0; }
.pd__img { width: 100%; max-height: 220px; object-fit: cover; border-radius: var(--radius-sm); border: 1px solid var(--color-border); display: block; }
</style>
