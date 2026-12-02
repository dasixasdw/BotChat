/**
 * E2EE 端到端链路测试（真实服务端 + 两客户端）。
 *
 * 需要设置 `BOTCHAT_E2E_BASE_URL`（CI 的 e2ee-e2e job / 本地启动服务端后）才运行：
 *
 *   BOTCHAT_E2E_BASE_URL=http://127.0.0.1:8000 pnpm --filter @botchat/crypto test:e2e
 *
 * 覆盖：注册 → 生成 KEM 身份 → 上报公钥 → 建会话 → 拉成员/对方公钥 →
 *      加密发送 → 服务端仅存密文 → 接收方解密历史 → WebSocket 实时密文解密 →
 *      /sync/after 离线补拉解密 → 切换 PolarLAC（契约替身）后再走一遍。
 */

import { describe, expect, it } from 'vitest';

import {
  E2eeSession,
  randomBytes,
  registerPolarLacProvider,
  type E2eeTransport,
  type PolarLacWasmModule,
} from '../src/index';

const BASE = (process.env.BOTCHAT_E2E_BASE_URL ?? '').replace(/\/$/, '');
const describeE2E = BASE ? describe : describe.skip;

interface RegisteredUser {
  user: { id: string; username: string };
  tokens: { access_token: string; refresh_token: string };
}

async function api<T>(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.token !== undefined) headers.authorization = `Bearer ${options.token}`;
  const response = await fetch(`${BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${options.method ?? 'GET'} ${path} -> ${response.status}: ${text}`);
  }
  return (text.length > 0 ? JSON.parse(text) : undefined) as T;
}

async function register(label: string): Promise<RegisteredUser> {
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  return api<RegisteredUser>('/api/v1/auth/register', {
    method: 'POST',
    body: { username: `e2e_${label}_${suffix}`, password: 'e2e-password-123' },
  });
}

function makeTransport(token: string): E2eeTransport {
  return {
    async updatePublicKey(payload) {
      return api('/api/v1/me/public-key', { method: 'PUT', token, body: payload });
    },
    async getPublicKey(userId) {
      return api(`/api/v1/users/${userId}/public-key`, { token });
    },
    async getConversationMembers(conversationId) {
      return api(`/api/v1/conversations/${conversationId}/members`, { token });
    },
    async sendMessage(conversationId, payload) {
      return api(`/api/v1/conversations/${conversationId}/messages`, {
        method: 'POST',
        token,
        body: payload,
      });
    },
    async listMessages(conversationId, params = {}) {
      const search = new URLSearchParams();
      if (params.before_seq !== undefined) search.set('before_seq', String(params.before_seq));
      if (params.after_seq !== undefined) search.set('after_seq', String(params.after_seq));
      if (params.limit !== undefined) search.set('limit', String(params.limit));
      const query = search.toString();
      return api(
        `/api/v1/conversations/${conversationId}/messages${query ? `?${query}` : ''}`,
        { token },
      );
    },
  };
}

async function createDirectConversation(
  alice: RegisteredUser,
  bob: RegisteredUser,
): Promise<string> {
  const conversation = await api<{ id: string }>('/api/v1/conversations', {
    method: 'POST',
    token: alice.tokens.access_token,
    body: { type: 'direct', member_ids: [bob.user.id] },
  });
  return conversation.id;
}

async function connectWebSocket(token: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${BASE.replace(/^http/, 'ws')}/ws`);
    const timer = setTimeout(() => reject(new Error('WS 鉴权超时')), 8000);
    socket.addEventListener('open', () => {
      socket.send(
        JSON.stringify({
          v: 1,
          id: `e2e-auth-${Date.now()}`,
          type: 'auth',
          ts: Date.now(),
          data: { token },
        }),
      );
    });
    socket.addEventListener('message', (event) => {
      const frame = JSON.parse(String(event.data)) as { type: string; data?: unknown };
      if (frame.type === 'auth.ok') {
        clearTimeout(timer);
        resolve(socket);
      } else if (frame.type === 'error') {
        clearTimeout(timer);
        reject(new Error(`WS 鉴权失败: ${JSON.stringify(frame.data)}`));
      }
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('WS 连接错误'));
    });
  });
}

function nextWsFrame(
  socket: WebSocket,
  type: string,
  timeoutMs = 8000,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`等待 WS ${type} 超时`)), timeoutMs);
    const handler = (event: MessageEvent): void => {
      const frame = JSON.parse(String(event.data)) as Record<string, unknown> & { type?: string };
      if (frame.type !== type) return;
      clearTimeout(timer);
      socket.removeEventListener('message', handler);
      resolve(frame);
    };
    socket.addEventListener('message', handler);
  });
}

/** 与 polar-lac.test.ts 相同的契约替身；真实 PolarLAC WASM 接入后替换。 */
function mockPolarLacModule(): PolarLacWasmModule {
  return {
    label: 'POLARLAC-256',
    generate() {
      const publicKey = randomBytes(32);
      return { publicKey, secretKey: publicKey.slice() };
    },
    encapsulate(publicKey: Uint8Array) {
      const sharedSecret = randomBytes(32);
      const cipherText = new Uint8Array(32);
      for (let i = 0; i < 32; i += 1) {
        cipherText[i] = (sharedSecret[i] ?? 0) ^ (publicKey[i] ?? 0);
      }
      return { cipherText, sharedSecret };
    },
    decapsulate(cipherText: Uint8Array, secretKey: Uint8Array) {
      const sharedSecret = new Uint8Array(32);
      for (let i = 0; i < 32; i += 1) {
        sharedSecret[i] = (cipherText[i] ?? 0) ^ (secretKey[i] ?? 0);
      }
      return sharedSecret;
    },
  };
}

describeE2E('E2EE 端到端链路（真实服务端）', () => {
  it('ML-KEM + AES-GCM：密钥分发 → 加密发送 → 历史/WS/增量同步解密 → 服务端零明文', async () => {
    const alice = await register('alice');
    const bob = await register('bob');
    const conversationId = await createDirectConversation(alice, bob);

    const aliceSession = await E2eeSession.create({
      selfId: alice.user.id,
      transport: makeTransport(alice.tokens.access_token),
      algorithms: ['ml-kem-768'],
    });
    const bobSession = await E2eeSession.create({
      selfId: bob.user.id,
      transport: makeTransport(bob.tokens.access_token),
      algorithms: ['ml-kem-768'],
    });
    await aliceSession.publishIdentity();
    await bobSession.publishIdentity();
    expect(aliceSession.algorithmId).toBe('ml-kem-768');

    const baseline = await api<{ cursor: string }>('/api/v1/sync/state', {
      token: bob.tokens.access_token,
    });

    const secret = `端到端密文-${Date.now()}`;
    const sent = await aliceSession.sendMessage(conversationId, secret);
    expect(sent.seq).toBe(1);

    // 服务端只存密文：v2 信封、含 kem_ct，且序列化后不包含明文
    const rawHistory = await api<{ items: { content: Record<string, unknown> }[] }>(
      `/api/v1/conversations/${conversationId}/messages`,
      { token: bob.tokens.access_token },
    );
    const stored = rawHistory.items[0]?.content ?? {};
    expect(stored.v).toBe(2);
    expect(String(stored.alg)).toMatch(/^ML-KEM-768\+/);
    expect(JSON.stringify(stored)).not.toContain(secret);

    // 接收方用私钥解密历史
    const decrypted = await bobSession.listDecryptedMessages(conversationId);
    expect(decrypted[0]?.plaintext).toBe(secret);

    // WS 实时：bob 在线，alice 加密发送 → message.created 密文 → bob 解密
    const socket = await connectWebSocket(bob.tokens.access_token);
    try {
      const realtimeSecret = `实时密文-${Date.now()}`;
      const createdFrame = nextWsFrame(socket, 'message.created');
      await aliceSession.sendMessage(conversationId, realtimeSecret);
      const frame = (await createdFrame) as {
        data: { message: { content: Parameters<typeof bobSession.decryptEnvelope>[0] } };
      };
      expect(await bobSession.decryptEnvelope(frame.data.message.content)).toBe(realtimeSecret);
    } finally {
      socket.close();
    }

    // /sync/after 离线补拉：baseline 之后的密文都能解密
    const sync = await api<{
      messages: { items: { content: Parameters<typeof bobSession.decryptEnvelope>[0] }[] }[];
    }>(`/api/v1/sync/after?cursor=${encodeURIComponent(baseline.cursor)}`, {
      token: bob.tokens.access_token,
    });
    const syncPlaintexts: string[] = [];
    for (const batch of sync.messages) {
      for (const item of batch.items) {
        syncPlaintexts.push(await bobSession.decryptEnvelope(item.content));
      }
    }
    expect(syncPlaintexts).toContain(secret);

    // 算法切换：补 PolarLAC 密钥 → 双方上报 → alice 切换 → bob 解密 LAC 信封
    registerPolarLacProvider(mockPolarLacModule());
    await bobSession.addAlgorithmKey('polar-lac-256');
    await aliceSession.addAlgorithmKey('polar-lac-256');
    aliceSession.setAlgorithm('POLARLAC-256');
    const lacSecret = `PolarLAC密文-${Date.now()}`;
    await aliceSession.sendMessage(conversationId, lacSecret);

    const rawLac = await api<{ items: { content: Record<string, unknown> }[] }>(
      `/api/v1/conversations/${conversationId}/messages?after_seq=2`,
      { token: bob.tokens.access_token },
    );
    expect(String(rawLac.items[0]?.content.alg)).toMatch(/^POLARLAC-256\+/);
    expect(JSON.stringify(rawLac.items[0]?.content)).not.toContain(lacSecret);
    expect(await bobSession.decryptEnvelope(rawLac.items[0]!.content as never)).toBe(lacSecret);
  }, 30_000);
});
