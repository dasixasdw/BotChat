/**
 * 安全存储工厂。
 *
 * 选择顺序：
 * 1. Tauri 桌面端 → Rust `secure_storage_*`（Windows DPAPI）；
 * 2. 系统能力不可用 → WebCrypto 加密仓库（IndexedDB 持久化）；
 * 3. IndexedDB 也不可用（隐私模式/旧环境）→ 内存仓库（本进程有效，重启即失）。
 */

import { createIndexedDbBackend } from './idb';
import type { SecureStorageAdapter } from './types';
import {
  createMemorySecureStorage,
  createMemoryVaultBackend,
  createVaultSecureStorage,
} from './vault';

export * from './types';
export { createIndexedDbBackend } from './idb';
export { createTauriSecureStorage } from './tauri';
export {
  createMemorySecureStorage,
  createMemoryVaultBackend,
  createVaultSecureStorage,
  type VaultBackend,
} from './vault';

/** 浏览器/非 Windows：WebCrypto 加密仓库，IndexedDB 不可用时退化为内存。 */
export function createWebSecureStorage(): SecureStorageAdapter {
  // WebCrypto 不可用（旧 WebView / jsdom 测试）时直接退化为内存仓库，避免启动即崩溃
  if (typeof globalThis.crypto?.subtle === 'undefined') {
    return createMemorySecureStorage();
  }
  if (typeof indexedDB === 'undefined') {
    return createVaultSecureStorage(createMemoryVaultBackend());
  }
  try {
    return createVaultSecureStorage(createIndexedDbBackend());
  } catch {
    return createVaultSecureStorage(createMemoryVaultBackend());
  }
}
