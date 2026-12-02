import type { TokenPair, UserOut } from '@botchat/api-client';
import { beforeEach, describe, expect, it } from 'vitest';

import { getAccessToken, getRefreshToken, isAuthenticated, useAuthStore } from './store';

const TOKENS: TokenPair = {
  access_token: 'access-1',
  refresh_token: 'refresh-1',
  token_type: 'bearer',
  expires_in: 900,
};

const USER: UserOut = {
  id: '00000000-0000-0000-0000-000000000001',
  username: 'alice',
  display_name: 'Alice',
  avatar_url: null,
  bio: null,
  status: 'active',
  created_at: '2026-01-01T00:00:00Z',
};

describe('auth store', () => {
  beforeEach(() => {
    localStorage.clear();
    useAuthStore.getState().clear();
  });

  it('setSession 持久化 token 与用户', () => {
    useAuthStore.getState().setSession(TOKENS, USER);
    expect(isAuthenticated()).toBe(true);
    expect(getAccessToken()).toBe('access-1');
    expect(getRefreshToken()).toBe('refresh-1');
    expect(useAuthStore.getState().user?.display_name).toBe('Alice');
  });

  it('setTokens 只更新 token，保留用户（401 refresh 用）', () => {
    useAuthStore.getState().setSession(TOKENS, USER);
    useAuthStore.getState().setTokens({ ...TOKENS, access_token: 'access-2' });
    expect(getAccessToken()).toBe('access-2');
    expect(useAuthStore.getState().user?.username).toBe('alice');
  });

  it('clear 清空登录态与本地存储', () => {
    useAuthStore.getState().setSession(TOKENS, USER);
    useAuthStore.getState().clear();
    expect(isAuthenticated()).toBe(false);
    expect(getAccessToken()).toBeNull();
    expect(localStorage.getItem('botchat.session.v1')).toBeNull();
  });

  it('markSessionExpired 清理登录态并置 sessionExpired 标记', () => {
    useAuthStore.getState().setSession(TOKENS, USER);
    useAuthStore.getState().markSessionExpired();
    expect(isAuthenticated()).toBe(false);
    expect(getAccessToken()).toBeNull();
    expect(useAuthStore.getState().sessionExpired).toBe(true);
    expect(localStorage.getItem('botchat.session.v1')).toBeNull();
  });

  it('clear 不保留 sessionExpired 标记', () => {
    useAuthStore.getState().markSessionExpired();
    useAuthStore.getState().clear();
    expect(useAuthStore.getState().sessionExpired).toBe(false);
  });

  it('setSession 重置 sessionExpired 标记', () => {
    useAuthStore.getState().markSessionExpired();
    useAuthStore.getState().setSession(TOKENS, USER);
    expect(useAuthStore.getState().sessionExpired).toBe(false);
  });
});
