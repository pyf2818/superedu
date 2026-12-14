<!--
  预览浮层：课件就是网页，所以这里给的是「窗口」而不是图片：可切桌面/平板/手机宽度，可开新窗口。
  PDF 也能直接内嵌看；Word/Excel/PPT 这类二进制件如实说明「下载后用 Office 打开」，不做假预览。
-->
<template>
  <Teleport to="body">
    <div class="ov" role="dialog" aria-modal="true" @click.self="emit('close')">
      <header class="ov__bar">
        <div class="ov__id">
          <span class="ov__ext">{{ ext }}</span>
          <div class="ov__names">
            <p class="ov__title">{{ artifact.title }}</p>
            <p class="ov__file">{{ artifact.fileName }}<span v-if="artifact.version > 1"> · v{{ artifact.version }}</span></p>
          </div>
        </div>
        <div class="ov__acts">
          <div v-if="inline" class="ov__devices">
            <button
              v-for="device in DEVICES"
              :key="device.id"
              type="button"
              class="ov__dev"
              :class="{ 'ov__dev--on': width === device.width }"
              :title="device.label"
              @click="width = device.width"
            >{{ device.label }}</button>
          </div>
          <a v-if="fileUrl" class="ov__link" :href="fileUrl" target="_blank" rel="noopener">新窗口打开</a>
          <a v-if="fileUrl" class="ov__link" :href="fileUrl" :download="artifact.fileName">下载</a>
          <button type="button" class="ov__close" title="关闭（Esc）" @click="emit('close')">✕</button>
        </div>
      </header>

      <div class="ov__stage">
        <iframe
          v-if="inline"
          class="ov__frame"
          :style="{ width: width === 'full' ? '100%' : width + 'px' }"
          :src="fileUrl"
          :title="artifact.title"
          sandbox="allow-scripts allow-forms"
        />
        <div v-else class="ov__fallback">
          <p class="ov__fbTitle">这类文件在浏览器里没有可信的内嵌渲染</p>
          <p class="ov__fbHint">Word / Excel / PPT 请下载后用本机 Office 打开；要在线看效果，可以让 Agent 同时产出一份 HTML 或 PDF。</p>
          <a v-if="fileUrl" class="ov__fbBtn" :href="fileUrl" :download="artifact.fileName">下载 {{ artifact.fileName }}</a>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { ArtifactRef } from '@superedu/sdk';
import { artifactUrl } from '../../../../app/api-client.ts';

const props = defineProps<{ artifact: ArtifactRef }>();
const emit = defineEmits<{ close: [] }>();

const DEVICES = [
  { id: 'desktop', label: '桌面', width: 'full' as const },
  { id: 'tablet', label: '平板', width: 820 },
  { id: 'phone', label: '手机', width: 390 },
];
const width = ref<'full' | number>('full');

const ext = computed(() => (props.artifact.fileName?.split('.').pop() ?? '').toUpperCase());
const fileUrl = computed(() => (props.artifact.fileName ? artifactUrl(props.artifact.fileName) : ''));
/** 只对浏览器能自己渲染的格式内嵌：html / pdf / md / txt / csv / json / 图片 */
const inline = computed(() => /^(HTML?|PDF|MD|TXT|CSV|JSON|PNG|JPG|JPEG|SVG|WEBP)$/i.test(ext.value));

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close');
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<style scoped>
.ov {
  position: fixed; inset: 0; z-index: var(--z-modal); display: grid; grid-template-rows: auto minmax(0, 1fr);
  background: color-mix(in srgb, var(--color-mask) 78%, #000); backdrop-filter: blur(2px);
}
.ov__bar {
  display: flex; align-items: center; gap: var(--space-4); padding: 10px var(--space-5);
  background: var(--color-bg-elevated); border-bottom: 1px solid var(--color-border);
}
.ov__id { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ov__ext {
  flex: none; min-width: 40px; text-align: center; padding: 2px 6px; border-radius: var(--radius-xs);
  background: var(--color-tint); color: var(--color-text-secondary); font-family: var(--font-family-mono); font-size: 10px;
}
.ov__names { min-width: 0; }
.ov__title { margin: 0; font-size: var(--font-size-sm); color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ov__file { margin: 1px 0 0; font-size: 11px; color: var(--color-text-tertiary); font-family: var(--font-family-mono); }
.ov__acts { margin-left: auto; display: flex; align-items: center; gap: 8px; }
.ov__devices { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--color-border); border-radius: var(--radius-full); }
.ov__dev {
  border: none; background: transparent; color: var(--color-text-tertiary); font-size: 11px;
  padding: 3px 10px; border-radius: var(--radius-full); cursor: pointer;
}
.ov__dev--on { background: var(--color-primary-soft); color: var(--color-primary); }
.ov__link { font-size: var(--font-size-xs); color: var(--color-text-secondary); text-decoration: none; padding: 4px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-full); }
.ov__link:hover { border-color: var(--color-primary); color: var(--color-primary); }
.ov__close { width: 28px; height: 28px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: transparent; color: var(--color-text-secondary); cursor: pointer; }
.ov__close:hover { border-color: var(--color-primary); color: var(--color-primary); }

.ov__stage { min-height: 0; display: grid; place-items: stretch; padding: var(--space-4); }
.ov__frame {
  justify-self: center; height: 100%; max-width: 100%; border: none; border-radius: var(--radius-md);
  background: #fff; box-shadow: var(--shadow-pop);
}
.ov__fallback { align-self: center; justify-self: center; max-width: 460px; text-align: center; color: var(--color-text-secondary); background: var(--color-bg-elevated); border-radius: var(--radius-md); padding: var(--space-8); }
.ov__fbTitle { margin: 0 0 var(--space-2); font-size: var(--font-size-sm); color: var(--color-text-primary); }
.ov__fbHint { margin: 0 0 var(--space-4); font-size: var(--font-size-xs); line-height: 1.7; color: var(--color-text-tertiary); }
.ov__fbBtn { display: inline-block; padding: 6px 14px; border-radius: var(--radius-full); background: var(--color-primary); color: var(--color-on-primary); font-size: var(--font-size-xs); text-decoration: none; }
</style>