// @vitest-environment jsdom
import type { ConversationOut } from '@robochat/api-client';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConversationSettingsDialog } from './ConversationSettingsDialog';

afterEach(() => {
  cleanup();
});

const CONVERSATION = {
  id: 'c1',
  type: 'group',
  title: '新群名',
  announcement: '今晚 8 点开会',
  avatar_url: null,
  my_role: 'owner',
  unread: 0,
  last_seq: 0,
  last_read_seq: 0,
  pinned: false,
  muted: false,
  last_message: null,
  last_message_at: null,
  owner_id: 'u1',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as ConversationOut;

describe('ConversationSettingsDialog：群资料编辑（M3-GROUP-C5）', () => {
  it('预填当前群名/公告并提交 trim 后的值', async () => {
    const update = vi.fn().mockResolvedValue(CONVERSATION);
    const onSaved = vi.fn();
    const onClose = vi.fn();

    render(
      <ConversationSettingsDialog
        conversationId="c1"
        title="旧群名"
        announcement="旧公告"
        onClose={onClose}
        onSaved={onSaved}
        updateConversation={update}
      />,
    );

    const name = screen.getByLabelText('群名称') as HTMLInputElement;
    expect(name.value).toBe('旧群名');

    fireEvent.change(name, { target: { value: '  新群名  ' } });
    fireEvent.change(screen.getByLabelText('群公告'), { target: { value: '  今晚开会  ' } });
    fireEvent.click(screen.getByText('保存'));

    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('c1', {
        title: '新群名',
        announcement: '今晚开会',
        avatar_url: null,
      }),
    );
    expect(onSaved).toHaveBeenCalledWith(CONVERSATION);
    expect(onClose).toHaveBeenCalled();
  });

  it('群名为空时拒绝提交并提示', async () => {
    const update = vi.fn();

    render(
      <ConversationSettingsDialog
        conversationId="c1"
        title="旧群名"
        onClose={() => undefined}
        updateConversation={update}
      />,
    );

    fireEvent.change(screen.getByLabelText('群名称'), { target: { value: '   ' } });
    fireEvent.click(screen.getByText('保存'));

    await waitFor(() =>
      expect(screen.getByTestId('conversation-settings-error').textContent).toBe('群名称不能为空'),
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('保存失败时展示错误且不关闭', async () => {
    const update = vi.fn().mockRejectedValue(new Error('无权限'));
    const onClose = vi.fn();

    render(
      <ConversationSettingsDialog
        conversationId="c1"
        title="旧群名"
        onClose={onClose}
        updateConversation={update}
      />,
    );

    fireEvent.click(screen.getByText('保存'));

    await waitFor(() =>
      expect(screen.getByTestId('conversation-settings-error').textContent).toBe('无权限'),
    );
    expect(onClose).not.toHaveBeenCalled();
  });
});
