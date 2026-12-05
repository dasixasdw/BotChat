import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { listFiles } = vi.hoisted(() => ({ listFiles: vi.fn() }));

vi.mock('../../features/auth/api', () => ({
  apiClient: { listFiles },
}));

import { FilesPage } from './FilesPage';

describe('FilesPage', () => {
  beforeEach(() => {
    localStorage.clear();
    listFiles.mockReset();
  });

  it('渲染拖入区、地址输入与空文件列表', async () => {
    listFiles.mockResolvedValue({ items: [], total_bytes: 0, quota_bytes: 1024 });

    render(
      <MemoryRouter>
        <FilesPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: '文件传输' })).toBeInTheDocument();
    expect(screen.getByText('把文件拖到这里')).toBeInTheDocument();
    expect(screen.getByLabelText('文件地址')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/还没有文件/)).toBeInTheDocument();
    });
  });

  it('展示服务端返回的文件列表与配额', async () => {
    listFiles.mockResolvedValue({
      items: [
        {
          id: '1f0f8f2e-0d4b-4b2c-9d1e-2c3a4b5c6d7e',
          owner_id: '00000000-0000-0000-0000-000000000001',
          filename: '季度报告.pdf',
          content_type: 'application/pdf',
          size: 2048,
          ciphertext_sha256: 'a'.repeat(64),
          created_at: '2026-12-02T10:00:00Z',
          expires_at: null,
        },
      ],
      total_bytes: 2048,
      quota_bytes: 4096,
    });

    render(
      <MemoryRouter>
        <FilesPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('季度报告.pdf')).toBeInTheDocument();
    });
    expect(screen.getByText(/2\.0 KB \/ 4\.0 KB/)).toBeInTheDocument();
  });

  it('会话内文件不提供分享入口，并提示仅成员可下载（M3-FILES-CHAT-14）', async () => {
    listFiles.mockResolvedValue({
      items: [
        {
          id: '2f0f8f2e-0d4b-4b2c-9d1e-2c3a4b5c6d7e',
          owner_id: '00000000-0000-0000-0000-000000000001',
          filename: '群文件.pdf',
          content_type: 'application/pdf',
          size: 1024,
          ciphertext_sha256: 'b'.repeat(64),
          created_at: '2026-12-02T10:00:00Z',
          expires_at: null,
          conversation_id: 'c1',
        },
      ],
      total_bytes: 1024,
      quota_bytes: 4096,
    });

    render(
      <MemoryRouter>
        <FilesPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('群文件.pdf')).toBeInTheDocument();
    });
    const row = screen.getByText('群文件.pdf').closest('li') as HTMLElement;
    expect(within(row).queryByText('复制地址')).toBeNull();
    expect(within(row).queryByText('重置链接')).toBeNull();
    expect(within(row).getByText(/仅会话成员可下载/)).toBeInTheDocument();
    expect(within(row).getByText('下载')).toBeInTheDocument();
  });
});
