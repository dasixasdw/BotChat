# 兼容 Windows PowerShell 5.1 / PowerShell 7
<#
.SYNOPSIS
    生成 RoboChat 开发/内测用自签名代码签名证书，并导入当前用户的受信任存储

.DESCRIPTION
    用于本机/内网测试"已签名安装包"的效果：
      1. 在 CurrentUser\My 创建代码签名证书（SHA256，默认 3 年）
      2. 导出 .pfx（含私钥，用于签名）与 .cer（公钥，用于信任）
      3. 把 .cer 导入 CurrentUser\Root 与 CurrentUser\TrustedPublisher
      4. 输出证书 SHA1 指纹（用于 tauri build 的 certificateThumbprint）

    ⚠️ 自签名证书只在本机/导入了根证书的机器上被信任；对外分发请购买正式代码签名证书
    （OV/EV 或 Azure Trusted Signing），否则用户仍会看到 SmartScreen 警告。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts/generate-dev-cert.ps1

.EXAMPLE
    # 机器级信任（所有用户，需管理员）：
    powershell -ExecutionPolicy Bypass -File scripts/generate-dev-cert.ps1 -MachineWide
#>
[CmdletBinding()]
param(
    [string]$Subject = 'CN=RoboChat Dev, O=RoboChat',
    [string]$OutDir = '',
    [string]$PfxPassword = 'robochat-dev-signing',
    [switch]$MachineWide,
    [int]$ValidYears = 3
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($OutDir)) {
    $OutDir = Join-Path $root '.cache\signing'
}
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

function Write-Step([string]$Message) { Write-Host ""; Write-Host "> $Message" -ForegroundColor Cyan }
function Write-Ok([string]$Message) { Write-Host "  [OK] $Message" -ForegroundColor Green }

Write-Step '创建自签名代码签名证书（CurrentUser\My）'
$cert = New-SelfSignedCertificate `
    -Type CodeSigningCert `
    -Subject $Subject `
    -KeyAlgorithm RSA `
    -KeyLength 3072 `
    -HashAlgorithm SHA256 `
    -KeyUsage DigitalSignature `
    -KeyExportPolicy Exportable `
    -CertStoreLocation 'Cert:\CurrentUser\My' `
    -NotAfter (Get-Date).AddYears($ValidYears)

Write-Ok "证书: $($cert.Subject)"
Write-Ok "SHA1 指纹: $($cert.Thumbprint)"

Write-Step '导出证书文件'
$cerPath = Join-Path $OutDir 'robochat-dev.cer'
$pfxPath = Join-Path $OutDir 'robochat-dev.pfx'
Export-Certificate -Cert $cert -FilePath $cerPath -Force | Out-Null
$securePassword = ConvertTo-SecureString $PfxPassword -AsPlainText -Force
Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $securePassword -Force | Out-Null
Write-Ok "公钥: $cerPath"
Write-Ok "私钥: $pfxPath （密码: $PfxPassword）"

Write-Step '导入受信任存储（让本机信任该签名）'
if ($MachineWide) {
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if (-not $isAdmin) { throw 'MachineWide 需要管理员权限：请以管理员身份运行 PowerShell' }
    Import-Certificate -FilePath $cerPath -CertStoreLocation 'Cert:\LocalMachine\Root' | Out-Null
    Import-Certificate -FilePath $cerPath -CertStoreLocation 'Cert:\LocalMachine\TrustedPublisher' | Out-Null
    Write-Ok '已导入 LocalMachine\Root 与 LocalMachine\TrustedPublisher'
} else {
    Import-Certificate -FilePath $cerPath -CertStoreLocation 'Cert:\CurrentUser\Root' | Out-Null
    Import-Certificate -FilePath $cerPath -CertStoreLocation 'Cert:\CurrentUser\TrustedPublisher' | Out-Null
    Write-Ok '已导入 CurrentUser\Root 与 CurrentUser\TrustedPublisher'
}

Write-Step '完成'
Write-Host '构建已签名安装包（本机自签名）：' -ForegroundColor Green
Write-Host ('  powershell -ExecutionPolicy Bypass -File scripts/build-desktop.ps1 -Sign -CertThumbprint ' + $cert.Thumbprint)
Write-Host ''
Write-Host '或设置环境变量后直接构建：' -ForegroundColor DarkGray
Write-Host ('  $env:ROBOCHAT_CERT_THUMBPRINT="' + $cert.Thumbprint + '"; pnpm build:desktop')
Write-Host ''
Write-Host '验证签名：' -ForegroundColor DarkGray
Write-Host '  powershell -ExecutionPolicy Bypass -File scripts/sign-windows.ps1 -VerifyOnly'
