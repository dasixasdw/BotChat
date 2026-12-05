/**
 * 平台无关的聊天长连接状态机。
 *
 * 职责：
 *  - 连接生命周期：connect → auth 握手 → open → 断线自动重连（指数退避）；
 *  - 心跳：open 后周期性 ping，服务端回 pong；
 *  - 事件解析：信封校验后交给上层（不掺业务逻辑）。
 *
 * 不依赖浏览器/React/Tauri：WebSocket 通过工厂注入，便于测试与 Web 端复用。
 */
import {
  buildEnvelope,
  parseEnvelope,
  type AnyWSEvent,
  type OutgoingEventInit,
} from '@robochat/ws-protocol';

import { computeBackoff, type BackoffOptions } from './backoff';

export type SocketStatus =
  'idle' | 'connecting' | 'authenticating' | 'connected' | 'reconnecting' | 'offline';

export interface WebSocketLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  readyState: number;
}

export interface ChatSocketOptions {
  /** ws://127.0.0.1:8000/ws */
  url: string;
  /** 取当前 access token（异步：可能要先刷新） */
  getToken: () => string | null | Promise<string | null>;
  onEvent: (event: AnyWSEvent) => void;
  onStatusChange?: (status: SocketStatus) => void;
  onError?: (error: Error) => void;
  /** 测试注入；默认使用全局 WebSocket */
  webSocketFactory?: (url: string) => WebSocketLike;
  reconnect?: BackoffOptions & {
    enabled?: boolean;
    /** 连续重连尝试上限；达到后进入 offline。默认无限重试。 */
    maxAttempts?: number;
  };
  /** 心跳间隔，默认 25s */
  heartbeatIntervalMs?: number;
  /** 握手超时，默认 8s */
  handshakeTimeoutMs?: number;
}

export class ChatSocket {
  private readonly options: ChatSocketOptions;
  private status: SocketStatus = 'idle';
  private socket: WebSocketLike | null = null;
  private attempt = 0;
  private manualClose = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private handshakeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: ChatSocketOptions) {
    this.options = options;
  }

  get currentStatus(): SocketStatus {
    return this.status;
  }

  get isOpen(): boolean {
    return this.status === 'connected';
  }

  async connect(): Promise<void> {
    if (
      this.status === 'connecting' ||
      this.status === 'authenticating' ||
      this.status === 'connected'
    ) {
      return;
    }
    this.manualClose = false;
    this.attempt = 0;
    await this.open();
  }

  close(): void {
    this.manualClose = true;
    this.clearTimers();
    this.socket?.close(1000, 'client closed');
    this.socket = null;
    this.setStatus('offline');
  }

  /** 发送事件；未连接时返回 false（由上层决定排队策略，M1 客户端 outbox 负责重发）。 */
  send(event: OutgoingEventInit): boolean {
    if (this.status !== 'connected' || this.socket === null) return false;
    this.socket.send(JSON.stringify(buildEnvelope(event)));
    return true;
  }

  private setStatus(next: SocketStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.options.onStatusChange?.(next);
  }

  private createSocket(): WebSocketLike {
    if (this.options.webSocketFactory) return this.options.webSocketFactory(this.options.url);
    return new WebSocket(this.options.url) as unknown as WebSocketLike;
  }

  private async open(): Promise<void> {
    this.setStatus('connecting');
    let token: string | null;
    try {
      token = await this.options.getToken();
    } catch (error) {
      this.setStatus('offline');
      this.options.onError?.(toError(error, '获取访问令牌失败'));
      return;
    }
    if (!token) {
      this.setStatus('offline');
      this.options.onError?.(new Error('缺少访问令牌，无法建立长连接'));
      return;
    }

    let socket: WebSocketLike;
    try {
      socket = this.createSocket();
    } catch (error) {
      this.setStatus('offline');
      this.options.onError?.(toError(error, '创建 WebSocket 连接失败'));
      return;
    }
    this.socket = socket;

    this.handshakeTimer = setTimeout(() => {
      this.options.onError?.(new Error('WS 握手超时'));
      socket.close(4401, 'auth timeout');
    }, this.options.handshakeTimeoutMs ?? 8000);

    socket.onopen = () => {
      this.setStatus('authenticating');
      socket.send(JSON.stringify(buildEnvelope({ type: 'auth', data: { token } })));
    };

    socket.onmessage = (event: { data: unknown }) => {
      this.handleIncoming(event.data);
    };

    socket.onerror = () => {
      this.options.onError?.(new Error('WS 连接错误'));
    };

    socket.onclose = () => {
      this.socket = null;
      this.clearTimers();
      if (this.manualClose) {
        this.setStatus('offline');
        return;
      }
      this.scheduleReconnect();
    };
  }

  private handleIncoming(raw: unknown): void {
    let envelope;
    try {
      envelope = parseEnvelope(raw);
    } catch (error) {
      this.options.onError?.(new Error(`WS 帧格式不合法: ${String(error)}`));
      return;
    }

    if (envelope.type === 'auth.ok') {
      this.attempt = 0;
      this.clearHandshakeTimer();
      this.setStatus('connected');
      this.startHeartbeat();
      return;
    }

    // 握手阶段的错误：交给上层展示并停止自动重连（如 token 失效）
    if (this.status === 'authenticating' && envelope.type === 'error') {
      const data = envelope.data as { code?: string } | undefined;
      this.manualClose = true;
      this.options.onError?.(new Error(data?.code ?? 'AUTH_FAILED'));
      this.clearTimers();
      this.setStatus('offline');
      this.socket?.close(4403, 'auth failed');
      this.socket = null;
      return;
    }

    this.options.onEvent(envelope as unknown as AnyWSEvent);
  }

  private startHeartbeat(): void {
    this.clearHeartbeatTimer();
    const interval = this.options.heartbeatIntervalMs ?? 25_000;
    this.heartbeatTimer = setInterval(() => {
      this.send({ type: 'ping', data: {} });
    }, interval);
  }

  private scheduleReconnect(): void {
    const reconnect = this.options.reconnect ?? {};
    if (reconnect.enabled === false) {
      this.setStatus('offline');
      return;
    }
    if (reconnect.maxAttempts !== undefined && this.attempt >= reconnect.maxAttempts) {
      this.setStatus('offline');
      return;
    }
    this.setStatus('reconnecting');
    const delay = computeBackoff(this.attempt, reconnect);
    this.attempt += 1;
    this.reconnectTimer = setTimeout(() => {
      void this.open();
    }, delay);
  }

  private clearHandshakeTimer(): void {
    if (this.handshakeTimer !== null) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
  }

  private clearHeartbeatTimer(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearHandshakeTimer();
    this.clearHeartbeatTimer();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}

function toError(error: unknown, fallback: string): Error {
  if (error instanceof Error) return error;
  const message = typeof error === 'string' && error.length > 0 ? error : fallback;
  return new Error(message);
}
