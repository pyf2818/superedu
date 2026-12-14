<!--
  工作伙伴列表（侧栏）：三端共用。
  从 apps/teacher-web/src/app/PartnerList.vue 提升到共享包，学生端与管理端不必再各抄一份。
-->
<template>
  <div class="partners">
    <p class="partners__title">{{ title }}</p>
    <RouterLink
      v-for="item in partners"
      :key="item.to"
      class="partner"
      :to="item.to"
    >
      <span class="partner__avatar" :style="{ '--p-tone': item.tone }">{{ item.initial }}</span>
      <span class="partner__meta">
        <strong>{{ item.name }}</strong>
        <span>{{ item.desc }}</span>
      </span>
      <span v-if="item.status" class="partner__tag">{{ item.status }}</span>
    </RouterLink>
  </div>
</template>

<script setup lang="ts">
import { RouterLink } from 'vue-router';

export interface PartnerItem {
  name: string;
  initial: string;
  desc: string;
  to: string;
  tone: string;
  status?: string;
}

withDefaults(defineProps<{ partners: PartnerItem[]; title?: string }>(), { title: '工作伙伴' });
</script>

<style scoped>
.partners { display: grid; gap: 3px; }
.partners__title { margin: 0 0 4px; padding: 0 var(--space-3); font-size: 11px; color: var(--color-text-tertiary); letter-spacing: .04em; }
.partner {
  display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: var(--radius-md);
  color: var(--color-text-secondary); transition: background 120ms ease;
}
.partner:hover { background: var(--color-sidebar-hover); color: var(--color-text-primary); }
.partner.router-link-active { background: var(--color-sidebar-active); color: var(--color-text-primary); }
.partner__avatar {
  display: grid; place-items: center; width: 28px; height: 28px; flex: none; border-radius: 9px;
  background: var(--p-tone, var(--color-primary)); color: #fff; font-size: 12px; font-weight: 600;
}
.partner__meta { display: grid; min-width: 0; flex: 1; }
.partner__meta strong { font-size: var(--font-size-xs); font-weight: var(--font-weight-medium); color: var(--color-text-primary); }
.partner__meta span { font-size: 11px; color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.partner__tag { font-size: 10px; padding: 1px 6px; border-radius: var(--radius-full); background: var(--color-primary-soft); color: var(--color-primary); }
</style>
