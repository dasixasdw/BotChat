import { describe, expect, it, vi } from 'vitest';

import { ApiClient } from './client';
import type { TokenPair } from './client';

const BASE = 'http://test.local';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const TOKENS: TokenPair = {
  access_token: 'access-new',
  refresh_token: 'refresh-new',
  token_type: 'bearer',
  expires_in: 900,
};

describe('ApiClient 401 自动刷新', () => {
  it('401 → refresh 单飞 → 重放原请求（并发只刷新一次）', async () => {
    let access = 'access-old';
    let refreshCalls = 0;
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const auth = headers.Authorization ?? headers.authorization;
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return jsonResponse(TOKENS);
      }
      if (url.endsWith('/api/v1/me')) {
        if (auth === 'Bearer access-old') {
          return jsonResponse(
            { code: 'TOKEN_EXPIRED', message: '访问令牌已过期' },
            401,
          );
        }
        return jsonResponse({ id: 'u1', username: 'alice' });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const client = new ApiClient({
      baseUrl: BASE,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      getAccessToken: () => access,
      getRefreshToken: () => 'refresh-old',
      onTokensRefreshed: (tokens) => {
        access = tokens.access_token;
      },
      onSessionExpired: () => {
        throw new Error('不应触发 session expired');
      },
    });

    const [first, second] = await Promise.all([client.me(), client.me()]);
    expect(first.username).toBe('alice');
    expect(second.username).toBe('alice');
    expect(refreshCalls).toBe(1);
    expect(access).toBe('access-new');
    // 两个旧 token 请求 + 1 次 refresh + 两个重放
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });

  it('refresh 失败 → 触发 onSessionExpired 并抛出原 401', async () => {
    let expired = 0;
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse({ code: 'UNAUTHORIZED', message: 'refresh 失效' }, 401);
      }
      return jsonResponse({ code: 'TOKEN_EXPIRED', message: '过期' }, 401);
    });

    const client = new ApiClient({
      baseUrl: BASE,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      getAccessToken: () => 'old',
      getRefreshToken: () => 'bad-refresh',
      onSessionExpired: () => {
        expired += 1;
      },
    });

    await expect(client.me()).rejects.toThrow();
    expect(expired).toBe(1);
  });

  it('未配置 refresh：401 直接触发 onUnauthorized', async () => {
    let unauthorized = 0;
    const fetchImpl = vi.fn(async () => jsonResponse({ code: 'UNAUTHORIZED', message: 'x' }, 401));
    const client = new ApiClient({
      baseUrl: BASE,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      getAccessToken: () => 'old',
      onUnauthorized: () => {
        unauthorized += 1;
      },
    });
    await expect(client.me()).rejects.toThrow();
    expect(unauthorized).toBe(1);
  });
});
