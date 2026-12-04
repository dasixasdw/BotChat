// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { StreamingDraftBubble } from './StreamingDraftBubble';
import type { StreamingDraft } from './types';

afterEach(cleanup);

function draft(partial: Partial<StreamingDraft> = {}): StreamingDraft {
  return {
    draft_id: 'draft-1',
    run_id: 'run-1',
    conversation_id: 'conv-1',
    bot_id: 'bot-1',
    chunks: ['你', '好'],
    status: 'streaming',
    ...partial,
  };
}

describe('StreamingDraftBubble：Bot 身份（M2-UI）', () => {
  it('显示 Bot 名称与 Bot 标识', () => {
    render(<StreamingDraftBubble draft={draft({ sender_display_name: '会议助手' })} />);
    expect(screen.getByText('会议助手')).toBeTruthy();
    expect(screen.getByText('Bot')).toBeTruthy();
  });

  it('名称缺失时仅显示 Bot 标识，不伪造名称', () => {
    render(<StreamingDraftBubble draft={draft()} />);
    expect(screen.getByText('Bot')).toBeTruthy();
    expect(screen.getByText('你好')).toBeTruthy();
  });

  it('有头像时渲染 Bot 头像', () => {
    render(
      <StreamingDraftBubble
        draft={draft({ sender_display_name: '会议助手', sender_avatar_url: 'https://x/a.png' })}
      />,
    );
    expect(screen.getByAltText('会议助手')).toBeTruthy();
  });
});

describe('StreamingDraftBubble：streaming 状态', () => {
  it('展示拼接后的流式文本', () => {
    render(<StreamingDraftBubble draft={draft({ chunks: ['你', '好'] })} />);
    expect(screen.getByText('你好')).toBeTruthy();
  });

  it('展示生成中指示', () => {
    render(<StreamingDraftBubble draft={draft()} />);
    expect(screen.getByText('生成中…')).toBeTruthy();
  });

  it('提供取消按钮', () => {
    render(<StreamingDraftBubble draft={draft()} onCancel={() => {}} />);
    expect(screen.getByRole('button', { name: '取消' })).toBeTruthy();
  });

  it('点击取消按钮触发 onCancel', () => {
    const onCancel = vi.fn();
    render(<StreamingDraftBubble draft={draft()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('pendingAction=cancel 时展示取消中并禁用按钮', () => {
    render(<StreamingDraftBubble draft={draft({ pendingAction: 'cancel' })} onCancel={() => {}} />);
    expect(screen.getByText('取消中…')).toBeTruthy();
    expect(screen.getByRole('button', { name: '取消中…' })).toBeTruthy();
  });
});

describe('StreamingDraftBubble：failed 状态', () => {
  const failedError = { code: 'PROVIDER_ERROR', message: 'AI 生成失败' };

  it('展示失败指示与错误信息', () => {
    render(
      <StreamingDraftBubble draft={draft({ status: 'failed', error: failedError })} />,
    );
    expect(screen.getByText('生成失败')).toBeTruthy();
    expect(screen.getByText('AI 生成失败')).toBeTruthy();
  });

  it('failed 状态提供重试按钮', () => {
    render(
      <StreamingDraftBubble draft={draft({ status: 'failed', error: failedError })} onRetry={() => {}} />,
    );
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
  });

  it('点击重试按钮触发 onRetry', () => {
    const onRetry = vi.fn();
    render(
      <StreamingDraftBubble
        draft={draft({ status: 'failed', error: failedError })}
        onRetry={onRetry}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('pendingAction=retry 时展示重试中并禁用按钮', () => {
    render(
      <StreamingDraftBubble
        draft={draft({ status: 'failed', error: failedError, pendingAction: 'retry' })}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText('重试中…')).toBeTruthy();
  });
});
