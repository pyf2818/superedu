<!-- 动态粒子背景：一层全局 canvas，铺满整个工作台（含侧栏下方），侧栏做成玻璃层后粒子可透出 -->
<template>
  <canvas ref="canvasEl" class="particle-backdrop" aria-hidden="true" />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { createParticleEngine, type ParticleEngine } from './particle-engine.ts';

const props = withDefaults(defineProps<{
  /** 粒子密度系数：0.5 稀疏、1 标准、1.6 浓密 */
  density?: number;
  /** 连线判定距离（CSS 像素） */
  linkDistance?: number;
}>(), { density: 1, linkDistance: 118 });

const canvasEl = ref<HTMLCanvasElement | null>(null);

let engine: ParticleEngine | null = null;
let resizeObserver: ResizeObserver | null = null;
let themeObserver: MutationObserver | null = null;
let motionQuery: MediaQueryList | null = null;

/** 高对比度模式把 --particles-opacity 归零；再叠加系统的「减少动态效果」偏好 */
function motionAllowed(): boolean {
  if (motionQuery?.matches) return false;
  const opacity = getComputedStyle(document.documentElement).getPropertyValue('--particles-opacity').trim();
  return !(Number.parseFloat(opacity) === 0);
}

function onVisibility(): void {
  if (!engine) return;
  if (document.hidden) engine.stop();
  else if (motionAllowed()) engine.start();
}

function onMotionPreference(): void {
  engine?.setMotionAllowed(motionAllowed());
}

onMounted(() => {
  const canvas = canvasEl.value;
  if (!canvas) return;
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  engine = createParticleEngine({ canvas, density: props.density, linkDistance: props.linkDistance });
  engine.setMotionAllowed(motionAllowed());
  engine.resize();
  engine.start();

  resizeObserver = new ResizeObserver(() => engine?.resize());
  const host = canvas.parentElement;
  if (host) resizeObserver.observe(host);

  // 主题切换改的是 <html> 上的 class / data-theme，令牌色随之变化，需要重建光斑精灵
  themeObserver = new MutationObserver(() => {
    engine?.refreshTheme();
    engine?.setMotionAllowed(motionAllowed());
    engine?.start();
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });

  motionQuery.addEventListener('change', onMotionPreference);
  document.addEventListener('visibilitychange', onVisibility);
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  themeObserver?.disconnect();
  motionQuery?.removeEventListener('change', onMotionPreference);
  document.removeEventListener('visibilitychange', onVisibility);
  engine?.destroy();
  engine = null;
});
</script>

<style scoped src="./particle-backdrop.css"></style>