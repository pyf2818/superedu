<!--
  团队一行：谁接了哪一步、现在做到哪、交了什么东西。
  默认只占一行摘要（和计划条同级），点开看成员职责与进展——不做成第二个仪表盘。
-->
<template>
  <section class="team">
    <button type="button" class="team__head" :class="{ 'is-open': open }" @click="open = !open">
      <span class="team__icon"><AppIcon name="user" :size="13" /></span>
      <span class="team__title">团队 {{ done }}/{{ members.length }} 交付</span>
      <span class="team__names">{{ activeName }}</span>
      <AppIcon :name="open ? 'chevronDown' : 'chevronRight'" :size="12" />
    </button>
    <ul v-if="open" class="team__list">
      <li v-for="member in members" :key="member.agentId" class="member" :class="'member--' + member.status">
        <span class="member__dot" />
        <span class="member__name">{{ member.agentName }}</span>
        <span class="member__role">{{ member.role }}</span>
        <span class="member__state">{{ stateOf(member) }}</span>
        <p class="member__steps">{{ member.steps.join(' ｜ ') }}</p>
        <p v-if="member.line" class="member__line">{{ member.line }}</p>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import AppIcon from '../primitives/AppIcon.vue';
import type { TeamMemberState } from './transcript.ts';

const props = defineProps<{ members: TeamMemberState[] }>();
const open = ref(false);

const done = computed(() => props.members.filter((m) => m.status === 'ok' || m.status === 'blocked').length);
const activeName = computed(() => {
  const running = props.members.find((m) => m.status === 'running');
  if (running) return running.agentName + ' 正在 ' + (running.step || '执行');
  const blocked = props.members.find((m) => m.status === 'blocked');
  if (blocked) return blocked.agentName + ' 未通过验收';
  return props.members.map((m) => m.agentName).join('、');
});

function stateOf(member: TeamMemberState): string {
  if (member.status === 'running') return '执行中';
  if (member.status === 'ok') return member.delivered ? '已交付 ' + member.delivered + ' 件' : '已完成';
  if (member.status === 'blocked') return '待修订';
  return '待命';
}
</script>

<style scoped>
.team { display: grid; gap: 4px; }
.team__head {
  display: flex; align-items: center; gap: 8px; width: 100%; height: 30px; padding: 0 2px;
  border: none; background: none; cursor: pointer; text-align: left;
  color: var(--color-text-secondary); font-size: var(--font-size-xs);
}
.team__head:hover { color: var(--color-text-primary); }
.team__icon { display: grid; place-items: center; color: var(--color-accent); }
.team__title { color: var(--color-text-primary); font-weight: var(--font-weight-medium); }
.team__names { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
.team__list { margin: 0; padding: 0 0 0 14px; list-style: none; display: grid; gap: 6px; }
.member {
  display: grid; grid-template-columns: 8px auto auto auto; align-items: center; gap: 8px;
  padding: 8px 10px; border-radius: var(--radius-sm);
  background: var(--color-surface); border: 1px solid var(--color-border);
}
.member__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-text-tertiary); }
.member--running .member__dot { background: var(--color-primary); box-shadow: 0 0 0 3px var(--color-primary-soft); }
.member--ok .member__dot { background: var(--color-success); }
.member--blocked .member__dot { background: var(--color-warning); }
.member__name { font-size: var(--font-size-sm); color: var(--color-text-primary); }
.member__role { font-size: var(--font-size-xs); color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.member__state { font-size: var(--font-size-xs); color: var(--color-text-secondary); justify-self: end; }
.member__steps { grid-column: 1 / -1; margin: 0; font-size: var(--font-size-xs); color: var(--color-text-secondary); line-height: 1.6; }
.member__line { grid-column: 1 / -1; margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); line-height: 1.6; }
</style>