// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ConnectionBadge } from './ConnectionBadge';

afterEach(() => cleanup());

function dotClass(): string {
  const dot = screen.getByRole('status').querySelector('[aria-hidden="true"]');
  return dot?.getAttribute('class') ?? '';
}

describe('ConnectionBadge', () => {
  it('online 显示「在线」', () => {
    render(<ConnectionBadge status="online" />);
    expect(screen.getByText('在线')).toBeTruthy();
  });

  it('offline 显示「离线」', () => {
    render(<ConnectionBadge status="offline" />);
    expect(screen.getByText('离线')).toBeTruthy();
  });

  it('reconnecting 显示「重连中」', () => {
    render(<ConnectionBadge status="reconnecting" />);
    expect(screen.getByText('重连中')).toBeTruthy();
  });

  it('三种状态有可区分的视觉表现（颜色不同）', () => {
    const { rerender } = render(<ConnectionBadge status="online" />);
    const online = dotClass();
    rerender(<ConnectionBadge status="offline" />);
    const offline = dotClass();
    rerender(<ConnectionBadge status="reconnecting" />);
    const reconnecting = dotClass();
    expect(new Set([online, offline, reconnecting]).size).toBe(3);
  });

  it('状态文案可被辅助技术识别', () => {
    render(<ConnectionBadge status="offline" />);
    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-label')).toBe('连接状态：离线');
    expect(status.textContent).toContain('离线');
  });
});
