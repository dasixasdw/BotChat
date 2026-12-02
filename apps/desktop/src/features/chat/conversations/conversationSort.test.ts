import { describe, expect, it } from 'vitest';

import { sortConversations } from './conversationSort';
import type { ConversationSummary } from './types';

function c(partial: Partial<ConversationSummary> & { id: string }): ConversationSummary {
  return {
    title: '会话',
    type: 'direct',
    last_message_preview: '预览',
    last_message_at: null,
    last_seq: 0,
    unread: 0,
    pinned: false,
    last_message_is_mine: false,
    ...partial,
  };
}

describe('sortConversations', () => {
  it('空数组返回空数组', () => {
    expect(sortConversations([])).toEqual([]);
  });

  it('单条数据原样返回', () => {
    const single = c({ id: 'a', pinned: true, last_message_at: '2026-12-01T10:00:00.000Z' });
    expect(sortConversations([single])).toEqual([single]);
  });

  it('置顶会话排在普通会话之前', () => {
    const normal = c({ id: 'normal', pinned: false, last_message_at: '2026-12-02T10:00:00.000Z' });
    const pinned = c({ id: 'pinned', pinned: true, last_message_at: '2026-12-01T10:00:00.000Z' });
    expect(sortConversations([normal, pinned]).map((x) => x.id)).toEqual(['pinned', 'normal']);
  });

  it('同一分组内按时间降序', () => {
    const older = c({ id: 'older', last_message_at: '2026-12-01T10:00:00.000Z' });
    const newer = c({ id: 'newer', last_message_at: '2026-12-02T10:00:00.000Z' });
    expect(sortConversations([older, newer]).map((x) => x.id)).toEqual(['newer', 'older']);
  });

  it('时间为空或无效的会话排在同组末尾', () => {
    const noTime = c({ id: 'no-time', last_message_at: null });
    const withTime = c({ id: 'with-time', last_message_at: '2026-12-01T10:00:00.000Z' });
    const invalidTime = c({ id: 'invalid', last_message_at: 'not-a-date' });
    expect(sortConversations([noTime, withTime, invalidTime]).map((x) => x.id)).toEqual([
      'with-time',
      'no-time',
      'invalid',
    ]);
  });

  it('相同时间保持原始相对顺序（稳定）', () => {
    const a = c({ id: 'a', last_message_at: '2026-12-01T10:00:00.000Z' });
    const b = c({ id: 'b', last_message_at: '2026-12-01T10:00:00.000Z' });
    const c3 = c({ id: 'c', last_message_at: '2026-12-01T10:00:00.000Z' });
    expect(sortConversations([a, b, c3]).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('不修改原数组', () => {
    const input = [
      c({ id: 'older', last_message_at: '2026-12-01T10:00:00.000Z' }),
      c({ id: 'newer', last_message_at: '2026-12-02T10:00:00.000Z' }),
    ];
    sortConversations(input);
    expect(input.map((x) => x.id)).toEqual(['older', 'newer']);
  });
});
