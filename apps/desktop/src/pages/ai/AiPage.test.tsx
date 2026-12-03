import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AiPage } from './AiPage';

const mocks = vi.hoisted(() => ({
  loadAIConfig: vi.fn(async () => ({ apiKey: '', model: '' })),
  saveAIConfig: vi.fn(async (config: { apiKey: string; model: string }) => config),
  clearAIConfig: vi.fn(async () => undefined),
  getAIConfig: vi.fn(async () => ({
    base_url: 'https://api.openai.com/v1',
    default_model: 'gpt-4o-mini',
  })),
  streamAIChat: vi.fn(),
}));

vi.mock('../../features/ai/config', () => ({
  loadAIConfig: mocks.loadAIConfig,
  saveAIConfig: mocks.saveAIConfig,
  clearAIConfig: mocks.clearAIConfig,
}));

vi.mock('../../features/auth/api', () => ({
  apiClient: {
    getAIConfig: mocks.getAIConfig,
    streamAIChat: mocks.streamAIChat,
  },
}));

function renderPage() {
  return render(
    <MemoryRouter>
      <AiPage />
    </MemoryRouter>,
  );
}

describe('AI 助手配置', () => {
  afterEach(cleanup);

  beforeEach(() => {
    mocks.loadAIConfig.mockReset().mockResolvedValue({ apiKey: '', model: '' });
    mocks.saveAIConfig.mockReset().mockImplementation(async (config) => config);
    mocks.clearAIConfig.mockReset().mockResolvedValue(undefined);
    mocks.getAIConfig.mockReset().mockResolvedValue({
      base_url: 'https://api.openai.com/v1',
      default_model: 'gpt-4o-mini',
    });
    mocks.streamAIChat.mockReset();
  });

  it('首次进入显示 SK 输入区', async () => {
    renderPage();
    expect(await screen.findByText('接入 AI API')).toBeTruthy();
    expect(screen.getByPlaceholderText('输入 sk-...')).toHaveAttribute('type', 'password');
  });

  it('输入 SK 与模型后保存并进入对话页', async () => {
    renderPage();
    const keyInput = await screen.findByPlaceholderText('输入 sk-...');
    fireEvent.change(keyInput, { target: { value: 'sk-demo' } });
    fireEvent.change(screen.getByPlaceholderText('留空使用服务端默认模型'), {
      target: { value: 'demo-model' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));

    await waitFor(() => {
      expect(mocks.saveAIConfig).toHaveBeenCalledWith({
        apiKey: 'sk-demo',
        model: 'demo-model',
      });
    });
    expect(await screen.findByText('输入问题开始对话')).toBeTruthy();
    expect(screen.queryByText('接入 AI API')).toBeNull();
  });

  it('已保存的 SK 不会回填到输入框', async () => {
    mocks.loadAIConfig.mockResolvedValue({ apiKey: 'sk-saved', model: 'saved-model' });
    renderPage();
    expect(await screen.findByText('输入问题开始对话')).toBeTruthy();
    expect(screen.queryByDisplayValue('sk-saved')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'API 配置' }));
    expect(screen.getByPlaceholderText('已保存，输入新 Key 可覆盖')).toHaveValue('');
  });
});
