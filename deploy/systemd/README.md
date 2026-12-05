# Linux 裸机部署（systemd）

面向「一台 Linux 服务器 + PostgreSQL + Redis + Caddy/Nginx」的小规模部署。
容器部署见 [`deploy/compose.prod.yml`](../compose.prod.yml)（更省心，推荐优先使用）。

> 事件总线与 WebSocket 连接都在**进程内**：只能单进程运行，不要加 `--workers` 或 systemd 多实例；
> 需要横向扩展时先把事件总线换成 Redis pub/sub（见 TODO 的 M3-OPS）。

## 1. 系统用户与目录

```bash
sudo useradd --system --home /var/lib/robochat --shell /usr/sbin/nologin robochat
sudo mkdir -p /opt/robochat /etc/robochat
sudo chown robochat:robochat /opt/robochat
```

## 2. 放置代码并安装依赖

```bash
# 方式 A：直接克隆（服务器可访问 GitHub）
sudo -u robochat git clone https://github.com/dasixasdw/RoboChat.git /opt/robochat

# 方式 B：从构建机 rsync 发布产物（推荐生产）
# rsync -a --delete --exclude node_modules --exclude .git ./ user@host:/opt/robochat/

sudo -u robochat bash -c 'cd /opt/robochat && uv sync --directory apps/server --frozen --no-dev'
```

服务端只依赖 Python 3.13（`uv` 会按 `apps/server/.python-version` 安装），不需要 Node/桌面端代码。

## 3. 配置

```bash
sudo install -m 0600 deploy/systemd/server.env.example /etc/robochat/server.env
sudo sed -i "s|change-me-to-a-random-32-plus-chars-secret|$(openssl rand -base64 48)|" /etc/robochat/server.env
sudo editor /etc/robochat/server.env   # 填 DATABASE_URL / REDIS_URL
```

## 4. 安装服务并迁移

```bash
sudo cp deploy/systemd/robochat-server.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now robochat-server

# 首次连新库执行迁移（与 systemd 用同一份环境变量）
sudo -u robochat bash -c 'set -a; . /etc/robochat/server.env; set +a; \
  /opt/robochat/apps/server/.venv/bin/alembic -c /opt/robochat/apps/server/alembic.ini upgrade head'

curl -fsS http://127.0.0.1:8000/healthz
journalctl -u robochat-server -f
```

`/var/lib/robochat` 由 systemd 的 `StateDirectory=robochat` 自动创建并授权给 `robochat` 用户，
文件密文缓存在 `/var/lib/robochat/storage`（见 `FILES_STORAGE_ROOT`）。

## 5. 反向代理（必须）

只监听 `127.0.0.1:8000`，由 Caddy/Nginx 终止 TLS：

```caddyfile
chat.example.com {
    reverse_proxy 127.0.0.1:8000
}
```

Nginx 需要额外为 `/ws` 配置 `proxy_http_version 1.1` 与 `Upgrade`/`Connection` 头。
`--forwarded-allow-ips 127.0.0.1` 表示只信任本机反代写入的 `X-Forwarded-*`。

## 6. 升级

```bash
sudo -u robochat git -C /opt/robochat pull --ff-only
sudo -u robochat bash -c 'cd /opt/robochat && uv sync --directory apps/server --frozen --no-dev'
sudo -u robochat env $(grep -v '^#' /etc/robochat/server.env | xargs) \
  /opt/robochat/apps/server/.venv/bin/alembic -c /opt/robochat/apps/server/alembic.ini upgrade head
sudo systemctl restart robochat-server
```
