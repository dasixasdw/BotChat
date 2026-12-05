import type { KeyValueStorage } from '@robochat/client-core';
import { describe, expect, it, vi } from 'vitest';

import { createSyncTransport, createUserScopedCache, toKeyValueStorage, userCacheKey } from './adapters';

function makeStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('toKeyValueStorage', () => {
  it('映射 get/set/remove 到 getItem/setItem/removeItem', () => {
    const map = new Map<string, string>();
    const kv = toKeyValueStorage({
      get: (key) => map.get(key) ?? null,
      set: (key, value) => {
        map.set(key, value);
      },
      remove: (key) => {
        map.delete(key);
      },
    });
    kv.setItem('a', '1');
    expect(kv.getItem('a')).toBe('1');
    kv.removeItem('a');
    expect(kv.getItem('a')).toBeNull();
  });
});

describe('createSyncTransport', () => {
  it('state 映射会话列表与游标', async () => {
    const client = {
      syncState: vi.fn().mockResolvedValue({
        server_time: '2026-12-02T10:00:00.000Z',
        cursor: 'cur-1',
        total: 1,
        conversations: [
          {
            id: 'c1',
            type: 'direct',
            title: null,
            last_seq: 3,
            last_read_seq: 2,
            unread: 1,
            pinned: false,
            muted: false,
            last_message_at: null,
            my_role: 'member',
            owner_id: null,
            avatar_url: null,
            created_at: '2026-12-02T10:00:00.000Z',
            updated_at: '2026-12-02T10:00:00.000Z',
          },
        ],
      }),
      syncAfter: vi.fn(),
    };
    const transport = createSyncTransport(client);
    const state = await transport.state();
    expect(state.cursor).toBe('cur-1');
    expect(state.conversations).toHaveLength(1);
    expect(state.conversations[0]?.id).toBe('c1');
    expect(state.conversations[0]?.title).toBeNull();
    expect(state.conversations[0]?.last_seq).toBe(3);
  });

  it('state 保留会话 type 与 last_message', async () => {
    const client = {
      syncState: vi.fn().mockResolvedValue({
        server_time: '2026-12-02T10:00:00.000Z',
        cursor: 'cur-1',
        total: 1,
        conversations: [
          {
            id: 'c1',
            type: 'direct',
            title: null,
            last_seq: 3,
            last_read_seq: 2,
            unread: 1,
            pinned: false,
            muted: false,
            last_message_at: null,
            my_role: 'member',
            owner_id: null,
            avatar_url: null,
            created_at: '2026-12-02T10:00:00.000Z',
            updated_at: '2026-12-02T10:00:00.000Z',
            last_message: {
              id: 'm1',
              seq: 3,
              kind: 'text',
              status: 'active',
              content: { v: 1, alg: 'ML-KEM-768', body: {} },
              sender_type: 'user',
              sender_id: 'u1',
              created_at: '2026-12-02T10:00:00.000Z',
            },
          },
        ],
      }),
      syncAfter: vi.fn(),
    };
    const transport = createSyncTransport(client);
    const state = await transport.state();
    expect(state.conversations[0]?.type).toBe('direct');
    expect(state.conversations[0]?.last_message?.id).toBe('m1');
    expect(state.conversations[0]?.last_message?.status).toBe('active');
  });

  it('after 映射增量消息与游标', async () => {
    const client = {
      syncState: vi.fn(),
      syncAfter: vi.fn().mockResolvedValue({
        server_time: '2026-12-02T10:00:00.000Z',
        cursor: 'cur-2',
        full_resync_required: false,
        has_more: false,
        messages: [
          {
            conversation_id: 'c1',
            latest_seq: 3,
            has_more: false,
            items: [
              {
                id: 'm1',
                conversation_id: 'c1',
                seq: 3,
                sender_type: 'user',
                sender_id: 'u1',
                kind: 'text',
                content: { v: 1, alg: 'ML-KEM-768', body: {} },
                status: 'active',
                created_at: '2026-12-02T10:00:00.000Z',
                client_msg_id: null,
                reply_to_message_id: null,
                edited_at: null,
                deleted_at: null,
              },
            ],
          },
        ],
      }),
    };
    const transport = createSyncTransport(client);
    const after = await transport.after('cur-1');
    expect(after.cursor).toBe('cur-2');
    expect(after.messages?.[0]?.conversation_id).toBe('c1');
    expect(after.messages?.[0]?.items?.[0]?.id).toBe('m1');
    expect(after.messages?.[0]?.items?.[0]?.seq).toBe(3);
  });

  it('after 把 REST 扁平 sender 字段映射为 SyncMessage.sender 对象', async () => {
    const client = {
      syncState: vi.fn(),
      syncAfter: vi.fn().mockResolvedValue({
        server_time: '2026-12-02T10:00:00.000Z',
        cursor: 'cur-2',
        full_resync_required: false,
        has_more: false,
        messages: [
          {
            conversation_id: 'c1',
            latest_seq: 1,
            has_more: false,
            items: [
              {
                id: 'm1',
                conversation_id: 'c1',
                seq: 1,
                sender_type: 'bot',
                sender_id: 'b1',
                sender_display_name: '会议助手',
                sender_avatar_url: 'https://x/a.png',
                kind: 'text',
                content: { v: 1, alg: 'ML-KEM-768', body: {} },
                status: 'active',
                created_at: '2026-12-02T10:00:00.000Z',
                client_msg_id: null,
                reply_to_message_id: null,
                edited_at: null,
                deleted_at: null,
              },
            ],
          },
        ],
      }),
    };
    const transport = createSyncTransport(client);
    const after = await transport.after('cur-1');
    const item = after.messages?.[0]?.items?.[0];
    expect(item?.sender).toEqual({
      type: 'bot',
      id: 'b1',
      display_name: '会议助手',
      avatar_url: 'https://x/a.png',
    });
  });

  it('state 会话 last_message 也带 sender 身份快照', async () => {
    const client = {
      syncState: vi.fn().mockResolvedValue({
        server_time: '2026-12-02T10:00:00.000Z',
        cursor: 'cur-1',
        total: 1,
        conversations: [
          {
            id: 'c1',
            type: 'bot',
            title: null,
            last_seq: 1,
            last_read_seq: 0,
            unread: 0,
            pinned: false,
            muted: false,
            last_message_at: null,
            my_role: 'member',
            owner_id: null,
            avatar_url: null,
            created_at: '2026-12-02T10:00:00.000Z',
            updated_at: '2026-12-02T10:00:00.000Z',
            last_message: {
              id: 'm1',
              seq: 1,
              kind: 'text',
              status: 'active',
              content: { v: 1, alg: 'ML-KEM-768', body: {} },
              sender_type: 'bot',
              sender_id: 'b1',
              sender_display_name: '会议助手',
              sender_avatar_url: null,
              created_at: '2026-12-02T10:00:00.000Z',
            },
          },
        ],
      }),
      syncAfter: vi.fn(),
    };
    const transport = createSyncTransport(client);
    const state = await transport.state();
    expect(state.conversations[0]?.last_message?.sender).toEqual({
      type: 'bot',
      id: 'b1',
      display_name: '会议助手',
      avatar_url: null,
    });
  });
});

describe('userCacheKey / createUserScopedCache', () => {
  it('不同账号使用不同缓存键', () => {
    expect(userCacheKey('A')).not.toBe(userCacheKey('B'));
  });

  it('userId 为空时返回 null（拒绝恢复）', () => {
    expect(createUserScopedCache(makeStorage(), '')).toBeNull();
    expect(createUserScopedCache(makeStorage(), '   ')).toBeNull();
  });

  it('A 保存快照后 B 读取不到 A 的数据', async () => {
    const storage = makeStorage();
    const cacheA = createUserScopedCache(storage, 'A')!;
    await cacheA.save({ version: 1, sync: { version: 1, cursor: 'cur-a', conversations: [] } });

    const cacheB = createUserScopedCache(storage, 'B')!;
    expect(await cacheB.load()).toBeNull();
  });

  it('B 保存快照不影响 A 原有快照', async () => {
    const storage = makeStorage();
    const cacheA = createUserScopedCache(storage, 'A')!;
    const cacheB = createUserScopedCache(storage, 'B')!;
    await cacheA.save({ version: 1, sync: { version: 1, cursor: 'cur-a', conversations: [] } });
    await cacheB.save({ version: 1, sync: { version: 1, cursor: 'cur-b', conversations: [] } });
    expect((await cacheA.load())?.sync?.cursor).toBe('cur-a');
  });

  it('同一账号退出后重新登录可恢复自己的缓存', async () => {
    const storage = makeStorage();
    await createUserScopedCache(storage, 'A')!.save({
      version: 1,
      sync: { version: 1, cursor: 'cur-a', conversations: [] },
    });
    // 重新登录同一账号（新缓存实例，同一 key）
    const reloaded = await createUserScopedCache(storage, 'A')!.load();
    expect(reloaded?.sync?.cursor).toBe('cur-a');
  });
});
