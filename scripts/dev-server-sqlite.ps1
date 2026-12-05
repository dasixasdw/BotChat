# 兼容 Windows PowerShell 5.1 / PowerShell 7
<#
.SYNOPSIS
    零依赖启动 RoboChat 服务端（SQLite + 自动建表，仅开发环境）

.DESCRIPTION
    不需要 Docker / PostgreSQL / Redis：自动创建本地 SQLite 数据库并按 ORM 模型建表。
    适合本机快速体验与客户端联调；正式环境请用 PostgreSQL + Alembic（见 docs/BUILD.md §3）。
    启动前会检查端口占用，避免 uvicorn 直接抛 WinError 10013/10048。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts/dev-server-sqlite.ps1                # 开发模式（热重载）
    powershell -ExecutionPolicy Bypass -File scripts/dev-server-sqlite.ps1 -NoReload      # 关闭热重载（后台/演示）
    powershell -ExecutionPolicy Bypass -File scripts/dev-server-sqlite.ps1 -Port 8001     # 自定义端口
#>
[CmdletBinding()]
param(
    [switch]$NoReload,
    [int]$Port = 8000
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$serverDir = Join-Path $root 'apps/server'
Set-Location $serverDir

function Write-Step([string]$Message) { Write-Host ""; Write-Host "> $Message" -ForegroundColor Cyan }
function Write-Ok([string]$Message) { Write-Host "  [OK] $Message" -ForegroundColor Green }
function Write-Bad([string]$Message) { Write-Host "  [X] $Message" -ForegroundColor Red }

# ---------------------------------------------------------------- 端口预检
function Test-PortAvailable([int]$PortNumber) {
    try {
        $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Parse('127.0.0.1'), $PortNumber)
        $listener.Start()
        $listener.Stop()
        return $true
    } catch {
        return $false
    }
}

if (-not (Test-PortAvailable $Port)) {
    Write-Bad "端口 $Port 不可用：已被其他进程占用，或被 Windows/Hyper-V 保留端口范围排除。"
    Write-Host '  当前占用情况（netstat）:' -ForegroundColor Yellow
    netstat -ano | Select-String (":$Port\s") | Select-Object -First 5 | ForEach-Object {
        Write-Host ('    ' + $_.Line.Trim())
    }
    Write-Host '  解决方式:' -ForegroundColor Yellow
    Write-Host "    1) 停止占用 $Port 的进程（很可能是另一个 RoboChat 服务端实例；用任务管理器或 netstat -ano 查 PID）"
    Write-Host "    2) 换端口启动：powershell -ExecutionPolicy Bypass -File scripts/dev-server-sqlite.ps1 -Port 8001"
    Write-Host '    3) 若确认没有进程占用（Hyper-V/WSL 保留端口导致 WinError 10013）：管理员执行 net stop winnat 后重试，成功后 net start winnat'
    exit 1
}

# ---------------------------------------------------------------- Python 环境
$venvPath = Join-Path $serverDir '.venv'
if (-not (Test-Path $venvPath)) {
    Write-Step '首次运行：安装服务端 Python 依赖（uv sync）'
    uv sync --project $serverDir
    if ($LASTEXITCODE -ne 0) { throw 'uv sync 失败，请确认已安装 uv 并检查网络' }
}

# ---------------------------------------------------------------- 环境变量
$dbPath = (Join-Path $serverDir 'robochat-dev.db') -replace '\\', '/'
$env:DATABASE_URL = "sqlite+aiosqlite:///$dbPath"
$env:AUTO_CREATE_TABLES = 'true'
$env:REDIS_URL = 'disabled'

Write-Step 'RoboChat 服务端（零依赖 SQLite 模式）'
if (Test-Path (Join-Path $serverDir 'robochat-dev.db')) {
    Write-Ok "数据库: $dbPath（复用已有数据；重置请停止后删除该文件）"
} else {
    Write-Ok "数据库: $dbPath（首次启动将自动建表）"
}
Write-Ok "服务地址: http://127.0.0.1:$Port"
Write-Ok "API 文档: http://127.0.0.1:$Port/api/v1/docs"
Write-Ok "健康检查: http://127.0.0.1:$Port/healthz"
if (-not $NoReload) { Write-Ok '热重载: 开启（仅监控 app/ 目录，不会因 .venv 变化重启）' }
Write-Host '  停止：Ctrl+C' -ForegroundColor DarkGray

# ---------------------------------------------------------------- 启动
$uvicornArgs = @('run', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', "$Port")
# 只监控 app/：否则 uv sync / 字节码写入 .venv 会触发 WatchFiles 反复 reload
if (-not $NoReload) { $uvicornArgs += @('--reload', '--reload-dir', 'app') }

uv @uvicornArgs
$exitCode = $LASTEXITCODE
if ($exitCode -ne 0) {
    Write-Bad "服务端异常退出（exit=$exitCode）。常见原因：端口被占用、依赖缺失、数据库文件被其他进程锁定。"
}
exit $exitCode
