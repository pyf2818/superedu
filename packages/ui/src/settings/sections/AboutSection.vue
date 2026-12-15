<!-- 关于与诊断：把「跑的是哪一版、模型是什么、工作区在哪」摊开，出问题时不用靠猜 -->
<template>
  <section>
    <h2 class="set-h2">关于与诊断</h2>
    <p class="set-lead">这一页只读；排查问题或提反馈时，把这里的几行贴过去就够了。</p>

    <div class="set-group">
      <SettingsRow title="服务状态" :desc="ctx.health ? '后端已连通，模型为 ' + ctx.health.model + '。' : '尚未取到健康检查结果（可能刚重启）。'">
        <AppTag :tone="ctx.health?.ok ? 'success' : 'warning'">{{ ctx.health?.ok ? '正常' : '未知' }}</AppTag>
      </SettingsRow>
      <SettingsRow title="当前生效模型"><span class="set-row__v">{{ ctx.status.activeLabel }}</span></SettingsRow>
      <SettingsRow title="工作区" :desc="'Agent 读写与产物落地都在这个目录下（L1 沙箱边界）。'">
        <span class="set-row__v set-row__v--path">{{ ctx.health?.workspace || '—' }}</span>
      </SettingsRow>
      <SettingsRow title="已运行"><span class="set-row__v">{{ uptime }}</span></SettingsRow>
      <SettingsRow title="界面语言"><span class="set-row__v">{{ ctx.prefs.locale === 'en-US' ? 'English（预留）' : '简体中文' }}</span></SettingsRow>
      <SettingsRow title="设置版本"><span class="set-row__v">{{ ctx.versions.length }} 条 · 最近保存 {{ lastSaved }}</span></SettingsRow>
    </div>

    <p class="set-note">密钥、对话正文不属于诊断信息；导出或截图前请自行确认是否包含学生个人信息。</p>

    <h2 class="set-h2">系统自检</h2>
    <SelfCheck :ctx="ctx" @diagnose="emit('diagnose')" />
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AppTag from '../../primitives/AppTag.vue';
import SettingsRow from '../SettingsRow.vue';
import SelfCheck from './SelfCheck.vue';
import type { SettingsContext } from '../types.ts';

const props = defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{ diagnose: [] }>();

const uptime = computed(() => {
  const seconds = props.ctx.health?.uptimeSeconds;
  if (!seconds) return '—';
  if (seconds < 60) return seconds + ' 秒';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + ' 分钟';
  return Math.floor(minutes / 60) + ' 小时 ' + (minutes % 60) + ' 分';
});

const lastSaved = computed(() => {
  const at = props.ctx.prefs.updatedAt;
  return at ? new Date(at).toLocaleString() : '—';
});
</script>