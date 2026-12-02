import { describe, expect, it } from 'vitest';

import {
  E2eeClient,
  getKemProvider,
  registerPolarLacProvider,
  type PolarLacWasmModule,
} from './index';
import { randomBytes } from './bytes';

/** 与 polar-lac.test.ts 相同的契约测试替身（真实 PolarLAC WASM 待接入）。 */
function mockPolarLacModule(): PolarLacWasmModule {
  return {
    label: 'POLARLAC-256',
    generate() {
      const publicKey = randomBytes(32);
      return { publicKey, secretKey: publicKey.slice() };
    },
    encapsulate(publicKey: Uint8Array) {
      const sharedSecret = randomBytes(32);
      const cipherText = new Uint8Array(32);
      for (let i = 0; i < 32; i += 1) {
        cipherText[i] = (sharedSecret[i] ?? 0) ^ (publicKey[i] ?? 0);
      }
      return { cipherText, sharedSecret };
    },
    decapsulate(cipherText: Uint8Array, secretKey: Uint8Array) {
      const sharedSecret = new Uint8Array(32);
      for (let i = 0; i < 32; i += 1) {
        sharedSecret[i] = (cipherText[i] ?? 0) ^ (secretKey[i] ?? 0);
      }
      return sharedSecret;
    },
  };
}

async function pair() {
  registerPolarLacModuleOnce();
  const alice = await E2eeClient.create({
    selfId: 'alice',
    algorithms: ['ml-kem-768', 'polar-lac-256'],
  });
  const bob = await E2eeClient.create({
    selfId: 'bob',
    algorithms: ['ml-kem-768', 'polar-lac-256'],
  });
  return { alice, bob };
}

let registered = false;
function registerPolarLacModuleOnce(): void {
  if (registered) return;
  registerPolarLacProvider(mockPolarLacModule());
  registered = true;
}

describe('E2eeClient 客户端算法切换', () => {
  it('默认使用第一个算法，可切换 ML-KEM ↔ PolarLAC 发送，双方互解', async () => {
    const { alice, bob } = await pair();
    expect(alice.algorithmId).toBe('ml-kem-768');

    const recipients = [{ userId: 'bob', publicKeyBundle: bob.publicKeyBundle }];
    const mlKemEnvelope = await alice.encrypt('来自 ML-KEM', recipients);
    expect(mlKemEnvelope.alg).toMatch(/^ML-KEM-768\+/);
    expect(await bob.decrypt(mlKemEnvelope)).toBe('来自 ML-KEM');
    // 发送方也能解自己的消息（自动把自己加入接收者）
    expect(await alice.decrypt(mlKemEnvelope)).toBe('来自 ML-KEM');

    const label = alice.setAlgorithm('POLARLAC-256');
    expect(label).toBe('POLARLAC-256');
    expect(alice.algorithmId).toBe('polar-lac-256');
    const lacEnvelope = await alice.encrypt('来自 PolarLAC', recipients);
    expect(lacEnvelope.alg).toMatch(/^POLARLAC-256\+/);
    expect(await bob.decrypt(lacEnvelope)).toBe('来自 PolarLAC');
    expect(await alice.decrypt(lacEnvelope)).toBe('来自 PolarLAC');

    // 解密不依赖当前选中算法：bob 仍选中 ml-kem-768，也能解 LAC 信封
    expect(bob.algorithmId).toBe('ml-kem-768');
    expect(await bob.decrypt(lacEnvelope)).toBe('来自 PolarLAC');
  });

  it('按需补齐算法密钥并更新公钥包', async () => {
    registerPolarLacModuleOnce();
    const alice = await E2eeClient.create({ selfId: 'alice', algorithms: ['ml-kem-768'] });
    const bob = await E2eeClient.create({ selfId: 'bob', algorithms: ['ml-kem-768'] });

    expect(alice.availableAlgorithms.find((item) => item.id === 'ml-kem-512')?.available).toBe(
      false,
    );
    const changed = await alice.addAlgorithmKey('ml-kem-512');
    expect(changed).toBe(true);
    expect(await alice.addAlgorithmKey('ml-kem-512')).toBe(false);
    expect(alice.availableAlgorithms.find((item) => item.id === 'ml-kem-512')?.available).toBe(
      true,
    );

    // 双方补齐后即可切换发送
    await bob.addAlgorithmKey('ml-kem-512');
    alice.setAlgorithm('ml-kem-512');
    const envelope = await alice.encrypt('new algorithm', [
      { userId: 'bob', publicKeyBundle: bob.publicKeyBundle },
    ]);
    expect(envelope.alg).toMatch(/^ML-KEM-512\+/);
    expect(await bob.decrypt(envelope)).toBe('new algorithm');
  });

  it('切换未注册/无密钥算法时给出明确错误', async () => {
    registerPolarLacModuleOnce();
    const alice = await E2eeClient.create({ selfId: 'alice', algorithms: ['ml-kem-768'] });
    expect(() => alice.setAlgorithm('polar-lac-256')).toThrow(/缺少 POLARLAC-256 密钥/);
    // 注册后仍缺密钥，需要先 addAlgorithmKey
    expect(() => getKemProvider('ml-kem-1024')).not.toThrow();
    await alice.addAlgorithmKey('ml-kem-1024');
    expect(alice.setAlgorithm('ml-kem-1024')).toBe('ML-KEM-1024');
  });
});
