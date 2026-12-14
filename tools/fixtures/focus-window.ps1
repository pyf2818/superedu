# Bring a window (by exact title, from FXZ_FOCUS_TITLE) to the foreground.
# ASCII only on purpose: PowerShell 5.1 reads -File scripts as ANSI.
$ErrorActionPreference = 'Stop'
$title = $env:FXZ_FOCUS_TITLE
if (-not $title) { Write-Output 'no_title'; exit 3 }

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class FxFocus {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
}
"@

$h = [FxFocus]::FindWindow($null, $title)
if ($h -eq [IntPtr]::Zero) { Write-Output 'not_found'; exit 2 }
[void][FxFocus]::ShowWindow($h, 9)
[void][FxFocus]::BringWindowToTop($h)
$ok = [FxFocus]::SetForegroundWindow($h)
Write-Output ('ok=' + $ok)