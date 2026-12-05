// @vitest-environment jsdom
import type { BotOut } from '@robochat/api-client';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BotsPage } from './BotsPage';

const hoisted = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock('react-router-dom', () => ({
  useNavigate: () => hoisted.navigate,
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

afterEach(() => {
  cleanup();
  hoisted.navigate.mockReset();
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

function setup(overrides: Record<string, unknown> = {}) {
  const listBots = vi.fn().mockResolvedValue({ items: [bot()], total: 1 });
  const deleteBot = vi.fn().mockResolvedValue(undefined);
  render(<BotsPage listBots={listBots} deleteBot={deleteBot} {...overrides} />);
  return { listBots, deleteBot };
}

describe('BotsPage：Bot 列表与管理', () => {
  it('展示名称、模型与启用状态', async () => {
    setup();
    await waitFor(() => expect(screen.getByText('助手')).toBeTruthy());
    expect(screen.getByText('deepseek · deepseek-chat')).toBeTruthy();
    expect(screen.getByText('已启用')).toBeTruthy();
  });

  it('停用 Bot 显示「已停用」', async () => {
    setup({ listBots: vi.fn().mockResolvedValue({ items: [bot({ enabled: false })], total: 1 }) });
    await waitFor(() => expect(screen.getByText('已停用')).toBeTruthy());
  });

  it('删除需二次确认后调用 deleteBot', async () => {
    const { deleteBot } = setup();
    await waitFor(() => expect(screen.getByText('助手')).toBeTruthy());

    fireEvent.click(screen.getByText('删除'));
    expect(screen.getByText('确认删除')).toBeTruthy();

    fireEvent.click(screen.getByText('确认删除'));
    await waitFor(() => expect(deleteBot).toHaveBeenCalledWith('b1'));
  });

  it('空列表展示占位提示', async () => {
    setup({ listBots: vi.fn().mockResolvedValue({ items: [], total: 0 }) });
    await waitFor(() => expect(screen.getByText(/还没有 Bot/)).toBeTruthy());
  });

  it('加载失败可以重试', async () => {
    const listBots = vi
      .fn()
      .mockRejectedValueOnce(new Error('网络错误'))
      .mockResolvedValue({ items: [bot()], total: 1 });
    setup({ listBots });
    await waitFor(() => expect(screen.getByText(/网络错误/)).toBeTruthy());
    fireEvent.click(screen.getByText('重试'));
    await waitFor(() => expect(screen.getByText('助手')).toBeTruthy());
    expect(listBots).toHaveBeenCalledTimes(2);
  });
});
