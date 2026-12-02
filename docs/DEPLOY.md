# 正式部署手册（生产环境）

> 适用：Ubuntu Server 24.04 LTS + 域名 + HTTPS，客户端为 Windows 桌面安装包。
> 仅想快速体验/内网测试，见 [BUILD.md](BUILD.md) §3 或测试包 README，不要用本文的生产配置。

## 0. 部署形态与前置条件

```
Internet ── 443/80 ──> Caddy（TLS 终止）── 127.0.0.1:8000 ──> botchat-server 容器
                                                              ├─ PostgreSQL 17（仅容器网络）
                                                              └─ Redis 8（仅容器网络，可选）
```

- 单台服务器即可；建议 **2 vCPU / 4 GB 内存** 起步，磁盘按文件量预留（文件密文在 `/data` 卷）。
- 需要一个域名（如 `chat.example.com`）并解析 A 记录到服务器公网 IP。
- 只对外开放 **22 / 80 / 443**；8000 只绑定回环，由反代访问。
- **单进程约束**：事件总线与 WebSocket 连接都在进程内，只能跑一个 server 实例，
  不要加 `uvicorn --workers`；横向扩展需要先把事件总线换成 Redis pub/sub（TODO M3-OPS）。
- 当前 Redis 仅作基础设施预留（限流/多实例尚未接入），业务不依赖它。

### 上线检查清单

- [ ] 域名解析生效，80/443 可从公网访问
- [ ] `deploy/.env.prod` 已生成强 `POSTGRES_PASSWORD` / `JWT_SECRET`，权限 600
- [ ] `docker compose ps` 中 postgres/redis/server 均 healthy
- [ ] `curl https://<域名>/healthz` 返回 200
- [ ] `alembic current` 等于 `alembic heads`
- [ ] 客户端安装包指向 `https://<域名>` 并可登录、收发消息、上传文件
- [ ] 备份任务（数据库 + 文件卷）已配置并验证过恢复
- [ ] 防火墙只开 22/80/443，8000 未暴露公网

---

## 1. 服务器初始化（Ubuntu 24.04）

```bash
sudo apt update && sudo apt -y upgrade
sudo apt -y install git curl ca-certificates ufw

# Docker + Compose 插件（Ubuntu 仓库版本足够）
sudo apt -y install docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"     # 重新登录后生效；或全程用 sudo docker

# 防火墙
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status verbose
```

如果 `apt` 没有 `docker-compose-v2`，改用 Docker 官方源安装
`docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin`，
之后命令仍是 `docker compose`（插件形式）。

## 2. 获取代码

```bash
sudo mkdir -p /srv/botchat && sudo chown "$USER":"$USER" /srv/botchat
git clone https://github.com/dasixasdw/BotChat.git /srv/botchat
cd /srv/botchat
```

内网/不能直连 GitHub 时，可在构建机 `git archive` 打包上传后解压到 `/srv/botchat`。

## 3. 生成生产配置

```bash
cd /srv/botchat
cp deploy/.env.prod.example deploy/.env.prod
chmod 600 deploy/.env.prod

# 强密码（去掉 URL 特殊字符，避免 DATABASE_URL 转义问题）
POSTGRES_PASSWORD="$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | cut -c1-32)"
JWT_SECRET="$(openssl rand -base64 48 | tr -d '\n')"

sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=${POSTGRES_PASSWORD}|" deploy/.env.prod
sed -i "s|^JWT_SECRET=.*|JWT_SECRET=${JWT_SECRET}|" deploy/.env.prod

grep -E '^(POSTGRES_PASSWORD|JWT_SECRET)=' deploy/.env.prod | sed 's/=.*/=<已设置>/'
```

关键点：

- `JWT_SECRET` 至少 32 位；生产环境使用默认值会**启动失败**（配置层强制校验）。
- `deploy/.env.prod` 已被 `.gitignore` 忽略，不要提交、不要丢；丢失会导致所有人重新登录。
- 数据库密码只允许字母数字（脚本已处理），避免 `@ : /` 破坏 `DATABASE_URL`。

## 4. 构建并启动

```bash
cd /srv/botchat
docker compose -f deploy/compose.prod.yml --env-file deploy/.env.prod up -d --build
docker compose -f deploy/compose.prod.yml ps
```

首次部署执行数据库迁移（**不要**依赖自动建表；生产禁用 `AUTO_CREATE_TABLES`）：

```bash
docker compose -f deploy/compose.prod.yml --env-file deploy/.env.prod \
  exec server alembic upgrade head
docker compose -f deploy/compose.prod.yml --env-file deploy/.env.prod \
  exec server alembic current
```

验证：

```bash
curl -fsS http://127.0.0.1:8000/healthz
# {"status":"ok","name":"BotChat","version":"0.1.7","environment":"prod"}
docker compose -f deploy/compose.prod.yml logs -f server
```

> 默认 `BIND_ADDR=127.0.0.1`：8000 只监听回环，公网无法直接访问。
> 不要在 `.env.prod` 里设置 `BIND_ADDR=0.0.0.0`，应当通过下面的反代暴露。

## 5. 配置 HTTPS 反代（Caddy）

安装（Ubuntu 24.04 仓库自带；若没有则用 Caddy 官方 apt 源）：

```bash
sudo apt -y install caddy
```

复制示例并改域名：

```bash
sudo cp deploy/Caddyfile.example /etc/caddy/Caddyfile
sudo sed -i 's/chat\.example\.com/<你的域名>/g' /etc/caddy/Caddyfile
sudo sed -i 's/admin@example\.com/<你的邮箱>/g' /etc/caddy/Caddyfile
sudo systemctl reload caddy
sudo systemctl status caddy --no-pager
```

Caddy 会自动申请并续期证书（要求 80/443 可达、DNS 已解析）。
验证：

```bash
curl -fsS https://<你的域名>/healthz
```

WebSocket：Caddy 自动处理 Upgrade，无需额外配置。
若使用 Nginx，见文末附录。

## 6. 构建并分发客户端

客户端服务端地址是**构建期注入**的，必须用正式域名重新构建：

```powershell
# Windows 构建机，仓库根目录
powershell -ExecutionPolicy Bypass -File scripts/build-desktop.ps1 -ApiBaseUrl https://<你的域名>
```

产物：`apps/desktop/src-tauri/target/release/bundle/nsis/BotChat_0.1.7_x64-setup.exe`

- 正式分发建议代码签名：`-Sign -CertThumbprint <SHA1>`（先 `scripts/generate-dev-cert.ps1`
  或使用公司签名证书），否则 Windows SmartScreen 会提示未知发布者。
- 当前版本**没有自动更新**（M3-RELEASE 待做），升级需重新分发安装包。
- 客户端默认连接 `https://<域名>`，WS 自动使用 `wss://<域名>/ws`。
- 如后续增加 Web 客户端，需要把其域名加入服务端 `CORS_ORIGINS`。

## 7. 备份与恢复

数据库（每天一次 + 升级前一次）：

```bash
mkdir -p /srv/backup
docker compose -f /srv/botchat/deploy/compose.prod.yml \
  --env-file /srv/botchat/deploy/.env.prod \
  exec -T postgres pg_dump -U botchat botchat \
  | gzip > "/srv/backup/botchat-db-$(date +%F-%H%M).sql.gz"
```

文件密文卷（先确认卷名：`docker volume ls | grep files`）：

```bash
docker run --rm \
  -v botchat-prod_botchat_files_prod:/data:ro \
  -v /srv/backup:/backup \
  alpine tar czf "/backup/botchat-files-$(date +%F).tar.gz" -C /data .
```

用 cron 或 systemd timer 定时执行；建议保留 7 天日备 + 30 天周备，并定期演练恢复。

恢复步骤：`docker compose stop server` → 还原数据库与卷 → `docker compose start server` →
`curl /healthz` 验证。

## 8. 升级与回滚

```bash
cd /srv/botchat
# 1) 先备份（见 §7）
# 2) 更新代码到目标版本
git fetch --tags && git checkout v0.1.x        # 或 git pull --ff-only
# 3) 重建镜像并滚动重启
docker compose -f deploy/compose.prod.yml --env-file deploy/.env.prod up -d --build
# 4) 执行迁移
docker compose -f deploy/compose.prod.yml --env-file deploy/.env.prod exec server alembic upgrade head
# 5) 验证
curl -fsS https://<你的域名>/healthz
```

- 回滚：`git checkout <上一个 tag>` → `up -d --build`；若迁移不可逆，需用备份恢复数据库。
- 单实例重建期间会有数秒不可用，建议在低峰执行。

## 9. 运行、监控与排障

| 项目 | 命令 / 位置 |
| --- | --- |
| 服务日志 | `docker compose -f deploy/compose.prod.yml logs -f server`（JSON 日志） |
| 健康检查 | `GET https://<域名>/healthz`（建议接入外部监控，30s 一次） |
| API 文档 | `https://<域名>/api/v1/docs`（生产可按需关闭） |
| 磁盘 | `df -h`、`docker system df`（文件密文卷增长） |
| 数据库 | `docker compose exec postgres psql -U botchat -d botchat` |
| 服务重启 | `docker compose restart server` |

常见问题：

1. **启动失败 `JWT_SECRET 必须在生产环境显式配置`**：`.env.prod` 未设置或未传入。
2. **启动失败 `AUTO_CREATE_TABLES 仅允许开发/测试`**：生产不要开启自动建表，用 Alembic。
3. **`文件存储目录不可用`**：`/data` 卷权限/挂载异常；容器以 uid 10001 运行，bind mount 需
   `sudo chown -R 10001:10001 <目录>`（具名卷无此问题）。
4. **健康检查通但客户端连不上**：检查 DNS、443、Caddy 证书、`VITE_API_BASE_URL` 是否为 https 域名。
5. **上传 413**：单次上限默认 32 MiB（`FILES_MAX_BYTES`），反代也要放宽 body 大小
   （Caddy 默认无限制；Nginx 需 `client_max_body_size`）。

## 10. 安全基线

- 只开放 22/80/443；8000 绑回环；PostgreSQL/Redis 不对宿主机发布端口。
- SSH 使用密钥登录，禁用密码（`/etc/ssh/sshd_config`：`PasswordAuthentication no`）。
- `.env.prod` 权限 600，不入库；定期轮换 `POSTGRES_PASSWORD`（需同步改数据库密码）。
- 及时 `apt upgrade` 与重建镜像（依赖由 `uv.lock` / `pnpm-lock.yaml` 锁定）。
- 当前版本**没有内置限流与审计**（M3-OPS 待做），公网部署建议在反代层加
  IP 限流（Caddy 插件 / Nginx `limit_req`）并接入日志采集。
- E2EE：消息/文件是密文，服务端无法检索内容；但**元数据**（谁何时给谁发消息、文件名/大小）
  仍是明文，合规评估时需注意。

## 11. 附：Nginx 反代示例

```nginx
server {
    listen 80;
    server_name chat.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name chat.example.com;

    ssl_certificate     /etc/letsencrypt/live/chat.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/chat.example.com/privkey.pem;

    client_max_body_size 64m;   # 服务端单文件默认上限 32 MiB，留余量

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /ws {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 3600s;
    }
}
```

证书可用 `certbot --nginx -d chat.example.com` 签发。

## 12. 不用 Docker 的原生部署（备选）

仓库提供 systemd 单元与安装说明：见 [`deploy/systemd/README.md`](../deploy/systemd/README.md)。
要点：Ubuntu 安装 `postgresql redis-server`，用 `uv sync --frozen` 安装依赖，
`DATABASE_URL` 指向本机 PostgreSQL，`FILES_STORAGE_ROOT=/var/lib/botchat/storage`，
`alembic upgrade head` 后由 systemd 托管，Caddy 配置与 §5 相同。
