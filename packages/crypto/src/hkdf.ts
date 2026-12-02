/** HKDF-SHA256（WebCrypto）：把 KEM 共享秘密派生为 AES-256 包装密钥。 */

export async function hkdfSha256(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  length = 32,
): Promise<Uint8Array> {
  if (length <= 0 || length > 32) throw new Error('HKDF-SHA256 输出长度必须为 1..32 字节');
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    new Uint8Array(ikm) as BufferSource,
    'HKDF',
    false,
    ['deriveBits'],
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(salt) as BufferSource,
      info: new Uint8Array(info) as BufferSource,
    },
    baseKey,
    length * 8,
  );
  return new Uint8Array(bits);
}
