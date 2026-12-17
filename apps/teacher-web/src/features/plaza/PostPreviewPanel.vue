<!-- 广场右侧预览栏：详情、互动与评论都在这里；行点击由父级负责，这里只做展示与动作 -->
<template>
  <section class="pz__preview">
    <header class="pz__phead">
      <div>
        <strong class="pz__ptitle">{{ post.title }}</strong>
        <p class="pz__pmeta">
          {{ post.author.name }} · {{ day(post.createdAt) }} · {{ post.visibility === 'public' ? '公开' : '课程内' }}
          <span v-if="post.work"> · 交互式作品 {{ Math.max(1, Math.round(post.work.bytes / 1024)) }}KB</span>
        </p>
      </div>
      <button type="button" class="pz__x" title="关闭预览" @click="emit('close')">×</button>
    </header>

    <div class="pz__pacts">
      <button type="button" class="pz__act" :class="{ 'is-on': post.likedByMe }" @click="emit('like', post.id)">
        {{ post.likedByMe ? '已赞' : '点赞' }} {{ post.likeCount }}
      </button>
      <button type="button" class="pz__act" :class="{ 'is-on': post.favoritedByMe }" @click="emit('favorite', post.id)">
        {{ post.favoritedByMe ? '已收藏' : '收藏' }} {{ post.favoriteCount }}
      </button>
      <button type="button" class="pz__act" @click="emit('follow', post.author.id)">
        {{ me.following.includes(post.author.id) ? '取消关注' : '关注作者' }}
      </button>
      <button v-if="post.work" type="button" class="pz__act" @click="emit('work', post)">作品预览</button>
      <button v-if="post.work" type="button" class="pz__act" @click="emit('fork', post)">Fork</button>
      <button type="button" class="pz__act" @click="emit('report', post)">举报</button>
    </div>

    <p class="pz__ptext">{{ post.body }}</p>


    <div v-if="post.images && post.images.length" class="pz__imgs">


      <img v-for="img in post.images" :key="img.id" class="pz__img" :src="img.url" :alt="img.name" loading="lazy" />


    </div>

    <div class="pz__comments">
      <p class="pz__ctitle">评论 {{ comments.length }}</p>
      <p v-if="!comments.length" class="pz__hint">还没有评论。</p>
      <div v-for="c in comments" :key="c.id" class="pz__comment">
        <span class="pz__cname">{{ c.author.name }}</span>
        <span class="pz__cbody">{{ c.body }}</span>
      </div>
      <div class="pz__cform">
        <input v-model="draft" class="pz__search" placeholder="说点什么（至少 2 个字）" @keyup.enter="send" />
        <button type="button" class="pz__act" :disabled="busy" @click="send">发表</button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import type { PlazaComment, PlazaMe, PlazaPost } from '@superedu/sdk';

const props = defineProps<{ post: PlazaPost; comments: PlazaComment[]; me: PlazaMe; busy: boolean }>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'like' | 'favorite', id: string): void;
  (e: 'follow', userId: string): void;
  (e: 'comment', postId: string, body: string): void;
  (e: 'report', post: PlazaPost): void;
  (e: 'work' | 'fork', post: PlazaPost): void;
}>();

const draft = ref('');

// 切换条目时清空草稿：避免把上一篇的评论错发到下一篇
watch(() => props.post.id, () => { draft.value = ''; });

function day(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function send(): void {
  const body = draft.value.trim();
  if (body.length < 2) return;
  emit('comment', props.post.id, body);
  draft.value = '';
}
</script>