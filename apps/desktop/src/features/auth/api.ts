import { createApiClient, type AuthResponse, type UserOut } from '@botchat/api-client';

import { API_BASE_URL } from '../../shared/config';
import { getAccessToken, getRefreshToken, useAuthStore } from './store';

/** 全局唯一 REST 客户端（token 从 store 实时读取；401 自动 refresh + 重放）。 */
export const apiClient = createApiClient({
  baseUrl: API_BASE_URL,
  getAccessToken,
  getRefreshToken,
  onTokensRefreshed(tokens) {
    useAuthStore.getState().setTokens(tokens);
  },
  onSessionExpired() {
    useAuthStore.getState().markSessionExpired();
  },
});

export async function login(username: string, password: string): Promise<UserOut> {
  const response: AuthResponse = await apiClient.login({ username, password });
  useAuthStore.getState().setSession(response.tokens, response.user);
  return response.user;
}

export async function register(
  username: string,
  password: string,
  displayName?: string,
): Promise<UserOut> {
  const response: AuthResponse = await apiClient.register({
    username,
    password,
    display_name: displayName ?? null,
  });
  useAuthStore.getState().setSession(response.tokens, response.user);
  return response.user;
}

export async function logout(): Promise<void> {
  try {
    if (getAccessToken() !== null) await apiClient.logout();
  } catch {
    // 服务端不可达也要清理本地登录态
  } finally {
    useAuthStore.getState().clear();
  }
}

export function fetchMe(): Promise<UserOut> {
  return apiClient.me();
}
