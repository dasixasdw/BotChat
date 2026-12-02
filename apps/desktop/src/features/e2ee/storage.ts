import { getPlatform } from '../../shared/platform';

/**
 * E2EE 身份结构（与 `@botchat/crypto` 的 `KemIdentity` 结构一致）。
 * 本地结构定义，避免直接依赖 crypto 包；后续 crypto 接入后可替换为导入类型。
 * 注意：secretKeys 是私钥，绝不能上传、不写入日志/控制台/测试报告。
 */
export interface KemIdentity {
  publicKeyBundle: string;
  secretKeys: Record<string, string>;
}

/** 账号专属身份存储 key（带版本号）。 */
export function identityStorageKey(userId: string): string {
  return `botchat.e2ee.identity.v1.${userId}`;
}

/** 校验公钥包是否为合法 JSON 结构（{v:1, keys:{...}}），对齐 crypto 的 parsePublicKeyBundle。 */
function isValidPublicKeyBundle(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as { v?: unknown; keys?: unknown };
    if (parsed.v !== 1) return false;
    if (typeof parsed.keys !== 'object' || parsed.keys === null) return false;
    return Object.values(parsed.keys as Record<string, unknown>).every(
      (value) => typeof value === 'string',
    );
  } catch {
    return false;
  }
}

/** 结构校验：publicKeyBundle 合法 JSON 包 + secretKeys 为 string 映射。 */
export function isKemIdentity(value: unknown): value is KemIdentity {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { publicKeyBundle?: unknown; secretKeys?: unknown };
  if (typeof candidate.publicKeyBundle !== 'string') return false;
  if (!isValidPublicKeyBundle(candidate.publicKeyBundle)) return false;
  if (typeof candidate.secretKeys !== 'object' || candidate.secretKeys === null) return false;
  return Object.values(candidate.secretKeys as Record<string, unknown>).every(
    (item) => typeof item === 'string',
  );
}

/**
 * 读取本地身份。
 * - 不存在：返回 null（允许首次生成）；
 * - 存在但 JSON 损坏或结构非法：抛错（进入错误态，不删除、不重建、不覆盖服务器公钥）。
 */
export function loadIdentity(userId: string): KemIdentity | null {
  const raw = getPlatform().storage.get(identityStorageKey(userId));
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('本地身份数据损坏（JSON 解析失败），请勿删除，需手动处理');
  }
  if (!isKemIdentity(parsed)) {
    throw new Error('本地身份数据结构非法，请勿删除，需手动处理');
  }
  return parsed;
}

/** 保存身份到本地存储（私钥明文，仅开发阶段，组长已批准）。 */
export function saveIdentity(userId: string, identity: KemIdentity): void {
  getPlatform().storage.set(identityStorageKey(userId), JSON.stringify(identity));
}

export function clearIdentity(userId: string): void {
  getPlatform().storage.remove(identityStorageKey(userId));
}
