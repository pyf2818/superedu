/**
 * 滚动条只在滚动时出现：给正在滚动的元素挂 .is-scrolling，停手 ~700ms 后摘掉。
 * 用事件捕获统一接管，页面里再多的滚动容器都不用逐个改。
 */
const IDLE_DELAY = 700;

let installed = false;
let timer: number | undefined;
const touched = new Set<Element>();

function clearAll(): void {
  for (const el of touched) el.classList.remove('is-scrolling');
  touched.clear();
}

function onScroll(event: Event): void {
  const target = event.target;
  const el = target instanceof Element ? target : document.scrollingElement;
  if (!el) return;
  el.classList.add('is-scrolling');
  touched.add(el);
  if (timer !== undefined) window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = undefined;
    clearAll();
  }, IDLE_DELAY);
}

/** 只装一次；重复调用直接返回，避免热更新后重复绑定 */
export function installScrollbarAutoHide(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('scroll', onScroll, { capture: true, passive: true });
  // 窗口失焦时先收干净，别留下一条常亮的滚动条
  window.addEventListener('blur', clearAll);
}