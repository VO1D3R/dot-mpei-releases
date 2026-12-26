# Собирает установочные пакеты расширения для Chrome и Firefox.
# Запуск: powershell -ExecutionPolicy Bypass -File .\build.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = $PSScriptRoot
$src = Join-Path $root 'extension'
$dist = Join-Path $root 'dist'
$icons = Join-Path $src 'icons'

# --- иконки: тёмный квадрат + мятная стрелка, как в интерфейсе ---
function New-Icon([int]$size, [string]$path) {
  $scale = ($size * 4) / 128.0            # рисуем крупно и уменьшаем — так чище края
  $big = $size * 4
  $bmp = New-Object System.Drawing.Bitmap $big, $big
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)

  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $x = [float](4 * $scale); $y = [float](4 * $scale)
  $w = [float](120 * $scale); $h = [float](120 * $scale); $d = [float](56 * $scale)
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()

  $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#14171c'))
  $g.FillPath($bg, $p)

  $pen = New-Object System.Drawing.Pen ([System.Drawing.ColorTranslator]::FromHtml('#5eead4')), ([float](12 * $scale))
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $g.DrawLine($pen, [float](64 * $scale), [float](30 * $scale), [float](64 * $scale), [float](80 * $scale))
  $g.DrawLines($pen, @(
    [System.Drawing.PointF]::new([float](42 * $scale), [float](58 * $scale)),
    [System.Drawing.PointF]::new([float](64 * $scale), [float](82 * $scale)),
    [System.Drawing.PointF]::new([float](86 * $scale), [float](58 * $scale))))
  $g.DrawLine($pen, [float](42 * $scale), [float](100 * $scale), [float](86 * $scale), [float](100 * $scale))

  $small = New-Object System.Drawing.Bitmap $size, $size
  $sg = [System.Drawing.Graphics]::FromImage($small)
  $sg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $sg.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $sg.DrawImage($bmp, 0, 0, $size, $size)

  $small.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $sg.Dispose(); $small.Dispose(); $g.Dispose(); $bmp.Dispose(); $pen.Dispose(); $bg.Dispose(); $p.Dispose()
}

New-Item -ItemType Directory -Path $icons -Force | Out-Null
foreach ($n in 16, 32, 48, 128) { New-Icon $n (Join-Path $icons ("icon{0}.png" -f $n)) }

# --- манифесты: один исходник, две платформы ---
function Clone($o) { return ($o | ConvertTo-Json -Depth 20 | ConvertFrom-Json) }
function Write-Json($o, [string]$path) {
  $json = $o | ConvertTo-Json -Depth 20
  [System.IO.File]::WriteAllText($path, $json, (New-Object System.Text.UTF8Encoding($false)))
}

$base = Get-Content (Join-Path $src 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $base.version

$chrome = Clone $base
$chrome.PSObject.Properties.Remove('browser_specific_settings')
$chrome.background = [pscustomobject]@{ service_worker = 'src/background.js' }

$firefox = Clone $base
$firefox.background = [pscustomobject]@{ scripts = @('src/background.js') }

Remove-Item $dist -Recurse -Force -ErrorAction SilentlyContinue
foreach ($pair in @(@{ name = 'chrome'; manifest = $chrome }, @{ name = 'firefox'; manifest = $firefox })) {
  $dir = Join-Path $dist $pair.name
  New-Item -ItemType Directory -Path $dir -Force | Out-Null
  Copy-Item (Join-Path $src '*') $dir -Recurse -Force
  Write-Json $pair.manifest (Join-Path $dir 'manifest.json')
}

# --- упаковка: zip для Chrome, xpi для Firefox ---
# Имена внутри zip — только с «/»: .NET Framework пишет «\», и браузер такой пакет не читает.
function New-Zip([string]$dir, [string]$zip) {
  Remove-Item $zip -Force -ErrorAction SilentlyContinue
  $z = [System.IO.Compression.ZipFile]::Open($zip, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    Get-ChildItem $dir -Recurse -File | ForEach-Object {
      $rel = $_.FullName.Substring($dir.Length + 1).Replace('\', '/')
      $e = $z.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::Optimal)
      $out = $e.Open()
      $in = [System.IO.File]::OpenRead($_.FullName)
      $in.CopyTo($out)
      $in.Dispose(); $out.Dispose()
    }
  } finally { $z.Dispose() }
}

$chromeZip = Join-Path $dist ("dot-mpei-{0}-chrome.zip" -f $version)
$ffXpi = Join-Path $dist ("dot-mpei-{0}-firefox.xpi" -f $version)
New-Zip (Join-Path $dist 'chrome') $chromeZip
New-Zip (Join-Path $dist 'firefox') $ffXpi

$check = Get-Content (Join-Path $dist 'chrome\manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $check.background.service_worker -or $check.PSObject.Properties.Name -contains 'browser_specific_settings') {
  throw 'Chrome-манифест собран неверно'
}
$check = Get-Content (Join-Path $dist 'firefox\manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $check.background.scripts -or -not $check.browser_specific_settings.gecko.id -or
    -not $check.browser_specific_settings.gecko.update_url) {
  throw 'Firefox-манифест собран неверно'
}

# --- манифест автообновления: кладётся в репозиторий релизов рядом с подписанным .xpi ---
$addonId = $check.browser_specific_settings.gecko.id
Write-Json ([pscustomobject]@{ addons = [pscustomobject]@{ $addonId = [pscustomobject]@{
  updates = @([pscustomobject]@{ version = $version; update_link = 'https://vo1d3r.github.io/dot-mpei-releases/dot-mpei.xpi' })
} } }) (Join-Path $dist 'updates.json')

$installText = @'
DOT МЭИ — скачать материалы, версия {{VERSION}}

Firefox / Zen (подписанная сборка Mozilla)
1. Скачайте dot-mpei.xpi:
   https://vo1d3r.github.io/dot-mpei-releases/dot-mpei.xpi
   (или возьмите dot-mpei-{{VERSION}}-firefox-signed.xpi из этой папки).
2. Откройте файл в Firefox или Zen (Файл → Открыть файл… либо перетащите .xpi в окно)
   и подтвердите установку.
Расширение установится постоянно и будет обновляться само через updates.json.

Chrome / Edge / Chromium (Chrome Web Store пока не подключён)
1. Распакуйте dot-mpei-{{VERSION}}-chrome.zip в отдельную папку (например, dot-mpei-chrome).
2. Откройте chrome://extensions (или edge://extensions) и включите «Режим разработчика».
3. Нажмите «Загрузить распакованное» и выберите папку, куда распакован архив
   (внутри должен лежать manifest.json).
Папку не удаляйте: расширение работает из неё. Для обновления распакуйте новый zip с заменой.

Для разработки (неподписанный пакет dot-mpei-{{VERSION}}-firefox.xpi):
about:debugging#/runtime/this-firefox → «Загрузить временное дополнение…» → выбрать файл.
Работает до перезапуска браузера.

После установки откройте страницу курса на dot.mpei.ac.ru — внизу появится панель
«Скачать материалы».
'@.Replace('{{VERSION}}', $version)
[System.IO.File]::WriteAllText((Join-Path $dist 'INSTALL.txt'), $installText, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ("Готово, версия {0}" -f $version)
Get-ChildItem $dist | Where-Object { -not $_.PSIsContainer } | ForEach-Object {
  Write-Host ("  {0}  {1:N0} КБ" -f $_.Name, ($_.Length / 1KB))
}
Write-Host '  dist\chrome\   — распакованное расширение для Chrome/Edge'
Write-Host '  dist\firefox\  — распакованное расширение для Firefox/Zen'
