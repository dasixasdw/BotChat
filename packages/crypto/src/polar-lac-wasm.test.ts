import { describe, expect, it } from 'vitest';

import {
  decryptMessageText,
  E2eeClient,
  algorithmForKem,
  encryptMessage,
  getKemProvider,
  listKemAlgorithms,
  loadPolarLacProvider,
  loadPolarLacProviders,
} from './index';

describe('PolarLAC WASM（真实实现）', () => {
  it('加载 LIGHT/128/256 并完成 KEM 往返', async () => {
    const providers = await loadPolarLacProviders();
    expect(providers.map((provider) => provider.label)).toEqual([
      'POLARLAC-LIGHT',
      'POLARLAC-128',
      'POLARLAC-256',
    ]);
    for (const provider of providers) {
      const pair = await provider.generate();
      const encapsulated = await provider.encapsulate(pair.publicKey);
      const secret = await provider.decapsulate(encapsulated.cipherText, pair.secretKey);
      expect([...secret]).toEqual([...encapsulated.sharedSecret]);
      expect(secret.length).toBe(32);
    }
    const algorithms = listKemAlgorithms();
    expect(algorithms.find((item) => item.id === 'polar-lac-256')?.available).toBe(true);
  });

  it('E2eeClient 使用真实 PolarLAC 加密并切换算法', async () => {
    await loadPolarLacProvider('POLARLAC-256');
    const alice = await E2eeClient.create({
      selfId: 'alice',
      algorithms: ['ml-kem-768', 'polar-lac-256'],
    });
    const bob = await E2eeClient.create({
      selfId: 'bob',
      algorithms: ['ml-kem-768', 'polar-lac-256'],
    });
    const recipients = [{ userId: 'bob', publicKeyBundle: bob.publicKeyBundle }];

    alice.setAlgorithm('POLARLAC-256');
    expect(alice.algorithmLabel).toBe('POLARLAC-256');
    const envelope = await alice.encrypt('hello polar-lac wasm', recipients);
    expect(envelope.alg).toBe('POLARLAC-256+HKDF-SHA256+AES-256-GCM');
    expect(await bob.decrypt(envelope)).toBe('hello polar-lac wasm');

    // 纯 envelope API 也能用真实 provider
    const rawEnvelope = await encryptMessage({
      plaintext: 'raw api',
      recipients,
      algorithm: algorithmForKem(getKemProvider('POLARLAC-256')),
    });
    expect(await decryptMessageText({ envelope: rawEnvelope, selfId: 'bob', secretKeys: bob.exportIdentity().secretKeys })).toBe('raw api');
  });
});
