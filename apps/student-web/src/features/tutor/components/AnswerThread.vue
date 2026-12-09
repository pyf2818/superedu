<template>
  <section class="thread">
    <article v-if="question" class="turn turn--ask">
      <p class="turn__who">我的问题</p>
      <p class="turn__text">{{ question }}</p>
    </article>
    <p v-else class="thread__empty">
      从一个具体问题开始：可以说清「哪一步没懂」「哪里报错」，也可以让我换一种讲法。
    </p>
    <article v-if="question" class="turn turn--answer">
      <p class="turn__who">助学 Agent<span v-if="live"> · 正在讲解</span></p>
      <p v-if="!answer" class="turn__hint">{{ live ? '正在检索你的课程资料…' : '本次没有产出内容' }}</p>
      <pre v-else class="turn__text turn__text--pre">{{ answer }}</pre>
      <ul v-if="citations.length" class="cites">
        <li v-for="(c, i) in citations" :key="c.docId + String(i)">
          <span class="cites__idx">[{{ i + 1 }}]</span>
          <span class="cites__doc">{{ c.docTitle }}</span>
          <span class="cites__snip">{{ c.snippet }}</span>
        </li>
      </ul>
    </article>
  </section>
</template>

<script setup lang="ts">
import type { Citation } from '@superedu/sdk';

withDefaults(defineProps<{ question?: string; answer?: string; citations?: Citation[]; live?: boolean }>(), {
  question: '',
  answer: '',
  citations: () => [],
  live: false,
});
</script>

<style scoped>
.thread { display: grid; gap: var(--space-3); }
.thread__empty { padding: var(--space-4); border: 1px dashed var(--color-border); border-radius: var(--radius-md);
  color: var(--color-text-tertiary); font-size: var(--font-size-sm); }
.turn { padding: var(--space-4); border-radius: var(--radius-md); border: 1px solid var(--color-border); }
.turn--ask { background: var(--color-surface-subtle); }
.turn--answer { background: var(--color-surface); }
.turn__who { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.turn__text { margin-top: var(--space-2); white-space: pre-wrap; word-break: break-word; }
.turn__text--pre { margin: var(--space-2) 0 0; padding: var(--space-3); background: var(--color-code-bg);
  border-radius: var(--radius-sm); font-family: var(--font-family-mono, ui-monospace, monospace);
  font-size: var(--font-size-sm); max-height: 320px; overflow: auto; }
.turn__hint { margin-top: var(--space-2); font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.cites { margin-top: var(--space-3); display: grid; gap: var(--space-2); }
.cites li { display: grid; gap: 2px; padding: var(--space-2) var(--space-3); background: var(--color-surface-subtle);
  border-radius: var(--radius-sm); font-size: var(--font-size-xs); }
.cites__idx { color: var(--color-primary); font-weight: var(--font-weight-semibold); }
.cites__doc { color: var(--color-text-primary); }
.cites__snip { color: var(--color-text-tertiary); }
</style>
