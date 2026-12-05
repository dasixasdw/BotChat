#!/usr/bin/env bash
# RoboChat 生产服务器受控部署脚本。
#
# 用法（在仓库根目录执行）：
#   ROBOCHAT_SERVER_IMAGE=ghcr.io/<owner>/robochat-server:v1.0.0 \
#     bash scripts/deploy-server.sh v1.0.0
#
# 流程：备份数据库 → 拉取预构建镜像 → 执行 Alembic 迁移 → 重建 server →
#       等待 /healthz → 失败时尝试回滚到上一版镜像。
#
# 前置条件：
#   - Docker Compose v2、curl、gzip；
#   - 服务器上已有 deploy/.env.prod 与 deploy/compose.prod.yml；
#   - 私有 GHCR 镜像需先 docker login（CI workflow 会完成）；
#   - 只适用于 PostgreSQL；SQLite/便携版请勿使用本脚本。
#
# 可选环境变量：
#   COMPOSE_FILE / ENV_FILE       默认 deploy/compose.prod.yml / deploy/.env.prod
#   BACKUP_DIR                    默认 /srv/backup
#   HEALTHCHECK_URL               默认 http://127.0.0.1:8000/healthz
#   HEALTHCHECK_RETRIES           默认 30
#   HEALTHCHECK_INTERVAL          默认 2（秒）
#   AUTO_ROLLBACK                 默认 true；false 时失败只输出诊断
set -Eeuo pipefail
umask 077

TAG="${1:-${ROBOCHAT_SERVER_TAG:-}}"
IMAGE="${ROBOCHAT_SERVER_IMAGE:-}"
COMPOSE_FILE="${COMPOSE_FILE:-deploy/compose.prod.yml}"
ENV_FILE="${ENV_FILE:-deploy/.env.prod}"
BACKUP_DIR="${BACKUP_DIR:-/srv/backup}"
HEALTHCHECK_URL="${HEALTHCHECK_URL:-http://127.0.0.1:8000/healthz}"
HEALTHCHECK_RETRIES="${HEALTHCHECK_RETRIES:-30}"
HEALTHCHECK_INTERVAL="${HEALTHCHECK_INTERVAL:-2}"
AUTO_ROLLBACK="${AUTO_ROLLBACK:-true}"

log() {
  printf '[deploy] %s\n' "$*"
}

die() {
  printf '[deploy] ERROR: %s\n' "$*" >&2
  exit 1
}

trap 'die "部署中断（行 $LINENO）"' ERR

for command in docker curl gzip; do
  command -v "$command" >/dev/null 2>&1 || die "缺少命令：$command"
done

[ -f "$COMPOSE_FILE" ] || die "找不到 compose 文件：$COMPOSE_FILE"
[ -f "$ENV_FILE" ] || die "找不到环境文件：$ENV_FILE"

if [ -z "$IMAGE" ]; then
  [ -n "$TAG" ] || die "必须设置 ROBOCHAT_SERVER_IMAGE（或传入 tag 并使用本地镜像）"
  IMAGE="robochat-server:${TAG}"
fi
export ROBOCHAT_SERVER_IMAGE="$IMAGE"

compose() {
  docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"
}

wait_health() {
  local attempt
  for attempt in $(seq 1 "$HEALTHCHECK_RETRIES"); do
    if curl -fsS --max-time 3 "$HEALTHCHECK_URL" >/dev/null 2>&1; then
      return 0
    fi
    sleep "$HEALTHCHECK_INTERVAL"
  done
  return 1
}

rollback_image() {
  if [ "$AUTO_ROLLBACK" != "true" ] || [ -z "$PREV_IMAGE" ]; then
    return 1
  fi
  log "尝试回滚到上一版镜像"
  docker tag "$PREV_IMAGE" "$IMAGE"
  compose up -d --no-deps --force-recreate server || return 1
  wait_health
}

log "目标镜像：$IMAGE"
if [ -n "$TAG" ]; then
  log "目标版本：$TAG"
fi

# 兼容首次部署：没有运行中的 server 时仍可继续，但没有可回滚镜像。
PREV_IMAGE="$(compose images -q server 2>/dev/null | head -n1 || true)"
if [ -n "$PREV_IMAGE" ]; then
  log "上一版镜像 ID：$PREV_IMAGE"
else
  log "未发现运行中的 server 镜像，将跳过自动回滚"
fi

mkdir -p "$BACKUP_DIR"
BACKUP_FILE="${BACKUP_DIR}/robochat-db-$(date +%Y%m%d-%H%M%S).sql.gz"
log "备份数据库到 $BACKUP_FILE"
compose exec -T postgres pg_dump -U robochat robochat | gzip >"$BACKUP_FILE"
[ -s "$BACKUP_FILE" ] || die "数据库备份为空：$BACKUP_FILE"
log "数据库备份完成"

log "拉取镜像"
compose pull server

log "执行 Alembic 迁移（新镜像，不启动服务）"
compose run --rm --no-deps --entrypoint alembic server upgrade head

log "重建 server 容器"
if ! compose up -d --no-deps --force-recreate server; then
  log "server 启动失败"
  compose logs --tail=120 server || true
  if rollback_image; then
    die "启动失败，已回滚到上一版镜像；数据库备份：$BACKUP_FILE"
  fi
  die "启动失败且无法自动回滚；数据库备份：$BACKUP_FILE"
fi

if wait_health; then
  log "部署成功：$IMAGE"
  log "数据库备份：$BACKUP_FILE"
  compose ps server
  exit 0
fi

log "健康检查失败：$HEALTHCHECK_URL"
compose logs --tail=120 server || true

if rollback_image; then
  die "部署失败，已回滚到上一版镜像；数据库备份：$BACKUP_FILE"
fi
die "部署失败且回滚后健康检查仍失败；数据库备份：$BACKUP_FILE"
