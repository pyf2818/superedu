<template>
  <transition name="rc-fade">
    <div v-if="open" class="rc-backdrop" @click.self="emit('close')">
      <aside class="rc-panel" role="dialog" aria-label="电脑控制遥控器" :style="{ width: 'min(' + panelPx + 'px, 96vw)' }">
        <PaneResizeHandle v-model:width="panelPx" class="rc-handle"
          storage-key="superedu:remote-control-width" :min="360" :max="720" :initial="440"
          edge="left" label="调整遥控器宽度" />
        <header class="rc-head">
          <div>
            <h2>电脑控制 · 遥控器</h2>
            <p class="rc-sub">{{ ch.statusLine.value }}</p>
          </div>
          <div class="rc-head-side">
            <AppTag :tone="ch.tone.value">{{ ch.stateLabel.value }}</AppTag>
            <button type="button" class="rc-refresh" :disabled="ch.busy.value" @click="ch.refresh()">刷新</button>
          </div>
        </header>

        <section v-if="ch.state.value !== 'ready'" class="rc-hint">
          <p>{{ ch.loadError.value || ch.status.value?.message || '正在读取本机代理状态…' }}</p>
          <pre v-if="!ch.loadError.value && ch.state.value === 'agent_missing'">启动本机代理（教师机）：
set SUPEREDU_LOCAL_AGENT_TOKEN=与后端一致的密钥
node services/local-agent/src/main.ts</pre>
          <p v-if="ch.state.value === 'agent_stopped'" class="rc-sub">
            键鼠通道已被人工停止：需要在教师机上确认无人误操作后，在代理侧执行 POST /resume（或重启代理）才会恢复。
          </p>
        </section>

        <section v-else class="rc-body">
          <div class="rc-row"><span class="rc-label">前台窗口</span><span class="rc-value">{{ ch.status.value?.foreground || '（读不到）' }}</span></div>
          <div class="rc-row"><span class="rc-label">可用动作</span><span class="rc-value">{{ kindLabels }}</span></div>
          <div class="rc-row"><span class="rc-label">永久禁止</span><span class="rc-value rc-blocked">{{ (ch.status.value?.blockedKeys || []).join('、') }}</span></div>

          <div class="rc-tabs">
            <button type="button" :class="{ 'is-on': tab === 'single' }" @click="tab = 'single'">逐次授权</button>
            <button type="button" :class="{ 'is-on': tab === 'plan' }" @click="tab = 'plan'">整份计划</button>
          </div>

          <template v-if="tab === 'single'">
          <ActionComposer
            :status="ch.status.value" :busy="ch.busy.value"
            @authorize="(a, t) => ch.authorize(a, t)" @stop="ch.stopAll"
          />

          <AuthCard
            v-if="ch.pending.value" :pending="ch.pending.value" :expires-text="ch.expiresText.value" :busy="ch.busy.value"
            @confirm="ch.confirmRun" @drop="ch.drop"
          />
          </template>

          <PlanPanel
            v-else
            :foreground="ch.status.value?.foreground || ''" :hwnd="ch.status.value?.foregroundHwnd"
            :busy="ch.busy.value || planBusy" @busy="(v) => planBusy = v"
          />

          <p v-if="tab === 'single' && ch.notice.value" class="rc-notice" :class="ch.noticeTone.value">{{ ch.notice.value }}</p>

          <article v-if="ch.result.value" class="rc-card rc-result" :class="{ 'is-bad': !ch.result.value.ok }">
            <h3>{{ ch.result.value.ok ? '已执行' : '未执行' }}</h3>
            <p>{{ ch.result.value.message || ch.result.value.code }}</p>
            <p v-if="ch.result.value.agent?.evidence?.path" class="rc-mono rc-evi">证据：{{ ch.result.value.agent.evidence.path }}</p>
            <p v-if="ch.result.value.agent?.foreground" class="rc-sub">执行后前台：{{ ch.result.value.agent.foreground }}</p>
          </article>
        </section>
      </aside>
    </div>
  </transition>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { AppTag, PaneResizeHandle } from '@superedu/ui';
import ActionComposer from './ActionComposer.vue';
import AuthCard from './AuthCard.vue';
import PlanPanel from './plan/PlanPanel.vue';
import { KIND_LABEL } from './format.ts';
import { useComputerChannel } from './useComputerChannel.ts';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: [] }>();

const ch = useComputerChannel();
const tab = ref<'single' | 'plan'>('single');
const planBusy = ref(false);
/** 遥控器宽度：授权卡与执行结果都比较长，默认 440 可拖并记住 */
const panelPx = ref(440);
const kindLabels = computed(() => (ch.status.value?.allowKinds ?? []).map((k) => KIND_LABEL[k] ?? k).join(' / ') || '—');

// 每次打开都重新读状态：代理可能刚被停掉，界面不能停在上一次的「就绪」
watch(() => props.open, (next) => { if (next) void ch.refresh(); });
onMounted(() => { if (props.open) void ch.refresh(); });
</script>

<style scoped>
.rc-backdrop { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.32); display: flex; justify-content: flex-end; z-index: 60; }
.rc-panel { position: relative; height: 100%; overflow-y: auto; background: var(--color-surface, #fff); padding: 18px 18px 28px; display: flex; flex-direction: column; gap: 14px; }
.rc-handle { z-index: 3; }
.rc-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.rc-head-side { display: flex; align-items: center; gap: 8px; }
.rc-refresh { border: 1px solid var(--color-border, #e3e6ea); background: transparent; color: var(--color-text-secondary, #4a5260); border-radius: 8px; padding: 4px 8px; font-size: 12px; cursor: pointer; }
.rc-head h2 { margin: 0; font-size: 15px; color: var(--color-text-primary, #1f2430); }
.rc-sub { margin: 4px 0 0; font-size: 11px; color: var(--color-text-tertiary, #6b7280); word-break: break-all; }
.rc-body { display: flex; flex-direction: column; gap: 12px; }
.rc-tabs { display: flex; gap: 6px; }
.rc-tabs button { flex: 1; border: 1px solid var(--color-border, #e3e6ea); background: transparent; border-radius: 8px; padding: 6px; font-size: 12px; cursor: pointer; color: var(--color-text-secondary, #4a5260); }
.rc-tabs button.is-on { border-color: var(--color-primary, #2f6feb); color: var(--color-primary, #2f6feb); font-weight: 600; }
.rc-row { display: flex; gap: 10px; font-size: 12px; }
.rc-label { width: 64px; flex: none; color: var(--color-text-tertiary, #6b7280); }
.rc-value { color: var(--color-text-primary, #1f2430); word-break: break-all; }
.rc-blocked { color: var(--color-danger, #b42318); }
.rc-hint { font-size: 12px; color: var(--color-text-secondary, #4a5260); display: flex; flex-direction: column; gap: 8px; }
.rc-hint pre { margin: 0; padding: 10px; border-radius: 10px; background: var(--color-surface-muted, #f6f7f9); color: var(--color-text-secondary, #4a5260); font-size: 11px; white-space: pre-wrap; }
.rc-card { border: 1px solid var(--color-border, #e3e6ea); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 6px; }
.rc-card h3 { margin: 0; font-size: 13px; color: var(--color-text-primary, #1f2430); }
.rc-card p { margin: 0; font-size: 12px; color: var(--color-text-secondary, #4a5260); word-break: break-all; }
.rc-notice { margin: 0; font-size: 12px; }
.rc-notice.ok { color: var(--color-text-secondary, #4a5260); }
.rc-notice.bad { color: var(--color-danger, #b42318); }
.rc-result { border-left: 3px solid var(--color-success, #2f9e5a); }
.rc-result.is-bad { border-left-color: var(--color-danger, #b42318); }
.rc-mono { font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 11px; }
.rc-evi { word-break: break-all; }
.rc-fade-enter-active, .rc-fade-leave-active { transition: opacity 0.16s ease; }
.rc-fade-enter-from, .rc-fade-leave-to { opacity: 0; }
</style>