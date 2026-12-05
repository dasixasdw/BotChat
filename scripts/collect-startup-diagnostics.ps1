# 兼容 Windows PowerShell 5.1 / PowerShell 7
<#
.SYNOPSIS
    RoboChat 启动问题诊断信息收集（给其他电脑排查“无法启动 / 只有管理员能启动”用）

.DESCRIPTION
    收集系统环境、WebView2 Runtime、安装位置、启动日志、WebView2 数据目录权限、
    代码签名、Smart App Control / Defender、CodeIntegrity 事件等，输出到桌面的 txt 报告。
    只读取信息，不修改系统；请用普通权限运行（不要用管理员，便于发现权限差异）。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts/collect-startup-diagnostics.ps1
#>
param(
    [string]$OutputPath = ''
)

$ErrorActionPreference = 'SilentlyContinue'
Set-StrictMode -Off

if ([string]::IsNullOrWhiteSpace($OutputPath)) {
    $desktop = [Environment]::GetFolderPath('Desktop')
    $OutputPath = Join-Path $desktop 'RoboChat-diagnostics.txt'
}

$report = New-Object System.Collections.Generic.List[string]
function Add-Line([string]$text = '') { $report.Add($text) | Out-Null }
function Add-Section([string]$title) {
    Add-Line ''
    Add-Line ('=' * 64)
    Add-Line $title
    Add-Line ('=' * 64)
}
function Add-CommandOutput([string]$title, [scriptblock]$block) {
    Add-Line ''
    Add-Line ("--- $title ---")
    try {
        $output = & $block 2>&1 | Out-String
        if ([string]::IsNullOrWhiteSpace($output)) { Add-Line '(无输出)' } else { Add-Line ($output.TrimEnd()) }
    } catch {
        Add-Line ('(执行失败: ' + $_.Exception.Message + ')')
    }
}

Add-Line ('RoboChat 启动诊断报告')
Add-Line ('生成时间: ' + (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'))
Add-Line ('计算机: ' + $env:COMPUTERNAME + ' / 用户: ' + $env:USERDOMAIN + '\' + $env:USERNAME)
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
Add-Line ('当前进程是否管理员: ' + $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) + '（建议用普通权限运行本脚本）')

# ---------------------------------------------------------------- 1. 系统
Add-Section '1. 系统信息'
$os = Get-CimInstance Win32_OperatingSystem
Add-Line ('操作系统: ' + $os.Caption)
Add-Line ('版本: ' + $os.Version + '  Build: ' + $os.BuildNumber)
Add-Line ('系统架构: ' + $env:PROCESSOR_ARCHITECTURE)
Add-Line ('CPU: ' + (Get-CimInstance Win32_Processor | Select-Object -First 1).Name)
Add-Line ('PowerShell: ' + $PSVersionTable.PSVersion.ToString())
Add-Line ('系统语言: ' + (Get-Culture).Name)
Add-Line ('LOCALAPPDATA: ' + $env:LOCALAPPDATA)
Add-Line ('TEMP: ' + $env:TEMP)

# ---------------------------------------------------------------- 2. 进程
Add-Section '2. RoboChat 相关进程'
$procs = Get-Process | Where-Object { $_.ProcessName -match 'robochat' }
if ($procs) {
    $procs | ForEach-Object { Add-Line ('PID=' + $_.Id + ' 名称=' + $_.ProcessName + ' 路径=' + $_.Path) }
} else {
    Add-Line '(没有 RoboChat 进程在运行)'
}

# ---------------------------------------------------------------- 3. 安装位置
Add-Section '3. 安装位置 / 快捷方式 / 卸载项'
Add-Line '--- 开始菜单快捷方式 ---'
$shortcutDirs = @(
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'),
    (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'),
    (Join-Path $env:USERPROFILE 'Desktop'),
    (Join-Path $env:PUBLIC 'Desktop')
)
$shortcuts = @()
foreach ($dir in $shortcutDirs) {
    if (Test-Path $dir) {
        $shortcuts += Get-ChildItem $dir -Recurse -Filter '*RoboChat*.lnk' -ErrorAction SilentlyContinue
    }
}
if ($shortcuts) {
    $shell = New-Object -ComObject WScript.Shell
    foreach ($lnk in $shortcuts) {
        $target = ''
        try { $target = $shell.CreateShortcut($lnk.FullName).TargetPath } catch { $target = '(解析失败)' }
        Add-Line ($lnk.FullName + ' -> ' + $target)
    }
} else {
    Add-Line '(未找到 RoboChat 快捷方式)'
}
Add-Line ''
Add-Line '--- 可能的安装目录 ---'
$candidateDirs = @(
    (Join-Path $env:LOCALAPPDATA 'RoboChat'),
    (Join-Path $env:LOCALAPPDATA 'Programs\RoboChat'),
    (Join-Path $env:LOCALAPPDATA 'Programs\robochat'),
    'C:\Program Files\RoboChat',
    'C:\Program Files (x86)\RoboChat'
)
foreach ($dir in $candidateDirs) {
    if (Test-Path $dir) { Add-Line ('存在: ' + $dir) }
}
Get-ChildItem (Join-Path $env:USERPROFILE 'Desktop') -Filter 'robochat*.exe' -ErrorAction SilentlyContinue | ForEach-Object { Add-Line ('桌面便携版: ' + $_.FullName) }
Get-ChildItem (Join-Path $env:USERPROFILE 'Downloads') -Filter 'RoboChat*' -ErrorAction SilentlyContinue | ForEach-Object { Add-Line ('下载目录: ' + $_.FullName) }

Add-Line ''
Add-Line '--- 卸载注册项 ---'
$uninstallRoots = @(
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
foreach ($root in $uninstallRoots) {
    Get-ItemProperty $root -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -match 'RoboChat' } |
        ForEach-Object {
            Add-Line ('DisplayName=' + $_.DisplayName + ' Version=' + $_.DisplayVersion + ' Publisher=' + $_.Publisher)
            Add-Line ('   InstallLocation=' + $_.InstallLocation + ' UninstallString=' + $_.UninstallString)
        }
}

# ---------------------------------------------------------------- 4. WebView2
Add-Section '4. WebView2 Runtime'
$webviewKeys = @(
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKCU:\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
)
$webviewFound = $false
foreach ($key in $webviewKeys) {
    if (Test-Path $key) {
        $props = Get-ItemProperty $key
        Add-Line ($key + ' -> version=' + $props.pv + ' name=' + $props.name)
        $webviewFound = $true
    }
}
$webviewDirs = @(
    'C:\Program Files (x86)\Microsoft\EdgeWebView\Application',
    'C:\Program Files\Microsoft\EdgeWebView\Application',
    (Join-Path $env:LOCALAPPDATA 'Microsoft\EdgeWebView\Application')
)
$webviewExeFound = $false
foreach ($dir in $webviewDirs) {
    if (Test-Path $dir) {
        $versions = Get-ChildItem $dir -Directory
        foreach ($v in $versions) { Add-Line ('WebView2 目录: ' + $dir + ' -> ' + $v.Name) }
        $exe = Get-ChildItem $dir -Recurse -Filter 'msedgewebview2.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($exe) {
            Add-Line ('msedgewebview2.exe: ' + $exe.FullName + ' 版本=' + $exe.VersionInfo.FileVersion)
            $webviewExeFound = $true
        }
    }
}
if (-not $webviewFound -and -not $webviewExeFound) {
    Add-Line '!! 未检测到 WebView2 Runtime（RoboChat 依赖它，安装器应自动安装；离线环境需手动安装 Evergreen Runtime）'
}

# ---------------------------------------------------------------- 5. 启动日志
Add-Section '5. RoboChat 启动日志'
$logPaths = @(
    (Join-Path $env:LOCALAPPDATA 'RoboChat\startup-error.log'),
    (Join-Path $env:TEMP 'RoboChat\startup-error.log')
)
$logFound = $false
foreach ($logPath in $logPaths) {
    if (Test-Path $logPath) {
        Add-Line ('日志文件: ' + $logPath)
        Add-Line '--- 内容 ---'
        Get-Content $logPath -Encoding UTF8 -ErrorAction SilentlyContinue | Select-Object -First 60 | ForEach-Object { Add-Line $_ }
        $logFound = $true
    }
}
if (-not $logFound) { Add-Line '(未找到启动日志；可能是从未启动失败过，或日志目录不可写)' }

# ---------------------------------------------------------------- 6. WebView2 数据目录
Add-Section '6. WebView2 用户数据目录（权限问题的关键）'
$dataDir = Join-Path $env:LOCALAPPDATA 'com.robochat.desktop'
if (Test-Path $dataDir) {
    Add-Line ('目录: ' + $dataDir)
    $acl = Get-Acl $dataDir
    Add-Line ('所有者: ' + $acl.Owner)
    Add-Line 'ACL:'
    $acl.Access | ForEach-Object {
        Add-Line ('  ' + $_.IdentityReference + ' : ' + $_.FileSystemRights + ' (' + $_.AccessControlType + ') inherited=' + $_.IsInherited)
    }
    Add-CommandOutput 'icacls 输出' { icacls $dataDir }
    Add-Line ''
    Add-Line ('目录中的文件数: ' + (Get-ChildItem $dataDir -Recurse -File -ErrorAction SilentlyContinue | Measure-Object).Count)
} else {
    Add-Line '(WebView2 数据目录不存在: ' + $dataDir + ')'
}

# ---------------------------------------------------------------- 7. 签名
Add-Section '7. 程序签名状态'
$exePaths = @()
foreach ($lnk in $shortcuts) {
    try {
        $target = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk.FullName).TargetPath
        if ($target -and (Test-Path $target)) { $exePaths += $target }
    } catch { }
}
foreach ($dir in $candidateDirs) {
    $exe = Join-Path $dir 'robochat-desktop.exe'
    if (Test-Path $exe) { $exePaths += $exe }
}
$exePaths = $exePaths | Select-Object -Unique
if ($exePaths) {
    foreach ($exe in $exePaths) {
        $sig = Get-AuthenticodeSignature $exe
        Add-Line ($exe + ' -> ' + $sig.Status + ' / 发布者: ' + $(if ($sig.SignerCertificate) { $sig.SignerCertificate.Subject } else { '(无)' }))
        Add-Line ('  文件版本: ' + (Get-Item $exe).VersionInfo.FileVersion)
        Add-Line ('  文件属性: ' + ((Get-Item $exe).Attributes))
    }
} else {
    Add-Line '(未定位到 robochat-desktop.exe)'
}

# ---------------------------------------------------------------- 8. 安全策略
Add-Section '8. Smart App Control / Defender / 策略'
Add-Line ('Smart App Control (VerifiedAndReputablePolicyState, 0=关闭): ' + (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -Name 'VerifiedAndReputablePolicyState' -ErrorAction SilentlyContinue).VerifiedAndReputablePolicyState)
Add-Line ('SmartScreen 启用: ' + (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer' -Name 'SmartScreenEnabled' -ErrorAction SilentlyContinue).SmartScreenEnabled)
$mp = Get-MpComputerStatus -ErrorAction SilentlyContinue
if ($mp) {
    Add-Line ('Defender 实时保护: ' + $mp.RealTimeProtectionEnabled + ' / 引擎: ' + $mp.AMEngineVersion)
    Get-MpThreatDetection -ErrorAction SilentlyContinue | Where-Object { $_.Resources -match 'robochat' } | Select-Object -First 5 | ForEach-Object {
        Add-Line ('Defender 检测: ' + $_.ThreatID + ' ' + ($_.Resources -join ','))
    }
}
Add-Line ''
Add-Line '--- AppLocker / WDAC 策略文件 ---'
$ciPolicies = Get-ChildItem 'C:\Windows\System32\CodeIntegrity\CiPolicies\Active' -ErrorAction SilentlyContinue
if ($ciPolicies) { $ciPolicies | ForEach-Object { Add-Line ('WDAC 策略: ' + $_.Name) } } else { Add-Line '(无活动 WDAC 策略文件)' }

# ---------------------------------------------------------------- 9. 事件日志
Add-Section '9. CodeIntegrity / AppLocker 事件（最近，含 robochat）'
Add-CommandOutput 'CodeIntegrity 事件' {
    Get-WinEvent -LogName 'Microsoft-Windows-CodeIntegrity/Operational' -MaxEvents 200 -ErrorAction SilentlyContinue |
        Where-Object { $_.Message -match 'robochat' } |
        Select-Object -First 10 |
        ForEach-Object { $_.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss') + ' Id=' + $_.Id + ' ' + $_.Message }
}

# ---------------------------------------------------------------- 10. 结论提示
Add-Section '10. 初步判断提示'
if (-not $webviewFound -and -not $webviewExeFound) {
    Add-Line '* 未安装 WebView2 Runtime：请手动安装 Evergreen Runtime，或使用联网安装包让安装器自动安装。'
}
if (Test-Path $dataDir) {
    $owner = (Get-Acl $dataDir).Owner
    if ($owner -match 'Administrators') {
        Add-Line '* WebView2 数据目录所有者为 Administrators：这是“只有管理员能启动”的典型原因。'
        Add-Line '  处理：用管理员运行 scripts/fix-webview-permission.ps1，或删除该目录后用普通权限启动；之后不要用管理员启动。'
    }
}
if ($logFound) {
    Add-Line '* 已找到启动日志，请把本报告中第 5 节内容一并反馈。'
} else {
    Add-Line '* 未找到启动日志；请确认是以普通权限、双击方式启动后立即收集。'
}

# ---------------------------------------------------------------- 输出
$dir = Split-Path -Parent $OutputPath
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
$reportText = $report -join [Environment]::NewLine
[System.IO.File]::WriteAllText($OutputPath, $reportText, (New-Object System.Text.UTF8Encoding($true)))
Write-Host ''
Write-Host ('诊断报告已保存: ' + $OutputPath) -ForegroundColor Green
Write-Host '请把该文件内容（可脱敏）反馈给维护者。' -ForegroundColor Yellow
