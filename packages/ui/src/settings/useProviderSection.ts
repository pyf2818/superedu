/** 供应商设置页的状态与动作：从 ProviderSection.vue 抽出，保持单文件在行数上限内 */
import { computed, onMounted, ref } from 'vue';
import {
  activateProviderModel, fetchProviders, MODEL_CAPABILITY_LABELS, pullProviderModels, removeProvider,
  setProviderModelCapability, setProviderModelEnabled, testAllProviderModels, testProvider,
  type ModelProbeResult,
  type ModelCapabilityKind, type ProviderKind, type ProviderModelView, type ProviderView, type SettingsPatch,
} from '@superedu/sdk';
import type { SettingsContext } from './types.ts';

export function useProviderSection(
  props: { ctx: SettingsContext },
  emit: (event: 'save', patch: SettingsPatch) => void,
) {
const providers = ref<ProviderView[]>([]);
const activeId = ref('');
const loading = ref(true);
const busy = ref(false);
const keyword = ref('');
const message = ref('');
const messageBad = ref(false);
/** 上一次批量测试的结果：按模型名索引，界面直接标在每一行上 */
const probed = ref<Record<string, ModelProbeResult>>({});
function probeOf(id: string): ModelProbeResult | undefined { return probed.value[id]; }
const probing = ref(false);
const adding = ref(false);
const confirmingRemove = ref(false);

const active = computed<ProviderView | null>(() => providers.value.find((p) => p.id === activeId.value) ?? null);
const enabledCount = computed(() => active.value?.models.filter((m) => m.enabled).length ?? 0);
const filtered = computed<ProviderModelView[]>(() => {
  const list = active.value?.models ?? [];
  const q = keyword.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((m) => m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q));
});

function note(text: string, bad = false): void {
  message.value = text;
  messageBad.value = bad;
}

function kindLabel(kind: ProviderKind): string {
  return kind === 'ollama' ? 'Ollama' : kind === 'custom' ? '自建网关' : 'OpenAI 兼容';
}

/** 状态点：ok 绿、failed 红、未测灰；skipped 也算没测成，用黄色提醒 */
function dotOf(item: ProviderView): string {
  const state = item.status?.state;
  if (state === 'ok') return 'ok';
  if (state === 'failed') return 'bad';
  if (state === 'skipped') return 'warn';
  return 'idle';
}

function stateLabel(item: ProviderView): string {
  const state = item.status?.state;
  if (state === 'ok') return '已连通';
  if (state === 'failed') return '连接失败';
  if (state === 'skipped') return '未测试';
  return '未测试';
}

function toneOf(item: ProviderView): string {
  const ok = item.status?.state === 'ok';
  return ok ? 'var(--color-primary)' : 'var(--color-text-tertiary)';
}

function formatCtx(value: number): string {
  if (value >= 1_000_000) return (value / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (value >= 1000) return Math.round(value / 1000) + 'K';
  return String(value);
}

function replaceItem(next: ProviderView): void {
  providers.value = providers.value.map((p) => (p.id === next.id ? next : p));
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    const res = await fetchProviders();
    providers.value = res.items;
    if (!activeId.value || !providers.value.some((p) => p.id === activeId.value)) {
      activeId.value = providers.value[0]?.id ?? '';
    }
  } catch (err) {
    note('读取供应商失败：' + (err instanceof Error ? err.message : String(err)), true);
  } finally {
    loading.value = false;
  }
}

function select(id: string): void {
  activeId.value = id;
  confirmingRemove.value = false;
  note('');
}

function openAdd(): void {
  adding.value = true;
}

/** 弹窗保存成功后：插进列表并选中，拉取失败如实提示，不假装成功 */
function onCreated(payload: { item: ProviderView; pullError: string | null }): void {
  providers.value = [...providers.value, payload.item];
  activeId.value = payload.item.id;
  if (payload.pullError) {
    note('已保存供应商，但拉取模型失败：' + payload.pullError, true);
    return;
  }
  note('已添加「' + payload.item.name + '」，拉到 ' + payload.item.models.length + ' 个模型');
}

async function runTest(): Promise<void> {
  if (!active.value) return;
  busy.value = true;
  note('正在测试连通性…');
  try {
    const res = await testProvider(active.value.id);
    replaceItem(res.item);
    const status = res.item.status;
    note(status?.detail ?? '测试完成', status?.state !== 'ok');
  } catch (err) {
    note('测试失败：' + (err instanceof Error ? err.message : String(err)), true);
  } finally {
    busy.value = false;
  }
}

/** 一次把全部启用模型测完：并发在后端，界面逐行标结果 */
async function runTestAll(): Promise<void> {
  if (!active.value || probing.value) return;
  probing.value = true;
  probed.value = {};
  const started = Date.now();
  try {
    const res = await testAllProviderModels(active.value.id);
    const map: Record<string, ModelProbeResult> = {};
    for (const item of res.results) map[item.model] = item;
    probed.value = map;
    const cost = ((Date.now() - started) / 1000).toFixed(1);
    note('测试完成：' + res.okCount + '/' + res.total + ' 个模型可用 · 用时 ' + cost + 's', res.okCount === 0);
    await refreshList();
  } catch (err) {
    note('批量测试失败：' + (err instanceof Error ? err.message : String(err)), true);
  } finally {
    probing.value = false;
  }
}

async function refreshList(): Promise<void> {
  if (!active.value) return;
  busy.value = true;
  note('正在拉取模型清单…');
  try {
    const res = await pullProviderModels(active.value.id);
    replaceItem(res.item);
    note(res.pullError ? '拉取失败：' + res.pullError : '已更新清单，共 ' + res.item.models.length + ' 个模型', Boolean(res.pullError));
  } catch (err) {
    note('拉取失败：' + (err instanceof Error ? err.message : String(err)), true);
  } finally {
    busy.value = false;
  }
}

async function toggleModel(model: ProviderModelView): Promise<void> {
  if (!active.value) return;
  busy.value = true;
  try {
    const res = await setProviderModelEnabled(active.value.id, model.id, !model.enabled);
    replaceItem(res.item);
  } catch (err) {
    note('切换失败：' + (err instanceof Error ? err.message : String(err)), true);
  } finally {
    busy.value = false;
  }
}

/** 改用途分类：生图/向量/对话都在这里定，不用再另开一份模型配置 */
async function onCapabilityChange(model: ProviderModelView, event: Event): Promise<void> {
  if (!active.value) return;
  const next = (event.target as HTMLSelectElement).value as ModelCapabilityKind;
  if (next === model.capability) return;
  busy.value = true;
  try {
    const res = await setProviderModelCapability(active.value.id, model.id, next);
    replaceItem(res.item);
    note('已把「' + model.label + '」标为' + MODEL_CAPABILITY_LABELS[next] + (next === 'image' ? '，重启后端服务后按它出图' : ''));
  } catch (err) {
    note('改用途失败：' + (err instanceof Error ? err.message : String(err)), true);
  } finally {
    busy.value = false;
  }
}

/** 当前选中的生图模型：跨供应商找第一个启用的，界面上直接说清楚现在用谁出图 */
const imageModelLabel = computed(() => {
  for (const item of providers.value) {
    if (!item.enabled) continue;
    const model = item.models.find((m) => m.enabled && m.capability === 'image');
    if (model) return item.name + ' / ' + model.label;
  }
  return '未指定（在清单里把某个模型的用途选成「生图」）';
});

const imageSize = ref(props.ctx.prefs.image.size || '1024x1024');

function saveImageSize(): void {
  emit('save', { image: { ...props.ctx.prefs.image, size: imageSize.value.trim() } });
  note('已保存生图尺寸：' + imageSize.value.trim());
}

async function activate(): Promise<void> {
  if (!active.value) return;
  busy.value = true;
  try {
    const res = await activateProviderModel(active.value.id);
    note(res.applyHint || '已写入当前主模型，重启后端后生效');
  } catch (err) {
    note('设为主模型失败：' + (err instanceof Error ? err.message : String(err)), true);
  } finally {
    busy.value = false;
  }
}

async function askRemove(): Promise<void> {
  if (!active.value) return;
  if (!confirmingRemove.value) {
    confirmingRemove.value = true;
    return;
  }
  busy.value = true;
  try {
    await removeProvider(active.value.id);
    providers.value = providers.value.filter((p) => p.id !== active.value?.id);
    activeId.value = providers.value[0]?.id ?? '';
    confirmingRemove.value = false;
    note('已删除该供应商（密钥一并清除）');
  } catch (err) {
    note('删除失败：' + (err instanceof Error ? err.message : String(err)), true);
  } finally {
    busy.value = false;
  }
}

onMounted(() => { void load(); });

  return {
    providers, activeId, loading, busy, keyword, message, messageBad, probed, probeOf, probing, adding, confirmingRemove,
    active, enabledCount, filtered, note, kindLabel, dotOf, stateLabel, toneOf, formatCtx, replaceItem, load, select,
    openAdd, onCreated, runTest, runTestAll, refreshList, toggleModel, onCapabilityChange, imageModelLabel, imageSize,
    saveImageSize, activate, askRemove,
  };
}
