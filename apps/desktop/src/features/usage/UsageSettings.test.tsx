// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import { apiClient } from '../auth/api';
import { UsageSettings } from './UsageSettings';

vi.mock('../auth/api', () => ({
  apiClient: { getUsageSummary: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const SUMMARY = {
  quota_tokens: 1_000_000,
  used_tokens: 250_000,
  remaining_tokens: 750_000,
  period_start: '2026-12-01T00:00:00Z',
  period_end: '2027-01-01T00:00:00Z',
  by_bot: [
    { bot_id: '11111111-2222-3333-4444-555555555555', tokens: 200_000 },
    { bot_id: null, tokens: 50_000 },
  ],
};

describe('UsageSettings（M3-USAGE-3）', () => {
  it('展示已用 / 配额 / 剩余与进度条', async () => {
    (apiClient.getUsageSummary as Mock).mockResolvedValue(SUMMARY);
    render(<UsageSettings />);

    await waitFor(() => expect(screen.getByText(/本月已用/)).toBeTruthy());
    expect(screen.getByText('250.0K')).toBeTruthy();
    expect(screen.getByText(/\/ 1.00M tokens/)).toBeTruthy();
    expect(screen.getByText(/剩余 750.0K/)).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25');
  });

  it('按 Bot 维度展示明细（含非 Bot 调用）', async () => {
    (apiClient.getUsageSummary as Mock).mockResolvedValue(SUMMARY);
    render(<UsageSettings />);

    await waitFor(() => expect(screen.getByText('非 Bot 调用')).toBeTruthy());
    expect(screen.getByText(/Bot 11111111/)).toBeTruthy();
    expect(screen.getByText('200.0K')).toBeTruthy();
  });

  it('配额为 0 时提示"未设置配额上限"，不渲染进度条', async () => {
    (apiClient.getUsageSummary as Mock).mockResolvedValue({
      ...SUMMARY,
      quota_tokens: 0,
      remaining_tokens: 0,
    });
    render(<UsageSettings />);

    await waitFor(() => expect(screen.getByText(/未设置配额上限/)).toBeTruthy());
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('没有调用记录时给出空态提示', async () => {
    (apiClient.getUsageSummary as Mock).mockResolvedValue({ ...SUMMARY, by_bot: [] });
    render(<UsageSettings />);

    await waitFor(() => expect(screen.getByText('本月还没有 AI 调用记录。')).toBeTruthy());
  });

  it('加载失败时展示可读错误，不崩溃', async () => {
    (apiClient.getUsageSummary as Mock).mockRejectedValue(new Error('network'));
    render(<UsageSettings />);

    await waitFor(() => expect(screen.getByText('用量加载失败，请稍后重试')).toBeTruthy());
  });
});
