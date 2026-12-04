/**
 * 通知合并（M3-NOTIFY 增强）。
 *
 * 问题：群聊里连发 5 条消息会弹 5 个系统通知，Windows 通知中心直接刷屏。
 * 做法：按会话做**防抖合并**——首条到达后等 `delayMs`，期间同会话的新消息只累加计数；
 * 到点后只弹一条：
 * - 只有 1 条时保留原始正文（带发送者/摘要）；
 * - 多条时正文改为「收到 N 条新消息」。
 *
 * 为什么不用"更新已有通知"：Tauri 通知插件没有 update/replace API，
 * 浏览器 `Notification` 也只有 tag 去重的有限支持，跨平台行为不一致；防抖合并更可靠。
 */

import type { IncomingNotification } from './notifier';

export interface CoalescerOptions {
  /** 防抖窗口（毫秒）。 */
  delayMs?: number;
  /** 到点后的真实发送动作（默认交给 notifier）。 */
  onFlush: (notification: IncomingNotification) => void;
}

interface PendingNotification {
  count: number;
  last: IncomingNotification;
  timer: ReturnType<typeof setTimeout>;
}

const DEFAULT_DELAY_MS = 800;

export class NotificationCoalescer {
  private readonly pending = new Map<string, PendingNotification>();
  private readonly delayMs: number;
  private readonly onFlush: (notification: IncomingNotification) => void;

  constructor(options: CoalescerOptions) {
    this.delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
    this.onFlush = options.onFlush;
  }

  /** 记录一条待发通知；同会话在窗口内到达的消息会被合并。 */
  push(notification: IncomingNotification): void {
    const existing = this.pending.get(notification.conversationId);
    if (existing !== undefined) {
      existing.count += 1;
      existing.last = notification;
      clearTimeout(existing.timer);
      existing.timer = setTimeout(() => {
        this.flush(notification.conversationId);
      }, this.delayMs);
      return;
    }
    const timer = setTimeout(() => {
      this.flush(notification.conversationId);
    }, this.delayMs);
    this.pending.set(notification.conversationId, { count: 1, last: notification, timer });
  }

  /** 立即发出某会话的合并通知（幂等；不存在则忽略）。 */
  flush(conversationId: string): void {
    const entry = this.pending.get(conversationId);
    if (entry === undefined) return;
    this.pending.delete(conversationId);
    clearTimeout(entry.timer);
    this.onFlush(this.merge(entry));
  }

  /** 立即发出全部（页面卸载/切换账号时调用，避免丢失）。 */
  flushAll(): void {
    for (const conversationId of [...this.pending.keys()]) {
      this.flush(conversationId);
    }
  }

  /** 丢弃全部待发通知（不发）。 */
  clear(): void {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
    }
    this.pending.clear();
  }

  private merge(entry: PendingNotification): IncomingNotification {
    if (entry.count <= 1) return entry.last;
    return {
      ...entry.last,
      // 多条合并时正文只报数量，避免把最后一条内容误当全部内容
      body: `收到 ${entry.count} 条新消息`,
    };
  }
}

/** 全局单例：直接使用系统通知发送。 */
export const notificationCoalescer = new NotificationCoalescer({
  onFlush: (notification) => {
    void import('./notifier').then(({ showIncomingNotification }) =>
      showIncomingNotification(notification),
    );
  },
});
