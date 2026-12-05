#!/usr/bin/env bash
# 零依赖启动 RoboChat 服务端（SQLite + 自动建表，仅开发/体验；Linux/macOS）
#
# 用法：
#   ./scripts/dev-server-sqlite.sh            # 默认 8000 端口
#   ./scripts/dev-server-sqlite.sh 8010       # 自定义端口
#
# 生产部署请用 PostgreSQL + Alembic（docs/BUILD.md §3）或 Docker（§3.2/§3.3）。
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
server_dir="$root/apps/server"
port="${1:-8000}"

cd "$server_dir"

if [ ! -d .venv ]; then
  echo "> 首次运行：安装服务端依赖（uv sync）"
  uv sync --project "$server_dir"
fi

export DATABASE_URL="sqlite+aiosqlite:///$server_dir/robochat-dev.db"
export AUTO_CREATE_TABLES=true
export REDIS_URL=disabled
export FILES_STORAGE_ROOT="$server_dir/storage"

echo "> RoboChat 服务端: http://127.0.0.1:$port"
echo "> SQLite 数据库: $server_dir/robochat-dev.db"
echo "> 密文缓存目录: $server_dir/storage"
echo "> API 文档: http://127.0.0.1:$port/api/v1/docs"

exec uv run uvicorn app.main:app --host 127.0.0.1 --port "$port" --reload --reload-dir app
