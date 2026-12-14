<!-- 账号与安全：身份、在线会话、退出 —— 设置在独立窗口里也要能管住「谁还登着」 -->
<template>
  <section>
    <h2 class="set-h2">账号与安全</h2>
    <p class="set-lead">身份由登录会话决定，设置页不接受前端改写的角色；会话记录由服务端保留。</p>

    <div class="set-group">
      <SettingsRow title="姓名"><span class="set-row__v">{{ ctx.account.name }}</span></SettingsRow>
      <SettingsRow title="账号"><span class="set-row__v">{{ ctx.account.account }}</span></SettingsRow>
      <SettingsRow title="角色"><span class="set-row__v">{{ ctx.account.roleLabel }}</span></SettingsRow>
      <SettingsRow title="所属机构"><span class="set-row__v">{{ ctx.account.orgName || '未绑定' }}</span></SettingsRow>
      <SettingsRow v-if="ctx.account.badge" title="身份标记" :desc="'这类账号的写入范围与正式账号不同，退出前请先把需要的产物下载下来。'">
        <AppTag tone="warning">{{ ctx.account.badge }}</AppTag>
      </SettingsRow>
    </div>

    <p class="set-h3">在线会话（{{ ctx.sessions.length }}）</p>
    <div class="set-group">
      <div v-for="(item, index) in ctx.sessions" :key="index" class="sess">
        <div class="sess__main">
          <p class="sess__t">
            {{ item.current ? '这台设备 · 当前会话' : '其它设备' }}
            <AppTag v-if="item.current" tone="success">当前</AppTag>
          </p>
          <p class="sess__d">{{ shortUa(item.userAgent) }} · 最近活动 {{ when(item.lastSeenAt) }} · 到期 {{ when(item.expiresAt) }}</p>
        </div>
      </div>
      <p v-if="!ctx.sessions.length" class="set-row__d">还没有会话记录，或当前账号不支持会话清单。</p>
    </div>

    <div class="set-row__c" style="justify-content: flex-start; margin-top: 12px">
      <AppButton size="sm" variant="outline" :disabled="ctx.busy" @click="emit('logout-all')">退出其他设备</AppButton>
      <AppButton size="sm" variant="outline" @click="emit('sign-out')">退出登录</AppButton>
    </div>
    <p class="set-note">「退出其他设备」只吊销其它会话，当前窗口保持登录；退出登录会回到登录页。</p>
  </section>
</template>

<script setup lang="ts">
import AppButton from '../../primitives/AppButton.vue';
import AppTag from '../../primitives/AppTag.vue';
import SettingsRow from '../SettingsRow.vue';
import type { SettingsContext } from '../types.ts';

defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{ 'logout-all': []; 'sign-out': [] }>();

/** UA 只留「浏览器 + 系统」这类可辨认信息，长串版本号对判断「这是不是我」没有帮助 */
function shortUa(ua: string): string {
  if (!ua) return '未知设备';
  const browser = /Edg/.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : '浏览器';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : '未知系统';
  return browser + ' · ' + os;
}

function when(at: number): string {
  if (!at) return '-';
  return new Date(at).toLocaleString();
}
</script>

<style scoped>
.sess { padding: 10px 0; border-top: 1px solid var(--color-border); }
.sess:first-of-type { border-top: 0; }
.sess__t { margin: 0; display: flex; align-items: center; gap: 6px; font-size: var(--font-size-sm); color: var(--color-text-primary); }
.sess__d { margin: 3px 0 0; font-size: 11px; color: var(--color-text-tertiary); }
</style>