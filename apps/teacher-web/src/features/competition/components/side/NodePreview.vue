<!--
  节点预览：点时间线一行 → 浮层里看这一条的原文证据、来源与可信度。
  竞赛的价值是「这条信息能不能拿去用」，所以证据原文放在最显眼的位置，而不是标题下方的小字。
-->
<template>
  <Teleport to="body">
    <div class="np" role="dialog" aria-modal="true" @click.self="emit('close')">
      <article class="np__panel">
        <header class="np__head">
          <div class="np__when">
            <span class="np__date">{{ node.date || '待核对' }}</span>
            <span class="np__cat" :data-cat="node.category">{{ node.category }}</span>
          </div>
          <button type="button" class="np__close" title="关闭（Esc）" @click="emit('close')">✕</button>
        </header>

        <h2 class="np__title">{{ node.title }}</h2>

        <dl class="np__meta">
          <div class="np__kv"><dt>来源</dt><dd>{{ node.sourceName }}</dd></div>
          <div class="np__kv"><dt>日期精度</dt><dd>{{ confText }}</dd></div>
          <div class="np__kv"><dt>原文日期</dt><dd>{{ node.dateText || '未给出' }}</dd></div>
        </dl>

        <section class="np__evidence">
          <h3 class="np__label">{{ sameAsTitle ? '证据说明' : '原文证据' }}</h3>
          <blockquote v-if="!sameAsTitle" class="np__quote">{{ node.evidence }}</blockquote>
          <p v-else class="np__quote np__quote--thin">该节点只抽到标题行，没有句子级原文；落地前请打开来源页核对日期与承办信息。</p>
        </section>

        <section class="np__full">
          <h3 class="np__label">抓取到的整页原文<span v-if="full" class="np__count"> · {{ full.chars }} 字</span></h3>
          <p v-if="loading" class="np__tip">正在读取整页原文…</p>
          <p v-else-if="fullError" class="np__tip">{{ fullError }}</p>
          <pre v-else-if="full" class="np__text">{{ full.content }}</pre>
        </section>

        <footer class="np__acts">
          <a v-if="node.sourceUrl" class="np__btn" :href="node.sourceUrl" target="_blank" rel="noreferrer">打开来源页 ↗</a>
          <button type="button" class="np__btn np__btn--ghost" @click="copyEvidence">{{ copied ? '已复制证据' : '复制证据原文' }}</button>
        </footer>
      </article>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { fetchCompSourceContent, type CompNode, type CompSourceContent } from '../../../../app/api-client.ts';

const props = defineProps<{ node: CompNode }>();
const emit = defineEmits<{ close: [] }>();

const copied = ref(false);
/** 标题与证据逐字相同时，重复展示只是噪音：只留一句说明，把「没问题」讲清楚 */
const sameAsTitle = computed(() => !props.node.evidence || props.node.evidence.trim() === props.node.title.trim());
const confText = computed(() => (props.node.confidence === 'high' ? '完整（含年份与日）'
  : props.node.confidence === 'medium' ? '缺年份，按原文保留' : '信息不足，需人工确认'));

const full = ref<CompSourceContent | null>(null);
const loading = ref(false);
const fullError = ref('');

/** 拉整页抓取正文：节点里的 evidence 只是句子级证据，这里给完整内容 */
async function loadFull(): Promise<void> {
  loading.value = true;
  fullError.value = '';
  try {
    const res = await fetchCompSourceContent(props.node.sourceId);
    full.value = res;
    if (!res.content) fullError.value = '这个来源还没有抓取到正文（先采集一次）。';
  } catch (err) {
    fullError.value = '读取整页原文失败：' + (err as Error).message;
  } finally {
    loading.value = false;
  }
}

void loadFull();

async function copyEvidence(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.node.evidence || props.node.title);
    copied.value = true;
    window.setTimeout(() => { copied.value = false; }, 1600);
  } catch {
    copied.value = false;
  }
}

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close');
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<style scoped>
.np { position: fixed; inset: 0; z-index: var(--z-modal); display: grid; place-items: center; padding: var(--space-6); background: color-mix(in srgb, var(--color-mask) 70%, transparent); }
.np__panel {
  width: min(920px, 100%); max-height: 90vh; overflow-y: auto; display: flex; flex-direction: column; gap: var(--space-3);
  padding: var(--space-5) var(--space-6); border-radius: var(--radius-lg); background: var(--color-bg-elevated); box-shadow: var(--shadow-pop);
}
.np__head { display: flex; align-items: center; gap: var(--space-3); }
.np__when { display: flex; align-items: baseline; gap: 8px; }
.np__date { font-family: var(--font-family-mono); font-size: var(--font-size-sm); color: var(--color-text-primary); }
.np__cat { font-size: 11px; padding: 1px 6px; border-radius: var(--radius-full); background: var(--color-tint); color: var(--color-text-secondary); }
.np__cat[data-cat='报名'] { color: var(--color-primary); }
.np__cat[data-cat='比赛'] { color: var(--color-info); }
.np__cat[data-cat='材料'] { color: var(--color-warning); }
.np__close { margin-left: auto; width: 26px; height: 26px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: transparent; color: var(--color-text-tertiary); cursor: pointer; }
.np__close:hover { border-color: var(--color-primary); color: var(--color-primary); }
.np__title { margin: 0; font-size: var(--font-size-lg); line-height: 1.45; color: var(--color-text-primary); }
.np__meta { margin: 0; display: grid; gap: 4px; }
.np__kv { display: grid; grid-template-columns: 72px minmax(0, 1fr); gap: 8px; font-size: var(--font-size-xs); }
.np__kv dt { color: var(--color-text-tertiary); }
.np__kv dd { margin: 0; color: var(--color-text-secondary); }
.np__evidence { border-top: 1px solid var(--color-border); padding-top: var(--space-3); }
.np__label { margin: 0 0 6px; font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: var(--color-text-tertiary); }
.np__quote { margin: 0; padding-left: var(--space-3); border-left: 2px solid var(--color-border-strong); font-size: var(--font-size-xs); line-height: 1.85; color: var(--color-text-secondary); }
.np__quote--thin { border-left-color: var(--color-border); color: var(--color-text-tertiary); }
.np__full { border-top: 1px solid var(--color-border); padding-top: var(--space-3); }
.np__count { font-weight: 400; color: var(--color-text-tertiary); }
.np__tip { margin: 4px 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.np__text { margin: 4px 0 0; padding: 10px 12px; max-height: none; overflow: visible; font-size: 12px; line-height: 1.75; white-space: pre-wrap; word-break: break-word; color: var(--color-text-secondary); background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.np__acts { display: flex; gap: 8px; padding-top: var(--space-2); }
.np__btn { padding: 5px 12px; border-radius: var(--radius-full); border: 1px solid var(--color-primary); background: var(--color-primary); color: var(--color-on-primary); font-size: 11px; text-decoration: none; cursor: pointer; }
.np__btn--ghost { background: transparent; color: var(--color-text-secondary); border-color: var(--color-border); }
.np__btn--ghost:hover { border-color: var(--color-primary); color: var(--color-primary); }
</style>