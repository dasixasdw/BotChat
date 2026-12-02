// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveDirectPeerTitle } from './peerTitle';

const apiMock = vi.hoisted(() => ({
  listMembers: vi.fn(),
  getUser: vi.fn(),
}));

vi.mock('../../auth/api', () => ({
  apiClient: {
    listMembers: (...args: unknown[]) => apiMock.listMembers(...args),
    getUser: (...args: unknown[]) => apiMock.getUser(...args),
  },
}));

beforeEach(() => {
  apiMock.listMembers.mockReset();
  apiMock.getUser.mockReset();
});

describe('resolveDirectPeerTitle', () => {
  it('返回对方 display_name', async () => {
    apiMock.listMembers.mockResolvedValue([
      { principal_type: 'user', principal_id: 'me' },
      { principal_type: 'user', principal_id: 'peer' },
    ]);
    apiMock.getUser.mockResolvedValue({ id: 'peer', username: 'alice', display_name: 'Alice' });
    await expect(resolveDirectPeerTitle('c1', 'me')).resolves.toBe('Alice');
  });

  it('display_name 缺失时回退 username', async () => {
    apiMock.listMembers.mockResolvedValue([
      { principal_type: 'user', principal_id: 'me' },
      { principal_type: 'user', principal_id: 'peer' },
    ]);
    apiMock.getUser.mockResolvedValue({ id: 'peer', username: 'alice', display_name: '' });
    await expect(resolveDirectPeerTitle('c1', 'me')).resolves.toBe('alice');
  });

  it('无对方成员时回退「单聊」', async () => {
    apiMock.listMembers.mockResolvedValue([{ principal_type: 'user', principal_id: 'me' }]);
    await expect(resolveDirectPeerTitle('c1', 'me')).resolves.toBe('单聊');
  });

  it('getUser 失败时回退「单聊」', async () => {
    apiMock.listMembers.mockResolvedValue([
      { principal_type: 'user', principal_id: 'me' },
      { principal_type: 'user', principal_id: 'peer' },
    ]);
    apiMock.getUser.mockRejectedValue(new Error('network'));
    await expect(resolveDirectPeerTitle('c1', 'me')).resolves.toBe('单聊');
  });
});
