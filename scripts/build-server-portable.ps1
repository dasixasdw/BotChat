# 兼容 Windows PowerShell 5.1 / PowerShell 7
<#
.SYNOPSIS
    构建 RoboChat 便携式服务端（Windows 单文件 exe，内置 SQLite 零依赖模式）

.DESCRIPTION
    用 PyInstaller 把 FastAPI 服务端打包成 `robochat-server.exe`：
      - 默认使用 exe 同目录的 SQLite 数据库并自动建表，无需安装 Python / Docker；
      - Redis 默认禁用（单实例降级）；
      - 生产环境请使用 Docker / PostgreSQL + Alembic（见 docs/BUILD.md）。

    产物：apps/server/.cache/portable/dist/robochat-server.exe（已 gitignore）
    注意：PyInstaller 通过 `uv run --with pyinstaller` 临时安装，不修改 uv.lock。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts/build-server-portable.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts/build-server-portable.ps1 -Onedir
#>
param(
    [switch]$Onedir,
    [switch]$NoClean
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$serverDir = Join-Path $root 'apps/server'
$outputDir = Join-Path $serverDir '.cache/portable'
$distDir = Join-Path $outputDir 'dist'
$workDir = Join-Path $outputDir 'build'
$specDir = Join-Path $outputDir 'spec'
$entry = Join-Path $serverDir 'portable_main.py'

function Write-Step([string]$Message) { Write-Host ""; Write-Host "> $Message" -ForegroundColor Cyan }
function Write-Ok([string]$Message) { Write-Host "  [OK] $Message" -ForegroundColor Green }
function Write-Warn([string]$Message) { Write-Host "  [!] $Message" -ForegroundColor Yellow }
function Fail([string]$Message) { Write-Host "  [X] $Message" -ForegroundColor Red; exit 1 }

if (-not (Get-Command uv -ErrorAction SilentlyContinue)) { Fail '缺少 uv：请先安装 uv（https://docs.astral.sh/uv/）' }
if (-not (Test-Path $entry)) { Fail "缺少入口文件: $entry" }

if ($NoClean -and (Test-Path $outputDir)) {
    Write-Step '保留上次 PyInstaller 缓存（-NoClean）'
} else {
    Write-Step '清理旧产物'
    foreach ($path in @($distDir, $workDir, $specDir)) {
        if (Test-Path $path) { Remove-Item $path -Recurse -Force }
    }
}
New-Item -ItemType Directory -Force -Path $distDir, $workDir, $specDir | Out-Null

$mode = if ($Onedir) { '--onedir' } else { '--onefile' }
Write-Step "PyInstaller 打包（$mode，首次需下载 PyInstaller，约 1-3 分钟）"
Write-Ok "入口: $entry"
Write-Ok "输出: $distDir"

Push-Location $serverDir
try {
    $args = @(
        'run', '--with', 'pyinstaller', 'python', '-m', 'PyInstaller',
        '--noconfirm', '--clean',
        '--name', 'robochat-server',
        $mode,
        '--distpath', $distDir,
        '--workpath', $workDir,
        '--specpath', $specDir,
        '--paths', $serverDir,
        '--collect-submodules', 'app',
        '--collect-submodules', 'uvicorn',
        '--collect-submodules', 'sqlalchemy.dialects.sqlite',
        '--hidden-import', 'aiosqlite',
        '--hidden-import', 'asyncpg',
        '--hidden-import', 'argon2',
        '--hidden-import', '_argon2_cffi_bindings',
        $entry
    )
    & uv @args
    if ($LASTEXITCODE -ne 0) { Fail 'PyInstaller 打包失败' }
} finally {
    Pop-Location
}

$exe = if ($Onedir) { Join-Path $distDir 'robochat-server/robochat-server.exe' } else { Join-Path $distDir 'robochat-server.exe' }
if (-not (Test-Path $exe)) { Fail "未找到产物: $exe" }

$sizeMb = [math]::Round((Get-Item $exe).Length / 1MB, 1)
$hash = (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower()
$checksumFile = Join-Path $distDir 'robochat-server.exe.sha256'
"$hash  robochat-server.exe" | Set-Content -Path $checksumFile -Encoding ascii

Write-Step '构建完成'
Write-Ok "程序: $exe（$sizeMb MB）"
Write-Ok "校验: $hash"
Write-Host ''
Write-Host '运行方式（便携模式，无需 Python/Docker）：' -ForegroundColor Green
Write-Host '  .\robochat-server.exe                 # 默认 127.0.0.1:8000 + 同目录 SQLite'
Write-Host '  .\robochat-server.exe --host 0.0.0.0 --port 8000 --db D:\data\robochat.db'
Write-Host ''
Write-Warn '未设置 JWT_SECRET 时使用开发默认值，仅适合本机/内网测试；生产请用 PostgreSQL + Alembic。'
