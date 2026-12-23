<#
  Локальный веб-сервер для демо-режима казино (Windows, без зависимостей).

  Запуск:
      powershell -ExecutionPolicy Bypass -File server.ps1
      powershell -ExecutionPolicy Bypass -File server.ps1 -Port 8080

  Раздаёт статику. Реальные деньги, аккаунты и касса живут в server/index.js
  на Node.js — этот скрипт нужен, чтобы просто открыть игру на компьютере.
#>

[CmdletBinding()]
param(
  [int]$Port = 8080,
  [switch]$Public
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$mimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.svg'  = 'image/svg+xml'
  '.png'  = 'image/png'
  '.ico'  = 'image/x-icon'
  '.woff2' = 'font/woff2'
  '.mp3'  = 'audio/mpeg'
  '.webmanifest' = 'application/manifest+json; charset=utf-8'
}

function Send-StaticFile($context, [string]$path) {
  $relative = [Uri]::UnescapeDataString($path.TrimStart('/'))
  if ([string]::IsNullOrWhiteSpace($relative)) { $relative = 'index.html' }
  $relative = $relative -replace '/', '\'

  $full = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $relative))

  # Наружу отдаём ТОЛЬКО файлы сайта по списку (как server/index.js): ни server с ключами
  # и базой, ни .git, ни документов. Регистр букв сравнивается точно — на Windows
  # «Server» и «server» одна папка, и проверка «не server ли это» обходилась заглавной.
  $parts = @($relative -split '[\\/]+' | Where-Object { $_ })
  $publicFiles = @('index.html', 'admin.html', 'style.css', 'manifest.webmanifest', 'sw.js')
  $publicDirs = @('js', 'fonts', 'sounds', 'icons')
  # Страницы проверки нужны разработчику на этом компьютере; в открытый режим (-Public) не попадают.
  if (-not $Public) { $publicFiles += @('_smoke.html', '_mobileview.html') }
  $allowed = $parts.Count -gt 0 -and -not ($parts | Where-Object { $_.StartsWith('.') -or $_.Contains(':') })
  if ($allowed) {
    if ($parts.Count -eq 1) { $allowed = $publicFiles -ccontains $parts[0] }
    else { $allowed = $publicDirs -ccontains $parts[0] }
  }
  if (-not $allowed -or
      -not $full.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -or
      -not (Test-Path -LiteralPath $full -PathType Leaf)) {
    $context.Response.StatusCode = 404
    $bytes = [Text.Encoding]::UTF8.GetBytes('Файл не найден')
    $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    return
  }

  $extension = [IO.Path]::GetExtension($full).ToLower()
  $type = $mimeTypes[$extension]
  if (-not $type) { $type = 'application/octet-stream' }

  $bytes = [IO.File]::ReadAllBytes($full)
  $context.Response.StatusCode = 200
  $context.Response.ContentType = $type
  $context.Response.Headers.Add('Cache-Control', 'no-store')
  $context.Response.ContentLength64 = $bytes.Length
  $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
}

$listener = New-Object System.Net.HttpListener
$prefix = if ($Public) { "http://+:$Port/" } else { "http://localhost:$Port/" }
$listener.Prefixes.Add($prefix)

try {
  $listener.Start()
} catch {
  if ($Public) {
    Write-Host "Не удалось занять $prefix (обычно нужны права администратора)." -ForegroundColor Yellow
    Write-Host 'Пробуем только локальный доступ…' -ForegroundColor Yellow
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add("http://localhost:$Port/")
    $listener.Start()
  } else {
    # Частая причина — на этом порту уже висит другое приложение. Без явного
    # сообщения легко решить, что казино запустилось, и открыть чужой сайт.
    Write-Host ''
    Write-Host "  Не удалось занять порт $Port — скорее всего, он уже занят." -ForegroundColor Red
    $busy = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($busy) {
      $owner = Get-Process -Id $busy.OwningProcess -ErrorAction SilentlyContinue
      if ($owner) { Write-Host "  Порт держит: $($owner.ProcessName) (PID $($owner.Id))" -ForegroundColor Yellow }
    }
    Write-Host '  Запустите с другим портом, например:' -ForegroundColor Yellow
    Write-Host "      powershell -ExecutionPolicy Bypass -File server.ps1 -Port 8090" -ForegroundColor Green
    Write-Host ''
    throw
  }
}

Write-Host ''
Write-Host '  Neon Casino — демо-режим запущен' -ForegroundColor Magenta
Write-Host "    http://localhost:$Port/" -ForegroundColor Green
Write-Host '    фишки виртуальные, касса выключена' -ForegroundColor DarkGray
Write-Host '    остановить: Ctrl+C' -ForegroundColor DarkGray
Write-Host ''

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    try {
      $path = $context.Request.Url.AbsolutePath
      if ($path -like '/api/*') {
        # Демо-сервер API не умеет — клиент сам переключится в локальный режим.
        $context.Response.StatusCode = 404
        $context.Response.ContentType = 'application/json; charset=utf-8'
        $bytes = [Text.Encoding]::UTF8.GetBytes('{"error":"API доступен только в серверном режиме"}')
        $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      } else {
        Send-StaticFile $context $path
      }
    } catch {
      Write-Host "Ошибка обработки запроса: $($_.Exception.Message)" -ForegroundColor Red
    } finally {
      try { $context.Response.OutputStream.Close() } catch { }
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
