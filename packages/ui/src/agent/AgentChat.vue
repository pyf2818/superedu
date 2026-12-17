<!--
  对话页骨架：顶部一行标题/状态，中间是可滚动的对话流，底部是固定输入区。
  右侧抽屉默认关闭——没有产物时不占位；有产物随时可开，但不再常驻。
-->
<template>
  <div class="chat" :class="{ 'chat--drawer': drawerOpen && drawerAvailable }" :style="{ '--chat-aside-w': asideWidth }">
    <section class="chat__main">
      <header v-if="!headless" class="chat__head">
        <button type="button" class="chat__id chat__id--btn" title="查看这个 Agent 的灵魂设定与记忆地图" @click="emit('profile')">
          <span class="chat__avatar">{{ initial }}</span>
          <div class="chat__meta">
            <h1 class="chat__title">{{ title }}</h1>
            <p v-if="subtitle" class="chat__sub">{{ subtitle }}</p>
          </div>
        </button>
        <div class="chat__acts">
          <slot name="actions" />
          <button v-if="drawerAvailable" type="button" class="chat__ib" :title="drawerTitle" @click="toggleDrawer">
            <AppIcon name="panelLeft" :size="16" />
          </button>
        </div>
      </header>

      <div ref="bodyEl" class="chat__body" :class="{ 'chat__body--center': centered }">
        <slot />
      </div>

      <footer class="chat__foot">
        <slot name="composer" />
        <p v-if="hint" class="chat__hint">{{ hint }}</p>
      </footer>
    </section>

    <aside v-if="drawerOpen && drawerAvailable" class="chat__drawer">
      <PaneResizeHandle
        v-if="resizableDrawer"
        v-model:width="asidePx"
        class="chat__handle"
        :storage-key="drawerStorageKey"
        :min="280"
        :max="760"
        :initial="drawerInitial"
        edge="left"
        label="调整右侧栏宽度"
      />
      <header class="chat__drawer-head">
        <span>{{ drawerTitle }}</span>
        <button type="button" class="chat__ib" title="收起" @click="drawerOpen = false"><AppIcon name="close" :size="14" /></button>
      </header>
      <div class="chat__drawer-body"><slot name="drawer" /></div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import AppIcon from '../primitives/AppIcon.vue';
import PaneResizeHandle from '../layout/PaneResizeHandle.vue';

const props = withDefaults(defineProps<{
  title: string;
  subtitle?: string;
  initial: string;
  drawerTitle?: string;
  /** 右栏宽度：产物抽屉用默认值；办公的文件编辑器这类常驻面板传更宽的值 */
  drawerWidth?: string;
  drawerAvailable?: boolean;
  drawerOpen?: boolean;
  hint?: string;
  /** 空态时把内容垂直居中，像产品首页而不是一屏空白 */
  centered?: boolean;
  /** 隐藏顶部标题行（首页这类不需要再报一次「你在哪」的场景） */
  headless?: boolean;
  /** 对话流变化（新行）时自动贴底；用户往上翻时不打扰 */
  follow?: number;
  /** 右侧栏允许手动拖动改宽度（赛程/信息源这类常驻栏需要） */
  resizableDrawer?: boolean;
  drawerStorageKey?: string;
  /** 未记住过宽度时的初始像素宽度：办公编辑器这类默认要更宽 */
  drawerInitial?: number;
}>(), {
  subtitle: '',
  drawerTitle: '与本次任务相关',
  drawerWidth: 'var(--layout-context-panel)',
  drawerAvailable: false,
  drawerOpen: false,
  hint: '',
  centered: false,
  headless: false,
  follow: 0,
  resizableDrawer: true,
  drawerStorageKey: 'superedu:agent-drawer-width',
  drawerInitial: 380,
});

const emit = defineEmits<{ 'update:drawerOpen': [open: boolean]; profile: [] }>();

const bodyEl = ref<HTMLElement | null>(null);
const drawerOpen = ref(props.drawerOpen);
/** 可缩放右栏的像素宽度：把手挂载后会把上次记住的宽度回写进来 */
const asidePx = ref(props.drawerInitial);
const asideWidth = computed(() => (props.resizableDrawer ? asidePx.value + 'px' : props.drawerWidth));

watch(() => props.drawerOpen, (value) => { drawerOpen.value = value; });
watch(drawerOpen, (value) => emit('update:drawerOpen', value));

watch(() => props.follow, async () => {
  await nextTick();
  const el = bodyEl.value;
  if (!el) return;
  const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
  if (nearBottom) el.scrollTop = el.scrollHeight;
});

function toggleDrawer(): void {
  drawerOpen.value = !drawerOpen.value;
}
</script>

<style scoped>
.chat {
  position: relative;
  display: grid; width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: hidden;
  grid-template-columns: minmax(0, 1fr);
  /* 行高必须被容器锁死：右栏里放的是可滚动的编辑器，否则内容会把整行顶高、对话区被藏起来 */
  grid-template-rows: minmax(0, 1fr);
  background: transparent;
}
/* 右栏宽度受像素值与最小主区约束：窗口够宽时拖到多宽就多宽（办公文件编辑器要能拉大），
   主区至少留 360px；窗口窄时走下方 56% 上限 */
.chat--drawer { grid-template-columns: minmax(0, 1fr) min(var(--chat-aside-w, 380px), max(280px, calc(100% - 360px))); }
.chat__main { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; min-width: 0; min-height: 0; }

.chat__head {
  grid-row: 1;
  display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2) var(--space-3);
  min-width: 0;
  padding: var(--space-3) clamp(var(--space-3), 2vw, var(--space-6)); border-bottom: 1px solid var(--color-border);
}
.chat__id { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 180px; }
.chat__id--btn { padding: 0; font: inherit; color: inherit; text-align: left; background: transparent; border: 0; cursor: pointer; border-radius: var(--radius-sm); }
.chat__id--btn:hover .chat__title { color: var(--color-primary); }
.chat__avatar {
  display: grid; place-items: center; width: 30px; height: 30px; border-radius: 9px; flex: none;
  background: transparent; color: var(--color-text-primary);
  font-size: var(--font-size-xs); font-weight: 600;
  border: 1px solid var(--color-border-strong);
}
.chat__meta { min-width: 0; }
.chat__title { margin: 0; font-size: var(--font-size-base); color: var(--color-text-primary); }
.chat__sub { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chat__acts { margin-left: auto; display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); min-width: 0; }
.chat__ib {
  display: grid; place-items: center; width: 30px; height: 30px; border-radius: var(--radius-sm);
  border: 1px solid var(--color-border); background: transparent; color: var(--color-text-secondary); cursor: pointer;
}
.chat__ib:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }

.chat__body { grid-row: 2; min-height: 0; min-width: 0; overflow-y: auto; overflow-x: hidden; padding: 0 clamp(var(--space-3), 2vw, var(--space-6)); }
.chat__body--center { display: grid; align-content: safe center; }
/* 窗口不高时别硬居中：从顶部开始排，滚得到全部内容，也不会被截掉半截 */
@media (max-height: 780px) { .chat__body--center { align-content: start; } }
.chat__foot { grid-row: 3; min-width: 0; padding: var(--space-3) clamp(var(--space-3), 2vw, var(--space-6)) var(--space-4); border-top: 1px solid var(--color-border); background: var(--color-bg); }
.chat__hint { margin: 6px 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); text-align: center; }

.chat__drawer { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; border-left: 1px solid var(--color-border); background: var(--color-bg-elevated); }
/* 抽屉 overflow:hidden 会把贴边的把手裁掉一半，往内挪满整个命中区 */
.chat__drawer .chat__handle { left: 0; z-index: 7; }
/* 抽屉头固定、内容区吃掉剩余高度：编辑器这类面板要撑满，否则只按内容收成一窄条 */
.chat__drawer-head { flex: none; }
.chat__drawer-head { display: flex; align-items: center; justify-content: space-between; padding: var(--space-3); border-bottom: 1px solid var(--color-border); font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.chat__drawer-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--space-3); display: flex; flex-direction: column; }

/* 窄窗时抽屉仍然挤压主区（不再绝对定位覆盖对话与输入框），宽度最多占 56% */
@media (max-width: 900px) {
  .chat--drawer { grid-template-columns: minmax(0, 1fr) min(var(--chat-aside-w, 360px), 56%); }
}
</style>