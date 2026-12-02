import { describe, expect, it, vi } from 'vitest';

import type { InvokeFn } from './tauri';
import { createTauriSecureStorage } from './tauri';
import { createMemorySecureStorage } from './vault';

describe('Tauri 安全存储适配器', () => {
  it('系统能力可用时走 secure_storage_* 命令', async () => {
    const calls: string[] = [];
    const invoke: InvokeFn = async (command, args) => {
      calls.push(command);
      if (command === 'secure_storage_available') return true as never;
      if (command === 'secure_storage_get') return 'stored-value' as never;
      expect(args).toEqual({ key: 'botchat.session.v1' });
      return undefined as never;
    };

    const storage = createTauriSecureStorage({ fallback: createMemorySecureStorage(), invoke });

    expect(await storage.get('botchat.session.v1')).toBe('stored-value');
    expect(storage.kind).toBe('os');
    expect(calls).toEqual(['secure_storage_available', 'secure_storage_get']);
  });

  it('命令不可用（如浏览器 dev 构建）自动退回前端加密仓库', async () => {
    const fallback = createMemorySecureStorage();
    await fallback.set('k', 'fallback-value');
    const invoke: InvokeFn = async () => {
      throw new Error('command not found');
    };

    const storage = createTauriSecureStorage({ fallback, invoke });

    expect(await storage.get('k')).toBe('fallback-value');
    expect(storage.kind).toBe('vault');
  });

  it('平台明确报告不可用时不调用系统命令', async () => {
    const invoke = vi.fn(async (command: string) =>
      command === 'secure_storage_available' ? false : undefined,
    ) as unknown as InvokeFn;
    const fallback = createMemorySecureStorage();
    const storage = createTauriSecureStorage({ fallback, invoke });

    expect(await storage.isAvailable()).toBe(true);
    expect(storage.kind).toBe('vault');
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
