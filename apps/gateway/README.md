# BotChat 通信网关（Rust）

> 状态：**代码完成，编译待网络恢复**（本机 cargo 拉 crates 被代理设置挡住，见文末）

## 定位

按组长的"通信层用 Rust"要求新增，**只做通信层**，业务与数据库仍由 `apps/server`（FastAPI）负责：

```
客户端 ──WebSocket──> gateway(Rust, 8001) ──REST──> server(Python, 8000) ──SQL──> SQLite/PG
```

这样 Python 侧 9 个接口与 59 个测试完全不动，也不会出现两套数据模型。

## 已实现

| 方向 | 事件 | 说明 |
| --- | --- | --- |
| C→S | `auth` | 首帧鉴权（或 `?token=` 查询参数），失败回 `error` 并断开 |
| C→S | `ping` | 回 `pong`（带 nonce） |
| C→S | `message.send` | 转发 REST 落库 → 回 `message.ack` → 向会话其他在线成员广播 `message.created` |
| C→S | `message.read` | 广播 `receipt.read` |
| C→S | `typing.start` / `typing.stop` | 转发 `typing`（不落库） |
| S→C | `auth.ok` / `pong` / `message.ack` / `message.created` / `receipt.read` / `error` | 与 `apps/server/app/modules/realtime/schemas.py` 的 v1 信封一致 |

- 信封格式：`{v, id, ts, type, reply_to?, data}`
- 鉴权：用客户端令牌调 `GET /api/v1/me` 校验，网关不自己解 JWT
- 在线表：`user_id -> 多连接`，支持同一用户多端
- 消息内容：**原样透传端到端加密信封**，网关不解密

## 运行

```powershell
# 1) 先起业务服务（Python）
cd apps/server
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2) 再起网关
cd apps/gateway
cargo run --release
# 健康检查
curl http://127.0.0.1:8001/healthz
```

环境变量：`GATEWAY_PORT`（默认 8001）、`BOTCHAT_API_BASE`（默认 `http://127.0.0.1:8000`）。

## 待办

1. **编译**：本机 crates.io 下载被代理阻断（`Failed to connect to static.crates.io:443 over proxy 127.0.0.1`）；
   用 `curl` 直连该地址是 200，说明是 cargo 的代理解析问题。恢复方式：启动 Clash（`127.0.0.1:7890`）
   或关闭 Windows 系统代理后再 `cargo build --release`。
2. **契约同步（M1-RT-5）**：`contracts/ws-events.v1.json` 里 `MessageSendData.content` 仍是
   `TextContent{text}`（明文），需要按 E2EE 改成密文信封，并重新生成 `packages/ws-protocol` 类型。
3. **补齐**：`sync.required`、`presence.update`、`ai.*`（M2）、慢消费者背压（`WS_CLOSE_SLOW_CONSUMER`）。
4. **测试**：加 Rust 集成测试（tokio + tokio-tungstenite）与 Python 端到端脚本；
   建议纳入 `scripts/smoke.mjs`。
