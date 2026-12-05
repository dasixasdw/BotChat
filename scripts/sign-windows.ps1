# 兼容 Windows PowerShell 5.1 / PowerShell 7
<#
.SYNOPSIS
    对已构建的 RoboChat 产物签名 / 验证签名（Windows Authenticode）

.DESCRIPTION
    两种用法：
    1) 配合 build-desktop.ps1 -Sign：Tauri 构建时自动签名（推荐，安装包内 exe 也会签）
    2) 本脚本独立签名/验证：对 target/release 下的 exe、msi、nsis setup 做签名或签名校验

    证书来源二选一：
      -Thumbprint  ：当前用户证书存储（CurrentUser\My）中的证书 SHA1 指纹（推荐）
      -PfxPath     ：PFX 文件路径 + -PfxPassword

.EXAMPLE
    # 只验证签名状态
    powershell -ExecutionPolicy Bypass -File scripts/sign-windows.ps1 -VerifyOnly

.EXAMPLE
    # 补签（构建后手动签名）
    powershell -ExecutionPolicy Bypass -File scripts/sign-windows.ps1 -Thumbprint <SHA1>

.EXAMPLE
    # PFX 文件签名（CI 常用）
    powershell -ExecutionPolicy Bypass -File scripts/sign-windows.ps1 -PfxPath .cache/signing/robochat-dev.pfx -PfxPassword robochat-dev-signing
#>
[CmdletBinding()]
param(
    [string]$Thumbprint = '',
    [string]$PfxPath = '',
    [string]$PfxPassword = '',
    [string]$TimestampUrl = '',
    [string]$ReleaseDir = '',
    # 可选：只处理指定文件（默认扫描整个 release 目录）
    [string[]]$Files = @(),
    # 默认只校验当前 tauri.conf 版本；-AllVersions 校验目录下全部历史产物
    [switch]$AllVersions,
    [switch]$VerifyOnly
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($ReleaseDir)) {
    $ReleaseDir = Join-Path $root 'apps\desktop\src-tauri\target\release'
}

function Write-Step([string]$Message) { Write-Host ""; Write-Host "> $Message" -ForegroundColor Cyan }
function Write-Ok([string]$Message) { Write-Host "  [OK] $Message" -ForegroundColor Green }
function Write-Warn([string]$Message) { Write-Host "  [!] $Message" -ForegroundColor Yellow }

function Get-TargetFiles {
    if ($Files.Count -gt 0) {
        $resolved = @()
        foreach ($file in $Files) {
            if (Test-Path -LiteralPath $file) { $resolved += Get-Item -LiteralPath $file }
        }
        return $resolved
    }
    $files = @()
    $exe = Join-Path $ReleaseDir 'robochat-desktop.exe'
    if (Test-Path $exe) { $files += Get-Item $exe }
    $bundleDir = Join-Path $ReleaseDir 'bundle'
    if (Test-Path $bundleDir) {
        $files += Get-ChildItem $bundleDir -Recurse -File -Include '*.msi', '*.exe' -ErrorAction SilentlyContinue
    }
    if (-not $AllVersions) {
        $configPath = Join-Path $root 'apps\desktop\src-tauri\tauri.conf.json'
        if (Test-Path $configPath) {
            $currentVersion = (Get-Content $configPath -Raw -Encoding UTF8 | ConvertFrom-Json).version
            $files = @($files | Where-Object {
                $_.Name -eq 'robochat-desktop.exe' -or $_.Name -like ('*_' + $currentVersion + '_*')
            })
        }
    }
    return $files
}

function Find-SignTool {
    $kits = 'C:\Program Files (x86)\Windows Kits\10\bin'
    if (-not (Test-Path $kits)) { return $null }
    $candidates = Get-ChildItem $kits -Directory -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending |
        ForEach-Object { Join-Path $_.FullName 'x64\signtool.exe' } |
        Where-Object { Test-Path $_ }
    return ($candidates | Select-Object -First 1)
}

$targets = @(Get-TargetFiles)
if ($targets.Count -eq 0) {
    Write-Warn "未找到可签名产物（$ReleaseDir），请先执行构建。"
    exit 1
}

# ---------------------------------------------------------------- 验证模式
if ($VerifyOnly) {
    Write-Step '验证签名状态'
    $invalid = 0
    foreach ($file in $targets) {
        $signature = Get-AuthenticodeSignature $file.FullName
        $line = '{0,-45} {1,-14} {2}' -f $file.Name, $signature.Status, $(if ($signature.SignerCertificate) { $signature.SignerCertificate.Subject } else { '(未签名)' })
        if ($signature.Status -eq 'Valid') {
            Write-Host ('  [OK] ' + $line) -ForegroundColor Green
        } else {
            Write-Host ('  [X]  ' + $line) -ForegroundColor Red
            $invalid++
        }
    }
    if ($invalid -gt 0) {
        Write-Warn "有 $invalid 个文件签名无效/未签名。"
        exit 1
    }
    Write-Ok '全部产物签名有效'
    exit 0
}

# ---------------------------------------------------------------- 签名模式
$signtool = Find-SignTool
if (-not $signtool) {
    Write-Warn '未找到 signtool.exe（Windows SDK）。请安装 Windows 10/11 SDK 后重试。'
    exit 1
}
Write-Ok "signtool: $signtool"

$signArgs = @('sign', '/fd', 'sha256')
if ($Thumbprint) {
    $cert = Get-ChildItem 'Cert:\CurrentUser\My' -ErrorAction SilentlyContinue |
        Where-Object { $_.Thumbprint -eq $Thumbprint } | Select-Object -First 1
    if (-not $cert) {
        Write-Warn "当前用户证书存储中找不到指纹为 $Thumbprint 的证书。先运行 scripts/generate-dev-cert.ps1，或改用 -PfxPath。"
        exit 1
    }
    if (-not $cert.HasPrivateKey) {
        Write-Warn "证书 $Thumbprint 没有私钥，无法签名。"
        exit 1
    }
    Write-Ok "使用证书: $($cert.Subject)"
    $signArgs += @('/sha1', $Thumbprint)
} elseif ($PfxPath) {
    if (-not (Test-Path $PfxPath)) { Write-Warn "PFX 不存在: $PfxPath"; exit 1 }
    Write-Ok "使用 PFX: $PfxPath"
    $signArgs += @('/f', $PfxPath)
    if ($PfxPassword) { $signArgs += @('/p', $PfxPassword) }
} else {
    Write-Warn '请提供 -Thumbprint 或 -PfxPath（或使用 -VerifyOnly）。'
    exit 1
}

if ($TimestampUrl) {
    $signArgs += @('/tr', $TimestampUrl, '/td', 'sha256')
    Write-Ok "时间戳服务: $TimestampUrl"
}

Write-Step "签名 $($targets.Count) 个产物"
foreach ($file in $targets) {
    Write-Host ('  签名: ' + $file.Name)
    & $signtool @signArgs $file.FullName | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Warn ("签名失败: " + $file.Name)
        exit 1
    }
}

Write-Step '验证签名'
$invalid = 0
foreach ($file in $targets) {
    $signature = Get-AuthenticodeSignature $file.FullName
    if ($signature.Status -eq 'Valid') {
        Write-Host ('  [OK] ' + $file.Name + ' -> ' + $signature.SignerCertificate.Subject) -ForegroundColor Green
    } else {
        Write-Host ('  [X]  ' + $file.Name + ' -> ' + $signature.Status) -ForegroundColor Red
        $invalid++
    }
}
if ($invalid -gt 0) {
    Write-Warn '存在签名无效的产物（若为自签名证书，请先在本机信任证书：generate-dev-cert.ps1）。'
    exit 1
}
Write-Ok '签名完成且验证通过'
