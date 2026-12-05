// @vitest-environment jsdom
import type { BotOut } from '@robochat/api-client';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BotEditorPage } from './BotEditorPage';

const hoisted = vi.hoisted(() => ({ navigate: vi.fn(), params: {} as Record<string, string> }));

vi.mock('react-router-dom', () => ({
  useNavigate: () => hoisted.navigate,
  useParams: () => hoisted.params,
  Link: ({ children }: { to: string; children: ReactNode }) => <a>{children}</a>,
}));

afterEach(() => {
  cleanup();
  hoisted.navigate.mockReset();
  hoisted.params = {};
});

function bot(partial: Record<string, unknown> = {}): BotOut {
  return {
    id: 'b1',
    owner_id: 'u1',
    name: '助手',
    avatar_url: null,
    provider: 'deepseek',
    model: 'deepseek-chat',
    system_prompt: '你是一个助手',
    params: { temperature: 0.7 },
    enabled: true,
    description: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...partial,
  } as BotOut;
}

function setup(overrides: Record<string, unknown> = {}) {
  const getBot = vi.fn().mockResolvedValue(bot());
  const createBot = vi.fn().mockResolvedValue(bot());
  const updateBot = vi.fn().mockResolvedValue(bot());
  render(
    <BotEditorPage getBot={getBot} createBot={createBot} updateBot={updateBot} {...overrides} />,
  );
  return { getBot, createBot, updateBot };
}

describe('BotEditorPage：创建 / 编辑', () => {
  it('创建时显式传入 enabled 并保存', async () => {
    const { createBot } = setup();
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '我的Bot' } });
    fireEvent.change(screen.getByLabelText('模型'), { target: { value: 'qwen-max' } });
    fireEvent.click(screen.getByText('保存'));

    await waitFor(() => expect(createBot).toHaveBeenCalled());
    expect(createBot).toHaveBeenCalledWith(
      expect.objectContaining({ name: '我的Bot', model: 'qwen-max', enabled: true }),
    );
    expect(hoisted.navigate).toHaveBeenCalledWith('/bots');
  });

  it('名称为空时提示并阻止提交', async () => {
    const { createBot } = setup();
    fireEvent.click(screen.getByText('保存'));
    await waitFor(() => expect(screen.getByText('请填写名称')).toBeTruthy());
    expect(createBot).not.toHaveBeenCalled();
  });

  it('采样参数 JSON 非法时提示', async () => {
    setup();
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: 'Bot' } });
    fireEvent.change(screen.getByLabelText('采样参数'), { target: { value: '{bad json' } });
    fireEvent.click(screen.getByText('保存'));
    await waitFor(() => expect(screen.getByText('采样参数 JSON 格式错误')).toBeTruthy());
  });

  it('编辑模式预填数据并提交 updateBot', async () => {
    hoisted.params = { botId: 'b1' };
    const { getBot, updateBot } = setup();
    await waitFor(() => expect(screen.getByDisplayValue('助手')).toBeTruthy());

    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '新名字' } });
    fireEvent.click(screen.getByText('保存'));

    await waitFor(() => expect(updateBot).toHaveBeenCalled());
    expect(updateBot).toHaveBeenCalledWith('b1', expect.objectContaining({ name: '新名字' }));
    expect(getBot).toHaveBeenCalledWith('b1');
    expect(hoisted.navigate).toHaveBeenCalledWith('/bots');
  });

  it('编辑加载失败展示错误与返回链接', async () => {
    hoisted.params = { botId: 'b1' };
    setup({ getBot: vi.fn().mockRejectedValue(new Error('加载失败')) });
    await waitFor(() => expect(screen.getByText('加载失败')).toBeTruthy());
    expect(screen.getByText('返回 Bot 管理')).toBeTruthy();
  });
});
