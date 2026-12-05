# ADR-0001：技术栈选型

- 状态：**已接受（M0 落地）**
- 日期：M0 规划阶段
- 决策者：项目负责人 + 开发团队

> 实施记录：Python 依赖经 uv 锁定（FastAPI / Pydantic 2.14 / SQLAlchemy 2.1）；前端实际为 React 19.3 + Vite 8.4 +
> TypeScript 5.9（7.x 与 typescript-eslint 8.x 不兼容，见 architecture.md §15）；pnpm 采用 hoisted 布局（ADR-0004）。

## 背景

RoboChat 要从零开发一个「IM 底座 + Bot/AI 扩展」的桌面聊天软件。首版由小团队（含 AI 辅助）开发，要求：

- 迭代快、维护成本低，模块可独立演进；
- 桌面端体验接近原生（通知、托盘、离线、本地库）；
- 后端需要同时支撑长连接实时通信与 AI 流式调用；
- 后续可扩展 Web/移动端，不重写业务核心。

## 决策

| 层 | 选型 | 版本策略 |
| --- | --- | --- |
| 桌面壳 | Tauri 2.x（Rust） | 锁小版本，官方插件 |
| 前端 | React 19 + TypeScript + Vite | lockfile 锁定 |
| 前端工程 | pnpm workspaces | `packageManager` 字段固定 |
| 服务端 | Python 3.13 + FastAPI + Pydantic v2 | uv 管理，`.python-version` 固定 |
| 持久化 | PostgreSQL 16+ | compose 固定镜像 tag |
| 缓存/总线 | Redis 7+ | compose 固定镜像 tag |
| 实时 | 原生 WebSocket + 自定义协议 | 协议 v1（见 protocol.md） |
| 任务队列 | 先进程内，接口化后可换 ARQ/Taskiq | 由 `core/tasking.py` 抽象 |
| 前端数据 | TanStack Query + Zustand + client-core | — |
| 测试 | pytest / vitest / Playwright（M3） | — |
| CI | GitHub Actions | — |

## 理由

1. **前后端都强类型**：FastAPI + Pydantic 与 TS 生成链路能保证跨端契约一致（contract-first），这是本项目最大的可控性来源。
2. **AI 生态**：Python 是 LLM 工具链（SDK、评测、RAG、向量库）最完整的选择；OpenAI 兼容协议适配成本低。
3. **Tauri 与 Python 后端解耦**：Electron 的「Node 与前端同栈」优势在本架构里被 Python 后端抵消；Tauri 的体积/内存优势对常驻聊天软件更有价值。
4. **Postgres + Redis 足够**：MVP 不需要 Kafka/消息中间件；`last_seq` 行锁方案简单可靠。
5. **模块化单体**：小团队做微服务是负资产；边界靠代码规范与 CI 守卫，拆分路径已在架构文档中定义。
6. **工具链已验证**：Node 24 / pnpm 10 / uv / Docker / MSVC+WebView2 可用；Rust 需较新的 stable（见 §后果）。

## 备选方案与放弃理由

| 备选 | 放弃理由 |
| --- | --- |
| Electron + 全 TypeScript（后端 NestJS） | 前后端同语言是优点，但 Python 的 AI 生态不可替代；Electron 体积/内存偏高。由 platform 适配层保留切换余地 |
| 后端 Go / Java | 性能与生态优势不在首版瓶颈；AI SDK 生态与开发速度不如 Python |
| 后端即服务（Supabase/Firebase） | 实时与 AI 逻辑定制程度高，外部托管会绑架数据模型与部署 |
| 微服务一开始就拆 | 团队规模不匹配，事务与调试成本过高 |
| 浏览器 Web 端优先 | 桌面常驻、通知、本地离线库是产品定位的一部分；Web 端作为后续复用目标 |
| SQLite 作为服务端主库 | 多实例与并发写不匹配；本地库仅用于客户端 |

## 后果

**正面**：模块边界清晰；契约生成减少联调问题；单机 compose 即可完整开发；AI 与 IM 共享一套消息链路。

**负面/需承担**：

- Rust 工具链学习与维护成本（当前 rustc 1.81 需升级到 stable ≥1.82；Windows 构建需 MSVC 环境，注意 MSYS2 `link.exe` 抢占 PATH 的问题）；
- Python 3.14 为系统默认版本，需显式固定 3.13 以避免依赖兼容问题；
- 前端需维护三处状态（Query / Zustand / 本地库），须严格按架构文档 §7.3 划分职责；
- 自定义 WS 协议需要自己实现重连、幂等、同步逻辑（但换来完全可控与可测试）。
