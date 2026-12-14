<!--
  能力面板：把「这个 Agent 到底能做什么」摊开说清——工具清单、通道状态、风险分级。
  它不是「执行控制」模块：控制长在对话里（L3 必须先问），这里只解释边界。
-->
<template>
  <section class="cap">
    <header class="cap__head">
      <span class="cap__title">内核能力</span>
      <span class="cap__count">{{ catalog ? catalog.total + ' 个动作' : '读取中' }}</span>
    </header>

    <p v-if="error" class="cap__err">{{ error }}</p>
    <p v-else-if="!catalog" class="cap__hint">正在读取能力目录…</p>

    <template v-else>
      <ul class="cap__channels">
        <li v-for="ch in channels" :key="ch.key" class="ch" :class="'ch--' + ch.state">
          <span class="ch__dot" aria-hidden="true" />
          <span class="ch__label">{{ ch.label }}</span>
          <span class="ch__text">{{ ch.text }}</span>
        </li>
      </ul>

      <div v-for="group in catalog.groups" :key="group.group" class="cap__group">
        <p class="cap__gt"><span>{{ group.label }}</span><span class="cap__gn">{{ group.items.length }}</span></p>
        <ul class="cap__list">
          <li v-for="item in group.items" :key="item.name" :title="item.name + '｜' + item.desc + '｜' + item.reason">
            <p class="cap__row">
              <span class="cap__label">{{ item.label }}</span>
              <span class="cap__name">{{ item.name }}</span>
              <span class="cap__risk">{{ item.risk }}</span>
              <span v-if="item.needsApproval" class="cap__ask">先问我</span>
            </p>
            <p class="cap__desc">{{ item.desc }}</p>
          </li>
        </ul>
      </div>

      <p class="cap__levels">{{ levelText }}</p>
      <p class="cap__note">{{ catalog.note }}</p>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { CapabilityCatalog } from '@superedu/sdk';

const props = withDefaults(defineProps<{
  catalog?: CapabilityCatalog | null;
  error?: string;
}>(), {
  catalog: null,
  error: '',
});

const channels = computed(() => {
  const catalog = props.catalog;
  if (!catalog) return [];
  const on = (state: 'connected' | 'not_connected'): string => (state === 'connected' ? '就绪' : '未接入');
  return [
    { key: 'fs', label: '本机文件', state: 'connected', text: '读写限定在工作区' },
    { key: 'stream', label: '流式输出', state: 'connected', text: '边执行边可见' },
    { key: 'browser', label: '浏览器自动化', state: catalog.channel.browser, text: on(catalog.channel.browser) },
    { key: 'computer', label: '电脑控制', state: catalog.channel.computer, text: on(catalog.channel.computer) + '（只出清单与留痕）' },
  ];
});

const levelText = computed(() => {
  const levels = props.catalog?.levels ?? [];
  return levels.map((item) => item.level + ' ' + item.label).join(' · ');
});
</script>

<style scoped>
.cap { display: grid; gap: var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.cap__head { display: flex; align-items: baseline; justify-content: space-between; }
.cap__title { font-size: var(--font-size-xs); font-weight: var(--font-weight-semibold); color: var(--color-text-primary); }
.cap__count { color: var(--color-text-tertiary); }
.cap__err { margin: 0; color: var(--color-danger); }
.cap__hint { margin: 0; color: var(--color-text-tertiary); }

.cap__channels { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.ch { display: flex; align-items: center; gap: 6px; min-width: 0; }
.ch__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); }
.ch--not_connected .ch__dot { background: var(--color-warning, #d97706); }
.ch__label { color: var(--color-text-primary); }
.ch__text { color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.cap__group { display: grid; gap: 4px; }
.cap__gt { margin: 0; display: flex; align-items: baseline; justify-content: space-between; color: var(--color-text-primary); }
.cap__gn { color: var(--color-text-tertiary); }
.cap__list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.cap__list li { display: grid; gap: 1px; min-width: 0; padding: 2px 0; border-bottom: 1px dashed var(--color-border); }
.cap__list li:last-child { border-bottom: 0; }
.cap__row { margin: 0; display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.cap__label { color: var(--color-text-primary); font-size: var(--font-size-xs); }
.cap__desc { margin: 0; color: var(--color-text-tertiary); line-height: 1.5;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.cap__name { font-family: var(--font-family-mono); font-size: 10px; color: var(--color-text-tertiary); opacity: .65;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1 1 auto; }
.cap__risk { padding: 0 4px; border: 1px solid var(--color-border); border-radius: 4px; color: var(--color-text-tertiary); font-size: 10px; }
.cap__ask { color: var(--color-accent); font-size: 10px; }

.cap__levels { margin: var(--space-2) 0 0; color: var(--color-text-tertiary); line-height: 1.6; }
.cap__note { margin: 0; color: var(--color-text-tertiary); line-height: 1.6; }
</style>