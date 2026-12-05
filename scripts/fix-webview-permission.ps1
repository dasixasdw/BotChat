# 兼容 Windows PowerShell 5.1 / PowerShell 7
<#
.SYNOPSIS
    修复 RoboChat「只有以管理员身份才能启动」的问题（需右键“以管理员身份运行”一次）

.DESCRIPTION
    原因：先用管理员权限启动过 RoboChat 时，WebView2 的用户数据目录
    (%LOCALAPPDATA%\com.robochat.desktop) 会被以管理员身份创建/占用；
    之后普通权限启动无法写入该目录 → WebView2 初始化失败（0x800700AA / 拒绝访问），
    而再次用管理员启动又“成功”，形成循环。

    本脚本：结束残留进程 → 删除被高权限创建的数据目录 → 把目录权限交还当前用户。
    执行完后请“普通双击”启动 RoboChat（不要再用管理员），让它按当前用户重建数据目录。

.EXAMPLE
    # 右键“以管理员身份运行 PowerShell”，然后：
    powershell -ExecutionPolicy Bypass -File scripts/fix-webview-permission.ps1
#>
[CmdletBinding()]
param(
    [switch]$Relaunch
)

$ErrorActionPreference = 'Stop'

function Write-Step([string]$Message) { Write-Host ""; Write-Host "> $Message" -ForegroundColor Cyan }
function Write-Ok([string]$Message) { Write-Host "  [OK] $Message" -ForegroundColor Green }
function Write-Warn([string]$Message) { Write-Host "  [!] $Message" -ForegroundColor Yellow }

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Write-Step '检查管理员权限'
if (-not $isAdmin) {
    Write-Warn '当前不是管理员。请右键 PowerShell → “以管理员身份运行”，再执行本脚本。'
    Write-Warn '（只有删除被管理员创建的数据目录才需要管理员；之后的日常启动不需要管理员。）'
    exit 1
}
Write-Ok '已获得管理员权限'

Write-Step '结束 RoboChat 相关进程'
$processes = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match 'robochat' }
if ($processes) {
    $processes | ForEach-Object { Write-Host "  结束: $($_.ProcessName) (PID=$($_.Id))" }
    $processes | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
} else {
    Write-Ok '没有正在运行的 RoboChat 进程'
}

Write-Step '删除被高权限创建的 WebView2 用户数据目录'
$dataDir = Join-Path $env:LOCALAPPDATA 'com.robochat.desktop'
$currentUser = "$env:USERDOMAIN\$env:USERNAME"
if (Test-Path $dataDir) {
    $owner = (Get-Acl $dataDir).Owner
    Write-Host "  目录: $dataDir"
    Write-Host "  当前所有者: $owner（正常应为 $currentUser）"
    try {
        Remove-Item $dataDir -Recurse -Force -ErrorAction Stop
        Write-Ok '已删除（下次普通启动会自动重建，并归当前用户所有）'
    } catch {
        Write-Warn ("删除失败: " + $_.Exception.Message)
        Write-Warn '可能仍有 WebView2 子进程占用，请重启电脑后重跑本脚本。'
        exit 1
    }
} else {
    Write-Ok '目录不存在，无需删除'
}

if ($Relaunch) {
    Write-Step '以普通权限重新启动 RoboChat'
    $exeCandidates = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\RoboChat\robochat-desktop.exe'),
        (Join-Path $env:LOCALAPPDATA 'RoboChat\robochat-desktop.exe'),
        'C:\Users\22126\Desktop\RoboChat\apps\desktop\src-tauri\target\release\robochat-desktop.exe'
    ) | Where-Object { Test-Path $_ }
    $exe = $exeCandidates | Select-Object -First 1
    if (-not $exe) {
        Write-Warn '未找到 RoboChat 可执行文件，请手动双击启动（不要用管理员）。'
    } else {
        # 通过 explorer 以当前登录用户的普通权限启动（避免继承管理员令牌）
        Start-Process explorer.exe -ArgumentList ('"' + $exe + '"')
        Write-Ok "已请求普通权限启动: $exe"
    }
}

Write-Step '完成'
Write-Host '接下来请【普通双击】启动 RoboChat（不要再用“以管理员身份运行”）。' -ForegroundColor Green
Write-Host '如果仍失败：在 RoboChat 安装目录运行以下命令收集日志并反馈：' -ForegroundColor DarkGray
Write-Host '  & ".\robochat-desktop.exe" 2> "%TEMP%\robochat-startup.log"; Get-Content "%TEMP%\robochat-startup.log"' -ForegroundColor DarkGray
