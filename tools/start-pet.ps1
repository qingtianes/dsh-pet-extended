# 大肥鱼桌宠（补丁版）启动器：没在跑则隐藏启动；起来后或已在跑都救回主屏；不双开。
$ErrorActionPreference = 'SilentlyContinue'
$upstream = 'E:\DHS\dafeiyu-pet-047\upstream'
$env:DSH_HOME = 'E:\DHS\dafeiyu-pet-047\test-home'
$env:DSH_PET_PORT = '18755'
$env:DSH_PET_HOST = '0.0.0.0'
$env:DSH_PET_ELECTRON_DIST = 'E:\dsh-home\electron'
$listening = Get-NetTCPConnection -LocalPort 18755 -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
  Start-Process -FilePath 'E:\nodejs\node.exe' -ArgumentList 'lib\standalone.js','--port','18755' -WorkingDirectory $upstream -WindowStyle Hidden
}
$tok = (Get-Content 'E:\DHS\dafeiyu-pet-047\test-home\dsh-pet\standalone-runtime.json' -Raw | ConvertFrom-Json).token
for ($i = 0; $i -lt 30; $i++) {
  try { Invoke-RestMethod -Uri 'http://127.0.0.1:18755/health' -TimeoutSec 2 | Out-Null; break } catch { Start-Sleep -Milliseconds 500 }
}
try {
  Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:18755/dsh-pet-7340/rescue?pet=main' -Headers @{ 'x-dsh-pet-token' = $tok; 'content-type' = 'application/json' } -Body '{}' -TimeoutSec 8 | Out-Null
} catch {}
