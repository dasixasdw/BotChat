import { describe, expect, it } from 'vitest';

import { aesGcmDecrypt, aesGcmEncrypt } from './aes';
import { randomBytes, utf8 } from './bytes';
import { hkdfSha256 } from './hkdf';

describe('AES-256-GCM', () => {
  it('roundtrip and AAD binding', async () => {
    const key = randomBytes(32);
    const iv = randomBytes(12);
    const aad = utf8('aad');
    const ciphertext = await aesGcmEncrypt(key, utf8('你好 RoboChat'), { iv, additionalData: aad });
    const plaintext = await aesGcmDecrypt(key, ciphertext, { iv, additionalData: aad });
    expect(new TextDecoder().decode(plaintext)).toBe('你好 RoboChat');

    await expect(
      aesGcmDecrypt(key, ciphertext, { iv, additionalData: utf8('other') }),
    ).rejects.toThrow();
  });

  it('rejects tampered ciphertext / wrong key / wrong IV', async () => {
    const key = randomBytes(32);
    const iv = randomBytes(12);
    const ciphertext = await aesGcmEncrypt(key, utf8('secret'), { iv });
    const tampered = new Uint8Array(ciphertext);
    tampered[0] = (tampered[0] ?? 0) ^ 0xff;

    await expect(aesGcmDecrypt(key, tampered, { iv })).rejects.toThrow();
    await expect(aesGcmDecrypt(randomBytes(32), ciphertext, { iv })).rejects.toThrow();
    await expect(aesGcmDecrypt(key, ciphertext, { iv: randomBytes(12) })).rejects.toThrow();
  });
});

describe('HKDF-SHA256', () => {
  it('derives deterministic 32-byte key', async () => {
    const ikm = randomBytes(32);
    const salt = utf8('salt');
    const info = utf8('info');
    const first = await hkdfSha256(ikm, salt, info);
    const second = await hkdfSha256(ikm, salt, info);
    expect(first.length).toBe(32);
    expect([...first]).toEqual([...second]);
    const other = await hkdfSha256(ikm, salt, utf8('other'));
    expect([...first]).not.toEqual([...other]);
  });
});
