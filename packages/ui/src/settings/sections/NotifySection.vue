<!-- 通知：只保留「不想要就会烦」的四类，开关即时保存 -->
<template>
  <section>
    <h2 class="set-h2">通知</h2>
    <p class="set-lead">通知只影响提醒，不影响任务本身；关掉后仍可在「任务与空间」里看到结果。</p>

    <div class="set-group">
      <SettingsRow v-for="item in ITEMS" :key="item.key" :title="item.label" :desc="item.desc">
        <SettingsSwitch :model-value="ctx.prefs.notifications[item.key]" :label="item.label" :disabled="ctx.busy"
          @update:model-value="(v) => toggle(item.key, v)" />
      </SettingsRow>
    </div>

    <p class="set-note">审批类通知建议保留：Agent 在 L3 动作（对外提交、真实桌面）前会停下来等你，关掉提醒容易让任务悬着。</p>
  </section>
</template>

<script setup lang="ts">
import SettingsRow from '../SettingsRow.vue';
import SettingsSwitch from '../SettingsSwitch.vue';
import type { SettingsContext } from '../types.ts';
import type { NotificationPref, SettingsPatch } from '@superedu/sdk';

const props = defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{ save: [patch: SettingsPatch] }>();

/** 只发改动的那一类通知，服务端按字段合并；这里补全成完整结构，避免半截对象落盘 */
function toggle(key: keyof NotificationPref, value: boolean): void {
  emit('save', { notifications: { ...props.ctx.prefs.notifications, [key]: value } });
}

const ITEMS: Array<{ key: keyof NotificationPref; label: string; desc: string }> = [
  { key: 'taskDone', label: '任务完成', desc: '长任务跑完时提醒一次。' },
  { key: 'approvalNeeded', label: '等待你确认', desc: 'Agent 停在审批卡前时提醒。' },
  { key: 'plazaReply', label: '广场回复与点赞', desc: '别人回复、点赞你的发布时提醒。' },
  { key: 'competitionDeadline', label: '赛程临近', desc: '竞赛时间线里的节点临近时提醒。' },
];
</script>