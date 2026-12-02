/** AES-256-GCM（WebCrypto）：用于消息正文与按接收者包裹的 DEK。 */

async function importAesKey(raw: Uint8Array, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'raw',
    new Uint8Array(raw) as BufferSource,
    { name: 'AES-GCM' },
    false,
    [usage],
  );
}

export interface AesGcmOptions {
  iv: Uint8Array;
  additionalData?: Uint8Array;
}

/** AES-256-GCM 加密；返回 ciphertext || tag（与 WebCrypto 语义一致）。 */
export async function aesGcmEncrypt(
  key: Uint8Array,
  plaintext: Uint8Array,
  options: AesGcmOptions,
): Promise<Uint8Array> {
  if (key.length !== 32) throw new Error('AES-256-GCM 需要 32 字节密钥');
  if (options.iv.length !== 12) throw new Error('AES-GCM IV 必须为 12 字节');
  const cryptoKey = await importAesKey(key, 'encrypt');
  const params: AesGcmParams = {
    name: 'AES-GCM',
    iv: new Uint8Array(options.iv) as BufferSource,
    ...(options.additionalData === undefined
      ? {}
      : { additionalData: new Uint8Array(options.additionalData) as BufferSource }),
  };
  const result = await globalThis.crypto.subtle.encrypt(
    params,
    cryptoKey,
    new Uint8Array(plaintext) as BufferSource,
  );
  return new Uint8Array(result);
}

/** AES-256-GCM 解密；认证失败抛错（不返回部分明文）。 */
export async function aesGcmDecrypt(
  key: Uint8Array,
  ciphertext: Uint8Array,
  options: AesGcmOptions,
): Promise<Uint8Array> {
  if (key.length !== 32) throw new Error('AES-256-GCM 需要 32 字节密钥');
  if (options.iv.length !== 12) throw new Error('AES-GCM IV 必须为 12 字节');
  const cryptoKey = await importAesKey(key, 'decrypt');
  const params: AesGcmParams = {
    name: 'AES-GCM',
    iv: new Uint8Array(options.iv) as BufferSource,
    ...(options.additionalData === undefined
      ? {}
      : { additionalData: new Uint8Array(options.additionalData) as BufferSource }),
  };
  const result = await globalThis.crypto.subtle.decrypt(
    params,
    cryptoKey,
    new Uint8Array(ciphertext) as BufferSource,
  );
  return new Uint8Array(result);
}
