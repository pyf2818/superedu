<!-- 设置窗口：独立一页的窗格（标题栏 + 左侧分区 + 右侧内容 + 底部状态），不是工作台里的一张卡 -->
<template>
  <div class="set">
    <header class="set__head">
      <AppIconButton name="close" label="关闭设置" @click="emit('close')" />
      <div>
        <p class="set__title">设置</p>
        <p class="set__sub">{{ ctx.account.name }} · {{ ctx.account.roleLabel }} · 影响本账号全部工作台</p>
      </div>
      <div class="set__headacts">
        <input v-model="query" class="set-field set__search" placeholder="搜索设置项" />
        <AppButton size="sm" variant="outline" @click="emit('open-window')">在新窗口打开</AppButton>
      </div>
    </header>

    <div class="set__body" :style="{ '--set-nav-width': navWidth + 'px' }">
      <nav class="set__nav" aria-label="设置分区">
        <button v-for="item in visible" :key="item.key" type="button" class="set__navitem"
          :class="{ 'is-on': item.key === active }" @click="active = item.key">
          <AppIcon :name="item.icon" :size="14" />
          <span class="set__navlabel">
            <span>{{ item.label }}</span>
            <span class="set__navhint">{{ item.hint }}</span>
          </span>
        </button>
        <p v-if="!visible.length" class="set-note">没有匹配「{{ query }}」的设置项。</p>
      </nav>
      <!-- 把手放在 body 上：nav 自己会裁剪溢出内容，放在里面拖不到 -->
      <PaneResizeHandle
        v-model:width="navWidth"
        class="set__handle"
        storage-key="superedu:settings-nav-width"
        :min="176"
        :max="360"
        :initial="232"
        edge="right"
        placement="manual"
        label="调整设置分区栏宽度"
      />

      <main class="set__pane">
        <div class="set__inner">
          <component :is="view" :ctx="ctx" v-on="relay" />
        </div>
      </main>
    </div>

    <footer class="set__foot">
      <span>
        <i class="set__dot" :class="{ 'set__dot--busy': ctx.busy }" />
        {{ ctx.busy ? '正在保存…' : '改动即时保存' }}
      </span>
      <span v-if="ctx.notice" class="set__msg">{{ ctx.notice }}</span>
      <span>模型 {{ ctx.status.activeLabel }} · 设置 {{ ctx.versions.length }} 个版本 · Esc 关闭</span>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AppButton from '../primitives/AppButton.vue';
import AppIcon from '../primitives/AppIcon.vue';
import AppIconButton from '../primitives/AppIconButton.vue';
import PaneResizeHandle from '../layout/PaneResizeHandle.vue';
import { usePaneResize } from '../layout/usePaneResize.ts';
import { SETTINGS_SECTIONS, type SettingsContext, type SettingsSectionKey } from './types.ts';
import GeneralSection from './sections/GeneralSection.vue';
import ProfileSection from './sections/ProfileSection.vue';
import AppearanceSection from './sections/AppearanceSection.vue';
import ProviderSection from './sections/ProviderSection.vue';
import NotifySection from './sections/NotifySection.vue';
import PrivacySection from './sections/PrivacySection.vue';
import AccountSection from './sections/AccountSection.vue';
import HistorySection from './sections/HistorySection.vue';
import AboutSection from './sections/AboutSection.vue';
import type { ModelCapability, SettingsPatch } from '@superedu/sdk';
import type { ThemeMode } from '../theme/useTheme.ts';

const props = defineProps<{ ctx: SettingsContext; initial?: SettingsSectionKey }>();

/** 分区栏宽度：可拖拽，记得住；窄屏折成横向标签时不显示把手 */
const { width: navWidth } = usePaneResize({
  storageKey: 'superedu:settings-nav-width',
  min: 176,
  max: 360,
  initial: 232,
  edge: 'right',
});
const emit = defineEmits<{
  save: [patch: SettingsPatch];
  theme: [mode: ThemeMode];
  key: [payload: { action: 'set' | 'clear'; apiKey?: string }];
  test: [];
  'image-key': [payload: { action: 'set' | 'clear'; apiKey?: string }];
  'image-test': [];
  rollback: [version: number];
  'logout-all': [];
  'sign-out': [];
  close: [];
  'open-window': [];
  /** 测某个能力位实际会走的模型 */
  'route-test': [capability: ModelCapability];
  /** 跑一次系统自检 */
  diagnose: [];
}>();

const VIEWS = {
  general: GeneralSection, profile: ProfileSection, appearance: AppearanceSection, providers: ProviderSection,
  notify: NotifySection, privacy: PrivacySection, account: AccountSection, history: HistorySection, about: AboutSection,
};

const active = ref<SettingsSectionKey>(props.initial ?? 'general');
watch(() => props.initial, (next) => { if (next) active.value = next; });
const query = ref('');

/** 搜索只过滤左侧分区，不隐藏内容：命中后还要点进去看完整说明 */
const visible = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return SETTINGS_SECTIONS;
  const hit = SETTINGS_SECTIONS.filter((s) => (s.label + s.hint + s.key).toLowerCase().includes(q));
  return hit.length ? hit : [];
});

const view = computed(() => VIEWS[active.value] ?? GeneralSection);

const relay = {
  save: (patch: SettingsPatch) => emit('save', patch),
  theme: (mode: ThemeMode) => emit('theme', mode),
  key: (payload: { action: 'set' | 'clear'; apiKey?: string }) => emit('key', payload),
  test: () => emit('test'),
  'image-key': (payload: { action: 'set' | 'clear'; apiKey?: string }) => emit('image-key', payload),
  'image-test': () => emit('image-test'),
  rollback: (version: number) => emit('rollback', version),
  'logout-all': () => emit('logout-all'),
  'sign-out': () => emit('sign-out'),
  'route-test': (capability: ModelCapability) => emit('route-test', capability),
  diagnose: () => emit('diagnose'),
};

/** Esc 关闭：监听在窗口上，用户不用先点一下页面里某个元素才能退出 */
function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close');
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<style src="./settings.css"></style>