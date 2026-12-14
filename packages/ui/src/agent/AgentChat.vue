<!--
  对话页骨架：顶部一行标题/状态，中间是可滚动的对话流，底部是固定输入区。
  右侧抽屉默认关闭——没有产物时不占位；有产物随时可开，但不再常驻。
-->
<template>
  <div class="chat" :class="{ 'chat--drawer': drawerOpen && drawerAvailable }" :style="{ '--chat-aside-w': drawerWidth }">
    <section class="chat__main">
      <header v-if="!headless" class="chat__head">
        <div class="chat__id">
          <span class="chat__avatar">{{ initial }}</span>
          <div class="chat__meta">
            <h1 class="chat__title">{{ title }}</h1>
            <p v-if="subtitle" class="chat__sub">{{ subtitle }}</p>
          </div>
        </div>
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
      <header class="chat__drawer-head">
        <span>{{ drawerTitle }}</span>
        <button type="button" class="chat__ib" title="收起" @click="drawerOpen = false"><AppIcon name="close" :size="14" /></button>
      </header>
      <div class="chat__drawer-body"><slot name="drawer" /></div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import AppIcon from '../primitives/AppIcon.vue';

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
});

const emit = defineEmits<{ 'update:drawerOpen': [open: boolean] }>();

const bodyEl = ref<HTMLElement | null>(null);
const drawerOpen = ref(props.drawerOpen);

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
  display: grid; height: 100%; min-height: 0; overflow: hidden;
  grid-template-columns: minmax(0, 1fr);
  /* 行高必须被容器锁死：右栏里放的是可滚动的编辑器，否则内容会把整行顶高、对话区被藏起来 */
  grid-template-rows: minmax(0, 1fr);
  background: var(--color-bg);
}
.chat--drawer { grid-template-columns: minmax(0, 1fr) var(--chat-aside-w, var(--layout-context-panel)); }
.chat__main { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; min-width: 0; min-height: 0; }

.chat__head {
  grid-row: 1;
  display: flex; align-items: center; gap: var(--space-3);
  padding: var(--space-3) var(--space-6); border-bottom: 1px solid var(--color-border);
}
.chat__id { display: flex; align-items: center; gap: 10px; min-width: 0; }
.chat__avatar {
  display: grid; place-items: center; width: 30px; height: 30px; border-radius: 9px; flex: none;
  background: linear-gradient(140deg, var(--color-accent), #8a3b23); color: #fff;
  font-size: var(--font-size-xs); font-weight: 600;
}
.chat__meta { min-width: 0; }
.chat__title { margin: 0; font-size: var(--font-size-base); color: var(--color-text-primary); }
.chat__sub { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chat__acts { margin-left: auto; display: flex; align-items: center; gap: var(--space-2); }
.chat__ib {
  display: grid; place-items: center; width: 30px; height: 30px; border-radius: var(--radius-sm);
  border: 1px solid var(--color-border); background: transparent; color: var(--color-text-secondary); cursor: pointer;
}
.chat__ib:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }

.chat__body { grid-row: 2; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 0 var(--space-6); }
.chat__body--center { display: grid; align-content: safe center; }
/* 窗口不高时别硬居中：从顶部开始排，滚得到全部内容，也不会被截掉半截 */
@media (max-height: 780px) { .chat__body--center { align-content: start; } }
.chat__foot { grid-row: 3; padding: var(--space-3) var(--space-6) var(--space-4); border-top: 1px solid var(--color-border); background: var(--color-bg); }
.chat__hint { margin: 6px 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); text-align: center; }

.chat__drawer { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; border-left: 1px solid var(--color-border); background: var(--color-bg-elevated); }
/* 抽屉头固定、内容区吃掉剩余高度：编辑器这类面板要撑满，否则只按内容收成一窄条 */
.chat__drawer-head { flex: none; }
.chat__drawer-head { display: flex; align-items: center; justify-content: space-between; padding: var(--space-3); border-bottom: 1px solid var(--color-border); font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.chat__drawer-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--space-3); display: flex; flex-direction: column; }

/* 窄窗时抽屉改为覆盖层：不挤压对话区，关掉即回到全文 */
@media (max-width: 900px) {
  .chat--drawer { grid-template-columns: minmax(0, 1fr); }
  .chat__drawer {
    position: absolute; inset: 0 0 0 auto; z-index: 5; width: min(360px, 92%);
    box-shadow: var(--shadow-pop);
  }
}
</style>