# RoboChat 通信网关（Rust，实验性原型）

> 状态：**实验性原型，非默认部署**。正式唯一的 WebSocket 入口是 `apps/server` 的 `/ws`。
> 本模块**必须显式设置 `ROBOCHAT_GATEWAY_EXPERIMENTAL=1` 才能启动**，默认只监听 `127.0.0.1`，
> 不参与 Docker/Release/默认部署，**禁止在生产环境与 server `/ws` 同时对外暴露**。
> 决策记录：[ADR-0005：WS 入口收敛](../../docs/adr/0005-ws-entrypoint.md)。

## 定位

独立通信层的可行性原型：WebSocket 长连接、鉴权、心跳、在线表、按会话广播；
业务与数据库仍由 `apps/server`（FastAPI）负责，网关只通过 REST 转发业务请求：

```text
客户端 ──WebSocket──> gateway(Rust, 8001, 仅实验) ──REST──> server(Python, 8000) ──SQL──> SQLite/PostgreSQL
正式生产：客户端 ──WebSocket──> server(Python `/ws`, 8000) ──SQL──> SQLite/PostgreSQL
```

## 与 `apps/server/realtime` 的关系

| 实现 | 状态 | 说明 |
| --- | --- | --- |
| `apps/server/app/modules/realtime` | ✅ 正式唯一入口 | FastAPI 内置 WS 网关，随服务端一起部署，承载完整 v1 协议与 M1 业务事件 |
| `apps/gateway` | 🧪 实验性原型 | 显式 opt-in、默认只绑本机、不参与发布；**禁止与正式入口同时对外** |

两者共享 v1 事件信封；入口收敛决策见 [ADR-0005](../../docs/adr/0005-ws-entrypoint.md)。

## 已实现

| 方向 | 事件 | 说明 |
| --- | --- | --- |
| C→S | `auth` | 首帧鉴权（或 `?token=` 查询参数），失败回 `error` 并断开 |
| C→S | `ping` | 回 `pong`（带 nonce） |
| C→S | `message.send` | 转发 REST 落库 → 回 `message.ack` → 向会话其他在线成员广播 `message.created` |
| C→S | `message.read` | REST 落库已读游标 → 仅向会话内其他成员广播 `receipt.read` |
| C→S | `typing.start` / `typing.stop` | 仅向会话内其他成员广播 `typing`（不落库） |
| S→C | `auth.ok` / `pong` / `message.ack` / `message.created` / `receipt.read` / `typing` / `error` | 与 `apps/server/app/modules/realtime/schemas.py` 的 v1 信封一致 |

- 信封格式：`{v, id, ts, type, reply_to?, data}`
- 鉴权：用客户端令牌调用 `GET /api/v1/me` 校验，网关不自行解析 JWT
- 在线表：`user_id -> 多连接`，支持同一用户多端
- 消息内容：**原样透传端到端加密信封**，网关不解密
- `/healthz` 会明确返回 `"experimental": true` 与正式入口提示

## 运行（仅实验用途）

```powershell
# 1) 启动业务服务（Python）
pnpm dev:server:sqlite

# 2) 另开终端，显式开启实验模块
$env:ROBOCHAT_GATEWAY_EXPERIMENTAL = "1"
$env:GATEWAY_PORT = "8001"           # 可选
$env:GATEWAY_BIND = "127.0.0.1"      # 默认值，不建议对外
$env:ROBOCHAT_API_BASE = "http://127.0.0.1:8000"   # 可选
cargo run --manifest-path apps/gateway/Cargo.toml --release

# 健康检查：http://127.0.0.1:8001/healthz
```

未设置 `ROBOCHAT_GATEWAY_EXPERIMENTAL=1` 时，进程会打印说明并以退出码 2 拒绝启动。

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ROBOCHAT_GATEWAY_EXPERIMENTAL` | 无（**必填**） | 设为 `1` / `true` 才允许启动 |
| `GATEWAY_BIND` | `127.0.0.1` | 监听地址（实验模块不建议对外暴露） |
| `GATEWAY_PORT` | `8001` | 监听端口 |
| `ROBOCHAT_API_BASE` | `http://127.0.0.1:8000` | 业务服务地址 |

根脚本：

```powershell
pnpm gateway:check   # cargo fmt --check + cargo check（CI 同款）
pnpm gateway:dev     # cargo run（debug；同样需要先设置 ROBOCHAT_GATEWAY_EXPERIMENTAL=1）
```

## 待办（实验性，不阻塞主线）

1. **Rust 集成测试**：tokio + tokio-tungstenite 覆盖鉴权、心跳、发送与广播。
2. **事件能力对齐**：`sync.required`、`presence.update`、`ai.*`（M2）、`message.ack.duplicate`、
   `message.created` 完整 sender 信息；慢消费者背压（`WS_CLOSE_SLOW_CONSUMER`）。
3. **可观测性**：连接数/队列水位/转发延迟指标。
4. **生产化前置**：协议与鉴权/在线表一致、部署/发布方案、与 server 的二选一入口策略；
   在此之前不进入生产（见 ADR-0005）。
