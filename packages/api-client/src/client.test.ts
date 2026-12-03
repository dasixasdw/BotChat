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
          return jsonResponse({ code: 'TOKEN_EXPIRED', message: '访问令牌已过期' }, 401);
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

describe('ApiClient AI 接口', () => {
  it('把 SK 放在请求头，不放进请求体', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('X-AI-API-Key')).toBe('sk-test');
      expect(headers.get('Authorization')).toBe('Bearer access');
      expect(init?.body).not.toContain('sk-test');
      return jsonResponse({
        id: 'chat-1',
        model: 'demo-model',
        content: 'hello',
        finish_reason: 'stop',
        usage: null,
      });
    });
    const client = new ApiClient({
      baseUrl: BASE,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      getAccessToken: () => 'access',
    });

    const result = await client.aiChat('sk-test', {
      messages: [{ role: 'user', content: 'hi' }],
      model: 'demo-model',
    });
    expect(result.content).toBe('hello');
  });

  it('流式请求返回 SSE Response，并保留 SK 请求头', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('Accept')).toBe('text/event-stream');
      expect(headers.get('X-AI-API-Key')).toBe('sk-stream');
      return new Response('data: {"type":"done"}\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      });
    });
    const client = new ApiClient({
      baseUrl: BASE,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      getAccessToken: () => 'access',
    });

    const response = await client.streamAIChat('sk-stream', {
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
  });

  it('AI Run 创建、取消、重试和定稿使用正确路径', async () => {
    const calls: Array<{ url: string; method: string; body: unknown; key: string | null }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(input),
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        key: headers.get('X-AI-API-Key'),
      });
      return jsonResponse({
        id: 'run-1',
        conversation_id: 'c1',
        user_id: 'u1',
        provider: 'openai-compatible',
        model: 'demo',
        status: 'queued',
        draft_id: 'd1',
        attempt: 0,
        max_attempts: 3,
        context_messages: 1,
        context_chars: 2,
        created_at: new Date().toISOString(),
      });
    });
    const client = new ApiClient({
      baseUrl: BASE,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      getAccessToken: () => 'access',
    });

    await client.createAIRun('c1', 'sk-run', {
      messages: [{ role: 'user', content: 'hi' }],
    });
    await client.cancelAIRun('run-1');
    await client.retryAIRun('run-1', 'sk-retry');
    await client.finalizeAIRun('run-1', {
      client_msg_id: 'ai-client-1',
      content: {
        v: 1,
        alg: 'test',
        body: { iv: 'iv', ct: 'ct' },
        keys: { u1: { epk: 'epk', iv: 'iv', ct: 'ct' } },
      },
    });

    expect(calls.map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([
      'POST /api/v1/conversations/c1/ai-runs',
      'POST /api/v1/ai/runs/run-1/cancel',
      'POST /api/v1/ai/runs/run-1/retry',
      'POST /api/v1/ai/runs/run-1/finalize',
    ]);
    expect(calls[0]?.key).toBe('sk-run');
    expect(calls[2]?.key).toBe('sk-retry');
  });
});
