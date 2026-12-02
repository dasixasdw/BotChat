import { describe, expect, it } from 'vitest';

import { loadMockConversations, mockConversations } from './mockConversations';

describe('loadMockConversations', () => {
  it('默认成功返回 Mock 会话', async () => {
    await expect(loadMockConversations()).resolves.toBe(mockConversations);
  });

  it('shouldFail: false 时成功返回', async () => {
    await expect(loadMockConversations({ shouldFail: false })).resolves.toBe(mockConversations);
  });

  it('shouldFail: true 时 reject', async () => {
    await expect(loadMockConversations({ shouldFail: true })).rejects.toThrow(
      '模拟加载会话列表失败',
    );
  });
});
