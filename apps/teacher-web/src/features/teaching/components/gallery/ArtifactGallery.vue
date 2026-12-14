<!--
  产物墙：教学的产出是「能打开看的东西」——课件的缩略图直接用 iframe 渲染真页面，
  卡片只放缩略图 + 一行标题 + 一行元信息，点开就是全屏预览。
-->
<template>
  <section v-if="items.length" class="wall" :class="{ 'wall--bare': compact }">
    <header v-if="!compact" class="wall__head">
      <h3 class="wall__title">本次产出</h3>
      <span class="wall__count">{{ items.length }} 个 · 点缩略图看效果</span>
    </header>
    <div class="wall__grid">
      <button
        v-for="item in items"
        :key="item.id"
        type="button"
        class="tile"
        :class="{ 'tile--web': isWeb(item.fileName) }"
        @click="emit('open', item)"
      >
        <span class="tile__thumb">
          <iframe
            v-if="isWeb(item.fileName)"
            class="tile__frame"
            :src="urlOf(item.fileName)"
            title=""
            tabindex="-1"
            aria-hidden="true"
            sandbox="allow-scripts"
          />
          <span v-else class="tile__doc">
            <span class="tile__sheet">
              <span class="tile__ext">{{ extOf(item.fileName) }}</span>
              <span class="tile__line" />
              <span class="tile__line tile__line--2" />
              <span class="tile__line tile__line--3" />
            </span>
            <span class="tile__docHint">{{ hintOf(item.fileName) }}</span>
          </span>
          <span class="tile__mask"><span class="tile__cta">打开预览</span></span>
        </span>
        <span class="tile__cap">
          <span class="tile__name">{{ item.title }}</span>
          <span class="tile__meta">{{ typeLabel(item.type) }} · {{ extOf(item.fileName) }}<template v-if="item.version > 1"> · v{{ item.version }}</template></span>
        </span>
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ArtifactRef } from '@superedu/sdk';
import { artifactUrl } from '../../../../app/api-client.ts';

const props = withDefaults(defineProps<{ artifacts: ArtifactRef[]; compact?: boolean }>(), { compact: false });
const emit = defineEmits<{ open: [artifact: ArtifactRef] }>();

const items = computed(() => props.artifacts.filter((item) => item.status === 'ready' && item.fileName));

const TYPE_LABEL: Record<string, string> = {
  'lesson-plan': '教案', courseware: '课件', animation: '动画', worksheet: '练习', exam: '试卷',
  doc: '文稿', sheet: '表格', slides: '演示', chart: '图表', timeline: '时间线',
};

function typeLabel(type: string): string {
  return TYPE_LABEL[type] ?? type;
}

function extOf(name?: string): string {
  if (!name) return '';
  return (name.split('.').pop() ?? '').toUpperCase();
}

function isWeb(name?: string): boolean {
  return Boolean(name && /\.html?$/i.test(name));
}

function urlOf(name?: string): string {
  return name ? artifactUrl(name) : '';
}

function hintOf(name?: string): string {
  const ext = extOf(name);
  if (ext === 'MD') return 'Markdown 文稿，可导出 Word / PDF';
  if (ext === 'PDF') return 'PDF 文档，点击全屏查看';
  if (ext === 'DOCX') return 'Word 文稿，可下载后用 Word 打开';
  if (ext === 'XLSX' || ext === 'CSV') return '表格，可下载后打开';
  if (ext === 'PPTX') return '演示文稿，可下载后打开';
  return '点击查看';
}
</script>

<style scoped>
.wall { max-width: 880px; margin: var(--space-5) auto 0; }
.wall--bare { max-width: none; margin: 0; }
.wall__head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-3); padding-bottom: 6px; border-bottom: 1px solid var(--color-border); margin-bottom: var(--space-3); }
.wall__title { margin: 0; font-size: var(--font-size-xs); font-weight: var(--font-weight-medium); letter-spacing: .06em; color: var(--color-text-secondary); text-transform: uppercase; }
.wall__count { font-size: 11px; color: var(--color-text-tertiary); }
.wall__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: var(--space-3); }

.tile { display: grid; gap: 8px; padding: 0; border: none; background: transparent; text-align: left; cursor: pointer; }
.tile__thumb {
  position: relative; display: block; overflow: hidden; aspect-ratio: 16 / 10;
  border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-bg-elevated);
  transition: border-color 140ms ease, transform 140ms ease, box-shadow 140ms ease;
}
.tile:hover .tile__thumb { border-color: var(--color-primary); transform: translateY(-1px); box-shadow: var(--shadow-card); }
.tile:focus-visible .tile__thumb { outline: 2px solid var(--color-primary); outline-offset: 2px; }

/* 缩略图是「真的页面」：把 1200px 宽的页面缩到卡片里，而不是截一张图 */
.tile__frame {
  position: absolute; top: 0; left: 0; width: 1200px; height: 750px; border: none;
  transform: scale(0.2); transform-origin: 0 0; pointer-events: none; background: #fff;
}
/* 非网页产物：不塞一块大色板，画一张「纸」的骨架——一眼看出是文稿，而不是图裂 */
.tile__doc { position: absolute; inset: 0; display: grid; align-content: start; gap: 8px; padding: 12px 14px; background: var(--color-bg-elevated); }
.tile__sheet { display: grid; gap: 6px; padding: 9px 11px 11px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-bg); }
.tile__ext { font-family: var(--font-family-mono); font-size: 10px; letter-spacing: .12em; color: var(--color-text-tertiary); }
.tile__line { height: 4px; border-radius: 2px; background: var(--color-border); }
.tile__line--2 { width: 82%; }
.tile__line--3 { width: 58%; }
.tile__docHint { font-size: 11px; line-height: 1.5; color: var(--color-text-tertiary); }
.tile__mask {
  position: absolute; inset: 0; display: grid; place-items: center; opacity: 0;
  background: color-mix(in srgb, var(--color-mask) 46%, transparent); transition: opacity 140ms ease;
}
.tile:hover .tile__mask { opacity: 1; }
.tile__cta {
  padding: 4px 12px; border-radius: var(--radius-full); background: var(--color-bg-elevated);
  color: var(--color-text-primary); font-size: 11px; box-shadow: var(--shadow-card);
}
.tile__cap { display: grid; gap: 2px; min-width: 0; }
.tile__name { font-size: var(--font-size-sm); color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tile__meta { font-size: 11px; color: var(--color-text-tertiary); font-family: var(--font-family-mono); }
</style>