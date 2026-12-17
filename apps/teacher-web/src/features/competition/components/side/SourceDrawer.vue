<!--
  信息源抽屉：铺官方入口、登记自建源、传规程文件、看采集记录。
  这些是「偶尔要动」的配置，收进右侧浮层；常驻的是赛程时间线。
-->
<template>
  <Teleport to="body">
    <div class="sd" role="dialog" aria-modal="true" @click.self="emit('close')">
      <aside class="sd__panel" :style="{ width: 'min(' + panelPx + 'px, 96vw)' }">
        <PaneResizeHandle v-model:width="panelPx" class="sd__handle"
          storage-key="superedu:comp-source-width" :min="340" :max="720" :initial="420"
          edge="left" label="调整信息源抽屉宽度" />
        <header class="sd__head">
          <span class="sd__title">信息源与规程文件</span>
          <button type="button" class="sd__close" title="关闭（Esc）" @click="emit('close')">✕</button>
        </header>
        <div class="sd__body">
          <p v-if="error" class="sd__err">{{ error }}</p>
          <PresetPicker :presets="presets" :scopes="presetScopes" :busy="busy" :message="presetMsg" @import="emit('import', $event)" />
          <SourcePanel :sources="sources" :busy="busy" @add="emit('add', $event)" @collect="emit('collect', $event)" />
          <SideRail
            :run-text="runText"
            :groups="groups"
            :broken-sources="brokenSources"
            :files="files"
            :remote="remote"
            :busy="busy"
            @retry="emit('retry', $event)"
            @upload="emit('upload', $event)"
          />
        </div>
      </aside>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { PaneResizeHandle } from '@superedu/ui';
import type { CompFile, CompPreset, CompRemoteFile, CompSource } from '../../../../app/api-client.ts';
import PresetPicker from '../PresetPicker.vue';
import SideRail from '../SideRail.vue';
import SourcePanel from '../SourcePanel.vue';

const props = defineProps<{
  presets: CompPreset[];
  presetScopes: string[];
  presetMsg: string;
  busy: boolean;
  sources: CompSource[];
  groups: Record<string, number>;
  brokenSources: CompSource[];
  files: CompFile[];
  remote: CompRemoteFile[];
  runText: string;
  error: string;
}>();

const emit = defineEmits<{
  close: [];
  import: [ids: string[]];
  add: [payload: { name: string; kind: 'http' | 'local'; url?: string; text?: string }];
  collect: [sourceId?: string];
  retry: [sourceId: string];
  upload: [payload: { name: string; text: string }];
}>();

/** 抽屉宽度：信息源与规程文件条目多，420 常常不够，可拖并记住 */
const panelPx = ref(420);

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close');
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));

void props;
</script>

<style scoped>
.sd { position: fixed; inset: 0; z-index: var(--z-drawer); display: grid; justify-items: end; background: color-mix(in srgb, var(--color-mask) 60%, transparent); }
.sd__panel {
  position: relative; height: 100%; display: flex; flex-direction: column;
  background: var(--color-bg-elevated); border-left: 1px solid var(--color-border-strong); box-shadow: var(--shadow-pop);
}
.sd__handle { z-index: 3; }
.sd__head { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-3) var(--space-4); border-bottom: 1px solid var(--color-border); }
.sd__title { font-size: var(--font-size-xs); letter-spacing: .06em; text-transform: uppercase; color: var(--color-text-secondary); }
.sd__close { margin-left: auto; width: 26px; height: 26px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: transparent; color: var(--color-text-tertiary); cursor: pointer; }
.sd__close:hover { border-color: var(--color-primary); color: var(--color-primary); }
.sd__body { flex: 1; min-height: 0; overflow-y: auto; padding: var(--space-3) var(--space-4) var(--space-8); display: grid; gap: var(--space-3); align-content: start; }
.sd__err { margin: 0; font-size: 11px; color: var(--color-danger); }
</style>