/** 平台适配层接口：业务代码只依赖这里，桌面壳（Tauri/Web）是具体实现。 */

import type { SecureStorageAdapter } from '../secure-store/types';

export interface StorageAdapter {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export interface NotificationAdapter {
  notify(payload: { title: string; body: string }): Promise<void>;
}

export type PlatformKind = 'tauri' | 'web';

export interface PlatformAdapter {
  readonly kind: PlatformKind;
  readonly storage: StorageAdapter;
  /** 安全存储：refresh token / 文件密钥等敏感数据的唯一落盘通道。 */
  readonly secure: SecureStorageAdapter;
  readonly notifications: NotificationAdapter;
  getVersion(): Promise<string>;
  openExternal(url: string): Promise<void>;
}
