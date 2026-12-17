<!-- 作品沙箱预览：交互式 HTML 在隔离 iframe 里跑，看得到但碰不到本站数据 -->
<template>
  <div v-if="open" class="wp" role="dialog" aria-label="作品预览">
    <div class="wp__mask" @click="emit('close')" />
    <div class="wp__panel">
      <header class="wp__head">
        <div>
          <p class="wp__title">{{ title }}</p>
          <p class="wp__sub">{{ subtitle }}</p>
        </div>
        <div class="wp__acts">
          <AppButton size="sm" variant="primary" :disabled="busy" @click="emit('fork')">Fork 到工作台</AppButton>
          <AppButton size="sm" variant="outline" @click="emit('close')">关闭</AppButton>
        </div>
      </header>

      <p class="wp__warn">
        这是他人发布的交互内容，运行在隔离沙箱中：脚本可执行，但拿不到本站会话与数据。
      </p>

      <div class="wp__frame">
        <iframe
          v-if="src"
          class="wp__iframe"
          :src="src"
          sandbox="allow-scripts"
          referrerpolicy="no-referrer"
          title="作品沙箱预览"
        />
        <p v-else class="wp__empty">没有可预览的内容。</p>
      </div>

      <p v-if="notice" class="wp__notice">{{ notice }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AppButton from '../primitives/AppButton.vue';

const props = defineProps<{
  open: boolean;
  title: string;
  subtitle?: string;
  src?: string;
  busy?: boolean;
  notice?: string;
}>();

const emit = defineEmits<{ close: []; fork: [] }>();

const subtitle = computed(() => props.subtitle ?? '');
</script>

<style scoped>
.wp { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; }
.wp__mask { position: absolute; inset: 0; background: rgba(15, 23, 42, 0.45); }
.wp__panel { position: relative; width: min(960px, 92vw); max-height: 88vh; display: flex; flex-direction: column; gap: var(--space-2);
  padding: var(--space-4); background: var(--color-surface); border-radius: var(--radius-md, 12px);
  border: 1px solid var(--color-border); box-shadow: 0 18px 48px rgba(15, 23, 42, 0.28); }
.wp__head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-3); }
.wp__title { margin: 0; font-size: var(--font-size-base); font-weight: 600; color: var(--color-text-primary); }
.wp__sub { margin: 2px 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.wp__acts { display: flex; gap: var(--space-2); flex-shrink: 0; }
.wp__warn { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.wp__frame { flex: 1; min-height: 360px; border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-surface); overflow: hidden; }
.wp__iframe { width: 100%; height: 100%; min-height: 360px; border: 0; display: block; background: #fff; }
.wp__empty { padding: var(--space-4); font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
.wp__notice { margin: 0; font-size: var(--font-size-xs); color: var(--color-primary); }
</style>
