// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MessageBubble } from './MessageBubble';
import type { ChatMessage } from './types';

afterEach(cleanup);

function msg(partial: Partial<ChatMessage>): ChatMessage {
  return {
    content: '你好',
    sender_id: 'me',
    send_state: 'sent',
    created_at: '2026-12-01T10:00:00.000Z',
    ...partial,
  };
}

describe('MessageBubble 重试按钮', () => {
  it('自己的 failed 消息显示重试按钮', () => {
    render(<MessageBubble message={msg({ send_state: 'failed' })} isMine onRetry={vi.fn()} />);
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
  });

  it('点击重试按钮调用 onRetry 并传入正确消息', () => {
    const failed = msg({ send_state: 'failed', client_msg_id: 'c1' });
    const onRetry = vi.fn();
    render(<MessageBubble message={failed} isMine onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(onRetry).toHaveBeenCalledWith(failed);
  });

  it('对方的 failed 消息不显示重试按钮', () => {
    render(<MessageBubble message={msg({ send_state: 'failed' })} isMine={false} onRetry={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
  });

  it('sending 状态不显示重试按钮', () => {
    render(<MessageBubble message={msg({ send_state: 'sending' })} isMine onRetry={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
  });

  it('sent 状态不显示重试按钮', () => {
    render(<MessageBubble message={msg({ send_state: 'sent' })} isMine onRetry={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
  });
});
