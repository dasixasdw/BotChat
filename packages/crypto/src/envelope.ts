/**
 * 客户端端到端加密信封 v2（KEM + HKDF + AES-256-GCM）。
 *
 * 设计：
 * - 随机生成 32B DEK（内容密钥），AES-256-GCM 加密消息正文；
 * - 对每个接收者：KEM.encapsulate(对方公钥) → sharedSecret → HKDF-SHA256 → KEK，
 *   再用 AES-256-GCM 把 DEK 包裹进 `keys[userId]`；
 * - 服务端只做结构校验、存密文，不持有任何私钥/明文；
 * - `alg` 形如 `ML-KEM-768+HKDF-SHA256+AES-256-GCM`（PolarLAC 注册 WASM 后同理）。
 */

import { aesGcmDecrypt, aesGcmEncrypt } from './aes';
import { base64ToBytes, bytesToBase64, randomBytes, utf8 } from './bytes';
import { extractPublicKey, getSecretKey } from './bundle';
import { hkdfSha256 } from './hkdf';
import { getKemProvider, KemUnavailableError, type KemProvider } from './kem';

export const ENVELOPE_VERSION = 2 as const;
export const ALG_SUFFIX = '+HKDF-SHA256+AES-256-GCM';
const CONTEXT = 'botchat/e2e/v2';

export interface CipherEnvelopeV2 {
  v: 2;
  alg: string;
  body: { iv: string; ct: string };
  keys: Record<string, { kem_ct: string; iv: string; ct: string }>;
}

export interface EncryptRecipient {
  userId: string;
  publicKeyBundle: string;
}

export interface EncryptMessageOptions {
  plaintext: string | Uint8Array;
  recipients: EncryptRecipient[];
  /** KEM 算法 ID 或 label，例如 ml-kem-768 / ML-KEM-768。 */
  algorithm: string;
}

export interface DecryptMessageOptions {
  envelope: CipherEnvelopeV2;
  selfId: string;
  secretKeys: Record<string, string>;
}

export class CryptoEnvelopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CryptoEnvelopeError';
  }
}

function assertRecipientIds(recipients: EncryptRecipient[]): void {
  if (recipients.length === 0) throw new CryptoEnvelopeError('至少需要一个接收者');
  const seen = new Set<string>();
  for (const recipient of recipients) {
    if (!recipient.userId) throw new CryptoEnvelopeError('接收者 userId 不能为空');
    if (seen.has(recipient.userId)) throw new CryptoEnvelopeError(`接收者重复：${recipient.userId}`);
    seen.add(recipient.userId);
  }
}

export function algorithmForKem(provider: KemProvider): string {
  return `${provider.label}${ALG_SUFFIX}`;
}

export function resolveAlgorithm(alg: string): KemProvider {
  if (!alg.endsWith(ALG_SUFFIX)) {
    throw new CryptoEnvelopeError(`不支持的加密算法：${alg}`);
  }
  const label = alg.slice(0, -ALG_SUFFIX.length);
  try {
    return getKemProvider(label);
  } catch (error) {
    if (error instanceof KemUnavailableError) {
      throw new CryptoEnvelopeError(`不支持的加密算法：${alg}（${error.message}）`);
    }
    throw error;
  }
}

function bodyAad(alg: string): Uint8Array {
  return utf8(`${CONTEXT}|body|${alg}`);
}

function wrapAad(alg: string, userId: string): Uint8Array {
  return utf8(`${CONTEXT}|wrap|${alg}|${userId}`);
}

/** 加密一条消息，返回可直接放进 REST/WS `content` 的信封。 */
export async function encryptMessage(options: EncryptMessageOptions): Promise<CipherEnvelopeV2> {
  const provider = resolveAlgorithm(options.algorithm);
  assertRecipientIds(options.recipients);

  const plaintext =
    typeof options.plaintext === 'string' ? utf8(options.plaintext) : options.plaintext;
  const dek = randomBytes(32);
  const bodyIv = randomBytes(12);
  const bodyCiphertext = await aesGcmEncrypt(dek, plaintext, {
    iv: bodyIv,
    additionalData: bodyAad(options.algorithm),
  });

  const keys: CipherEnvelopeV2['keys'] = {};
  for (const recipient of options.recipients) {
    const recipientPublicKey = extractPublicKey(recipient.publicKeyBundle, provider.id);
    const { cipherText, sharedSecret } = await provider.encapsulate(recipientPublicKey);
    try {
      const kek = await hkdfSha256(
        sharedSecret,
        utf8(`${CONTEXT}|${options.algorithm}`),
        utf8(`${CONTEXT}|wrap|${provider.id}|${recipient.userId}`),
        32,
      );
      const wrapIv = randomBytes(12);
      const wrappedDek = await aesGcmEncrypt(kek, dek, {
        iv: wrapIv,
        additionalData: wrapAad(options.algorithm, recipient.userId),
      });
      keys[recipient.userId] = {
        kem_ct: bytesToBase64(cipherText),
        iv: bytesToBase64(wrapIv),
        ct: bytesToBase64(wrappedDek),
      };
      kek.fill(0);
    } finally {
      sharedSecret.fill(0);
    }
  }

  dek.fill(0);
  return {
    v: ENVELOPE_VERSION,
    alg: options.algorithm,
    body: { iv: bytesToBase64(bodyIv), ct: bytesToBase64(bodyCiphertext) },
    keys,
  };
}

/** 解密一条消息；找不到自己的密钥/认证失败都会抛出可诊断错误。 */
export async function decryptMessage(options: DecryptMessageOptions): Promise<Uint8Array> {
  const { envelope, selfId } = options;
  if (envelope.v !== ENVELOPE_VERSION) {
    throw new CryptoEnvelopeError(`不支持的信封版本：${String(envelope.v)}`);
  }
  const provider = resolveAlgorithm(envelope.alg);
  const wrapped = envelope.keys[selfId];
  if (wrapped === undefined) throw new CryptoEnvelopeError('信封中没有当前用户的密钥');

  const secretKey = getSecretKey(options.secretKeys, provider.id);
  const sharedSecret = await provider.decapsulate(
    base64ToBytes(wrapped.kem_ct),
    secretKey,
  );
  try {
    const kek = await hkdfSha256(
      sharedSecret,
      utf8(`${CONTEXT}|${envelope.alg}`),
      utf8(`${CONTEXT}|wrap|${provider.id}|${selfId}`),
      32,
    );
    const dek = await aesGcmDecrypt(kek, base64ToBytes(wrapped.ct), {
      iv: base64ToBytes(wrapped.iv),
      additionalData: wrapAad(envelope.alg, selfId),
    });
    try {
      return await aesGcmDecrypt(dek, base64ToBytes(envelope.body.ct), {
        iv: base64ToBytes(envelope.body.iv),
        additionalData: bodyAad(envelope.alg),
      });
    } finally {
      dek.fill(0);
    }
  } finally {
    sharedSecret.fill(0);
  }
}

/** 便捷方法：解密为 UTF-8 文本。 */
export async function decryptMessageText(options: DecryptMessageOptions): Promise<string> {
  return new TextDecoder().decode(await decryptMessage(options));
}
