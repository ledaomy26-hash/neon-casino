<#
  Публикация демоверсии на GitHub Pages.

  Запуск (из этой папки):
      powershell -ExecutionPolicy Bypass -File publish.ps1

  Скрипт создаёт публичный репозиторий, заливает код, включает Pages
  и дожидается первого деплоя. Единственный интерактивный шаг — вход
  в аккаунт GitHub, если он ещё не выполнен.
#>

[CmdletBinding()]
param(
  [string]$Name = 'neon-casino',
  # Публичный репозиторий нужен для бесплатного GitHub Pages
  [switch]$Private
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$gh = Join-Path $env:ProgramFiles 'GitHub CLI\gh.exe'
if (-not (Test-Path $gh)) {
  $command = Get-Command gh -ErrorAction SilentlyContinue
  if (-not $command) { throw 'GitHub CLI не найден. Установите: winget install GitHub.cli' }
  $gh = $command.Source
}

function Invoke-Gh {
  param([string[]]$Arguments)
  $output = & $gh @Arguments 2>&1
  if ($LASTEXITCODE -ne 0) { throw ($output | Out-String) }
  return $output
}

# ---------- 1. вход ----------

& $gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Host ''
  Write-Host '  Шаг 1 из 3. Вход в GitHub' -ForegroundColor Cyan
  Write-Host '  Откроется браузер — подтвердите вход, затем вернитесь сюда.' -ForegroundColor DarkGray
  Write-Host ''
  & $gh auth login --hostname github.com --git-protocol https --web
  if ($LASTEXITCODE -ne 0) { throw 'Вход не выполнен' }
}

$user = (Invoke-Gh @('api', 'user', '--jq', '.login')).Trim()
Write-Host "  Аккаунт: $user" -ForegroundColor Green

# ---------- 2. репозиторий ----------

Write-Host ''
Write-Host '  Шаг 2 из 3. Репозиторий' -ForegroundColor Cyan

$visibility = if ($Private) { '--private' } else { '--public' }
$exists = $true
& $gh repo view "$user/$Name" 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { $exists = $false }

if ($exists) {
  Write-Host "  $user/$Name уже существует — обновляем содержимое" -ForegroundColor Yellow
  if (-not (git remote 2>$null | Select-String -Pattern '^origin$' -Quiet)) {
    git remote add origin "https://github.com/$user/$Name.git"
  }
  git push -u origin main
} else {
  Invoke-Gh @('repo', 'create', $Name, $visibility, '--source=.', '--remote=origin', '--push',
    '--description', 'Демоверсия онлайн-казино: слоты, рулетка, блэкджек и кости') | Out-Null
  Write-Host "  Создан: https://github.com/$user/$Name" -ForegroundColor Green
}

# ---------- 3. Pages ----------

Write-Host ''
Write-Host '  Шаг 3 из 3. GitHub Pages' -ForegroundColor Cyan

# Источник — workflow из .github/workflows/pages.yml
& $gh api -X POST "repos/$user/$Name/pages" -f build_type=workflow 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
  # Уже включён — просто убеждаемся, что источник правильный
  & $gh api -X PUT "repos/$user/$Name/pages" -f build_type=workflow 2>&1 | Out-Null
}

Write-Host '  Ждём сборку…' -ForegroundColor DarkGray

$address = $null
for ($attempt = 0; $attempt -lt 40; $attempt++) {
  Start-Sleep -Seconds 6
  $info = & $gh api "repos/$user/$Name/pages" 2>&1
  if ($LASTEXITCODE -eq 0) {
    $parsed = $info | ConvertFrom-Json
    if ($parsed.status -eq 'built' -and $parsed.html_url) {
      $address = $parsed.html_url
      break
    }
  }
}

Write-Host ''
if ($address) {
  Write-Host '  Готово. Демоверсия доступна по адресу:' -ForegroundColor Green
  Write-Host "      $address" -ForegroundColor Yellow
  Write-Host ''
  Write-Host '  Эту ссылку можно отправлять кому угодно.' -ForegroundColor DarkGray
} else {
  Write-Host '  Репозиторий залит, сборка ещё идёт.' -ForegroundColor Yellow
  Write-Host "  Прогресс: https://github.com/$user/$Name/actions" -ForegroundColor DarkGray
  Write-Host "  Адрес будет: https://$user.github.io/$Name/" -ForegroundColor Yellow
}
Write-Host ''
