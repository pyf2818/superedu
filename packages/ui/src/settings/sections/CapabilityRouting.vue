<!-- 能力位路由：不同任务可指派不同模型；默认全部跟随主模型 -->
<template>
  <div class="cap">
    <p class="cap-lead">
      能力位决定「哪一类任务走哪个模型」。默认全部跟随主模型；只有确实需要分家时才单独指定。
      单独指定的模型在重启后端服务后生效。
    </p>

    <div v-for="capability in CAPABILITIES" :key="capability" class="cap-item">
      <div class="cap-head">
        <div class="cap-title">
          <span class="cap-name">{{ CAPABILITY_LABELS[capability] }}</span>
          <span class="cap-id">{{ capability }}</span>
        </div>
        <div class="set-seg">
          <button
            v-for="option in SOURCES"
            :key="option.value"
            type="button"
            :class="{ 'is-on': route(capability).source === option.value }"
            :disabled="ctx.busy"
            @click="setSource(capability, option.value)"
          >{{ option.label }}</button>
        </div>
      </div>

      <div v-if="route(capability).source === 'custom'" class="cap-body">
        <label class="set-lab">模型名<input v-model="draft[capability].model" class="set-field set-field--wide" placeholder="qwen2.5:7b / gpt-4o-mini" /></label>
        <label class="set-lab">接口地址<input v-model="draft[capability].baseUrl" class="set-field set-field--wide" placeholder="https://api.example.com/v1" /></label>
        <label class="set-lab">部署位置
          <select v-model="draft[capability].kind" class="set-field set-field--wide">
            <option value="remote">云端</option>
            <option value="local">本机 / 校内</option>
          </select>
        </label>
        <div class="cap-acts">
          <AppButton size="sm" :disabled="ctx.busy || !draft[capability].model.trim() || !draft[capability].baseUrl.trim()" @click="save(capability)">保存这条路由</AppButton>
          <AppButton size="sm" variant="outline" :disabled="ctx.busy" @click="emit('route-test', capability)">测试连通性</AppButton>
        </div>
        <p v-if="ctx.routeTestText[capability]" class="set-note">{{ ctx.routeTestText[capability] }}</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { reactive, watch } from 'vue';
import { CAPABILITIES, CAPABILITY_LABELS, type ModelCapability, type SettingsPatch } from '@superedu/sdk';
import AppButton from '../../primitives/AppButton.vue';
import type { SettingsContext } from '../types.ts';

const props = defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{
  save: [patch: SettingsPatch];
  'route-test': [capability: ModelCapability];
}>();

const SOURCES: Array<{ value: 'default' | 'custom'; label: string }> = [
  { value: 'default', label: '跟随主模型' },
  { value: 'custom', label: '专属模型' },
];

type Draft = { model: string; baseUrl: string; kind: 'remote' | 'local' };

function emptyDraft(): Draft {
  return { model: '', baseUrl: '', kind: 'remote' };
}

/** 每个能力位一份草稿：共用一份会把两条路由的输入混在一起 */
const draft = reactive<Record<ModelCapability, Draft>>({
  'reasoning.long': emptyDraft(),
  'code.generation': emptyDraft(),
  'doc.office': emptyDraft(),
  'fast.chat': emptyDraft(),
});

function route(capability: ModelCapability) {
  return props.ctx.prefs.routing?.[capability]
    ?? { source: 'default' as const, baseUrl: '', model: '', kind: 'remote' as const };
}

watch(() => props.ctx.prefs.routing, (next) => {
  for (const capability of CAPABILITIES) {
    const current = next?.[capability];
    if (!current) continue;
    draft[capability].model = current.model;
    draft[capability].baseUrl = current.baseUrl;
    draft[capability].kind = current.kind;
  }
}, { deep: true, immediate: true });

function setSource(capability: ModelCapability, source: 'default' | 'custom'): void {
  const next = { ...props.ctx.prefs.routing };
  next[capability] = { ...route(capability), source };
  emit('save', { routing: next });
}

function save(capability: ModelCapability): void {
  const next = { ...props.ctx.prefs.routing };
  next[capability] = {
    source: 'custom',
    model: draft[capability].model.trim(),
    baseUrl: draft[capability].baseUrl.trim(),
    kind: draft[capability].kind,
  };
  emit('save', { routing: next });
}
</script>

<style scoped>
.cap-lead { margin: 0 0 var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.cap-item { display: grid; gap: var(--space-2); padding: var(--space-2) 0; border-top: 1px solid var(--color-border); }
.cap-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); flex-wrap: wrap; }
.cap-title { display: flex; align-items: baseline; gap: 6px; }
.cap-name { font-size: var(--font-size-sm); color: var(--color-text-primary); }
.cap-id { font-family: var(--font-family-mono); font-size: 10px; color: var(--color-text-tertiary); }
.cap-body { display: grid; gap: var(--space-2); }
.cap-acts { display: flex; gap: var(--space-2); }
</style>
