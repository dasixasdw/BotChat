// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConversationList, type ConversationListProps } from './ConversationList';
import { mockConversations } from './mockConversations';

afterEach(cleanup);

function setup(props: Partial<ConversationListProps> = {}) {
  const onSelect = vi.fn();
  const onRetry = vi.fn();
  render(
    <ConversationList
      status="success"
      conversations={mockConversations}
      selectedId={null}
      onSelect={onSelect}
      onRetry={onRetry}
      {...props}
    />,
  );
  return { onSelect, onRetry };
}

describe('ConversationList', () => {
  it('loading 状态显示加载提示', () => {
    setup({ status: 'loading', conversations: [] });
    expect(screen.getByText('加载中…')).toBeTruthy();
  });

  it('error 状态显示错误提示', () => {
    setup({ status: 'error', conversations: [] });
    expect(screen.getByText('会话加载失败')).toBeTruthy();
  });

  it('error 状态显示重试按钮', () => {
    setup({ status: 'error', conversations: [] });
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
  });

  it('点击重试按钮调用 onRetry', () => {
    const { onRetry } = setup({ status: 'error', conversations: [] });
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('success + 空数组显示空状态', () => {
    setup({ status: 'success', conversations: [] });
    expect(screen.getByText('暂无会话')).toBeTruthy();
  });

  it('success + 非空数组正确显示会话', () => {
    setup({ status: 'success', conversations: mockConversations });
    expect(screen.getByText('项目组群聊')).toBeTruthy();
    expect(screen.getByText('李华')).toBeTruthy();
  });

  it('不同状态切换时显示内容正确', () => {
    const onSelect = vi.fn();
    const onRetry = vi.fn();
    const { rerender } = render(
      <ConversationList
        status="loading"
        conversations={[]}
        selectedId={null}
        onSelect={onSelect}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText('加载中…')).toBeTruthy();

    rerender(
      <ConversationList
        status="error"
        conversations={[]}
        selectedId={null}
        onSelect={onSelect}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText('会话加载失败')).toBeTruthy();

    rerender(
      <ConversationList
        status="success"
        conversations={mockConversations}
        selectedId={null}
        onSelect={onSelect}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText('项目组群聊')).toBeTruthy();
  });
});
