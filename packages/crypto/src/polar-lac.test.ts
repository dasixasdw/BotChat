import { describe, expect, it } from 'vitest';

import {
  algorithmForKem,
  createKemIdentity,
  decryptMessageText,
  encryptMessage,
  getKemProvider,
  registerPolarLacProvider,
  type PolarLacWasmModule,
} from './index';
import { randomBytes } from './bytes';

/**
 * PolarLAC 的 WASM/原生模块当前不在仓库内（PQCP 只能在 Linux/WSL 构建）；
 * 这里注册一个 KEM 契约的测试替身，验证：
 *  - `registerPolarLacProvider` 接入协议正确；
 *  - 算法注册、信封加解密、多接收者路径与 ML-KEM 一致。
 * 真实 PolarLAC 模块（WASM）接入后，只需替换这个 module 实现。
 */
function mockPolarLacModule(label = 'POLARLAC-256'): PolarLacWasmModule {
  return {
    label,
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

describe('PolarLAC 可插拔 KEM', () => {
  it('roundtrips E2EE envelope after registering a module', async () => {
    const provider = registerPolarLacProvider(mockPolarLacModule());
    expect(provider.label).toBe('POLARLAC-256');
    expect(() => getKemProvider('POLARLAC-256')).not.toThrow();

    const alice = await createKemIdentity(['polar-lac-256']);
    const bob = await createKemIdentity(['polar-lac-256']);
    const algorithm = algorithmForKem(provider);
    expect(algorithm).toBe('POLARLAC-256+HKDF-SHA256+AES-256-GCM');

    const envelope = await encryptMessage({
      plaintext: 'PolarLAC 通道测试',
      recipients: [
        { userId: 'alice', publicKeyBundle: alice.publicKeyBundle },
        { userId: 'bob', publicKeyBundle: bob.publicKeyBundle },
      ],
      algorithm,
    });
    const plaintext = await decryptMessageText({
      envelope,
      selfId: 'bob',
      secretKeys: bob.secretKeys,
    });
    expect(plaintext).toBe('PolarLAC 通道测试');
  });

  it('rejects unsupported PolarLAC parameter labels', () => {
    expect(() =>
      registerPolarLacProvider({
        ...mockPolarLacModule(),
        label: 'POLARLAC-999',
      }),
    ).toThrow(/未知 PolarLAC 参数集/);
  });
});
