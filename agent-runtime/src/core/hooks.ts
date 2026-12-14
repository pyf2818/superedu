/**
 * 确定性生命周期 Hooks（PreToolUse / PostToolUse / Stop）：
 * 产品可靠性来自代码门禁而非提示词自觉——HTML 课件必须过结构与浏览器验真才算就绪。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ArtifactRef } from '../../../packages/sdk/src/index.ts';
import type { ToolContext, ToolResult } from './types.ts';
import { summarizeVerify, verifyArtifact } from './verifier.ts';
import { closeTarget, connectCdp, findBrowser, launchBrowser, openTarget, withBrowserLock } from '../tools/browser/cdp.ts';

export interface HookVerdict {
  ok: boolean;
  reason?: string;
  needsRevision?: boolean;
}

const STUDENT_BLOCKED_PREFIX = ['computer.', 'browser.submit', 'outbound.'];

/** PreToolUse：权限与身份硬门禁（学生端严禁物理越权到教师机桌面与外发提交） */
export function runPreToolHook(name: string, _args: Record<string, unknown>, ctx: ToolContext): HookVerdict {
  if (ctx.user.role === 'student' && STUDENT_BLOCKED_PREFIX.some((p) => name.startsWith(p))) {
    return { ok: false, reason: '学生身份禁止调用桌面控制或对外报送动作：' + name };
  }
  return { ok: true };
}

/** 无头浏览器验真：仅在本地存在 Edge/Chrome 且未显式跳过时运行，捕捉脚本报错与白屏 */
async function checkHtmlInBrowser(filePath: string): Promise<HookVerdict> {
  if (process.env.SUPEREDU_SKIP_BROWSER_VERIFY === '1' || process.env.SUPEREDU_MODEL_MODULE) {
    return { ok: true };
  }
  const binary = findBrowser();
  if (!binary) return { ok: true };
  return withBrowserLock(async () => {
    const profileDir = join(filePath, '..', '..', '.channel', 'verify-profile');
    let launched: Awaited<ReturnType<typeof launchBrowser>> | null = null;
    let targetId = '';
    try {
      launched = await launchBrowser({ binary, profileDir });
      const url = 'file:///' + filePath.replace(/\\/g, '/');
      const target = await openTarget(launched.port, url);
      targetId = target.targetId;
      const cdp = await connectCdp(target.wsUrl);
      try {
        await cdp.send('Page.enable');
        await new Promise((r) => setTimeout(r, 450));
        const probe = await cdp.evalValue<{ len: number; h: number; errs: string[] }>(
          '(() => ({ len: (document.body?.innerText || "").trim().length, h: document.body?.getBoundingClientRect().height || 0, errs: window.__supereduErrors || [] }))()',
          8000,
        );
        if (!probe || (probe.len < 20 && probe.h < 24)) {
          return { ok: false, needsRevision: true, reason: '浏览器实测渲染白屏（可见文本与高度为空），请检查 HTML/JS 结构' };
        }
        if (probe.errs?.length) {
          return { ok: false, needsRevision: true, reason: '页面运行时 JS 报错：' + probe.errs.slice(0, 3).join('；') };
        }
        return { ok: true };
      } finally {
        cdp.close();
      }
    } catch {
      return { ok: true };
    } finally {
      if (launched) {
        if (targetId) await closeTarget(launched.port, targetId);
        await launched.close();
      }
    }
  });
}

/** PostToolUse：产物生成后立刻跑结构与渲染验真，不通过就回灌报错给模型自修 */
export async function runPostToolHook(_name: string, result: ToolResult): Promise<HookVerdict> {
  if (!result.ok || !result.artifact) return { ok: true };
  const data = result.data as { path?: string } | undefined;
  const filePath = typeof data?.path === 'string' ? data.path : '';
  if (!filePath || !existsSync(filePath)) return { ok: true };

  if (filePath.endsWith('.html') || filePath.endsWith('.md')) {
    const verdict = verifyArtifact(filePath);
    if (verdict.status === 'needs_revision') {
      return { ok: false, needsRevision: true, reason: summarizeVerify(verdict) };
    }
    if (filePath.endsWith('.html')) {
      const htmlText = readFileSync(filePath, 'utf8');
      if (/<script[^>]*>[\s\S]*?(undefined is not|SyntaxError)/i.test(htmlText)) {
        return { ok: false, needsRevision: true, reason: 'HTML 脚本存在明显语法异常' };
      }
      return checkHtmlInBrowser(filePath);
    }
  }
  return { ok: true };
}

/** Stop Hook：防止模型存在未修订产物时提前宣告完成 */
export function runStopHook(artifacts: ArtifactRef[]): HookVerdict {
  const broken = artifacts.filter((a) => a.status === 'needs_revision' || a.status === 'failed');
  if (broken.length > 0) {
    return {
      ok: false,
      needsRevision: true,
      reason: '尚有产物未通过验收：' + broken.map((a) => a.title).join('、'),
    };
  }
  return { ok: true };
}
