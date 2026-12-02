import { describe, expect, it, vi } from 'vitest';

import type { SyncAfterResponse, SyncMessage, SyncStateResponse } from './models';
import { SyncEngine, type SyncTransport } from './sync';

function message(seq: number, conversationId = 'conversation-1'): SyncMessage {
  return {
    id: `message-${seq}`,
    conversation_id: conversationId,
    seq,
    status: 'active',
  };
}

describe('SyncEngine', () => {
  it('loads state once and drains after pages serially', async () => {
    const state: SyncStateResponse = {
      server_time: '2026-12-02T00:00:00Z',
      cursor: 'cursor-0',
      conversations: [{ id: 'conversation-1', last_seq: 0 }],
      total: 1,
    };
    const after = vi
      .fn<SyncTransport['after']>()
      .mockResolvedValueOnce({
        server_time: '2026-12-02T00:00:01Z',
        cursor: 'cursor-1',
        has_more: true,
        messages: [
          {
            conversation_id: 'conversation-1',
            items: [message(1)],
            has_more: true,
            latest_seq: 2,
          },
        ],
      })
      .mockResolvedValueOnce({
        server_time: '2026-12-02T00:00:02Z',
        cursor: 'cursor-2',
        has_more: false,
        messages: [
          {
            conversation_id: 'conversation-1',
            items: [message(2)],
            has_more: false,
            latest_seq: 2,
          },
        ],
      });
    const transport: SyncTransport = {
      state: vi.fn().mockResolvedValue(state),
      after,
    };
    const engine = new SyncEngine();

    const result = await engine.sync(transport);

    expect(transport.state).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenNthCalledWith(1, 'cursor-0', undefined);
    expect(after).toHaveBeenNthCalledWith(2, 'cursor-1', undefined);
    expect(engine.currentCursor).toBe('cursor-2');
    expect(engine.messages('conversation-1').map((item) => item.seq)).toEqual([1, 2]);
    expect(result.pages).toBe(2);
    expect(result.committed.map((item) => item.seq)).toEqual([1, 2]);
  });

  it('buffers out-of-order realtime events until the gap is filled', async () => {
    const engine = new SyncEngine();
    const onGap = vi.fn();
    const ordered = new SyncEngine({ onGap });
    await ordered.applyState({
      server_time: '2026-12-02T00:00:00Z',
      cursor: 'cursor-0',
      conversations: [{ id: 'conversation-1', last_seq: 0 }],
      total: 1,
    });

    const third = await ordered.applyMessage(message(3));
    expect(third.committed).toEqual([]);
    expect(third.buffered).toBe(1);
    expect(onGap).toHaveBeenCalledWith('conversation-1', 1, 3);

    await ordered.applyMessage(message(1));
    const second = await ordered.applyMessage(message(2));
    expect(second.committed.map((item) => item.seq)).toEqual([2, 3]);
    expect(second.buffered).toBe(0);
    expect(ordered.messages('conversation-1').map((item) => item.seq)).toEqual([1, 2, 3]);
    expect(engine.messages('conversation-1')).toEqual([]);
  });

  it('deduplicates repeated realtime and delta events', async () => {
    const engine = new SyncEngine();
    await engine.applyState({
      server_time: '2026-12-02T00:00:00Z',
      cursor: 'cursor-0',
      conversations: [{ id: 'conversation-1', last_seq: 0 }],
      total: 1,
    });
    await engine.applyMessage(message(1));
    const duplicate = await engine.applyMessage(message(1));
    expect(duplicate.committed).toEqual([]);
    const edited = await engine.applyMessage({ ...message(1), status: 'edited' });
    expect(edited.committed).toEqual([]);
    expect(engine.messages('conversation-1')[0]?.status).toBe('edited');

    const delta: SyncAfterResponse = {
      server_time: '2026-12-02T00:00:01Z',
      cursor: 'cursor-1',
      has_more: false,
      messages: [
        {
          conversation_id: 'conversation-1',
          items: [{ ...message(1), status: 'edited' }],
          has_more: false,
          latest_seq: 1,
        },
      ],
    };
    await engine.applyDelta(delta);
    await engine.applyDelta(delta);
    expect(engine.messages('conversation-1')).toHaveLength(1);
    expect(engine.currentCursor).toBe('cursor-1');
  });

  it('rebuilds the baseline when the cursor expires', async () => {
    const state: SyncStateResponse = {
      server_time: '2026-12-02T00:00:00Z',
      cursor: 'cursor-current',
      conversations: [{ id: 'conversation-1', last_seq: 7 }],
      total: 1,
    };
    const transport: SyncTransport = {
      state: vi.fn().mockResolvedValue(state),
      after: vi.fn().mockResolvedValue({
        server_time: '2026-12-02T00:00:01Z',
        cursor: 'expired',
        full_resync_required: true,
      }),
    };
    const engine = new SyncEngine();
    await engine.restore({
      version: 1,
      cursor: 'old',
      conversations: [],
    });

    const result = await engine.sync(transport);

    expect(result.full_resync).toBe(true);
    expect(result.baselined).toBe(true);
    expect(engine.currentCursor).toBe('cursor-current');
  });
});
