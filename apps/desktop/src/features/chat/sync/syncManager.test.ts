import type { ClientCacheState, SyncEngine, SyncEngineSnapshot, SyncTransport } from '@robochat/client-core';
import { SyncEngine as RealSyncEngine } from '@robochat/client-core';
import { describe, expect, it, vi } from 'vitest';

import type { ChatMessage } from '../messages/types';
import { mergeMessagesByConversation, restoreAndSync, snapshotToUiState } from './syncManager';

function msg(partial: Partial<ChatMessage> & { client_msg_id?: string | null }): ChatMessage {
  return {
    content: '[加密消息]',
    sender_id: 'u1',
    send_state: 'sent',
    created_at: '2026-12-02T10:00:00.000Z',
    ...partial,
  };
}

function makeCache(initial: ClientCacheState | null = null) {
  let state = initial;
  return {
    load: vi.fn(async () => state),
    save: vi.fn(async (next: ClientCacheState) => {
      state = next;
    }),
    clear: vi.fn(async () => {
      state = null;
    }),
  };
}

function makeTransport(): SyncTransport {
  return {
    state: vi.fn(async () => ({
      server_time: '2026-12-02T10:00:00.000Z',
      cursor: 'cur-1',
      conversations: [{ id: 'c1', last_seq: 0 }],
      total: 1,
    })),
    after: vi.fn(async () => ({
      server_time: '2026-12-02T10:00:00.000Z',
      cursor: 'cur-1',
      full_resync_required: false,
      has_more: false,
      messages: [],
    })),
  };
}

describe('snapshotToUiState', () => {
  it('映射会话与消息', () => {
    const snapshot: SyncEngineSnapshot = {
      version: 1,
      cursor: 'cur',
      conversations: [
        {
          conversation: { id: 'c1', last_seq: 1, title: null },
          synced_seq: 1,
          messages: [
            { id: 'm1', conversation_id: 'c1', seq: 1, sender_id: 'u1', created_at: '2026-12-02T10:00:00.000Z', content: { v: 2, alg: 'ML-KEM-768+HKDF-SHA256+AES-256-GCM', body: { iv: 'a', ct: 'b' }, keys: {} } },
          ],
          pending: [],
        },
      ],
    };
    const ui = snapshotToUiState(snapshot);
    expect(ui.conversations).toHaveLength(1);
    expect(ui.conversations[0]?.title).toBe('会话');
    expect(ui.messagesByConversation['c1']).toHaveLength(1);
    expect(ui.messagesByConversation['c1']?.[0]?.content).toBe('[加密消息]');
  });
});

describe('mergeMessagesByConversation', () => {
  it('保留本地发送中/失败消息', () => {
    const synced = { c1: [msg({ id: 'm1', seq: 1, client_msg_id: null })] };
    const local = {
      c1: [
        msg({ client_msg_id: 'local-1', send_state: 'sending' }),
        msg({ client_msg_id: 'local-2', send_state: 'failed' }),
      ],
    };
    const merged = mergeMessagesByConversation(synced, local);
    expect(merged.c1).toHaveLength(3);
  });

  it('已确认的本地消息不重复保留', () => {
    const synced = { c1: [msg({ id: 'm1', seq: 1, client_msg_id: 'cmsg-1' })] };
    const local = { c1: [msg({ client_msg_id: 'cmsg-1', send_state: 'sending' })] };
    const merged = mergeMessagesByConversation(synced, local);
    expect(merged.c1).toHaveLength(1);
    expect(merged.c1?.[0]?.id).toBe('m1');
  });

  it('保留已解密消息内容（相同 id 的同步消息不重置为待解密）', () => {
    const synced = {
      c1: [msg({ id: 'm1', seq: 1, content: '[加密消息]', decrypt_state: 'pending' })],
    };
    const local = {
      c1: [msg({ id: 'm1', seq: 1, content: '已解密的明文', decrypt_state: 'decrypted' })],
    };
    const merged = mergeMessagesByConversation(synced, local);
    expect(merged.c1?.[0]?.content).toBe('已解密的明文');
    expect(merged.c1?.[0]?.decrypt_state).toBe('decrypted');
  });

  it('保留本地文件消息的文件密钥元数据（M3-FILES-CHAT-12）', () => {
    const file = {
      fileId: 'file-1',
      name: 'a.pdf',
      size: 3,
      mime: 'application/pdf',
      keyB64: 'k',
      ivB64: 'i',
    };
    const synced = {
      c1: [
        msg({
          id: 'm1',
          seq: 1,
          kind: 'file',
          content: '[加密消息]',
          decrypt_state: 'pending',
        }),
      ],
    };
    const local = {
      c1: [
        msg({
          id: 'm1',
          seq: 1,
          kind: 'file',
          file,
          content: 'a.pdf',
          decrypt_state: 'decrypted',
        }),
      ],
    };
    const merged = mergeMessagesByConversation(synced, local);
    expect(merged.c1?.[0]?.file).toEqual(file);
    expect(merged.c1?.[0]?.kind).toBe('file');
    expect(merged.c1?.[0]?.content).toBe('a.pdf');
  });

  it('保留不在同步结果中的 sent 历史消息', () => {
    const synced = { c1: [msg({ id: 'm2', seq: 2 })] };
    const local = {
      c1: [
        msg({ id: 'm1', seq: 1, send_state: 'sent' }),
        msg({ id: 'm2', seq: 2, send_state: 'sent' }),
      ],
    };
    const merged = mergeMessagesByConversation(synced, local);
    expect(merged.c1?.map((m) => m.id)).toEqual(['m2', 'm1']);
  });
});

describe('restoreAndSync', () => {
  it('无缓存时正常同步并保存快照', async () => {
    const cache = makeCache(null);
    const transport = makeTransport();
    const engine: SyncEngine = new RealSyncEngine();
    await restoreAndSync({ engine, cache, transport });
    expect(cache.load).toHaveBeenCalled();
    expect(cache.save).toHaveBeenCalled();
    const saved = cache.save.mock.calls[0]?.[0] as ClientCacheState;
    expect(saved.sync?.cursor).toBe('cur-1');
    expect(saved.sync?.conversations).toHaveLength(1);
  });

  it('有缓存时先恢复再同步', async () => {
    const snapshot: SyncEngineSnapshot = {
      version: 1,
      cursor: 'old-cursor',
      conversations: [
        { conversation: { id: 'c1', last_seq: 5 }, synced_seq: 5, messages: [], pending: [] },
      ],
    };
    const cache = makeCache({ version: 1, sync: snapshot });
    const transport = makeTransport();
    const engine: SyncEngine = new RealSyncEngine();
    await restoreAndSync({ engine, cache, transport });
    expect(engine.currentCursor).toBe('cur-1');
    expect(engine.conversation('c1')).not.toBeNull();
  });

  it('缓存读取失败仍尝试远程同步', async () => {
    const cache = makeCache(null);
    cache.load.mockRejectedValue(new Error('corrupted'));
    const transport = makeTransport();
    const engine: SyncEngine = new RealSyncEngine();
    await restoreAndSync({ engine, cache, transport });
    expect(transport.state).toHaveBeenCalled();
    expect(cache.save).toHaveBeenCalled();
  });

  it('同步失败不保存快照', async () => {
    const cache = makeCache(null);
    const transport = makeTransport();
    (transport.state as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('network'));
    const engine: SyncEngine = new RealSyncEngine();
    await expect(restoreAndSync({ engine, cache, transport })).rejects.toThrow('network');
    expect(cache.save).not.toHaveBeenCalled();
  });

  it('缓存恢复成功后调用 onCacheRestored', async () => {
    const snapshot: SyncEngineSnapshot = {
      version: 1,
      cursor: 'old-cursor',
      conversations: [
        { conversation: { id: 'c1', last_seq: 1 }, synced_seq: 1, messages: [], pending: [] },
      ],
    };
    const cache = makeCache({ version: 1, sync: snapshot });
    const transport = makeTransport();
    const engine: SyncEngine = new RealSyncEngine();
    const onCacheRestored = vi.fn();
    await restoreAndSync({ engine, cache, transport, onCacheRestored });
    expect(onCacheRestored).toHaveBeenCalledTimes(1);
  });

  it('无缓存时不调用 onCacheRestored', async () => {
    const cache = makeCache(null);
    const transport = makeTransport();
    const engine: SyncEngine = new RealSyncEngine();
    const onCacheRestored = vi.fn();
    await restoreAndSync({ engine, cache, transport, onCacheRestored });
    expect(onCacheRestored).not.toHaveBeenCalled();
  });

  it('缓存读取失败时不调用 onCacheRestored', async () => {
    const cache = makeCache(null);
    cache.load.mockRejectedValue(new Error('corrupted'));
    const transport = makeTransport();
    const engine: SyncEngine = new RealSyncEngine();
    const onCacheRestored = vi.fn();
    await restoreAndSync({ engine, cache, transport, onCacheRestored });
    expect(onCacheRestored).not.toHaveBeenCalled();
  });
});
