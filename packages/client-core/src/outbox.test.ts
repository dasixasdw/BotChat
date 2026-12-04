import { describe, expect, it } from 'vitest';

import type { MessageAck } from './models';
import { Outbox, type OutboxItem, type OutboxSender } from './outbox';

function input(id: string) {
  return {
    client_msg_id: id,
    conversation_id: 'conversation-1',
    content: { ciphertext: id },
  };
}

function ack(item: OutboxItem): MessageAck {
  return {
    client_msg_id: item.client_msg_id,
    message_id: `message-${item.client_msg_id}`,
    seq: 1,
    created_at: '2026-12-02T00:00:00Z',
  };
}

describe('Outbox', () => {
  it('queues duplicates once and treats acknowledged ids as delivered', async () => {
    const outbox = new Outbox();
    expect((await outbox.enqueue(input('client-1'))).status).toBe('queued');
    expect((await outbox.enqueue(input('client-1'))).status).toBe('duplicate');

    const sender: OutboxSender = { send: async (item) => ack(item) };
    await outbox.flush(sender);

    expect(outbox.entries()).toEqual([]);
    expect((await outbox.enqueue(input('client-1'))).status).toBe('acknowledged');
  });

  it('flushes in order and serializes concurrent flush calls', async () => {
    const outbox = new Outbox();
    await outbox.enqueue(input('client-1'));
    await outbox.enqueue(input('client-2'));
    const sent: string[] = [];
    const sender: OutboxSender = {
      async send(item) {
        sent.push(item.client_msg_id);
        return ack(item);
      },
    };

    const first = outbox.flush(sender);
    const second = outbox.flush(sender);
    expect(second).toBe(first);
    const result = await first;

    expect(sent).toEqual(['client-1', 'client-2']);
    expect(result).toEqual({ sent: 2, remaining: 0, blocked: false });
  });

  it('retries retryable failures without overtaking the blocked message', async () => {
    const outbox = new Outbox({ maxAttempts: 2 });
    await outbox.enqueue(input('client-1'));
    await outbox.enqueue(input('client-2'));
    let calls = 0;
    const sender: OutboxSender = {
      async send(item) {
        calls += 1;
        if (calls === 1) throw Object.assign(new Error('offline'), { retryable: true });
        return ack(item);
      },
    };

    const failed = await outbox.flush(sender);
    expect(failed).toEqual({ sent: 0, remaining: 2, blocked: true });
    expect(outbox.entries()[0]?.status).toBe('pending');
    expect(outbox.entries()[1]?.status).toBe('pending');

    const retried = await outbox.flush(sender);
    expect(retried.sent).toBe(2);
    expect(outbox.entries()).toEqual([]);
  });

  it('marks non-retryable failures and allows an explicit retry', async () => {
    const outbox = new Outbox();
    await outbox.enqueue(input('client-1'));
    let shouldFail = true;
    const sender: OutboxSender = {
      async send(item) {
        if (shouldFail) {
          shouldFail = false;
          throw Object.assign(new Error('invalid'), { retryable: false });
        }
        return ack(item);
      },
    };

    await outbox.flush(sender);
    expect(outbox.entries()[0]?.status).toBe('failed');
    expect(outbox.entries()[0]?.last_error).toBe('invalid');

    await outbox.retryFailed('client-1');
    await outbox.flush(sender);
    expect(outbox.entries()).toEqual([]);
  });

  it('allows an ack event to complete an item while the sender is still awaiting', async () => {
    const outbox = new Outbox();
    await outbox.enqueue(input('client-1'));
    let resolveSend: ((ackValue: MessageAck) => void) | undefined;
    const sender: OutboxSender = {
      send(item) {
        return new Promise((resolve) => {
          resolveSend = resolve;
          expect(item.client_msg_id).toBe('client-1');
        });
      },
    };

    const flush = outbox.flush(sender);
    await outbox.acknowledge({
      client_msg_id: 'client-1',
      message_id: 'server-message',
      seq: 1,
      created_at: '2026-12-02T00:00:00Z',
    });
    resolveSend?.({
      client_msg_id: 'client-1',
      message_id: 'server-message',
      seq: 1,
      created_at: '2026-12-02T00:00:00Z',
    });

    await expect(flush).resolves.toMatchObject({ sent: 1, remaining: 0 });
  });
});

describe('Outbox：mentions 元数据传递', () => {
  const mentions = [{ principal_type: 'bot', principal_id: 'b1', kind: 'mention' }] as const;

  it('enqueue → flush 原样把 mentions 交给 sender（保序、不丢失）', async () => {
    const outbox = new Outbox();
    await outbox.enqueue({ ...input('client-1'), mentions: [...mentions] });

    const received: unknown[] = [];
    const sender: OutboxSender = {
      async send(item) {
        received.push(item.mentions);
        return ack(item);
      },
    };

    await outbox.flush(sender);
    expect(received).toEqual([mentions]);
  });

  it('重试（retryable 失败后再次 flush）保留 mentions', async () => {
    const outbox = new Outbox({ maxAttempts: 2 });
    await outbox.enqueue({ ...input('client-1'), mentions: [...mentions] });

    let calls = 0;
    const received: unknown[] = [];
    const sender: OutboxSender = {
      async send(item) {
        calls += 1;
        received.push(item.mentions);
        if (calls === 1) throw Object.assign(new Error('offline'), { retryable: true });
        return ack(item);
      },
    };

    await outbox.flush(sender); // 第一次失败，进入 pending
    await outbox.flush(sender); // 重试成功
    expect(received).toEqual([mentions, mentions]);
    expect(outbox.entries()).toEqual([]);
  });

  it('restore 后 mentions 仍保留（崩溃/重连恢复不丢失）', async () => {
    const outbox = new Outbox();
    await outbox.enqueue({ ...input('client-1'), mentions: [...mentions] });
    const snapshot = outbox.snapshot();

    const restored = new Outbox();
    await restored.restore(snapshot);

    const received: unknown[] = [];
    await restored.flush({
      async send(item) {
        received.push(item.mentions);
        return ack(item);
      },
    });
    expect(received).toEqual([mentions]);
  });

  it('旧消息兼容：无 mentions 的条目恢复后原样发送（mentions 为 undefined）', async () => {
    const outbox = new Outbox();
    await outbox.enqueue(input('legacy-1'));
    const snapshot = outbox.snapshot();

    const restored = new Outbox();
    await restored.restore(snapshot);

    const received: unknown[] = [];
    await restored.flush({
      async send(item) {
        received.push(item.mentions);
        return ack(item);
      },
    });
    expect(received).toEqual([undefined]);
  });
});
