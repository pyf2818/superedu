<!--
  联网检索块：给关键词 → 真打公开搜索页 → 列出候选入口（官方域名置顶）。
  搜到的只是候选：点「加入信息源并采集」后立刻真抓一次，抓不到就如实回报失败。
-->
<template>
  <section class="sp">
    <header class="sp__head">
      <span class="sp__label">联网检索</span>
      <span class="sp__hint">公开搜索页</span>
    </header>
    <form class="sp__form" @submit.prevent="runSearch">
      <input v-model="term" class="sp__input" placeholder="赛事名 + 年份，例如 职业院校技能大赛 2026" />
      <button type="submit" class="sp__btn" :disabled="searching || term.trim().length < 2">
        {{ searching ? '检索中…' : '检索' }}
      </button>
    </form>
    <p v-if="error" class="sp__err">{{ error }}</p>
    <p v-if="note" class="sp__note">{{ note }}</p>
    <ul v-if="hits.length" class="sp__hits">
      <li v-for="hit in hits" :key="hit.url" class="hit">
        <div class="hit__top">
          <span class="hit__dot" :class="{ 'hit__dot--on': hit.official }" :title="hit.official ? '官方域名' : '第三方站点'" />
          <span class="hit__host">{{ hit.host }}</span>
          <a class="hit__open" :href="hit.url" target="_blank" rel="noreferrer">原文 ↗</a>
        </div>
        <p class="hit__title">{{ hit.title }}</p>
        <p v-if="hit.snippet" class="hit__snip">{{ hit.snippet }}</p>
        <button type="button" class="hit__add" :disabled="importing === hit.url" @click="addAndCollect(hit)">
          {{ importing === hit.url ? '采集中…' : '加入信息源并采集' }}
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { addCompSource, collectCompSources, searchCompSources, type CompSearchHit } from '../../../../app/api-client.ts';

const emit = defineEmits<{ changed: [message: string] }>();

const term = ref('');
const hits = ref<CompSearchHit[]>([]);
const searching = ref(false);
const error = ref('');
const note = ref('');
const importing = ref('');

async function runSearch(): Promise<void> {
  const query = term.value.trim();
  if (query.length < 2) return;
  searching.value = true;
  error.value = '';
  note.value = '';
  try {
    const res = await searchCompSources(query);
    hits.value = res.hits;
    note.value = res.note;
  } catch (err) {
    hits.value = [];
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    searching.value = false;
  }
}

async function addAndCollect(hit: CompSearchHit): Promise<void> {
  importing.value = hit.url;
  try {
    await addCompSource({ name: hit.title.slice(0, 40) || hit.host, kind: 'http', url: hit.url });
    const result = await collectCompSources({});
    emit('changed', '已采集 ' + result.okSources + ' 个源，新增 ' + result.addedNodes + ' 个节点');
  } catch (err) {
    emit('changed', '采集失败：' + (err instanceof Error ? err.message : String(err)));
  } finally {
    importing.value = '';
  }
}
</script>

<style scoped>
.sp { display: flex; flex-direction: column; gap: 8px; }
.sp__head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.sp__label { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--color-text-secondary); }
.sp__hint { font-size: 11px; color: var(--color-text-tertiary); }
.sp__form { display: flex; gap: 6px; }
.sp__input {
  flex: 1; min-width: 0; height: 28px; padding: 0 10px; border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-bg); color: var(--color-text-primary); font-size: var(--font-size-xs);
}
.sp__input:focus { outline: none; border-color: var(--color-primary); }
.sp__btn {
  flex: none; height: 28px; padding: 0 12px; border-radius: var(--radius-sm); border: 1px solid var(--color-primary);
  background: var(--color-primary); color: var(--color-on-primary); font-size: 11px; cursor: pointer;
}
.sp__btn:disabled { background: transparent; border-color: var(--color-border); color: var(--color-text-tertiary); cursor: default; }
.sp__note { margin: 0; font-size: 11px; line-height: 1.6; color: var(--color-text-tertiary); }
.sp__err { margin: 0; font-size: 11px; color: var(--color-danger); }

.sp__hits { list-style: none; margin: 0; padding: 0; display: grid; max-height: 300px; overflow-y: auto; border-top: 1px solid var(--color-border); }
.hit { padding: 7px 2px; border-bottom: 1px solid var(--color-border); }
.hit__top { display: flex; align-items: center; gap: 6px; }
.hit__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-border-strong); flex: none; }
.hit__dot--on { background: var(--color-success); }
.hit__host { font-family: var(--font-family-mono); font-size: 10px; color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hit__open { margin-left: auto; font-size: 10px; color: var(--color-text-tertiary); text-decoration: none; flex: none; }
.hit__open:hover { color: var(--color-primary); }
.hit__title { margin: 4px 0 0; font-size: var(--font-size-xs); line-height: 1.5; color: var(--color-text-primary); }
.hit__snip { margin: 3px 0 0; font-size: 11px; line-height: 1.6; color: var(--color-text-tertiary); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.hit__add {
  margin-top: 6px; padding: 2px 8px; border: 1px solid var(--color-border); border-radius: var(--radius-full);
  background: transparent; color: var(--color-text-secondary); font-size: 10px; cursor: pointer;
}
.hit__add:hover { border-color: var(--color-primary); color: var(--color-primary); }
</style>