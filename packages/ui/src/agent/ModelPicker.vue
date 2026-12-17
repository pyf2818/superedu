<!-- 模型选择器：左侧供应商、右侧该供应商的模型，两列一次点完；减少「先去设置里翻」的来回 -->
<template>
  <div class="mp" ref="root">
    <button
      type="button"
      class="mp__trigger"
      :class="{ 'is-empty': !label }"
      :aria-expanded="open"
      aria-haspopup="listbox"
      @click="toggle"
    >
      <span class="mp__bulb" />
      <span class="mp__label">{{ label }}</span>
      <AppIcon name="grid" :size="12" class="mp__caret" />
    </button>

    <div v-if="open" class="mp__pop" :style="popStyle" role="listbox">
      <div class="mp__col mp__col--side">
        <p class="mp__title">供应商</p>
        <button
          v-for="item in providers"
          :key="item.id"
          type="button"
          class="mp__item"
          :class="{ 'is-on': item.id === activeId }"
          @click="activeId = item.id"
        >
          <span class="mp__name">{{ item.name }}</span>
          <span class="mp__dot" :class="'mp__dot--' + (item.status?.state ?? 'unknown')" :title="item.status?.detail ?? '未测试'" />
        </button>
        <p v-if="!providers.length" class="mp__empty">还没有供应商<br />去「设置 · 模型与算力」里添加</p>
      </div>

      <div class="mp__col mp__col--main">
        <p class="mp__title">模型<span v-if="activeProvider">{{ activeProvider.models.length ? ' · ' + activeProvider.models.length + ' 个' : '' }}</span></p>
        <button
          v-for="model in models"
          :key="model.id"
          type="button"
          class="mp__item"
          :class="{ 'is-on': model.id === current }"
          :title="model.id"
          @click="choose(model)"
        >
          <span class="mp__name">{{ model.label }}</span>
          <span v-if="!model.enabled" class="mp__off">停用</span>
        </button>
        <p v-if="activeProvider && !models.length" class="mp__empty">这个供应商还没模型<br />点侧栏「刷新清单」拉一次</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 选模型的交互：左边点供应商，右边点模型，确定即写主模型。
 * 说明：主模型要走后端启动档案，切换后提示「下一轮对话生效」，避免让用户以为没成功。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { activateProviderModel, fetchProviders, type ProviderView } from '@superedu/sdk';
import AppIcon from '../primitives/AppIcon.vue';

const props = defineProps<{ model?: string }>();
const emit = defineEmits<{ select: [payload: { providerId: string; model: string }] }>();

const open = ref(false);
const loading = ref(false);
const providers = ref<ProviderView[]>([]);
const activeId = ref('');
const current = ref(props.model ?? '');
const root = ref<HTMLElement | null>(null);

const activeProvider = computed(() => providers.value.find((p) => p.id === activeId.value) ?? providers.value[0] ?? null);
const models = computed(() => (activeProvider.value?.models ?? []).slice(0, 60));
const label = computed(() => current.value || props.model || '未配置模型');
const popStyle = ref<Record<string, string>>({});

/** 弹窗尺寸自适应内容并夹在视口内：左列供应商名可能很长，右列模型名也可能很长，
 *  固定 420px 会顶出视口。改成「内容自适应 + 视口夹取」：测量两列实际宽度，再夹到 [min,max]。 */
function placePop(): void {
  const el = root.value;
  if (!el) return;
  const pop = el.querySelector('.mp__pop') as HTMLElement | null;
  // 内容自然宽（两列各自 max-content 之和），夹在 320..560 之间，再夹到视口内
  let w = 420;
  if (pop) {
    const side = pop.querySelector('.mp__col--side')?.scrollWidth ?? 168;
    const main = pop.querySelector('.mp__col--main')?.scrollWidth ?? 252;
    w = Math.min(560, Math.max(320, side + main));
  }
  w = Math.min(w, window.innerWidth - 16);
  popStyle.value = { width: w + 'px', maxWidth: 'calc(100vw - 16px)', maxHeight: 'calc(100vh - 16px)' };
}

onMounted(() => {
  document.addEventListener('pointerdown', onOutside);
  void load();
});
onBeforeUnmount(() => document.removeEventListener('pointerdown', onOutside));

function onOutside(event: PointerEvent): void {
  if (!open.value) return;
  if (root.value && !root.value.contains(event.target as Node)) open.value = false;
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    const data = await fetchProviders();
    providers.value = data.items;
    if (!current.value) {
      // 已经配置好模型时立刻名字显示出来，不等父组件把 health 拉回来
      const first = data.items.flatMap((p) => p.models).find((m) => m.enabled !== false);
      if (first) current.value = first.id;
    }
    const preferred = data.items.find((p) => p.models.some((m) => m.id === current.value)) ?? data.items[0];
    activeId.value = preferred?.id ?? '';
  } catch {
    providers.value = [];
  } finally {
    loading.value = false;
  }
}

function toggle(): void {
  open.value = !open.value;
  if (open.value) {
    // 先等 DOM 渲染出弹窗，再量两列宽度：scrollWidth 此刻才有效
    void nextTick(placePop);
    window.addEventListener('resize', placePop, { once: true });
  }
  if (open.value && !providers.value.length) void load();
}

async function choose(model: { id: string; label: string }): Promise<void> {
  const provider = activeProvider.value;
  if (!provider) return;
  current.value = model.id;
  open.value = false;
  emit('select', { providerId: provider.id, model: model.id });
  try {
    await activateProviderModel(provider.id, model.id);
  } catch {
    /* 切换失败时保留本地显示，用户可重试；不弹错打断输入 */
  }
}
</script>

<style scoped>
.mp { position: relative; display: inline-flex; }
.mp__trigger {
  display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 9px; max-width: min(220px, 46vw);
  border-radius: var(--radius-full); border: 1px solid var(--color-border);
  background: var(--color-bg-elevated); color: var(--color-text-secondary);
  font: inherit; font-size: 11px; cursor: pointer; max-width: 220px;
}
.mp__trigger:hover { border-color: var(--color-border-strong); color: var(--color-text-primary); }
.mp__trigger.is-empty { color: var(--color-warning); border-color: color-mix(in srgb, var(--color-warning) 45%, var(--color-border)); }
.mp__bulb { width: 6px; height: 6px; border-radius: 50%; background: var(--color-primary); flex: none; }
.mp__trigger.is-empty .mp__bulb { background: var(--color-warning); }
.mp__label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mp__caret { opacity: 0.55; }

.mp__pop {
  position: absolute; bottom: calc(100% + 8px); left: 0; z-index: 40;
  display: grid; grid-template-columns: minmax(120px, 168px) minmax(0, 1fr); gap: 0;
  max-width: calc(100vw - 16px); max-height: calc(100vh - 16px);
  background: var(--color-bg-elevated); border: 1px solid var(--color-border);
  border-radius: var(--radius-md); box-shadow: var(--shadow-pop); overflow: hidden;
}
.mp__col { display: flex; flex-direction: column; gap: 2px; padding: 8px; max-height: 268px; overflow-y: auto; }
.mp__col--side { border-right: 1px solid var(--color-border); background: var(--color-tint); }
.mp__title {
  margin: 2px 0 4px; padding: 0 4px; font-size: 10px; letter-spacing: 0.06em;
  text-transform: uppercase; color: var(--color-text-tertiary);
}
.mp__item {
  display: flex; align-items: center; gap: 6px; width: 100%; padding: 6px 8px;
  border: 0; border-radius: var(--radius-sm); background: transparent; cursor: pointer;
  color: var(--color-text-secondary); font: inherit; font-size: 12px; text-align: left;
}
.mp__item:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.mp__item.is-on { background: var(--color-primary-soft); color: var(--color-text-primary); font-weight: var(--font-weight-semibold); }
.mp__name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mp__dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--color-text-tertiary); }
.mp__dot--ok { background: var(--color-success); }
.mp__dot--failed { background: var(--color-danger); }
.mp__off { font-size: 10px; color: var(--color-text-tertiary); }
.mp__empty { margin: 8px 4px; font-size: 11px; line-height: 1.6; color: var(--color-text-tertiary); }
</style>