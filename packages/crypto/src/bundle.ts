/** 身份密钥与公钥包（上报服务端的字符串格式）。 */

import { base64ToBytes, bytesToBase64 } from './bytes';
import { getKemProvider } from './kem';

export interface PublicKeyBundleV1 {
  v: 1;
  /** KEM 算法 ID -> base64 公钥。 */
  keys: Record<string, string>;
}

export interface KemIdentity {
  /** 可直接作为 `PUT /me/public-key` 的 public_key 字符串。 */
  publicKeyBundle: string;
  /** KEM 算法 ID -> base64 私钥（调用方负责安全存储，绝不能上传）。 */
  secretKeys: Record<string, string>;
}

/** 把各 KEM 公钥打包成服务端可存储的字符串。 */
export function serializePublicKeyBundle(publicKeys: Record<string, Uint8Array>): string {
  const keys: Record<string, string> = {};
  for (const [id, key] of Object.entries(publicKeys)) keys[id] = bytesToBase64(key);
  const bundle: PublicKeyBundleV1 = { v: 1, keys };
  return JSON.stringify(bundle);
}

export function parsePublicKeyBundle(raw: string): Record<string, Uint8Array> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('公钥包不是合法 JSON');
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    (parsed as { v?: unknown }).v !== 1 ||
    typeof (parsed as { keys?: unknown }).keys !== 'object' ||
    (parsed as { keys?: unknown }).keys === null
  ) {
    throw new Error('公钥包格式无效（需要 {v:1, keys:{...}}）');
  }
  const out: Record<string, Uint8Array> = {};
  for (const [id, value] of Object.entries(
    (parsed as { keys: Record<string, unknown> }).keys,
  )) {
    if (typeof value !== 'string' || value.length === 0) {
      throw new Error(`公钥包中 ${id} 的公钥无效`);
    }
    out[id] = base64ToBytes(value);
  }
  return out;
}

/** 从公钥包中取出指定 KEM 的公钥。 */
export function extractPublicKey(bundleRaw: string, kemId: string): Uint8Array {
  const keys = parsePublicKeyBundle(bundleRaw);
  const key = keys[kemId];
  if (key === undefined) throw new Error(`公钥包缺少 KEM 公钥：${kemId}`);
  return key;
}

/** 生成一组 KEM 身份（公钥包 + 私钥）。 */
export async function createKemIdentity(providerIds: string[]): Promise<KemIdentity> {
  if (providerIds.length === 0) throw new Error('至少要生成一种 KEM 密钥');
  const publicKeys: Record<string, Uint8Array> = {};
  const secretKeys: Record<string, string> = {};
  for (const id of providerIds) {
    const provider = getKemProvider(id);
    const pair = await provider.generate();
    publicKeys[provider.id] = pair.publicKey;
    secretKeys[provider.id] = bytesToBase64(pair.secretKey);
  }
  return { publicKeyBundle: serializePublicKeyBundle(publicKeys), secretKeys };
}

export function getSecretKey(secretKeys: Record<string, string>, kemId: string): Uint8Array {
  const value = secretKeys[kemId];
  if (value === undefined) throw new Error(`本地缺少 ${kemId} 私钥`);
  return base64ToBytes(value);
}
