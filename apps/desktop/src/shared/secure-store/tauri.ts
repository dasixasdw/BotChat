/**
 * Tauri 系统级安全存储适配器：调用 Rust 侧 `secure_storage_*` 命令
 * （Windows DPAPI，密文与当前 Windows 用户绑定）。
 *
 * 首次使用时探测能力；命令不可用（例如在浏览器里跑 dev 构建、非 Windows 平台）
 * 时自动退回前端加密仓库，调用方无需关心差异。
 */

import type { SecureStorageAdapter } from './types';

export type InvokeFn = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

async function defaultInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(command, args);
}

export interface TauriSecureStorageOptions {
  /** 系统能力不可用时的兜底实现。 */
  fallback: SecureStorageAdapter;
  /** 测试注入；默认使用 `@tauri-apps/api/core` 的 invoke。 */
  invoke?: InvokeFn;
}

export function createTauriSecureStorage(options: TauriSecureStorageOptions): SecureStorageAdapter {
  const invoke: InvokeFn = options.invoke ?? defaultInvoke;

  let mode: 'unknown' | 'os' | 'fallback' = 'unknown';
  let resolving: Promise<SecureStorageAdapter> | null = null;

  const osAdapter: SecureStorageAdapter = {
    kind: 'os',
    get: (key) => invoke<string | null>('secure_storage_get', { key }),
    set: async (key, value) => {
      await invoke<void>('secure_storage_set', { key, value });
    },
    remove: async (key) => {
      await invoke<void>('secure_storage_remove', { key });
    },
    clear: async () => {
      await invoke<void>('secure_storage_clear');
    },
    isAvailable: async () => true,
  };

  async function active(): Promise<SecureStorageAdapter> {
    if (resolving !== null) return resolving;
    resolving = (async () => {
      try {
        const available = await invoke<boolean>('secure_storage_available');
        mode = available ? 'os' : 'fallback';
      } catch {
        mode = 'fallback';
      }
      return mode === 'os' ? osAdapter : options.fallback;
    })();
    return resolving;
  }

  return {
    get kind() {
      return mode === 'os' ? 'os' : 'vault';
    },
    async get(key) {
      return await (await active()).get(key);
    },
    async set(key, value) {
      await (await active()).set(key, value);
    },
    async remove(key) {
      await (await active()).remove(key);
    },
    async clear() {
      await (await active()).clear();
    },
    async isAvailable() {
      return await (await active()).isAvailable();
    },
  };
}
