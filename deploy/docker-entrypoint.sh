#!/bin/sh
# RoboChat 服务端容器入口（Linux）
#
# - AUTO_MIGRATE=true 时先执行 Alembic 迁移（单机小规模部署方便）；
# - 用 exec 把 PID 1 交给 uvicorn，保证 docker stop 的 SIGTERM 能优雅关闭。
set -eu

if [ "${AUTO_MIGRATE:-false}" = "true" ]; then
  echo "[robochat] AUTO_MIGRATE=true，执行 alembic upgrade head"
  alembic upgrade head
fi

exec "$@"
