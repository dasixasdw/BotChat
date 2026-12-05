# @robochat/crypto — 客户端端到端加密

平台无关的客户端 E2EE 核心：**KEM + HKDF-SHA256 + AES-256-GCM 信封 v2**。
服务端只做结构校验与密文存储，不持有私钥/明文。

## 已实现

| 能力 | 说明 |
| --- | --- |
| 信封 v2 | 随机 DEK（AES-256-GCM）加密正文；每个接收者用 KEM 封装后包裹 DEK |
| ML-KEM | ML-KEM-512 / 768 / 1024（`@noble/post-quantum`，FIPS 203） |
| PolarLAC | **真实 WASM 后端**（`loadPolarLacProviders()`，LIGHT/128/256；PQCP 实验性实现） |
| 密钥管理 | KEM 身份密钥对、公钥包序列化（`{v:1, keys:{...}}`）、私钥本地存储 |
| 算法切换 | `E2eeClient.setAlgorithm()` 切换发送算法；`addAlgorithmKey()` 补齐密钥；解密按信封 `alg` 自动识别 |
| 安全性 | GCM 认证、AAD 绑定算法/接收者、重复接收者拒绝、篡改/错误密钥/错误算法均报错 |

## 用法

```ts
import {
  algorithmForKem,
  createKemIdentity,
  decryptMessageText,
  encryptMessage,
  getKemProvider,
} from '@robochat/crypto';

const alice = await createKemIdentity(['ml-kem-768']);
const bob = await createKemIdentity(['ml-kem-768']);
const algorithm = algorithmForKem(getKemProvider('ml-kem-768'));

// publicKeyBundle 通过 PUT /api/v1/me/public-key 上报（algorithm = "ML-KEM-768"）
const envelope = await encryptMessage({
  plaintext: 'hello',
  recipients: [
    { userId: aliceUserId, publicKeyBundle: alice.publicKeyBundle },
    { userId: bobUserId, publicKeyBundle: bob.publicKeyBundle },
  ],
  algorithm,
});

const text = await decryptMessageText({
  envelope,
  selfId: bobUserId,
  secretKeys: bob.secretKeys,
});
```

`envelope` 可直接作为 REST `POST /conversations/{id}/messages` 或 WS `message.send`
的 `content`；服务端 `CipherEnvelope` 已支持该 v2 结构。

## E2EE 端到端链路（`E2eeSession`）

`E2eeSession` 把客户端加密与 REST 传输串起来：

```ts
const session = await E2eeSession.create({
  selfId: myUserId,
  transport, // 实现 E2eeTransport（可用 @robochat/api-client 适配）
  algorithms: ["ml-kem-768"],
});
await session.publishIdentity();                       // 上报多算法公钥包
const sent = await session.sendMessage(conversationId, "hello"); // 拉成员公钥→加密→发送
const messages = await session.listDecryptedMessages(conversationId); // 拉历史→解密
```

- `recipientsForConversation()`：拉会话成员 → 逐个取对方公钥 → 校验当前算法可用；
- `sendMessage()`：服务端只收到 v2 密文信封（不含明文）；
- `decryptEnvelope()` / `listDecryptedMessages()`：按信封 `alg` 自动解密；
- 真实服务端 E2E：`ROBOCHAT_E2E_BASE_URL=http://127.0.0.1:8000 pnpm --filter @robochat/crypto test:e2e`
  （CI `e2ee-e2e` job：注册两账号 → 密钥分发 → 加密发送 → 历史/WS/增量同步解密 → 切换 PolarLAC）。

## 客户端算法切换（ML-KEM ↔ PolarLAC）

`E2eeClient` 持有一套**多算法身份**（公钥包可同时包含 ML-KEM 与 PolarLAC）：

```ts
import { E2eeClient } from "@robochat/crypto";

const client = await E2eeClient.create({
  selfId: myUserId,
  algorithms: ["ml-kem-768", "polar-lac-256"], // 默认=当前环境全部可用算法
});

// 发送：使用当前选中算法（默认第一个）
const envelope = await client.encrypt("hi", recipients);

// 切换发送算法（接收方按信封 alg 自动识别，切不切换都能解对方消息）
client.setAlgorithm("POLARLAC-256");

// 目标算法还没有本地密钥：生成并返回更新后的公钥包（需重新上报服务端）
await client.addAlgorithmKey("ml-kem-512");
await api.updatePublicKey({
  public_key: client.publicKeyBundle,
  algorithm: "MULTI",
});
```

- 公钥包可一次上报多套算法公钥（`algorithm="MULTI"`，服务端上限 16KB）；
- 信封 `alg` 标明实际算法，**服务端对 KEM（ML-KEM）与 LAC（PolarLAC）一视同仁**；
- 接收方按信封 `alg` 选择对应私钥，不依赖自己当前选中的算法。

## PolarLAC（真实 WASM 后端）

PolarLAC 已由 PQCP 源码 + 最小 openHiTLS shim 编译为单文件 WASM（见
`wasm/README.md`，含构建说明与 SHA256），随 `@robochat/crypto` 提供，可按需动态加载：

```ts
import { E2eeClient, loadPolarLacProviders } from '@robochat/crypto';

await loadPolarLacProviders(); // LIGHT / 128 / 256
const client = await E2eeClient.create({
  selfId: myUserId,
  algorithms: ['ml-kem-768', 'polar-lac-256'],
});
client.setAlgorithm('POLARLAC-256');
```

- 只有选择 PolarLAC 时才动态 import WASM（ML-KEM 客户端不承担 57KB 体积）；
- 已与真实 openHiTLS PQCP provider 做互操作验证（native shim 生成密钥/密文 → provider 解封装一致）；
- 仍可通过 `registerPolarLacProvider()` 接入自定义 WASM/原生模块（例如未来 Tauri 插件）。

> ⚠️ 加密协议实现需要专业审计；PolarLAC/PQCP 明确标注实验性。生产环境建议
> ML-KEM + 经典算法混合，并单独评估身份认证（证书/签名）的抗量子能力。
