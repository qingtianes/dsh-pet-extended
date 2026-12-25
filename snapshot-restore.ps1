# 独立模式配置的快照与恢复
#
# 用途：在设置页里试填 Key / 改配置之前先拍一张，弄脏了一键还原。
#   .\snapshot-restore.ps1 -Action snap      拍照
#   .\snapshot-restore.ps1 -Action list      看有哪些快照
#   .\snapshot-restore.ps1 -Action restore   还原最近一张
#   .\snapshot-restore.ps1 -Action restore -Name snap-20261110-141500

param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('snap', 'list', 'restore')]
  [string]$Action,

  [string]$Name,

  # 独立模式的 DSH_HOME（默认用项目里的 test-home）
  [string]$Home_ = (Join-Path $PSScriptRoot "test-home")
)

$ErrorActionPreference = 'Stop'
$snapRoot = Join-Path $PSScriptRoot "snapshots"

# 要备份的配置（dsh-pet 目录下的全部配置文件；electron 那 200MB 不备份）
$targets = @(
  'dsh-pet\standalone-ai.json',
  'dsh-pet\main-config.jsonc',
  'dsh-pet\memory.json',
  'dsh-pet\todos.json',
  'dsh-pet\standalone-runtime.json',
  'dsh-pet\bridge.json',
  'dsh-pet\bridge-prefs.json',
  'dsh-pet\voice.json',
  'dsh-pet\speech.json',
  'dsh-pet\dialog.json',
  'dsh-pet\notes.json'
)

function Do-Snap {
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $dir = Join-Path $snapRoot "snap-$stamp"
  New-Item -ItemType Directory -Force -Path $dir | Out-Null

  $count = 0
  foreach ($rel in $targets) {
    $src = Join-Path $Home_ $rel
    if (Test-Path $src) {
      $dst = Join-Path $dir (Split-Path $rel -Leaf)
      Copy-Item $src $dst -Force
      $count += 1
      Write-Host ("  + " + $rel + "  " + [math]::Round((Get-Item $src).Length / 1KB) + "KB") -ForegroundColor Green
    }
  }

  # 记一份清单元信息
  $meta = @{
    at     = (Get-Date).ToString('o')
    home   = $Home_
    files  = $count
  } | ConvertTo-Json
  Set-Content -Path (Join-Path $dir '_meta.json') -Value $meta -Encoding UTF8

  Write-Host ""
  Write-Host ("快照已保存：" + $dir + "（" + $count + " 个文件）") -ForegroundColor Cyan
  if ($count -eq 0) {
    Write-Host "提示：一个配置文件都没有——现在就是最干净的状态，以后可以还原到这个'空'。" -ForegroundColor Yellow
  }
}

function Do-List {
  if (-not (Test-Path $snapRoot)) {
    Write-Host "还没有任何快照" -ForegroundColor Yellow
    return
  }
  $dirs = Get-ChildItem $snapRoot -Directory | Sort-Object Name -Descending
  if ($dirs.Count -eq 0) {
    Write-Host "还没有任何快照" -ForegroundColor Yellow
    return
  }
  Write-Host "现有快照（新 → 旧）："
  foreach ($d in $dirs) {
    $files = Get-ChildItem $d.FullName -File | Where-Object { $_.Name -ne '_meta.json' }
    $names = ($files | ForEach-Object { $_.Name }) -join ', '
    Write-Host ("  " + $d.Name + "  [" + $files.Count + " 文件]  " + $names)
  }
}

function Do-Restore {
  if (-not (Test-Path $snapRoot)) { throw "没有快照可还原" }
  $dirs = Get-ChildItem $snapRoot -Directory | Sort-Object Name -Descending
  if ($dirs.Count -eq 0) { throw "没有快照可还原" }

  $pick = if ($Name) {
    $dirs | Where-Object { $_.Name -eq $Name } | Select-Object -First 1
  } else {
    $dirs | Select-Object -First 1
  }
  if (-not $pick) { throw "找不到快照：$Name" }

  Write-Host ("从快照还原：" + $pick.Name) -ForegroundColor Cyan
  $petDir = Join-Path $Home_ 'dsh-pet'
  New-Item -ItemType Directory -Force -Path $petDir | Out-Null

  # 先清掉当前这些配置（快照里没有的也要删，否则会残留上次填的 Key）
  foreach ($rel in $targets) {
    $cur = Join-Path $Home_ $rel
    if (Test-Path $cur) {
      Remove-Item $cur -Force
      Write-Host ("  - 删除 " + $rel) -ForegroundColor DarkYellow
    }
  }

  $restored = 0
  foreach ($f in (Get-ChildItem $pick.FullName -File | Where-Object { $_.Name -ne '_meta.json' })) {
    $dst = Join-Path $petDir $f.Name
    Copy-Item $f.FullName $dst -Force
    $restored += 1
    Write-Host ("  + 还原 " + $f.Name) -ForegroundColor Green
  }
  Write-Host ""
  Write-Host ("已还原 " + $restored + " 个文件。重启独立模式后生效。") -ForegroundColor Cyan
}

switch ($Action) {
  'snap' { Do-Snap }
  'list' { Do-List }
  'restore' { Do-Restore }
}
