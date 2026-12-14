/**
 * 生图：只认已配置的生图模型，没配就明确失败（绝不返回假图或占位图）。
 * 支持 OpenAI 兼容 /images/generations 与 SD WebUI /sdapi/v1/txt2img；ComfyUI 需要工作流 JSON，这里如实拒绝。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolSpec } from './types.ts';
import { str } from './types.ts';

export interface ImageRuntimeConfig {
  provider: string;
  baseUrl: string;
  model: string;
  size: string;
  key?: string;
}

/** 配置只从环境变量读：由后端启动流程从设置里注入，不在代码里写死任何地址 */
export function imageConfigFromEnv(env: Record<string, string | undefined> = process.env): ImageRuntimeConfig | null {
  const baseUrl = (env.SUPEREDU_IMAGE_BASE_URL ?? '').trim();
  if (!baseUrl) return null;
  return {
    provider: (env.SUPEREDU_IMAGE_PROVIDER ?? 'openai-images').trim() || 'openai-images',
    baseUrl: baseUrl.replace(/\/+$/, ''),
    model: (env.SUPEREDU_IMAGE_MODEL ?? '').trim(),
    size: (env.SUPEREDU_IMAGE_SIZE ?? '1024x1024').trim() || '1024x1024',
    key: (env.SUPEREDU_IMAGE_API_KEY ?? '').trim() || undefined,
  };
}

function sizePair(size: string): { width: number; height: number } {
  const match = /^(\d{2,4})x(\d{2,4})$/i.exec(size);
  return match ? { width: Number(match[1]), height: Number(match[2]) } : { width: 1024, height: 1024 };
}

interface ImageBytes {
  base64: string;
  ext: 'png' | 'jpg';
}

async function requestOpenAI(config: ImageRuntimeConfig, prompt: string): Promise<ImageBytes> {
  const res = await fetch(config.baseUrl + '/images/generations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(config.key ? { authorization: 'Bearer ' + config.key } : {}),
    },
    body: JSON.stringify({ model: config.model || 'dall-e-3', prompt, n: 1, size: config.size, response_format: 'b64_json' }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error('生图接口返回 HTTP ' + res.status + '：' + text.slice(0, 200));
  const data = JSON.parse(text) as { data?: Array<{ b64_json?: string; url?: string }> };
  const first = data.data?.[0];
  if (first?.b64_json) return { base64: first.b64_json, ext: 'png' };
  if (first?.url) {
    const binary = await fetch(first.url, { signal: AbortSignal.timeout(120_000) });
    if (!binary.ok) throw new Error('图片下载失败：HTTP ' + binary.status);
    const buffer = Buffer.from(await binary.arrayBuffer());
    return { base64: buffer.toString('base64'), ext: /\.jpe?g$/i.test(first.url) ? 'jpg' : 'png' };
  }
  throw new Error('生图接口未返回图片数据');
}

async function requestSdWebui(config: ImageRuntimeConfig, prompt: string): Promise<ImageBytes> {
  const { width, height } = sizePair(config.size);
  const res = await fetch(config.baseUrl + '/sdapi/v1/txt2img', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(config.key ? { authorization: 'Bearer ' + config.key } : {}) },
    body: JSON.stringify({ prompt, width, height, steps: 24, batch_size: 1 }),
    signal: AbortSignal.timeout(180_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error('SD WebUI 返回 HTTP ' + res.status + '：' + text.slice(0, 200));
  const data = JSON.parse(text) as { images?: string[] };
  const first = data.images?.[0];
  if (!first) throw new Error('SD WebUI 未返回图片数据');
  return { base64: first.replace(/^data:image\/\w+;base64,/, ''), ext: 'png' };
}

export const imageTools: ToolSpec[] = [
  {
    name: 'image.generate',
    description: '调用已配置的生图模型出图并存入产物目录（未配置时明确报缺失，不返回占位图）',
    producesArtifact: true,
    parameters: {
      prompt: { type: 'string', description: '画面描述（中文可直接用）', required: true },
      title: { type: 'string', description: '产物标题，默认取描述前 20 字' },
      size: { type: 'string', description: '尺寸 WxH，默认用设置里的值' },
    },
    async handler(args, ctx) {
      const prompt = str(args, 'prompt').trim();
      if (!prompt) return { ok: false, digest: '缺少画面描述', error: 'empty_prompt' };
      const config = imageConfigFromEnv();
      if (!config) {
        return {
          ok: false,
          digest: '未配置生图模型：请到「设置 → 模型与算力 → 生图模型」填写接入方式与接口地址，并重启后端服务',
          error: 'image_model_missing',
        };
      }
      if (config.provider === 'comfyui') {
        return { ok: false, digest: 'ComfyUI 需要工作流 JSON，当前工具不支持直接出图；请改用 SD WebUI 兼容接口或 OpenAI 兼容生图接口', error: 'unsupported_provider' };
      }
      const sizeOverride = str(args, 'size').trim();
      const effective = sizeOverride ? { ...config, size: sizeOverride } : config;
      let bytes: ImageBytes;
      try {
        bytes = effective.provider === 'sd-webui' ? await requestSdWebui(effective, prompt) : await requestOpenAI(effective, prompt);
      } catch (err) {
        return { ok: false, digest: '生图失败：' + (err instanceof Error ? err.message : String(err)), error: 'image_failed' };
      }
      const fileName = 'image-' + Date.now().toString(36) + '.' + bytes.ext;
      mkdirSync(ctx.workspace.artifacts, { recursive: true });
      const abs = join(ctx.workspace.artifacts, fileName);
      writeFileSync(abs, Buffer.from(bytes.base64, 'base64'));
      const title = str(args, 'title', prompt.slice(0, 20) || '生成图片');
      return {
        ok: true,
        digest: '已生成图片 ' + fileName + '（' + effective.provider + ' / ' + effective.size + '）',
        data: { path: abs, fileName, provider: effective.provider, size: effective.size },
        artifact: { id: 'a-' + fileName, fileName, type: 'image', title, version: 1, status: 'ready' },
      };
    },
  },
];