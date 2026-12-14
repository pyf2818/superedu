# Input-channel test target window (ASCII only on purpose: PowerShell 5.1 -File reads
# scripts as ANSI, so non-ASCII source can break silent. The window itself accepts any
# Unicode input; see KEY lines in the log for what it actually received).
param([string]$Log = '')

$ErrorActionPreference = 'Stop'
if (-not $Log -or $Log.Trim() -eq '') { $Log = $env:FXZ_TARGET_LOG }
if (-not $Log -or $Log.Trim() -eq '') { $Log = Join-Path $env:TEMP 'fxz-input-target.log' }
if (Test-Path $Log) { Remove-Item $Log -Force }
function L($s) { Add-Content -Path $Log -Value $s -Encoding UTF8 }

L 'START'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
L 'ASSEMBLIES'

$form = New-Object System.Windows.Forms.Form
$form.Text = 'FXZ Input Target'
$form.Width = 520
$form.Height = 340
$form.StartPosition = 'Manual'
$form.Left = 140
$form.Top = 160
$form.TopMost = $true
$form.ShowInTaskbar = $true
L 'FORM'

$box = New-Object System.Windows.Forms.TextBox
$box.Multiline = $true
$box.Dock = 'Fill'
$box.Add_MouseDown({ param($s, $e) L ('CLICK ' + $e.X + ' ' + $e.Y + ' ' + $e.Button) })
$box.Add_KeyPress({ param($s, $e) L ('KEY ' + [int]$e.KeyChar + ' ' + $e.KeyChar) })
$form.Controls.Add($box)

$form.Add_Shown({
  $form.Activate()
  $box.Focus()
  L ('RECT ' + $form.Left + ' ' + $form.Top + ' ' + $form.Width + ' ' + $form.Height)
  L ('TITLE ' + $form.Text)
  L 'READY'
})
L 'RUN'
[void][System.Windows.Forms.Application]::Run($form)
L 'END'