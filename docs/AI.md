# AI API 接入

RoboChat 提供一层 OpenAI-compatible Chat Completions 代理。桌面端用户只需输入服务商 API Key，
即可使用 OpenAI、DeepSeek、Qwen、vLLM 等兼容服务。

除独立 AI 对话外，M2-AI / M2-RUN 还提供会话内异步 AI 运行：

- 失败重试、首 token/总时长/空闲超时；
- `message.delta` 草稿流和 `ai.finalize_required` 完成通知；
- `ai_runs` 运行记录、耗时、token 用量和错误码；
- 客户端加密后一次性定稿为会话正式消息并分配 `seq`。

## 安全模型

- SK 由用户在桌面端输入，保存在 `SecureStorageAdapter`：
  - Windows/Tauri 使用 DPAPI；
  - Web 使用 WebCrypto AES-256-GCM 仓库；
  - 安全存储不可用时只保存在进程内存，不写 `localStorage`。
- 每次请求把 SK 放在 `X-AI-API-Key` 请求头；RoboChat 服务端只在本请求内使用，不落库、不写日志。
- 生产部署必须使用 HTTPS。RoboChat 服务端只负责代理，不提供多人共享或服务端保存 Key 的能力。
- 当前 HTTP 对话正文不会写入 RoboChat 数据库，也不会进入 IM 消息记录。

## 服务端配置

```dotenv
AI_API_BASE_URL=https://api.openai.com/v1
AI_DEFAULT_MODEL=gpt-4o-mini
AI_REQUEST_TIMEOUT_SECONDS=60
AI_MAX_MESSAGES=100
AI_PROVIDER=openai-compatible
AI_FALLBACK_TO_OLLAMA=false
AI_CONTEXT_MAX_MESSAGES=20
AI_CONTEXT_MAX_CHARS=32000
AI_RUN_TIMEOUT_SECONDS=90
AI_FIRST_TOKEN_TIMEOUT_SECONDS=30
AI_STREAM_IDLE_TIMEOUT_SECONDS=30
AI_RUN_MAX_ATTEMPTS=3
AI_WORKER_ENABLED=true
```

`AI_API_BASE_URL` 指向服务商根地址，RoboChat 会请求：

```text
{AI_API_BASE_URL}/chat/completions
```

常用配置：

| 服务             | `AI_API_BASE_URL`             | 模型示例        |
| ---------------- | ----------------------------- | --------------- |
| OpenAI           | `https://api.openai.com/v1`   | `gpt-4o-mini`   |
| DeepSeek         | `https://api.deepseek.com/v1` | `deepseek-chat` |
| Qwen（兼容模式） | 以服务商文档为准              | `qwen-plus`     |
| vLLM             | `http://127.0.0.1:8001/v1`    | 已部署模型名    |

## REST 接口

### 获取非敏感配置

```http
GET /api/v1/ai/config
Authorization: Bearer <robochat-access-token>
```

### 非流式对话

```http
POST /api/v1/ai/chat
Authorization: Bearer <robochat-access-token>
X-AI-API-Key: sk-...
Content-Type: application/json
```

```json
{
  "model": "deepseek-chat",
  "messages": [{ "role": "user", "content": "你好" }],
  "stream": false
}
```

### 流式对话

把 `stream` 改为 `true`，响应类型为 `text/event-stream`：

```text
data: {"type":"delta","content":"你"}

data: {"type":"delta","content":"好"}

data: {"type":"done"}

data: [DONE]
```

桌面端 AI 助手页面会自动组装对话历史并消费这些事件。Bot 管理、会话内上下文注入、
取消运行和运行记录已由 M2-AI / M2-RUN 提供。

## 会话内 AI Run

### 创建运行

```http
POST /api/v1/conversations/{conversation_id}/ai-runs
Authorization: Bearer <robochat-access-token>
X-AI-API-Key: sk-...
```

```json
{
  "provider": "openai-compatible",
  "model": "deepseek-chat",
  "system_prompt": "回答简洁",
  "messages": [
    { "role": "user", "content": "客户端解密后的历史消息" },
    { "role": "assistant", "content": "历史回复" },
    { "role": "user", "content": "当前问题" }
  ]
}
```

服务端对上下文按消息数和字符预算裁剪，并返回 `202 Accepted` 与 `run_id`。
API 不等待 Provider，实际执行由 `TaskQueue` + AI Worker 完成。

### 流与定稿

- 每个 Provider token：WS `message.delta`；
- Provider 完成：WS `ai.finalize_required`；
- 客户端把生成内容按当前会话成员加密后调用：

```http
POST /api/v1/ai/runs/{run_id}/finalize
```

```json
{
  "client_msg_id": "ai-...",
  "content": { "v": 2, "alg": "...", "body": {}, "keys": {} }
}
```

服务端只接受合法 `CipherEnvelope`，一次性分配会话 `seq` 并发布
`message.created` / `message.completed`。这避免服务端持有客户端私钥，同时保证正式消息仍符合 E2EE 边界。

### 查询、取消和重试

```text
GET  /api/v1/ai/runs/{run_id}
GET  /api/v1/conversations/{conversation_id}/ai-runs
POST /api/v1/ai/runs/{run_id}/cancel
POST /api/v1/ai/runs/{run_id}/retry
```

`cancel` 会停止 Provider 流；已产生的 partial 内容由客户端按中断消息定稿。
自动重试只针对首个 token 前或 Provider 判定为可重试的错误，最多
`AI_RUN_MAX_ATTEMPTS` 次。


## Bot 运行（M2-AI 为 M2-BOT 提供的接入能力）

用户运行与 Bot 运行共用同一套队列、Provider 抽象、状态机与重试逻辑，
区别只在「**主体**」与「**上下文/定稿来源**」：

| 维度 | 用户运行 | Bot 运行 |
| --- | --- | --- |
| `actor_type` | `user` | `bot` |
| `user_id` | 触发用户 | 可空（不依赖真实 User） |
| Provider 凭证 | 用户请求头 `X-AI-API-Key` | `BotSpec.api_key`（服务端 Bot 配置）；HTTP 内部入口可从 `X-AI-API-Key` 传入 |
| 上下文 | 客户端解密后传入 `messages` | 传入 `messages`，或由 Bot 加密适配器解密会话密文 |
| 定稿 | 客户端加密后 `POST /ai/runs/{id}/finalize` | 同上；有适配器时 Worker **服务端自动定稿** |
| 消息 sender | `system` + 内置 AI 主体 | `bot` + 真实 `bot_id` / `bot_name` |

### 创建 Bot 运行（内部入口）

```http
POST /api/v1/ai/bots/runs
X-Bot-Internal-Token: <AI_BOT_INTERNAL_TOKEN>
X-AI-API-Key: <Bot 的 provider 凭证，可省略（ollama）>
Content-Type: application/json

{
  "conversation_id": "…",
  "bot_id": "…",
  "bot_name": "客服小助手",
  "model": "deepseek-chat",
  "system_prompt": "你是群里的客服助手",
  "context_limit": 20
}
```

- 未配置 `AI_BOT_INTERNAL_TOKEN` 时该入口返回 404（fail-closed），令牌错误返回 403；
- 默认要求 **Bot 是该会话的活跃成员**（`principal_type="bot"` 的成员行，由 M2-BOT 绑定）；
  否则返回 403——单靠内部令牌不足以阻止对任意会话发起 Bot 运行。
  仅在明确可信的部署里才可把 `AI_BOT_REQUIRE_CONVERSATION_MEMBERSHIP` 设为 false；
- 不传 `messages` 时，Worker 用 Bot 加密适配器从会话密文解出上下文；
- M2-BOT 也可以直接调用 `AIRunService.start_bot(bot=BotSpec(...))`，避免凭证经过 HTTP。

### 服务端 E2EE 适配（`app/modules/ai/bot_crypto.py`）

```python
class BotCryptoPort(Protocol):
    async def decrypt_context(self, *, bot_id, conversation_id, items) -> list[AIRunMessage] | None: ...
    async def encrypt_reply(self, *, bot_id, conversation_id, plaintext) -> CipherEnvelope | None: ...
```

- 默认 `NullBotCrypto`：两个方法都返回 `None`，运行停在 `awaiting_finalize`，
  **完全走现有客户端定稿流程**；
- M2-BOT 用 `set_bot_crypto(CallbackBotCrypto(...))` 注入自己的密钥实现；
- 返回 `None`（含解密失败）时：上下文路径以 `BOT_CONTEXT_UNAVAILABLE` 结束运行，
  回复路径回退客户端定稿——服务端不会把密文当明文喂给模型，也不会伪造密文。

### 事件

- `message.delta`：`bot_id` 为真实 Bot（用户运行仍为内置 AI 主体）；
- `ai.finalize_required`：新增 `actor_type` / `bot_id` / `bot_name`；该事件只在服务端
  **没有**完成定稿时发出，收到即表示客户端（或 M2-BOT）必须自行加密定稿；
- `ai.finalized`：新增 `sender_type` / `sender_id` / `sender_display_name`，
  客户端据此渲染「Bot 发的消息」而不是「系统消息」。

## Worker

默认在 API 进程内运行。设置 `AI_WORKER_ENABLED=false` 后可独立启动：

```bash
uv run --directory apps/server python -m app.ai_worker
```

Worker 从 `ai_runs` 表原子认领 `queued` 运行。运行上下文和用户 SK 使用
AES-256-GCM 临时加密，成功、取消或超时进入终态后清空；失败记录保留加密输入以支持人工重试。
独立 Worker 通过 Redis Pub/Sub 把 `message.delta`、`ai.finalize_required` 和失败事件转回
API 进程的实时总线；未配置 Redis 时应使用默认内联 Worker。

Bot 运行在流式结束后会尝试服务端自动定稿：`get_bot_crypto().encrypt_reply()` 返回
信封时直接写消息并发布 `ai.finalized`（可用 `AI_BOT_AUTO_FINALIZE=false` 关闭），
否则回退到 `ai.finalize_required` + 客户端定稿。
