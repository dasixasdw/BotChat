/**
 * 通知偏好（M3-NOTIFY-2）。
 *
 * 只存非敏感的用户偏好（开关 + 免打扰），用 localStorage 即可；
 * token / 私钥等敏感数据仍走 `shared/secure-store`，不要放这里。
 */

import { create } from 'zustand';

const STORAGE_KEY = 'botchat.notifications.v1';

export interface NotificationPreferences {
  /** 总开关：关闭后不弹系统通知（未读角标仍然更新）。 */
  enabled: boolean;
  /** 免打扰：不弹通知，但角标与未读仍然更新。 */
  dnd: boolean;
}

const DEFAULTS: NotificationPreferences = { enabled: true, dnd: false };

function readFromStorage(storage: Storage | undefined): NotificationPreferences {
  if (storage === undefined) return DEFAULTS;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return DEFAULTS;
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object') return DEFAULTS;
    const record = parsed as Record<string, unknown>;
    return {
      enabled: typeof record.enabled === 'boolean' ? record.enabled : DEFAULTS.enabled,
      dnd: typeof record.dnd === 'boolean' ? record.dnd : DEFAULTS.dnd,
    };
  } catch {
    return DEFAULTS;
  }
}

function writeToStorage(storage: Storage | undefined, prefs: NotificationPreferences): void {
  if (storage === undefined) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // 存储不可用（隐私模式/配额）时忽略：偏好仅在本次会话生效
  }
}

function browserStorage(): Storage | undefined {
  try {
    return typeof globalThis.localStorage === 'undefined' ? undefined : globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export interface NotificationSettingsState extends NotificationPreferences {
  setEnabled: (enabled: boolean) => void;
  setDnd: (dnd: boolean) => void;
}

export const useNotificationSettings = create<NotificationSettingsState>((set, get) => ({
  ...readFromStorage(browserStorage()),
  setEnabled: (enabled) => {
    const next = { enabled, dnd: get().dnd };
    writeToStorage(browserStorage(), next);
    set(next);
  },
  setDnd: (dnd) => {
    const next = { enabled: get().enabled, dnd };
    writeToStorage(browserStorage(), next);
    set(next);
  },
}));

/** 测试用：读取当前偏好（不经过 React）。 */
export function currentNotificationPreferences(): NotificationPreferences {
  const { enabled, dnd } = useNotificationSettings.getState();
  return { enabled, dnd };
}

/** 是否应弹系统通知；`activeConversationId` 用于抑制"正在看的会话"。 */
export function shouldNotify(options: {
  enabled: boolean;
  dnd: boolean;
  muted: boolean;
  conversationId: string;
  activeConversationId: string | null;
  windowFocused: boolean;
}): boolean {
  if (!options.enabled) return false;
  if (options.dnd) return false;
  if (options.muted) return false;
  if (options.conversationId === options.activeConversationId) return false;
  return !options.windowFocused;
}

export const NOTIFICATION_STORAGE_KEY = STORAGE_KEY;
