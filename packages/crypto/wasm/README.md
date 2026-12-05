# PolarLAC KEM WASM（真实实现）

`polarlac_kem.js` 是 PQCP PolarLAC KEM 的 WebAssembly 单文件 ES module（Emscripten 7.0.1，
`MODULARIZE+EXPORT_ES6+SINGLE_FILE`）。由 PQCP PolarLAC C 源码 + 最小 openHiTLS shim 编译：

- SHA3-256 / SHAKE256：自实现 Keccak（已对齐 Node/OpenSSL 标准向量）；
- 随机数：浏览器/Node `crypto.getRandomValues`；
- BSL_SAL / BSL_Param 最小 shim；
- 导出 `pl_lengths` / `pl_keygen` / `pl_encaps` / `pl_decaps`（POLARLAC-LIGHT/128/256）。

## 产物

- 文件：`polarlac_kem.js`（约 57KB，含 embedded wasm）
- SHA256：`9a009c429db8fedd283bfb76084af28b0cdbe53072923079c5b000f535c71ffa`
- 编译源与脚本：PolarLAC 仓库 `wasm/`（`shim/`、`wasm_api.c`、`build.sh`）

## 校验

1. 三种参数集 KEM 往返（`src/polar-lac-wasm.test.ts`）；
2. 与真实 openHiTLS PQCP provider 互操作：native shim 生成密钥/密文 → 原生 provider 解封装，
   共享密钥一致（32B）；
3. 端到端 E2E：真实服务端 + PolarLAC 信封（`tests/e2ee-e2e.test.ts`）。

## 安全声明

PQCP/PolarLAC 仍是**实验性、未经安全审计**的实现。WASM shim 只用于协议集成验证与原型；
生产环境建议 ML-KEM（FIPS 203）或等标准算法，并完成独立安全审计。

## 复现构建

在 WSL（安装 Emscripten）中：

```sh
cd <PolarLAC>/wasm
bash build.sh
cp out/polarlac_kem.mjs <RoboChat>/packages/crypto/wasm/polarlac_kem.js
```

产物为单文件（wasm 已内嵌），无需额外资源。
