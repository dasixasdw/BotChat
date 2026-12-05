import { E2eeClient } from '@robochat/crypto';
import { describe, expect, it } from 'vitest';

import { initPolarLac, isPolarLacRegistered } from './algorithmInit';

describe('PolarLAC 真实 WASM 运行时接入', () => {
  it('初始化后注册 polar-lac-256，并完成 ML-KEM ↔ PolarLAC 双向加解密', async () => {
    const ready = await initPolarLac();
    expect(ready).toBe(true);
    expect(isPolarLacRegistered()).toBe(true);

    const alice = await E2eeClient.create({
      selfId: 'alice',
      algorithms: ['ml-kem-768', 'polar-lac-256'],
    });
    const bob = await E2eeClient.create({
      selfId: 'bob',
      algorithms: ['ml-kem-768', 'polar-lac-256'],
    });

    // 默认算法是第一个（ml-kem-768）
    expect(alice.algorithmId).toBe('ml-kem-768');

    // ML-KEM 往返
    const mlEnvelope = await alice.encrypt('ml-kem msg', [
      { userId: 'bob', publicKeyBundle: bob.publicKeyBundle },
    ]);
    expect(mlEnvelope.alg).toMatch(/^ML-KEM-768\+/);
    expect(await bob.decrypt(mlEnvelope)).toBe('ml-kem msg');

    // 切换到 PolarLAC
    alice.setAlgorithm('polar-lac-256');
    bob.setAlgorithm('polar-lac-256');
    expect(alice.algorithmId).toBe('polar-lac-256');

    const lacEnvelope = await alice.encrypt('polar-lac msg', [
      { userId: 'bob', publicKeyBundle: bob.publicKeyBundle },
    ]);
    expect(lacEnvelope.alg).toMatch(/^POLARLAC-256\+/);
    expect(await bob.decrypt(lacEnvelope)).toBe('polar-lac msg');

    // 解密不依赖当前算法：bob 切回 ML-KEM 仍能解 PolarLAC 历史消息
    bob.setAlgorithm('ml-kem-768');
    expect(await bob.decrypt(lacEnvelope)).toBe('polar-lac msg');
    // 也仍能解 ML-KEM 历史消息
    expect(await bob.decrypt(mlEnvelope)).toBe('ml-kem msg');
  });

  it('并发调用 initPolarLac 共享同一次加载', async () => {
    const [a, b] = await Promise.all([initPolarLac(), initPolarLac()]);
    expect(a).toBe(true);
    expect(b).toBe(true);
  });
});
