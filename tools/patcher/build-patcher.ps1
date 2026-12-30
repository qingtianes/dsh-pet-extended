<#
.SYNOPSIS
  将当前构建好的 dsh-pet-extended 纯代码层（不含任何上游动画素材）打包成单文件 Windows GUI 补丁安装器 EXE。
.DESCRIPTION
  1. 清理 upstream/lib 下的旧 chunk 后重新执行两步构建（npx tsdown + npm run build:desktop-core）
  2. 只打包 lib/*.js 与 runtime/electron-helper/** 为 payload.zip（约 2 MB，不含 assets/ 与 node_modules/）
  3. 使用 Windows 内置 .NET Framework 4.x csc.exe 将 Patcher.cs + payload.zip 编译成单文件 EXE：
     dist/dsh-pet-extended-patcher-0.4.15.exe
#>
param(
  [string]$UpstreamDir = (Join-Path (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path 'upstream'),
  [string]$OutDir = (Join-Path (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path 'dist'),
  [string]$Version = '0.4.15',
  [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

if (-not (Test-Path (Join-Path $UpstreamDir 'package.json'))) {
  throw "找不到 upstream 目录：$UpstreamDir"
}

if (-not $SkipBuild) {
  Write-Host '[1/3] 清理旧 lib/*.js 并执行两步构建（tsdown + build:desktop-core）...' -ForegroundColor Cyan
  $libDir = Join-Path $UpstreamDir 'lib'
  if (Test-Path $libDir) {
    Get-ChildItem -LiteralPath $libDir -Filter '*.js' -File | Remove-Item -Force
  }
  Push-Location $UpstreamDir
  try {
    & npx tsdown
    if ($LASTEXITCODE -ne 0) { throw 'tsdown 构建失败' }
    & npm run build:desktop-core
    if ($LASTEXITCODE -ne 0) { throw 'build:desktop-core 构建失败' }
  } finally {
    Pop-Location
  }
}

Write-Host '[2/3] 打包纯代码层 payload.zip（仅 lib/*.js 与 runtime/electron-helper/**，不含素材）...' -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$stage = Join-Path ([IO.Path]::GetTempPath()) ('dsh-pet-patcher-stage-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$payloadZip = Join-Path $stage 'payload.zip'
$payloadTree = Join-Path $stage 'tree'

try {
  New-Item -ItemType Directory -Force -Path (Join-Path $payloadTree 'lib') | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $payloadTree 'runtime\electron-helper') | Out-Null

  # Copy ONLY built JS files under lib/ (no .d.ts types needed at runtime)
  Get-ChildItem -LiteralPath (Join-Path $UpstreamDir 'lib') -Filter '*.js' -File | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $payloadTree 'lib') -Force
  }
  # Copy entire runtime/electron-helper/**
  Copy-Item -Path (Join-Path $UpstreamDir 'runtime\electron-helper\*') -Destination (Join-Path $payloadTree 'runtime\electron-helper') -Recurse -Force
  # Copy package.json as version metadata (Patcher.cs reads dshPetExtended from it without overwriting app.asar's main field)
  Copy-Item -LiteralPath (Join-Path $UpstreamDir 'package.json') -Destination (Join-Path $payloadTree 'package.json') -Force

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::CreateFromDirectory($payloadTree, $payloadZip, [IO.Compression.CompressionLevel]::Optimal, $false)
  $zipKB = [Math]::Round((Get-Item $payloadZip).Length / 1KB, 1)
  Write-Host ("    payload.zip 大小：{0} KB" -f $zipKB)

  Write-Host '[3/3] 编译单文件 Windows GUI 补丁器 EXE...' -ForegroundColor Cyan
  $csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
  if (-not (Test-Path $csc)) { throw "未找到 .NET Framework csc.exe：$csc" }

  $outExe = Join-Path $OutDir ("dsh-pet-extended-patcher-" + $Version + ".exe")
  $srcCs = Join-Path $PSScriptRoot 'Patcher.cs'
  $icoPath = Join-Path $repoRoot 'tools\pet.ico'

  $cscArgs = @(
    '/nologo',
    '/optimize+',
    '/target:winexe',
    "/out:$outExe",
    '/reference:System.Windows.Forms.dll',
    '/reference:System.Drawing.dll',
    '/reference:System.IO.Compression.dll',
    '/reference:System.IO.Compression.FileSystem.dll',
    '/reference:System.Web.Extensions.dll',
    "/resource:$payloadZip,dsh-pet-extended-payload.zip"
  )
  if (Test-Path $icoPath) {
    $cscArgs += "/win32icon:$icoPath"
    $cscArgs += "/resource:$icoPath,dsh-pet-extended.ico"
  }
  $cscArgs += $srcCs

  & $csc @cscArgs
  if ($LASTEXITCODE -ne 0) { throw 'csc.exe 编译失败' }

  $exeItem = Get-Item $outExe
  $exeHash = (Get-FileHash $outExe -Algorithm SHA256).Hash.ToLower()
  Write-Host ("✓ 编译完成：{0} ({1:N2} MB)" -f $outExe, ($exeItem.Length / 1MB)) -ForegroundColor Green
  Write-Host ("  SHA256: {0}" -f $exeHash)
} finally {
  if (Test-Path $stage) { Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue }
}
