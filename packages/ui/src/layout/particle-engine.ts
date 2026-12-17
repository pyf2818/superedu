/** 动态粒子背景引擎：负责生命周期、尺寸与主题，具体绘制交给 particle-render */
import {
  buildSprite,
  drawFrame,
  parseColor,
  type FieldState,
  type Mote,
} from './particle-render.ts';

export interface ParticleEngineOptions {
  canvas: HTMLCanvasElement;
  /** 密度系数：0.5 稀疏、1 标准、1.6 浓密 */
  density?: number;
  /** 连线判定距离（CSS 像素） */
  linkDistance?: number;
}

export interface ParticleEngine {
  /** 按宿主尺寸重排画布并重新播种 */
  resize(): void;
  /** 主题变了：重读令牌色并重建光斑精灵 */
  refreshTheme(): void;
  /** 是否允许运行（高对比度 / 减少动效时只画一帧静态图） */
  setMotionAllowed(value: boolean): void;
  start(): void;
  stop(): void;
  destroy(): void;
}

export class ParticleField implements ParticleEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly density: number;
  private readonly state: FieldState;
  private pointer = { tx: 0.5, ty: 0.5, x: 0.5, y: 0.5 };
  private raf = 0;
  private last = 0;
  private running = false;
  private motionAllowed = true;

  constructor(options: ParticleEngineOptions) {
    this.canvas = options.canvas;
    this.ctx = options.canvas.getContext('2d');
    this.density = options.density ?? 1;
    this.state = {
      width: 1,
      height: 1,
      paletteAlpha: 0.3,
      dim: 1,
      linkDistance: options.linkDistance ?? 118,
      rgb: { r: 120, g: 96, b: 62 },
      sprite: null,
      motes: [],
    };
    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
  }

  private onPointerMove = (event: PointerEvent): void => {
    this.pointer.tx = event.clientX / Math.max(1, window.innerWidth);
    this.pointer.ty = event.clientY / Math.max(1, window.innerHeight);
  };

  /** 颜色来自设计令牌：浅色 0.3、深色 0.2，换主题即重读 */
  refreshTheme(): void {
    const styles = getComputedStyle(document.documentElement);
    const color = parseColor(styles.getPropertyValue('--particles-color') || 'rgba(120, 96, 62, 0.3)');
    this.state.rgb = { r: color.r, g: color.g, b: color.b };
    this.state.paletteAlpha = color.a;
    const dim = Number.parseFloat(styles.getPropertyValue('--particles-opacity'));
    this.state.dim = Number.isFinite(dim) ? Math.min(1, Math.max(0, dim)) : 1;
    this.state.sprite = buildSprite(this.state.rgb);
  }

  private seed(): void {
    const { width, height } = this.state;
    const count = Math.round(Math.min(190, Math.max(46, ((width * height) / 5200) * this.density)));
    const motes: Mote[] = [];
    for (let index = 0; index < count; index += 1) {
      const glow = index % 9 === 0;
      // 越亮的颗粒越慢，形成层次：远景慢、近景快
      const speed = glow ? 0.008 + Math.random() * 0.012 : 0.014 + Math.random() * 0.03;
      const angle = Math.random() * Math.PI * 2;
      motes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: glow ? 1.1 + Math.random() * 0.9 : 0.45 + Math.random() * 0.75,
        base: glow ? 0.5 + Math.random() * 0.24 : 0.24 + Math.random() * 0.34,
        phase: Math.random() * Math.PI * 2,
        rate: 0.00035 + Math.random() * 0.0007,
        glow,
      });
    }
    this.state.motes = motes;
  }

  /** 视差极弱：整体只偏移几像素，避免「背景在晃」的廉价感 */
  private frame(time: number, dt: number): void {
    if (!this.ctx) return;
    this.pointer.x += (this.pointer.tx - this.pointer.x) * 0.04;
    this.pointer.y += (this.pointer.ty - this.pointer.y) * 0.04;
    const sx = (this.pointer.x - 0.5) * -14;
    const sy = (this.pointer.y - 0.5) * -10;
    drawFrame(this.ctx, this.state, time, dt, sx, sy);
  }

  private tick = (now: number): void => {
    const dt = now - this.last;
    this.last = now;
    this.frame(now, dt);
    this.raf = window.requestAnimationFrame(this.tick);
  };

  resize(): void {
    const host = this.canvas.parentElement;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    this.state.width = Math.max(1, Math.round(rect.width));
    this.state.height = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.state.width * dpr);
    this.canvas.height = Math.round(this.state.height * dpr);
    this.canvas.style.width = this.state.width + 'px';
    this.canvas.style.height = this.state.height + 'px';
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.seed();
    this.frame(performance.now(), 0);
  }

  start(): void {
    if (!this.ctx) return;
    this.refreshTheme();
    if (!this.motionAllowed) {
      this.frame(performance.now(), 0);
      return;
    }
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = window.requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.raf) window.cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  setMotionAllowed(value: boolean): void {
    if (this.motionAllowed === value) return;
    this.motionAllowed = value;
    if (value) this.start();
    else this.stop();
  }

  destroy(): void {
    this.stop();
    window.removeEventListener('pointermove', this.onPointerMove);
    this.state.motes = [];
    this.state.sprite = null;
  }
}

export function createParticleEngine(options: ParticleEngineOptions): ParticleEngine {
  return new ParticleField(options);
}