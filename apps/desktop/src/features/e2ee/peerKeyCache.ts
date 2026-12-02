import { getPlatform } from '../../shared/platform';

/**
 * 非敏感公钥缓存：按「当前用户 + 会话」缓存对方的 peerUserId 与公钥 bundle。
 * - 只缓存公钥（非私钥/identity/token/明文）；
 * - 带有效期，过期后不使用；
 * - 账号隔离（key 含当前 userId），A 的缓存不会被 B 读取。
 */

export interface CachedPeerKey {
  peerUserId: string;
  publicKeyBundle: string;
  cachedAt: number;
}

const KEY_PREFIX = 'botchat.peer-key.v1';
export const PEER_KEY_TTL_MS = 24 * 60 * 60 * 1000; // 24 小时

function cacheKey(currentUserId: string, conversationId: string): string {
  return `${KEY_PREFIX}.${currentUserId}.${conversationId}`;
}

export function isCachedPeerKey(value: unknown): value is CachedPeerKey {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { peerUserId?: unknown; publicKeyBundle?: unknown; cachedAt?: unknown };
  return (
    typeof candidate.peerUserId === 'string' &&
    candidate.peerUserId.length > 0 &&
    typeof candidate.publicKeyBundle === 'string' &&
    candidate.publicKeyBundle.length > 0 &&
    typeof candidate.cachedAt === 'number'
  );
}

/** 读取有效缓存；损坏/过期/缺失返回 null。 */
export function loadPeerKey(
  currentUserId: string,
  conversationId: string,
): CachedPeerKey | null {
  const raw = getPlatform().storage.get(cacheKey(currentUserId, conversationId));
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isCachedPeerKey(parsed)) return null;
    if (Date.now() - parsed.cachedAt > PEER_KEY_TTL_MS) return null; // 过期
    return parsed;
  } catch {
    return null;
  }
}

/** 保存缓存（覆盖式）。 */
export function savePeerKey(
  currentUserId: string,
  conversationId: string,
  peerUserId: string,
  publicKeyBundle: string,
): void {
  const value: CachedPeerKey = { peerUserId, publicKeyBundle, cachedAt: Date.now() };
  getPlatform().storage.set(cacheKey(currentUserId, conversationId), JSON.stringify(value));
}

/** 清除缓存（公钥轮换/失效时调用）。 */
export function clearPeerKey(currentUserId: string, conversationId: string): void {
  getPlatform().storage.remove(cacheKey(currentUserId, conversationId));
}
