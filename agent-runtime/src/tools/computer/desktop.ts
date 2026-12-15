/**
 * 真实桌面观察通道（只读）。
 *
 * 能力边界先说清楚：这里只做「看」，不做「点」。读取窗口列表与截取屏幕都在本机完成，
 * 不注入键鼠、不激活窗口、不碰任何其他应用的状态——所以风险级是 L0，不需要人工确认。
 * 真正要「点」的部分需要本地代理与用户逐次授权，在拿到那层授权前，computer.execute 仍然只留痕不动作。
 *
 * 实现取巧但可靠：走 Windows 自带的 PowerShell + System.Drawing，不引入任何原生依赖，
 * 离线部署包不需要多带一个 exe。所有外部调用都带超时，取不到就如实报不可用。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface DesktopWindow {
  pid: number;
  process: string;
  title: string;
}

export interface DesktopProbe {
  available: boolean;
  channel: 'desktop_windows' | 'unsupported_platform' | 'probe_failed';
  platform: string;
  foreground: string;
  /** 前台窗口句柄：整份计划授权用它锁死到具体窗口实例（标题相同但句柄不同也会被拒） */
  foregroundHwnd?: number;
  windows: DesktopWindow[];
  sampledAt: string;
  error?: string;
}

export interface DesktopCapture {
  ok: boolean;
  path?: string;
  bytes?: number;
  size?: string;
  error?: string;
}

const PROBE_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class FxDesktop {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  public static string Foreground() {
    var sb = new StringBuilder(512);
    GetWindowText(GetForegroundWindow(), sb, 512);
    return sb.ToString();
  }
  public static long Hwnd() { return GetForegroundWindow().ToInt64(); }
}
"@
$titles = @(Get-Process | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle.Trim().Length -gt 0 } |
  Select-Object -First 40 @{n='pid';e={$_.Id}}, @{n='process';e={$_.ProcessName}}, @{n='title';e={$_.MainWindowTitle}})
[pscustomobject]@{ foreground = [FxDesktop]::Foreground(); hwnd = [FxDesktop]::Hwnd(); windows = $titles } | ConvertTo-Json -Depth 4 -Compress
`;

function runPowerShell(script: string, timeoutMs: number): string {
  return execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { timeout: timeoutMs, encoding: 'utf8', windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
  ).trim();
}

/** 读窗口列表与前台标题：拿不到就是拿不到，返回 available=false 与原因，不编造 */
export function probeDesktop(): DesktopProbe {
  const base = { platform: process.platform, sampledAt: new Date().toISOString() };
  if (process.platform !== 'win32') {
    return { ...base, available: false, channel: 'unsupported_platform', foreground: '', windows: [], error: '当前只在 Windows 上接入桌面观察通道' };
  }
  try {
    const raw = runPowerShell(PROBE_SCRIPT, 8000);
    const parsed = JSON.parse(raw) as { foreground?: string; hwnd?: number; windows?: DesktopWindow[] };
    const windows = Array.isArray(parsed.windows) ? parsed.windows : [];
    return {
      ...base,
      available: true,
      channel: 'desktop_windows',
      foreground: String(parsed.foreground ?? ''),
      ...(Number.isFinite(parsed.hwnd) && (parsed.hwnd ?? 0) > 0 ? { foregroundHwnd: Number(parsed.hwnd) } : {}),
      windows,
    };
  } catch (err) {
    return { ...base, available: false, channel: 'probe_failed', foreground: '', windows: [], error: err instanceof Error ? err.message : String(err) };
  }
}

/** 截当前整屏存成 PNG：路径由调用方给定（只允许落在工作区内） */
export function captureScreen(outPath: string): DesktopCapture {
  if (process.platform !== 'win32') return { ok: false, error: 'unsupported_platform' };
  mkdirSync(dirname(outPath), { recursive: true });
  // 单引号在 PowerShell 里自转义，路径中若有单引号则替换为两个
  const target = outPath.replace(/'/g, "''");
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
$bmp.Save('${target}', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
"$($b.Width)x$($b.Height)"
`;
  try {
    const size = runPowerShell(script, 12000);
    const bytes = statSync(outPath).size;
    if (!bytes) return { ok: false, error: 'empty_capture' };
    return { ok: true, path: outPath, bytes, size };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** 截图落盘位置：与演示清单同目录，便于驾驶舱一处回看 */
export function screenPath(root: string, at = Date.now()): string {
  return join(root, '.cockpit', 'screen-' + at.toString(36) + '.png');
}