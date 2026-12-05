import type { TokenPair, UserOut } from '@robochat/api-client';
import { create } from 'zustand';

import { getPlatform } from '../../shared/platform';

const SESSION_STORAGE_KEY = 'botchat.session.v1';

interface PersistedSession {
  tokens: TokenPair | null;
  user: UserOut | null;
}

interface AuthState extends PersistedSession {
  /** 是否因登录失效（refresh 失败）被登出，用于登录页一次性提示。 */
  sessionExpired: boolean;
  setSession(tokens: TokenPair, user: UserOut): void;
  setTokens(tokens: TokenPair): void;
  setUser(user: UserOut): void;
  clear(): void;
  /** 标记登录失效并清理本地登录态（与主动退出区分）。 */
  markSessionExpired(): void;
  /** 清除登录失效提示标记（登录页展示后调用）。 */
  clearSessionExpiredFlag(): void;
  /** 启动时由 `bootstrapAuth` 调用：用安全存储里的会话恢复登录态。 */
  hydrate(session: PersistedSession): void;
}

function emptySession(): PersistedSession {
  return { tokens: null, user: null };
}

function parseSession(raw: string | null): PersistedSession {
  if (raw === null) return emptySession();
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedSession>;
    return { tokens: parsed.tokens ?? null, user: parsed.user ?? null };
  } catch {
    return emptySession();
  }
}

/** 持久化串行队列：保证「先写的 token 不会被后写的旧快照覆盖」。 */
let persistence: Promise<void> = Promise.resolve();

function enqueue(task: () => Promise<void>): void {
  persistence = persistence.then(task).catch(() => {
    // 存储失败不阻断登录流程：本次会话仍可用，下次启动重新登录
  });
}

/** 等待所有挂起的持久化完成（测试 / 登出前调用）。 */
export function flushAuthPersistence(): Promise<void> {
  return persistence;
}

function persist(session: PersistedSession): void {
  const snapshot = JSON.stringify(session);
  enqueue(async () => {
    await getPlatform().secure.set(SESSION_STORAGE_KEY, snapshot);
  });
}

function clearPersisted(): void {
  enqueue(async () => {
    await getPlatform().secure.remove(SESSION_STORAGE_KEY);
  });
}

/**
 * 登录态 Store。
 * token 只写安全存储（Tauri：Windows DPAPI；Web：WebCrypto 加密仓库），
 * 不再落前端 localStorage 明文。
 */
export const useAuthStore = create<AuthState>((set, get) => ({
  ...emptySession(),
  sessionExpired: false,
  setSession(tokens, user) {
    persist({ tokens, user });
    set({ tokens, user, sessionExpired: false });
  },
  setTokens(tokens) {
    persist({ tokens, user: get().user });
    set({ tokens });
  },
  setUser(user) {
    persist({ tokens: get().tokens, user });
    set({ user });
  },
  clear() {
    clearPersisted();
    set({ ...emptySession(), sessionExpired: false });
  },
  markSessionExpired() {
    clearPersisted();
    set({ ...emptySession(), sessionExpired: true });
  },
  clearSessionExpiredFlag() {
    set({ sessionExpired: false });
  },
  hydrate(session) {
    set(session);
  },
}));

/**
 * 启动装载：优先读取安全存储；首次升级时把旧的 localStorage 明文会话
 * 迁移进安全存储并删除明文（一次性，失败则保留旧数据下次再试）。
 */
export async function bootstrapAuth(): Promise<void> {
  const platform = getPlatform();
  let raw: string | null;
  try {
    raw = await platform.secure.get(SESSION_STORAGE_KEY);
  } catch {
    raw = null;
  }

  if (raw === null) {
    const legacy = platform.storage.get(SESSION_STORAGE_KEY);
    if (legacy !== null) {
      raw = legacy;
      try {
        await platform.secure.set(SESSION_STORAGE_KEY, legacy);
        platform.storage.remove(SESSION_STORAGE_KEY);
      } catch {
        // 安全存储不可用：保留旧数据，避免用户被静默登出
      }
    }
  }

  useAuthStore.getState().hydrate(parseSession(raw));
}

export function getAccessToken(): string | null {
  return useAuthStore.getState().tokens?.access_token ?? null;
}

export function getRefreshToken(): string | null {
  return useAuthStore.getState().tokens?.refresh_token ?? null;
}

export function isAuthenticated(): boolean {
  const state = useAuthStore.getState();
  return state.tokens !== null && state.user !== null;
}
