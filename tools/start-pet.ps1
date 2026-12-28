# 大肥鱼桌宠（补丁版）启动器：没在跑则隐藏启动；起来后或已在跑都救回主屏；不双开。
$ErrorActionPreference = 'SilentlyContinue'
$repoRoot = Split-Path -Parent $PSScriptRoot
$upstream = Join-Path $repoRoot 'upstream'
# 强制锁定到仓库自带的 test-home，避免被系统/用户级 DSH_HOME（如 DSH 桌面端目录）劫持到空配置目录
$env:DSH_HOME = Join-Path $repoRoot 'test-home'
$port = if ($env:DSH_PET_PORT) { [int]$env:DSH_PET_PORT } else { 18755 }
$env:DSH_PET_PORT = [string]$port
if (-not $env:DSH_PET_HOST) { $env:DSH_PET_HOST = '0.0.0.0' }
if (-not $env:DSH_PET_ELECTRON_DIST) {
  $localElectron = Join-Path $env:DSH_HOME 'electron'
  if (Test-Path $localElectron) { $env:DSH_PET_ELECTRON_DIST = $localElectron }
}
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$nodeExe = if ($nodeCmd) { $nodeCmd.Source } else { 'node' }
$listening = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
  Start-Process -FilePath $nodeExe -ArgumentList 'lib\standalone.js','--port',([string]$port) -WorkingDirectory $upstream -WindowStyle Hidden
}
for ($i = 0; $i -lt 30; $i++) {
  try { Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 2 | Out-Null; break } catch { Start-Sleep -Milliseconds 500 }
}
$runtimePath = Join-Path $env:DSH_HOME 'dsh-pet\standalone-runtime.json'
$tok = ''
if (Test-Path $runtimePath) {
  try { $tok = (Get-Content $runtimePath -Raw | ConvertFrom-Json).token } catch {}
}
if ($tok) {
  try {
    Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$port/dsh-pet-7340/rescue?pet=main" -Headers @{ 'x-dsh-pet-token' = $tok; 'content-type' = 'application/json' } -Body '{}' -TimeoutSec 8 | Out-Null
  } catch {}
}
