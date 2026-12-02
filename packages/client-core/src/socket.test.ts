import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChatSocket, type WebSocketLike } from './socket';

class FakeSocket implements WebSocketLike {
  readonly sent: string[] = [];
  readyState = 0;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  authOk(): void {
    this.onmessage?.({
      data: JSON.stringify({ v: 1, id: 'server-auth', type: 'auth.ok', ts: 1, data: {} }),
    });
  }

  serverClose(): void {
    this.readyState = 3;
    this.onclose?.({ code: 1006, reason: 'network lost' });
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe('ChatSocket connection state machine', () => {
  it('moves through connecting, connected, reconnecting and offline', async () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const statuses: string[] = [];
    const client = new ChatSocket({
      url: 'ws://localhost/ws',
      getToken: () => 'token',
      onEvent: () => undefined,
      onStatusChange: (status) => statuses.push(status),
      webSocketFactory: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      reconnect: { baseMs: 100, maxMs: 100, jitter: 0 },
    });

    await client.connect();
    expect(client.currentStatus).toBe('connecting');
    const first = sockets[0];
    expect(first).toBeDefined();
    first?.open();
    expect(client.currentStatus).toBe('authenticating');
    expect(first?.sent).toHaveLength(1);

    first?.authOk();
    expect(client.currentStatus).toBe('connected');
    expect(client.isOpen).toBe(true);

    first?.serverClose();
    expect(client.currentStatus).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(100);
    expect(client.currentStatus).toBe('connecting');
    expect(sockets).toHaveLength(2);

    client.close();
    expect(client.currentStatus).toBe('offline');
    expect(statuses).toEqual([
      'connecting',
      'authenticating',
      'connected',
      'reconnecting',
      'connecting',
      'offline',
    ]);
  });

  it('stops in offline after max reconnect attempts', async () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const client = new ChatSocket({
      url: 'ws://localhost/ws',
      getToken: () => 'token',
      onEvent: () => undefined,
      webSocketFactory: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      reconnect: { baseMs: 10, maxMs: 10, jitter: 0, maxAttempts: 1 },
    });

    await client.connect();
    sockets[0]?.open();
    sockets[0]?.authOk();
    sockets[0]?.serverClose();
    await vi.advanceTimersByTimeAsync(10);
    expect(sockets).toHaveLength(2);
    sockets[1]?.serverClose();
    expect(client.currentStatus).toBe('offline');
  });

  it('enters offline when no access token is available', async () => {
    const client = new ChatSocket({
      url: 'ws://localhost/ws',
      getToken: () => null,
      onEvent: () => undefined,
      webSocketFactory: () => new FakeSocket(),
    });

    await client.connect();
    expect(client.currentStatus).toBe('offline');
  });

  it('enters offline when the token provider fails', async () => {
    const client = new ChatSocket({
      url: 'ws://localhost/ws',
      getToken: () => {
        throw new Error('refresh failed');
      },
      onEvent: () => undefined,
      webSocketFactory: () => new FakeSocket(),
    });

    await client.connect();
    expect(client.currentStatus).toBe('offline');
  });
});
