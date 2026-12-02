import { ApiError, isApiErrorPayload } from '@botchat/shared';

import type { components } from './generated/schema';

export type Schemas = components['schemas'];
export type UserOut = Schemas['UserOut'];
export type AuthResponse = Schemas['AuthResponse'];
export type TokenPair = Schemas['TokenPair'];
export type RegisterRequest = Schemas['RegisterRequest'];
export type LoginRequest = Schemas['LoginRequest'];
export type RefreshRequest = Schemas['RefreshRequest'];
export type UpdatePublicKeyRequest = Schemas['UpdatePublicKeyRequest'];
export type PublicKeyOut = Schemas['PublicKeyOut'];
export type ConversationOut = Schemas['ConversationOut'];
export type ConversationListOut = Schemas['ConversationListOut'];
export type ConversationCreateRequest = Schemas['ConversationCreateRequest'];
export type MemberOut = Schemas['MemberOut'];
export type MessageOut = Schemas['MessageOut'];
export type MessagePageOut = Schemas['MessagePageOut'];
export type MessageSendRequest = Schemas['MessageSendRequest'];
export type SyncStateOut = Schemas['SyncStateOut'];
export type SyncAfterOut = Schemas['SyncAfterOut'];

export interface ApiClientOptions {
  /** 服务端地址，例如 http://127.0.0.1:8000 */
  baseUrl: string;
  /** 注入 fetch（测试 mock / 特殊运行时） */
  fetchImpl?: typeof fetch;
  /** 获取当前 access token（未登录返回 null） */
  getAccessToken?: () => string | null;
  /** access token 过期时由上层刷新（M1 实现自动刷新） */
  onUnauthorized?: () => void;
}

interface RequestOptions {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
}

/**
 * BotChat REST 客户端：类型全部来自 contracts/openapi.json 生成物。
 * 只封装传输与错误归一化，业务逻辑放 features/ 层。
 */
export class ApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly options: ApiClientOptions;

  constructor(options: ApiClientOptions) {
    this.options = options;
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private async request<T>(path: string, options: RequestOptions): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';

    if (options.auth !== false) {
      const token = this.options.getAccessToken?.() ?? null;
      if (token) headers.Authorization = `Bearer ${token}`;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: options.method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch (cause) {
      throw new ApiError('无法连接服务器，请检查网络或服务端是否启动', {
        code: 'NETWORK_ERROR',
        retryable: true,
        detail: { cause: String(cause) },
      });
    }

    if (response.status === 204) return undefined as T;

    const text = await response.text();
    let payload: unknown = undefined;
    if (text.length > 0) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = undefined;
      }
    }

    if (!response.ok) {
      if (response.status === 401) this.options.onUnauthorized?.();
      if (isApiErrorPayload(payload)) throw ApiError.fromPayload(payload, response.status);
      throw new ApiError(`请求失败（HTTP ${response.status}）`, {
        status: response.status,
        code: 'UNKNOWN_ERROR',
      });
    }

    return payload as T;
  }

  register(payload: RegisterRequest): Promise<AuthResponse> {
    return this.request<AuthResponse>('/api/v1/auth/register', {
      method: 'POST',
      body: payload,
      auth: false,
    });
  }

  login(payload: LoginRequest): Promise<AuthResponse> {
    return this.request<AuthResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: payload,
      auth: false,
    });
  }

  refresh(refreshToken: string): Promise<TokenPair> {
    return this.request<TokenPair>('/api/v1/auth/refresh', {
      method: 'POST',
      body: { refresh_token: refreshToken },
      auth: false,
    });
  }

  logout(): Promise<void> {
    return this.request<void>('/api/v1/auth/logout', { method: 'POST' });
  }

  me(): Promise<UserOut> {
    return this.request<UserOut>('/api/v1/me', { method: 'GET' });
  }

  /** 上报 E2EE 公钥 / 多算法公钥包（algorithm 可为 P-256 / ML-KEM-768 / MULTI）。 */
  updatePublicKey(payload: UpdatePublicKeyRequest): Promise<PublicKeyOut> {
    return this.request<PublicKeyOut>('/api/v1/me/public-key', {
      method: 'PUT',
      body: payload,
    });
  }

  /** 查询某用户公钥（发送加密消息前取对方公钥）。 */
  getPublicKey(userId: string): Promise<PublicKeyOut> {
    return this.request<PublicKeyOut>(`/api/v1/users/${userId}/public-key`, {
      method: 'GET',
    });
  }

  // ------------------------------------------------------------ 会话 / 消息
  listConversations(): Promise<ConversationListOut> {
    return this.request<ConversationListOut>('/api/v1/conversations', { method: 'GET' });
  }

  createConversation(payload: ConversationCreateRequest): Promise<ConversationOut> {
    return this.request<ConversationOut>('/api/v1/conversations', {
      method: 'POST',
      body: payload,
    });
  }

  listMembers(conversationId: string): Promise<MemberOut[]> {
    return this.request<MemberOut[]>(`/api/v1/conversations/${conversationId}/members`, {
      method: 'GET',
    });
  }

  sendMessage(conversationId: string, payload: MessageSendRequest): Promise<MessageOut> {
    return this.request<MessageOut>(`/api/v1/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: payload,
    });
  }

  listMessages(
    conversationId: string,
    params: { before_seq?: number; after_seq?: number; limit?: number } = {},
  ): Promise<MessagePageOut> {
    const search = new URLSearchParams();
    if (params.before_seq !== undefined) search.set('before_seq', String(params.before_seq));
    if (params.after_seq !== undefined) search.set('after_seq', String(params.after_seq));
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    const query = search.toString();
    return this.request<MessagePageOut>(
      `/api/v1/conversations/${conversationId}/messages${query ? `?${query}` : ''}`,
      { method: 'GET' },
    );
  }

  // ------------------------------------------------------------ 增量同步
  syncState(): Promise<SyncStateOut> {
    return this.request<SyncStateOut>('/api/v1/sync/state', { method: 'GET' });
  }

  syncAfter(cursor: string, limit?: number): Promise<SyncAfterOut> {
    const search = new URLSearchParams({ cursor });
    if (limit !== undefined) search.set('limit', String(limit));
    return this.request<SyncAfterOut>(`/api/v1/sync/after?${search.toString()}`, {
      method: 'GET',
    });
  }
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  return new ApiClient(options);
}
