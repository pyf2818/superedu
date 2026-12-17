/**
 * 侧栏宽度：拖拽调整、双击复位、键盘左右微调，按 storageKey 记在本机。
 * 只负责宽度数值，怎么用（CSS 变量 / grid 列宽）交给调用方。
 */
import { onBeforeUnmount, ref, watch } from 'vue';

export interface PaneResizeOptions {
  /** 每栏一个键：不同界面的侧栏各记各的宽度 */
  storageKey: string;
  min: number;
  max: number;
  initial: number;
  /**
   * 把手所在边：'right' = 栏在左侧、把手贴栏右缘（往右拖变宽）；
   * 'left' = 栏在右侧、把手贴栏左缘（往左拖变宽）。
   */
  edge?: 'left' | 'right';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function usePaneResize(options: PaneResizeOptions) {
  const edge = options.edge ?? 'right';
  const width = ref(readWidth());
  const dragging = ref(false);
  let startX = 0;
  let startWidth = 0;

  function readWidth(): number {
    try {
      const raw = localStorage.getItem(options.storageKey);
      const parsed = raw === null ? Number.NaN : Number(raw);
      if (Number.isFinite(parsed)) return clamp(parsed, options.min, options.max);
    } catch {
      // 隐私模式或存储被禁用：用默认宽度，不影响使用
    }
    return clamp(options.initial, options.min, options.max);
  }

  watch(width, (next) => {
    try {
      localStorage.setItem(options.storageKey, String(next));
    } catch {
      // 存不下就算了，宽度当次会话仍然生效
    }
  });

  function set(next: number): void {
    width.value = clamp(next, options.min, options.max);
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    dragging.value = true;
    startX = event.clientX;
    startWidth = width.value;
    try {
      (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
    } catch {
      // 合成事件或指针已释放时捕获会抛错；window 监听仍能完成拖拽
    }
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    // 拖拽期间全局锁光标，鼠标划到别的区域也不会变回箭头
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }

  function onPointerMove(event: PointerEvent): void {
    if (!dragging.value) return;
    const delta = (event.clientX - startX) * (edge === 'right' ? 1 : -1);
    set(startWidth + delta);
  }

  function onPointerUp(): void {
    if (!dragging.value) return;
    dragging.value = false;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }

  function reset(): void {
    set(options.initial);
  }

  function onKeydown(event: KeyboardEvent): void {
    const forward = event.key === 'ArrowRight';
    const backward = event.key === 'ArrowLeft';
    if (!forward && !backward) return;
    event.preventDefault();
    const step = event.shiftKey ? 48 : 16;
    // 键盘方向与视觉一致：右方向键让「左侧栏」变宽，让「右侧栏」变窄
    const grow = edge === 'right' ? forward : backward;
    set(width.value + (grow ? step : -step));
  }

  onBeforeUnmount(onPointerUp);

  return { width, dragging, onPointerDown, onKeydown, reset, set };
}