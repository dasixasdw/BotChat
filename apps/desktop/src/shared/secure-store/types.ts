/**
 * 安全存储抽象（M1-SEC）。
 *
 * 两种实现共用同一接口：
 * - `os`：桌面端系统级存储（Windows DPAPI，密文与当前 Windows 用户绑定）；
 * - `vault`：WebCrypto AES-256-GCM 加密仓库（密钥是不可导出的 CryptoKey，
 *   持久化在 IndexedDB），用于浏览器 / 非 Windows 平台。
 *
 * 约定：值一律是字符串（调用方自行 JSON 序列化）；实现必须保证读改写串行，
 * 任何失败都要 reject，让调用方决定降级策略。
 */

export type SecureStorageKind = 'os' | 'vault';

export interface SecureStorageAdapter {
  /** 当前实际生效的实现（可能在首次探测后变化）。 */
  readonly kind: SecureStorageKind;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
  isAvailable(): Promise<boolean>;
}
