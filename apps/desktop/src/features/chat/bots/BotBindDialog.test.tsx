// @vitest-environment jsdom
import type { BotOut, MemberOut } from '@robochat/api-client';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BotBindDialog } from './BotBindDialog';

afterEach(() => {
  cleanup();
});

function bot(partial: Record<string, unknown> = {}): BotOut {
  return {
    id: 'b1',
    owner_id: 'u1',
    name: '助手',
    avatar_url: null,
    provider: 'deepseek',
    model: 'deepseek-chat',
    system_prompt: null,
    params: undefined,
    enabled: true,
    description: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...partial,
  } as BotOut;
}

function member(partial: Record<string, unknown> = {}): MemberOut {
  return {
    principal_type: 'bot',
    principal_id: 'b1',
    role: 'bot',
    last_read_seq: 0,
    joined_at: '2026-12-01T00:00:00Z',
    ...partial,
  } as MemberOut;
}

function setup(myRole: string, overrides: Record<string, unknown> = {}) {
  const listBots = vi.fn().mockResolvedValue({ items: [bot()], total: 1 });
  const listMembers = vi.fn().mockResolvedValue([]);
  const bindBot = vi.fn().mockResolvedValue(bot());
  const unbindBot = vi.fn().mockResolvedValue(undefined);
  render(
    <BotBindDialog
      conversationId="c1"
      myRole={myRole}
      title="测试群"
      onClose={() => undefined}
      listBots={listBots}
      listMembers={listMembers}
      bindBot={bindBot}
      unbindBot={unbindBot}
      {...overrides}
    />,
  );
  return { listBots, listMembers, bindBot, unbindBot };
}

describe('BotBindDialog：绑定 / 解绑 + 权限门控', () => {
  it('展示可管理 Bot 及未绑定状态', async () => {
    setup('owner');
    await waitFor(() => expect(screen.getByText('助手')).toBeTruthy());
    expect(screen.getByText('deepseek · deepseek-chat')).toBeTruthy();
    expect(screen.getByText('绑定')).toBeTruthy();
    expect(screen.queryByText('解绑')).toBeNull();
  });

  it('展示已绑定 Bot 的触发策略与解绑按钮', async () => {
    setup('owner', {
      listMembers: vi.fn().mockResolvedValue([member({ meta: { trigger: 'all' } })]),
    });
    await waitFor(() => expect(screen.getByText('助手')).toBeTruthy());
    expect(screen.getByText('全量')).toBeTruthy();
    expect(screen.getByText('解绑')).toBeTruthy();
    expect(screen.queryByText('绑定')).toBeNull();
  });

  it('绑定默认使用 mention，选择 all 后按 all 绑定', async () => {
    const { bindBot } = setup('owner');
    await waitFor(() => expect(screen.getByText('助手')).toBeTruthy());

    const select = screen.getByLabelText('助手 触发策略') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'all' } });
    fireEvent.click(screen.getByText('绑定'));

    await waitFor(() => expect(bindBot).toHaveBeenCalled());
    expect(bindBot).toHaveBeenCalledWith('c1', 'b1', 'all');
  });

  it('解绑调用 unbindBot', async () => {
    const { unbindBot } = setup('owner', {
      listMembers: vi.fn().mockResolvedValue([member()]),
    });
    await waitFor(() => expect(screen.getByText('助手')).toBeTruthy());
    fireEvent.click(screen.getByText('解绑'));
    await waitFor(() => expect(unbindBot).toHaveBeenCalledWith('c1', 'b1'));
  });

  it('普通成员看不到绑定/解绑按钮并提示无权限', async () => {
    setup('member');
    await waitFor(() => expect(screen.getByText('助手')).toBeTruthy());
    expect(screen.getByText(/无权限管理会话 Bot/)).toBeTruthy();
    expect(screen.queryByText('绑定')).toBeNull();
    expect(screen.queryByText('解绑')).toBeNull();
  });

  it('加载失败时可以重试', async () => {
    const listBots = vi
      .fn()
      .mockRejectedValueOnce(new Error('网络错误'))
      .mockResolvedValue({ items: [bot()], total: 1 });
    setup('owner', { listBots });
    await waitFor(() => expect(screen.getByText(/网络错误/)).toBeTruthy());
    fireEvent.click(screen.getByText('重试'));
    await waitFor(() => expect(screen.getByText('助手')).toBeTruthy());
    expect(listBots).toHaveBeenCalledTimes(2);
  });
});
