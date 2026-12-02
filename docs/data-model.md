# 数据模型设计

> 状态：草案（M0 建立首批迁移，M1/M2 增量演进） · 关联：[总体架构](./architecture.md) · [实时通信协议](./protocol.md)

---

## 1. 建模原则

1. **Principal 统一主体**：会话成员与消息发送者都用 `(principal_type, principal_id)` 表示，`user` / `bot` / `system` 共用一套结构 —— 这是 IM 与 AI 共存的根基。
2. **会话内序号 `seq`**：每个会话一条单调递增消息流，`seq` 是客户端排序与增量同步的唯一依据；跨会话不保证可比。
3. **消息不可变 + 状态变更**：正文写入后不 UPDATE（编辑/撤回用状态与 `edited_at` 表达，撤回时清空正文），便于审计与缓存。
4. **JSONB 承载异构内容**：`messages.content` 按 `kind` 存不同结构；服务端用 Pydantic 按 kind 校验，数据库不建宽表。
5. **不做预防性字段**：不为猜测中的需求加空列（多租户、E2EE 等）；确实需要时用迁移渐进引入。
6. **软删除 + 定期清理**：对话/消息删除先标记，维护任务物理清理。

---

## 2. ER 总览

```mermaid
erDiagram
  users ||--o| credentials : has
  users ||--o{ auth_sessions : owns
  users ||--o{ conversation_members : joins
  users ||--o{ bots : owns
  conversations ||--o{ conversation_members : contains
  conversations ||--o{ messages : has
  messages ||--o{ ai_runs : triggers
  bots ||--o{ ai_runs : executes
  messages ||--o{ attachments : carries
  conversations ||--o{ ai_runs : belongs_to
```

> 说明：`conversation_members` 同时指向 `users` 与 `bots`（弱关联），因此图中仅画出 `users` 关系；Bot 成员通过 `principal_type='bot'` 表达。

---

## 3. 表结构定义

### 3.1 `users` — 用户资料（模块 `users`）

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | uuid | PK, default gen_random_uuid() | 主体 ID |
| `username` | citext | UNIQUE NOT NULL | 登录名/唯一昵称 |
| `display_name` | varchar(64) | NOT NULL | 展示名 |
| `avatar_url` | text | NULL | 头像 |
| `bio` | varchar(256) | NULL | 签名 |
| `status` | varchar(16) | NOT NULL default 'active' | `active` / `suspended` / `deleted` |
| `created_at` | timestamptz | NOT NULL default now() | |
| `updated_at` | timestamptz | NOT NULL default now() | |

索引：`UNIQUE(username)`。

### 3.2 `credentials` — 登录凭据（模块 `identity`）

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `user_id` | uuid | PK, FK users(id) ON DELETE CASCADE | |
| `password_hash` | text | NOT NULL | Argon2id |
| `updated_at` | timestamptz | NOT NULL default now() | 改密时间 |

> 拆表原因：凭据属于认证域，未来支持手机验证码/OAuth 时新增 `credential_type` 或独立表，不影响用户资料读取。

### 3.3 `auth_sessions` — 登录会话/设备（模块 `identity`）

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | uuid | PK | 会话 ID，refresh token 的 `sid` |
| `user_id` | uuid | FK users(id) ON DELETE CASCADE | |
| `device_name` | varchar(64) | NULL | 设备名（M1 可空） |
| `platform` | varchar(16) | NULL | `windows` / `darwin` / `linux` / `web` |
| `refresh_token_hash` | text | NOT NULL | 只存哈希，可校验轮换 |
| `user_agent` | text | NULL | |
| `last_seen_at` | timestamptz | NULL | |
| `created_at` | timestamptz | NOT NULL default now() | |
| `expires_at` | timestamptz | NOT NULL | |
| `revoked_at` | timestamptz | NULL | 登出/踢下线 |

索引：`(user_id, revoked_at)`；`expires_at`（清理任务）。

### 3.4 `conversations` — 会话（模块 `conversations`）

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | uuid | PK | |
| `type` | varchar(16) | NOT NULL | `direct`（人与人或人机单聊）/ `group`（M3）/ `bot`（预留，遵循同一 schema） |
| `title` | varchar(128) | NULL | 群名/Bot 会话名；单聊为空时由客户端用对方展示名 |
| `avatar_url` | text | NULL | |
| `owner_id` | uuid | FK users(id) | 创建者/群主 |
| `last_seq` | bigint | NOT NULL default 0 | **该会话已分配的最大 seq** |
| `last_message_at` | timestamptz | NULL | 列表排序用 |
| `metadata` | jsonb | NOT NULL default '{}' | 预留扩展（置顶策略、标签等） |
| `created_at` | timestamptz | NOT NULL default now() | |
| `updated_at` | timestamptz | NOT NULL default now() | |
| `deleted_at` | timestamptz | NULL | 软删 |

索引：`(owner_id)`；列表查询主要走成员表（见下）。

### 3.5 `conversation_members` — 会话成员（模块 `conversations`）

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `conversation_id` | uuid | FK conversations(id) ON DELETE CASCADE | 复合 PK 之一 |
| `principal_type` | varchar(16) | PK 之一 | `user` / `bot` / `system` |
| `principal_id` | uuid | PK 之一 | |
| `role` | varchar(16) | NOT NULL default 'member' | `owner` / `admin` / `member` / `bot` |
| `joined_at` | timestamptz | NOT NULL default now() | |
| `last_read_seq` | bigint | NOT NULL default 0 | 已读进度（单调递增） |
| `muted_until` | timestamptz | NULL | 免打扰 |
| `pinned_at` | timestamptz | NULL | 会话置顶 |
| `metadata` | jsonb | NOT NULL default '{}' | Bot 绑定的行为配置（是否自动回复等） |
| `left_at` | timestamptz | NULL | 退群/解绑（保留行以便回放） |

索引：
- `PK(conversation_id, principal_type, principal_id)`
- `(principal_type, principal_id, left_at)` —— “我的会话列表”主查询
- `(conversation_id, last_read_seq)`（未读统计辅助）

### 3.6 `messages` — 消息（模块 `messages`）

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | uuid | PK | |
| `conversation_id` | uuid | FK conversations(id) ON DELETE CASCADE | |
| `seq` | bigint | NOT NULL | 会话内序号，由 `conversations.last_seq` 分配 |
| `sender_type` | varchar(16) | NOT NULL | `user` / `bot` / `system` |
| `sender_id` | uuid | NOT NULL | user/bot 主体 ID；system 用固定 ID |
| `kind` | varchar(16) | NOT NULL | `text`（v1）；预留 `image`/`file`/`event`… |
| `content` | jsonb | NOT NULL | `{ "text": "..." }`；复杂 kind 各自 schema |
| `status` | varchar(16) | NOT NULL default 'active' | `active` / `edited` / `recalled` / `interrupted` / `deleted` |
| `client_msg_id` | varchar(64) | NULL | 客户端幂等键（仅用户消息） |
| `reply_to_message_id` | uuid | NULL, FK messages(id) | 引用回复 |
| `meta` | jsonb | NOT NULL default '{}' | AI 信息、客户端版本等 |
| `created_at` | timestamptz | NOT NULL default now() | 服务端时间，权威 |
| `edited_at` | timestamptz | NULL | |
| `deleted_at` | timestamptz | NULL | 软删 |

约束与索引：
- `UNIQUE(conversation_id, seq)`
- `UNIQUE(sender_type, sender_id, client_msg_id) WHERE client_msg_id IS NOT NULL` —— 幂等核心
- `(conversation_id, seq DESC)` —— 拉历史/补拉
- `(conversation_id, created_at DESC)` —— 兜底查询

> 撤回：`status='recalled'` 且 `content` 清空（保留 `kind`），客户端展示“消息已撤回”；编辑：`status='edited'`、更新 `content` + `edited_at`（这是极少数允许 UPDATE 正文的场景，需审计）。

### 3.7 `bots` — Bot 定义（模块 `bots`）

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | uuid | PK | 同时是 Principal ID |
| `owner_id` | uuid | FK users(id) | 创建者 |
| `name` | varchar(64) | NOT NULL | 展示名 |
| `avatar_url` | text | NULL | |
| `description` | varchar(256) | NULL | |
| `provider` | varchar(32) | NOT NULL | `openai_compatible` / `anthropic` / `ollama` |
| `model` | varchar(128) | NOT NULL | 模型名 |
| `system_prompt` | text | NULL | |
| `params` | jsonb | NOT NULL default '{}' | temperature、max_tokens 等 |
| `tools` | jsonb | NOT NULL default '[]' | 启用的工具名列表（M4） |
| `visibility` | varchar(16) | NOT NULL default 'private' | `private` / `public`（M4） |
| `created_at` / `updated_at` | timestamptz | NOT NULL | |
| `deleted_at` | timestamptz | NULL | 软删 |

索引：`(owner_id)`、`(visibility)`。

> Bot 与会话的绑定关系不建独立表，复用 `conversation_members`（`principal_type='bot'`），绑定行为配置放 `metadata`。好处：成员校验、粉丝投递、@ 提及全部复用一套逻辑。

### 3.8 `ai_runs` — AI 运行记录（模块 `ai`）

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | uuid | PK | 同时作为流式 `run_id` |
| `conversation_id` | uuid | FK conversations(id) | |
| `bot_id` | uuid | FK bots(id) | |
| `trigger_message_id` | uuid | FK messages(id) | 触发它的用户消息 |
| `reply_message_id` | uuid | NULL, FK messages(id) | 定稿后的正式消息 |
| `status` | varchar(16) | NOT NULL | `queued` / `streaming` / `completed` / `failed` / `cancelled` / `interrupted` |
| `provider` | varchar(32) | NOT NULL | 运行时快照 |
| `model` | varchar(128) | NOT NULL | |
| `tokens_in` / `tokens_out` | int | NULL | 用量 |
| `cost` | numeric(12,6) | NULL | 计费（M3） |
| `first_token_ms` / `latency_ms` | int | NULL | 观测指标 |
| `error_code` | varchar(32) | NULL | |
| `error_detail` | text | NULL | |
| `created_at` / `finished_at` | timestamptz | | |

索引：`(conversation_id, created_at DESC)`、`(status)`（清理/重试任务）。

### 3.9 `files` — 文件密文缓存（模块 `files`，M3 已实现）

服务端只保存**客户端加密后的密文**：正文不透明，密钥只在客户端与分享地址片段里。
物理对象按密文 `sha256` 内容寻址（`storage_key = objects/ab/cd/<sha256>`），
同一份密文只落盘一次（缓存命中），删除时按引用计数回收。

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | uuid | PK | 文件 ID |
| `owner_id` | uuid | FK users(id) ON DELETE CASCADE | 上传者（配额按人记账） |
| `filename` | varchar(255) | NOT NULL | 原始文件名（明文元数据，仅展示用） |
| `content_type` | varchar(128) | NOT NULL | 客户端声明的原始 MIME（明文元数据） |
| `size` | bigint | NOT NULL | **密文**字节数（不是明文大小） |
| `ciphertext_sha256` | varchar(64) | NOT NULL, 索引 | 密文摘要：内容寻址 + 下载完整性校验 |
| `storage_key` | varchar(255) | NOT NULL, 索引 | 物理对象键 |
| `share_token_hash` | varchar(64) | NOT NULL, UNIQUE | 分享能力令牌的 sha256（明文只在创建/轮换时返回） |
| `created_at` | timestamptz | NOT NULL | |
| `expires_at` | timestamptz | NULL | 缓存到期（`FILES_RETENTION_DAYS=0` 时不过期） |
| `deleted_at` | timestamptz | NULL | 软删；引用数为 0 时删除物理对象 |

索引：`(owner_id, created_at)`、`(storage_key)`、`(ciphertext_sha256)`、`UNIQUE(share_token_hash)`。

> 与早期设计的差异：最初计划 `attachments`（绑定 `message_id`，上传后回填）。
> M3 先落地**独立文件传输**（`/files` + 分享地址），消息附件在 M1-UI/群聊接入时
> 再补 `message_id` 列与关联表，密文缓存与配额模型可直接复用。

### 3.10 M3/M4 预留表（首版不建，列表备查）

| 表 | 用途 | 里程碑 |
| --- | --- | --- |
| `audit_logs` | 登录/Bot 配置/撤回等审计 | M3 |
| `usage_ledger` | token/费用流水，支撑配额 | M3 |
| `notifications` | 系统通知、未读聚合 | M3 |
| `knowledge_bases` / `documents` / `chunks` | RAG 知识库 | M4 |

---

## 4. 关键不变量与并发

### 4.1 序号分配（核心）

发送消息必须**在同一事务内**完成「取号 + 插入」，保证 `seq` 连续且唯一：

```sql
-- 事务内，行锁串行化同一会话的写入
UPDATE conversations
   SET last_seq = last_seq + 1,
       last_message_at = now(),
       updated_at = now()
 WHERE id = :conversation_id AND deleted_at IS NULL
RETURNING last_seq;

INSERT INTO messages (id, conversation_id, seq, sender_type, sender_id, kind, content, client_msg_id)
VALUES (:id, :conversation_id, :seq, :sender_type, :sender_id, :kind, :content::jsonb, :client_msg_id);
```

- 行锁只锁该会话，不同会话互不影响；
- 单会话写入 QPS 上限 ≈ 1000/s 量级，远超聊天场景需要；未来若需要再换 Redis INCR + fencing 或分段号段；
- 幂等：先查 `(sender_type, sender_id, client_msg_id)`，命中则直接返回旧消息（事务外快速路径），唯一索引兜底并发竞争 → 捕获冲突后重查返回。

### 4.2 不变量清单

| # | 不变量 | 保障方式 |
| --- | --- | --- |
| 1 | 同一会话 `seq` 连续递增 | 事务内 `UPDATE ... RETURNING` + `UNIQUE(conversation_id, seq)` |
| 2 | 同一客户端消息只入库一次 | 唯一索引 + 冲突重查 |
| 3 | 只有会话成员能读写会话 | service 层成员校验（DB 外键不足以表达） |
| 4 | Bot 只能作为成员发言 | 发送前校验 `principal_type='bot'` 的成员身份 |
| 5 | `last_read_seq` 单调不回退 | service 用 `GREATEST(last_read_seq, :v)` |
| 6 | 撤回后正文不可恢复 | 撤回事务内清空 `content`，审计留痕 |

### 4.3 未读数

`unread = last_seq - last_read_seq`（同会话内简单可靠）。会话列表接口直接计算，不冗余存计数列，避免多端并发下的计数漂移。

---

## 5. 删除与清理策略

| 对象 | 用户操作 | 数据策略 |
| --- | --- | --- |
| 消息 | 撤回（2 分钟内，M2） | `status='recalled'`，清空 `content`；行保留用于对齐 seq |
| 消息 | 删除（仅自己可见，M2） | 简单方案：不做本地删除同步，客户端按需隐藏；若做需 `message_deletions` 表 |
| 会话 | 删除会话 | `conversation_members.left_at` 标记（仅自己移除），会话与消息保留 |
| 用户 | 注销 | `users.status='deleted'`，凭据删除、展示名脱敏；消息保留（引用完整性） |
| 过期数据 | 维护任务 | 过期 `auth_sessions`、软删超过 30 天的消息、孤儿附件物理删除 |

维护任务放 `workers/maintenance.py`，按计划任务执行（M3 起）。

---

## 6. 迁移规范（Alembic）

1. **单一线性历史**：禁止多人各自生成分支迁移；合并前 rebase 并重生成。
2. **命名**：`YYYYMMDD_HHMM_<slug>`，`slug` 用英文动词（`add_ai_runs` / `add_messages_client_msg_id_index`）。
3. **已合并迁移禁止修改**，修复用新迁移。
4. **破坏性变更两阶段**：先加新列/新表并双写 → 发布 → 再删旧列/旧表（跨版本），不在同一 PR 完成。
5. **数据迁移与结构迁移分开**：大表回填用分批脚本（worker/脚本），不写在 schema 迁移里。
6. **CI 校验**：`alembic upgrade head`（空库全量）＋ `alembic check`（模型与迁移一致，无漂移）＋ `downgrade -1` 冒烟。
7. **索引并发创建**：生产大表用 `CREATE INDEX CONCURRENTLY`（Alembic 迁移需 autocommit 块）。

---

## 7. 数据量与演进预案

| 指标 | 阈值 | 预案 |
| --- | --- | --- |
| 单表消息量 | > 5000 万行 | 按 `conversation_id` hash 分区，或改为按会话分库 |
| 单会话消息量 | > 10 万条 | 客户端虚拟滚动 + REST 分页；服务端无需特殊处理 |
| 历史查询压力 | 读多写少 | 冷热分层：近期热数据留 PG，历史归档到对象存储/数仓（M5+） |
| 多实例并发写 | 单库连接打满 | 读写分离 + `seq` 分配改造（Redis INCR + 号段），需要时再上 |

---

## 8. 端到端加密扩展（E2EE）

原设计里 messages.content 是**明文 JSONB**；为满足"中心服务器不得保留通信明文"，
content 的语义改为**客户端加密信封**，列类型（JSON/JSONB）保持不变。

v1（经典 ECDH，兼容保留）：

```json
{
  "v": 1,
  "alg": "P256-ECDH-HKDF-SHA256+A256GCM",
  "body": {"iv": "<base64>", "ct": "<base64>"},
  "keys": {"<接收者用户ID>": {"epk": "<base64>", "iv": "<base64>", "ct": "<base64>"}}
}
```

v2（KEM 信封：ML-KEM / PolarLAC 等）：

```json
{
  "v": 2,
  "alg": "ML-KEM-768+HKDF-SHA256+AES-256-GCM",
  "body": {"iv": "<base64>", "ct": "<base64>"},
  "keys": {"<接收者用户ID>": {"kem_ct": "<base64>", "iv": "<base64>", "ct": "<base64>"}}
}
```

加密流程（客户端）：随机 32B DEK → AES-256-GCM 加密正文；对每个接收者
KEM.encapsulate(对方公钥) → HKDF-SHA256 → KEK → AES-256-GCM 包裹 DEK。
当前客户端实现见 `packages/crypto`（ML-KEM-512/768/1024；PolarLAC 走可插拔 WASM 接口）。

规则：

1. **服务端不解密**：只校验结构（schemas.CipherEnvelope），明文永远不落库；
   v1 的接收者密钥用 `epk`，v2 用 `kem_ct`，两者都只作为不透明字符串透传；
2. **每个接收者一份被包装密钥**（keys），因此消息体积随人数线性增长；
   群聊大规模时需要 Sender Keys / MLS（列入 M3 演进）；
3. **撤回清空正文**：status=recalled 且 content={}，历史密文不再保留；
4. **公钥分发**：users.public_key + users.key_algorithm（迁移
   20261201_1200_add_user_public_key），接口
   PUT /api/v1/me/public-key（上报）与 GET /api/v1/users/{id}/public-key（取对方公钥）；
   支持多算法时 `public_key` 存 JSON 公钥包（`{v:1, keys:{<kem-id>: <base64>}}`，上限 16KB，
   `algorithm` 填 `MULTI`）；客户端可在 ML-KEM 与 PolarLAC 间切换，信封 `alg` 标明实际算法，
   服务端对 KEM 与 LAC 信封都只做结构校验、不区分算法；
   私钥只存在客户端本地安全存储（Tauri：Windows DPAPI；Web：WebCrypto 加密仓库，见
   `docs/architecture.md` §12.4），**永不提交**；
5. **代价**：服务端无法做内容检索/敏感词过滤/服务端搜索，这些能力只能下沉到客户端。

> 兼容性：老数据里若存在明文 content，客户端解密会失败；迁移期内前端应把
> content.text 视为降级展示或直接忽略。本仓库尚无生产数据，故未做双写过渡。
