import { describe, expect, it } from 'vitest';

import { MemoryClientCache } from './cache';
import { Outbox, type OutboxSender } from './outbox';
import { ClientCoreRuntime } from './runtime';
import { SyncEngine, type SyncTransport } from './sync';

describe('ClientCoreRuntime', () => {
  it('syncs first, then flushes offline messages in order and persists both', async () => {
    const cache = new MemoryClientCache();
    const sync = new SyncEngine();
    const outbox = new Outbox();
    const transport: SyncTransport = {
      state: async () => ({
        server_time: '2026-12-02T00:00:00Z',
        cursor: 'cursor-0',
        conversations: [{ id: 'conversation-1', last_seq: 0 }],
        total: 1,
      }),
      after: async (cursor) => ({
        server_time: '2026-12-02T00:00:01Z',
        cursor: `${cursor}-done`,
        has_more: false,
        messages:
          cursor === 'cursor-0'
            ? [
                {
                  conversation_id: 'conversation-1',
                  items: [
                    {
                      id: 'message-1',
                      conversation_id: 'conversation-1',
                      seq: 1,
                      status: 'active',
                    },
                  ],
                  latest_seq: 1,
                },
              ]
            : [],
      }),
    };
    const sent: string[] = [];
    const sender: OutboxSender = {
      async send(item) {
        sent.push(item.client_msg_id);
        return {
          client_msg_id: item.client_msg_id,
          message_id: 'server-message',
          seq: 2,
          created_at: '2026-12-02T00:00:02Z',
        };
      },
    };
    const runtime = new ClientCoreRuntime({
      cache,
      sync,
      outbox,
      syncTransport: transport,
      outboxSender: sender,
    });

    await runtime.enqueue({
      client_msg_id: 'client-1',
      conversation_id: 'conversation-1',
      content: { ciphertext: 'offline' },
    });
    const result = await runtime.resume();

    expect(sent).toEqual(['client-1']);
    expect(result.sync.committed.map((item) => item.seq)).toEqual([1]);
    const cached = await cache.load();
    expect(cached?.sync?.cursor).toBe('cursor-0-done');
    expect(cached?.sync?.conversations[0]?.messages[0]?.id).toBe('message-1');
    expect(cached?.outbox?.items).toEqual([]);
    expect(cached?.outbox?.acknowledged).toContain('client-1');
  });

  it('accepts an ack event while resume is waiting for the sender', async () => {
    const sync = new SyncEngine();
    const outbox = new Outbox();
    const transport: SyncTransport = {
      state: async () => ({
        server_time: '2026-12-02T00:00:00Z',
        cursor: 'cursor-0',
        conversations: [],
        total: 0,
      }),
      after: async () => ({
        server_time: '2026-12-02T00:00:01Z',
        cursor: 'cursor-1',
        has_more: false,
      }),
    };
    let resolveSend: (() => void) | undefined;
    let notifyStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    const runtime = new ClientCoreRuntime({
      sync,
      outbox,
      syncTransport: transport,
      outboxSender: {
        send(item) {
          notifyStarted?.();
          return new Promise((resolve) => {
            resolveSend = () =>
              resolve({
                client_msg_id: item.client_msg_id,
                message_id: 'server-message',
                seq: 1,
                created_at: '2026-12-02T00:00:02Z',
              });
          });
        },
      },
    });
    await runtime.enqueue({
      client_msg_id: 'client-1',
      conversation_id: 'conversation-1',
      content: {},
    });

    const resume = runtime.resume();
    await started;
    const ack = await runtime.handleEvent({
      v: 1,
      id: 'ack-event',
      ts: 1,
      type: 'message.ack',
      data: {
        client_msg_id: 'client-1',
        message_id: 'server-message',
        seq: 1,
        created_at: '2026-12-02T00:00:02Z',
      },
    });
    resolveSend?.();

    expect(ack).toEqual({ handled: true, kind: 'ack', applied: true });
    await expect(resume).resolves.toMatchObject({ outbox: { sent: 1, remaining: 0 } });
  });

  it('heals a realtime seq gap by running an incremental sync', async () => {
    const sync = new SyncEngine();
    const outbox = new Outbox();
    const transport: SyncTransport = {
      state: async () => ({
        server_time: '2026-12-02T00:00:00Z',
        cursor: 'cursor-0',
        conversations: [{ id: 'conversation-1', last_seq: 0 }],
        total: 1,
      }),
      after: async () => ({
        server_time: '2026-12-02T00:00:01Z',
        cursor: 'cursor-1',
        has_more: false,
        messages: [
          {
            conversation_id: 'conversation-1',
            items: [1, 2, 3].map((seq) => ({
              id: `message-${seq}`,
              conversation_id: 'conversation-1',
              seq,
              status: 'active',
            })),
            latest_seq: 3,
          },
        ],
      }),
    };
    const runtime = new ClientCoreRuntime({
      sync,
      outbox,
      syncTransport: transport,
      outboxSender: {
        async send() {
          throw new Error('not used');
        },
      },
    });
    await runtime.restore();

    const result = await runtime.handleEvent({
      v: 1,
      id: 'message-event',
      ts: 1,
      type: 'message.created',
      data: {
        message: {
          id: 'message-3',
          conversation_id: 'conversation-1',
          seq: 3,
          sender: {
            type: 'user',
            id: 'user-1',
            display_name: 'Alice',
          },
          content: { alg: 'test', body: {}, keys: {} },
          created_at: '2026-12-02T00:00:00Z',
        },
      },
    });

    expect(result).toEqual({ handled: true, kind: 'message', committed: 3, buffered: 0 });
    expect(sync.messages('conversation-1').map((item) => item.seq)).toEqual([1, 2, 3]);
  });
});
