// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationCoalescer } from './coalesce';
import type { IncomingNotification } from './notifier';

function notification(conversationId: string, body: string): IncomingNotification {
  return { title: `会话 ${conversationId}`, body, conversationId };
}

describe('NotificationCoalescer', () => {
  let sent: IncomingNotification[];

  beforeEach(() => {
    vi.useFakeTimers();
    sent = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function make(delayMs = 800): NotificationCoalescer {
    return new NotificationCoalescer({ delayMs, onFlush: (item) => sent.push(item) });
  }

  it('窗口内单条：到点后按原样发送', () => {
    const coalescer = make();
    coalescer.push(notification('c1', '张三：今晚开会'));

    expect(sent).toHaveLength(0);
    vi.advanceTimersByTime(800);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toBe('张三：今晚开会');
  });

  it('同会话连发合并成一条，正文改为数量', () => {
    const coalescer = make();
    coalescer.push(notification('c1', '第一条'));
    coalescer.push(notification('c1', '第二条'));
    coalescer.push(notification('c1', '第三条'));

    vi.advanceTimersByTime(800);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toBe('收到 3 条新消息');
  });

  it('不同会话各自独立（互不合并）', () => {
    const coalescer = make();
    coalescer.push(notification('c1', 'A'));
    coalescer.push(notification('c2', 'B'));

    vi.advanceTimersByTime(800);

    expect(sent.map((item) => item.conversationId).sort()).toEqual(['c1', 'c2']);
    expect(sent.every((item) => item.body !== '收到 2 条新消息')).toBe(true);
  });

  it('新消息会重新计时（防抖，而不是固定窗口）', () => {
    const coalescer = make();
    coalescer.push(notification('c1', '第一条'));

    vi.advanceTimersByTime(500);
    coalescer.push(notification('c1', '第二条'));

    vi.advanceTimersByTime(500);
    expect(sent).toHaveLength(0); // 距最后一条才 500ms

    vi.advanceTimersByTime(300);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toBe('收到 2 条新消息');
  });

  it('flush 立即发送并清空计时器（不会重复发送）', () => {
    const coalescer = make();
    coalescer.push(notification('c1', 'A'));

    coalescer.flush('c1');
    expect(sent).toHaveLength(1);

    vi.advanceTimersByTime(2000);
    expect(sent).toHaveLength(1);
  });

  it('flushAll 发出全部待发通知', () => {
    const coalescer = make();
    coalescer.push(notification('c1', 'A'));
    coalescer.push(notification('c2', 'B'));

    coalescer.flushAll();
    expect(sent).toHaveLength(2);
  });

  it('clear 丢弃待发通知，不再发送', () => {
    const coalescer = make();
    coalescer.push(notification('c1', 'A'));

    coalescer.clear();
    vi.advanceTimersByTime(2000);
    expect(sent).toHaveLength(0);
  });
});

