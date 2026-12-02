import type { TokenPair, UserOut } from '@botchat/api-client';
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
}

function loadSession(): PersistedSession {
  const empty: PersistedSession = { tokens: null, user: null };
  const raw = getPlatform().storage.get(SESSION_STORAGE_KEY);
  if (raw === null) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedSession>;
    return { tokens: parsed.tokens ?? null, user: parsed.user ?? null };
  } catch {
    return empty;
  }
}

function persist(session: PersistedSession): void {
  getPlatform().storage.set(SESSION_STORAGE_KEY, JSON.stringify(session));
}

const initialSession = loadSession();

/**
 * 登录态 Store。
 * M0：token 存平台本地存储（Web localStorage / Tauri 目录）；
 * M1：Tauri 侧切换为系统安全存储（stronghold/keyring），接口不变。
 */
export const useAuthStore = create<AuthState>((set, get) => ({
  tokens: initialSession.tokens,
  user: initialSession.user,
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
    getPlatform().storage.remove(SESSION_STORAGE_KEY);
    set({ tokens: null, user: null, sessionExpired: false });
  },
  markSessionExpired() {
    getPlatform().storage.remove(SESSION_STORAGE_KEY);
    set({ tokens: null, user: null, sessionExpired: true });
  },
  clearSessionExpiredFlag() {
    set({ sessionExpired: false });
  },
}));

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
