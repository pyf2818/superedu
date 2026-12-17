# Generate desktop icon icon.png (512x512): green rounded square + white glyph
Add-Type -AssemblyName System.Drawing

$size = 512
$bmp = New-Object System.Drawing.Bitmap $size, $size
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

function RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

$g.Clear([System.Drawing.Color]::Transparent)
$path = RoundedPath 20 20 472 472 108
$rect = New-Object System.Drawing.RectangleF 20, 20, 472, 472
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(255, 15, 122, 96)), ([System.Drawing.Color]::FromArgb(255, 22, 150, 122)), 135
$g.FillPath($brush, $path)

# top highlight
$hl = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(60, 255, 255, 255)), ([System.Drawing.Color]::FromArgb(0, 255, 255, 255)), 90
$hlPath = RoundedPath 20 20 472 236 108
$g.FillPath($hl, $hlPath)

$font = [System.Drawing.Font]::new('Microsoft YaHei', [single]230, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$fmt = New-Object System.Drawing.StringFormat
$fmt.Alignment = [System.Drawing.StringAlignment]::Center
$fmt.LineAlignment = [System.Drawing.StringAlignment]::Center
$shadow = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(70, 0, 40, 30))
$glyph = [string][char]0x6559
$boxShadow = New-Object System.Drawing.RectangleF 8, 16, 512, 512
$g.DrawString($glyph, $font, $shadow, $boxShadow, $fmt)
$white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
$box = New-Object System.Drawing.RectangleF 0, 8, 512, 512
$g.DrawString($glyph, $font, $white, $box, $fmt)

$out = Join-Path $PSScriptRoot 'icon.png'
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Write-Output ('icon written: ' + $out)
