# ADR-0005：WS 入口收敛——FastAPI realtime 为唯一正式入口

- 状态：已接受（M1-RT-6）
- 日期：2026-12
- 相关代码：`apps/server/app/modules/realtime`、`apps/server/app/api/ws.py`、`apps/gateway`
- 相关文档：[protocol.md](../protocol.md) §2/§8、[architecture.md](../architecture.md) §16

## 背景

M0 起仓库里同时存在两个 WebSocket 实现：

| 实现 | 技术 | 能力 |
| --- | --- | --- |
| `apps/server/app/modules/realtime` | Python / FastAPI | 完整 v1 协议、鉴权/心跳、M1 实时业务事件（message.send/read、typing）、E2EE 密文信道 |
| `apps/gateway` | Rust / axum | 实验性独立通信层，通过 REST 转发业务，验证「通信层独立伸缩」可行性 |

两者都能对外提供 `/ws`。若同时暴露，客户端会面临协议能力不一致、排障困难、双倍攻击面与运维配置分叉。

## 决策

1. **M1/M2 阶段，唯一正式对外的 WebSocket 入口是 `apps/server` 的 `/ws`**。
   Docker 部署、GitHub Release、客户端默认 WS 地址都只指向它；不包含 gateway。
2. `apps/gateway` 保留为**实验性原型**，但必须满足以下约束：
   - 启动需显式设置 `ROBOCHAT_GATEWAY_EXPERIMENTAL=1`，未设置时进程直接退出（退出码 2）；
   - 默认只绑定 `127.0.0.1`（`GATEWAY_BIND` 可改，但文档明确不建议对外）；
   - 不随 Release 产物发布，CI 只做 `cargo fmt --check` + `cargo check --locked` 编译检查；
   - **禁止**在生产环境与 server `/ws` 同时对外暴露。
3. 新增 CI 守卫测试（`apps/server/tests/architecture/test_ws_entrypoint.py`）：
   - 默认部署编排（compose）不得出现 gateway / 8001；
   - Release 工作流不得构建/打包 gateway；
   - gateway 源码必须保留显式 opt-in 守卫；
   - 服务端只有一个 WebSocket 路由 `/ws`。

## 后果

- 客户端只配置一个 WS 地址（默认由 API base 推导 `/ws`），不存在双入口选择；
- 服务端 realtime 是唯一协议实现，避免双实现随版本漂移；
- gateway 的实验价值保留，但不会误入生产；
- 未来若确需独立伸缩通信层，需重新评估并更新本 ADR，且必须先完成：
  协议能力对齐、鉴权/在线表一致性、Rust 集成测试、部署与发布方案、与 server 的二选一入口策略。

## 未采纳方案

- **双入口并行**：运维与客户端配置复杂、能力不一致、测试成本翻倍，且违反「单一事实来源」；
- **直接删除 gateway**：当前 CI 成本低且保留了原型价值；用显式 opt-in + 发布隔离控制风险更划算。
