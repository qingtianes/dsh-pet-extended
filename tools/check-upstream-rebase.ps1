<#
.SYNOPSIS
  上游出新版时用：取一份干净的新版 dsh-pet，把 patches/ 下全部补丁按序试打一遍，
  报告哪些补丁、哪些文件对不上。只在临时目录里操作，不碰 upstream/ 开发树。

.DESCRIPTION
  1. 对照组：先在干净的旧版（默认 0.4.14）上打一遍，必须全部干净，否则说明方法本身有问题。
  2. 普通模式（--reject）：只看上下文能不能对上，统计被拒的 hunk。
  3. 三方合并（--3way）：先提交旧版再提交新版，借补丁 index 行里的原始 blob 自动合并，
     统计剩下需要手工解决的冲突块（<<<<<<<）。
  shared-core.js 是构建产物，它的冲突不用手工解，搬迁后重新构建即可。

.EXAMPLE
  pwsh -File tools\check-upstream-rebase.ps1 -NewVersion 0.4.14
  pwsh -File tools\check-upstream-rebase.ps1 -NewVersion 0.4.14 -Keep   # 保留临时目录，方便看冲突
#>
param(
  [Parameter(Mandatory)][string]$NewVersion,
  [string]$BaseVersion = '0.4.14',
  [string]$WorkDir = (Join-Path $env:TEMP "dsh-pet-rebase-$NewVersion"),
  [switch]$Keep
)
$ErrorActionPreference = 'Continue'
$repo = Split-Path $PSScriptRoot -Parent
$patches = Get-ChildItem (Join-Path $repo 'patches') -Filter '0*.patch' | Sort-Object Name

if (Test-Path $WorkDir) { Remove-Item $WorkDir -Recurse -Force }
New-Item -ItemType Directory $WorkDir | Out-Null
Push-Location $WorkDir
try {
  foreach ($v in $BaseVersion, $NewVersion) {
    npm pack "dsh-pet@$v" --silent | Out-Null
    New-Item -ItemType Directory "v$v" | Out-Null
    tar -xzf "dsh-pet-$v.tgz" -C "v$v"
  }
} finally { Pop-Location }
$base = Join-Path $WorkDir "v$BaseVersion\package"
$new  = Join-Path $WorkDir "v$NewVersion\package"

function New-Repo([string]$dir, [string]$src, [string]$hist) {
  New-Item -ItemType Directory $dir | Out-Null
  git -C $dir init -q
  git -C $dir config core.autocrlf false
  git -C $dir config user.email x@x
  git -C $dir config user.name x
  if ($hist) {
    Copy-Item "$hist\*" $dir -Recurse -Force
    git -C $dir add -A; git -C $dir commit -q -m hist
    Get-ChildItem $dir -Force | Where-Object Name -ne '.git' | Remove-Item -Recurse -Force
  }
  Copy-Item "$src\*" $dir -Recurse -Force
  git -C $dir add -A; git -C $dir commit -q --allow-empty -m base
}

function Test-Reject([string]$label, [string]$src) {
  $dir = Join-Path $WorkDir "reject-$label"
  New-Repo $dir $src $null
  foreach ($p in $patches) {
    $out = git -C $dir apply --reject --whitespace=nowarn $p.FullName 2>&1 | Out-String
    $ok = ($LASTEXITCODE -eq 0)
    $files = [regex]::Matches($out, 'Applying patch (\S+) with (\d+) reject') | ForEach-Object { "$($_.Groups[1].Value)($($_.Groups[2].Value))" }
    [pscustomobject]@{ 补丁 = $p.Name.Substring(0, 4); 干净 = $ok; 被拒hunk = ([regex]::Matches($out, 'Rejected hunk')).Count; 文件 = ($files -join ' ') }
    git -C $dir add -A 2>$null | Out-Null
  }
}

"== 对照组：干净 $BaseVersion（应当全部干净）=="
$ctrl = Test-Reject $BaseVersion $base
$ctrl | Format-Table -AutoSize | Out-String -Width 240
if ($ctrl | Where-Object { -not $_.干净 }) { Write-Warning '对照组没有全绿，下面的结果不可信，先查方法'; }

"== 普通模式：干净 $NewVersion =="
$rej = Test-Reject $NewVersion $new
$rej | Format-Table -AutoSize -Wrap | Out-String -Width 240
"直接打上：$(($rej | Where-Object 干净).Count) / $($rej.Count)　被拒 hunk 合计：$(($rej | Measure-Object 被拒hunk -Sum).Sum)"

"== 三方合并：$BaseVersion → $NewVersion =="
$dir3 = Join-Path $WorkDir "3way-$NewVersion"
New-Repo $dir3 $new $base
$r3 = foreach ($p in $patches) {
  $out = git -C $dir3 apply --3way --whitespace=nowarn $p.FullName 2>&1 | Out-String
  $ok = ($LASTEXITCODE -eq 0)
  $conf = [regex]::Matches($out, "Applied patch to '([^']+)' with conflicts") | ForEach-Object { $_.Groups[1].Value }
  [pscustomobject]@{ 补丁 = $p.Name.Substring(0, 4); 干净 = $ok; 冲突文件 = ($conf -join ' | ') }
  git -C $dir3 add -A 2>$null | Out-Null
}
$r3 | Format-Table -AutoSize -Wrap | Out-String -Width 240
"自动合并干净：$(($r3 | Where-Object 干净).Count) / $($r3.Count)"

"== 三方合并后剩下的冲突块 =="
$blocks = Get-ChildItem $dir3 -Recurse -File -Include *.ts, *.js, *.mjs, *.html, *.json |
  Where-Object { $_.FullName -notmatch '\\(\.git|node_modules)\\' } |
  ForEach-Object {
    $n = (Select-String -Path $_.FullName -Pattern '^<<<<<<< ').Count
    if ($n) { [pscustomobject]@{ 冲突块 = $n; 文件 = $_.FullName.Substring($dir3.Length + 1) } }
  }
$blocks | Sort-Object 文件 | Format-Table -AutoSize | Out-String -Width 240
$hand = $blocks | Where-Object { $_.文件 -notmatch 'shared-core\.js$' }
"合计 $(($blocks | Measure-Object 冲突块 -Sum).Sum) 块 / $($blocks.Count) 个文件；去掉构建产物 shared-core.js 后需手工解决 $(($hand | Measure-Object 冲突块 -Sum).Sum) 块 / $($hand.Count) 个文件"

if ($Keep) { "临时目录保留在：$WorkDir（三方合并树：$dir3）" }
else { Remove-Item $WorkDir -Recurse -Force; "临时目录已删除" }
