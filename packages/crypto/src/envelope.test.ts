import { describe, expect, it } from 'vitest';

import {
  algorithmForKem,
  createKemIdentity,
  decryptMessageText,
  encryptMessage,
  getKemProvider,
  listKemAlgorithms,
  parsePublicKeyBundle,
} from './index';
import { bytesToBase64, base64ToBytes } from './bytes';

const ALG = algorithmForKem(getKemProvider('ml-kem-768'));

describe('ML-KEM 身份与公钥包', () => {
  it('generates identity bundle and parses it back', async () => {
    const identity = await createKemIdentity(['ml-kem-768']);
    const keys = parsePublicKeyBundle(identity.publicKeyBundle);
    expect(Object.keys(keys)).toContain('ml-kem-768');
    const mlKemKey = keys['ml-kem-768'];
    expect(mlKemKey).toBeDefined();
    expect(mlKemKey?.length ?? 0).toBeGreaterThan(1000);
    expect(identity.secretKeys['ml-kem-768']).toBeTruthy();
  });

  it('lists ML-KEM algorithms as available, PolarLAC unavailable without module', () => {
    const algorithms = listKemAlgorithms();
    const ids = algorithms.map((item) => item.id);
    expect(ids).toContain('ml-kem-512');
    expect(ids).toContain('ml-kem-768');
    expect(ids).toContain('ml-kem-1024');
    expect(algorithms.find((item) => item.id === 'polar-lac-256')?.available).toBe(false);
    expect(() => getKemProvider('polar-lac-256')).toThrowError(/WASM/);
  });
});

describe('E2EE 信封 v2（ML-KEM-768 + HKDF + AES-256-GCM）', () => {
  it('encrypts for multiple recipients and each can decrypt', async () => {
    const [alice, bob, carol] = await Promise.all([
      createKemIdentity(['ml-kem-768']),
      createKemIdentity(['ml-kem-768']),
      createKemIdentity(['ml-kem-768']),
    ]);
    const recipients = [
      { userId: 'alice', publicKeyBundle: alice.publicKeyBundle },
      { userId: 'bob', publicKeyBundle: bob.publicKeyBundle },
      { userId: 'carol', publicKeyBundle: carol.publicKeyBundle },
    ];
    const envelope = await encryptMessage({
      plaintext: '你好，端到端加密世界！',
      recipients,
      algorithm: ALG,
    });
    expect(envelope.v).toBe(2);
    expect(Object.keys(envelope.keys)).toHaveLength(3);
    expect(envelope.keys.alice).toHaveProperty('kem_ct');
    expect(envelope.keys.bob).toHaveProperty('kem_ct');

    for (const [selfId, identity] of [
      ['alice', alice],
      ['bob', bob],
      ['carol', carol],
    ] as const) {
      const plaintext = await decryptMessageText({
        envelope,
        selfId,
        secretKeys: identity.secretKeys,
      });
      expect(plaintext).toBe('你好，端到端加密世界！');
    }
  });

  it('fails on tampered body / missing recipient key / unsupported algorithm', async () => {
    const alice = await createKemIdentity(['ml-kem-768']);
    const bob = await createKemIdentity(['ml-kem-768']);
    const envelope = await encryptMessage({
      plaintext: 'tamper me',
      recipients: [
        { userId: 'alice', publicKeyBundle: alice.publicKeyBundle },
        { userId: 'bob', publicKeyBundle: bob.publicKeyBundle },
      ],
      algorithm: ALG,
    });

    const tampered = {
      ...envelope,
      body: {
        iv: envelope.body.iv,
        ct: bytesToBase64(
          (() => {
            const bytes = base64ToBytes(envelope.body.ct);
            bytes[0] = (bytes[0] ?? 0) ^ 0xff;
            return bytes;
          })(),
        ),
      },
    };
    await expect(
      decryptMessageText({ envelope: tampered, selfId: 'bob', secretKeys: bob.secretKeys }),
    ).rejects.toThrow();

    const mallory = await createKemIdentity(['ml-kem-768']);
    await expect(
      decryptMessageText({ envelope, selfId: 'mallory', secretKeys: mallory.secretKeys }),
    ).rejects.toThrow(/没有当前用户的密钥/);

    await expect(
      decryptMessageText({
        envelope: { ...envelope, alg: 'UNKNOWN+HKDF-SHA256+AES-256-GCM' },
        selfId: 'bob',
        secretKeys: bob.secretKeys,
      }),
    ).rejects.toThrow(/不支持的加密算法/);
  });

  it('rejects duplicate recipients', async () => {
    const alice = await createKemIdentity(['ml-kem-768']);
    await expect(
      encryptMessage({
        plaintext: 'x',
        recipients: [
          { userId: 'alice', publicKeyBundle: alice.publicKeyBundle },
          { userId: 'alice', publicKeyBundle: alice.publicKeyBundle },
        ],
        algorithm: ALG,
      }),
    ).rejects.toThrow(/重复/);
  });
});
