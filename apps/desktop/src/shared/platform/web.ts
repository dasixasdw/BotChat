import { APP_VERSION } from '@robochat/shared';

import { createWebSecureStorage } from '../secure-store';
import type { PlatformAdapter, StorageAdapter } from './types';

const storage: StorageAdapter = {
  get(key) {
    try {
      return globalThis.localStorage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      globalThis.localStorage?.setItem(key, value);
    } catch {
      // 存储不可用时静默降级：本次会话内仍可用
    }
  },
  remove(key) {
    try {
      globalThis.localStorage?.removeItem(key);
    } catch {
      // ignore
    }
  },
};

/** Web 实现（也作为 Tauri 实现的兜底能力）。 */
export const webPlatform: PlatformAdapter = {
  kind: 'web',
  storage,
  secure: createWebSecureStorage(),
  notifications: {
    async notify({ title, body }) {
      if (typeof Notification === 'undefined') return;
      if (Notification.permission === 'granted') {
        new Notification(title, { body });
      }
    },
  },
  async getVersion() {
    return APP_VERSION;
  },
  async openExternal(url) {
    globalThis.open(url, '_blank', 'noopener,noreferrer');
  },
};
