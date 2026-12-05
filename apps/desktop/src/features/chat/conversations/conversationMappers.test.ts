import type { ConversationListOut, ConversationOut } from '@robochat/api-client';
import { describe, expect, it } from 'vitest';

import {
  mapConversationList,
  toConversationSummary,
  toConversationSummaryFromList,
  updateConversationTitle,
  upsertConversation,
} from './conversationMappers';
import type { ConversationSummary } from './types';

function conversation(partial: Partial<ConversationOut>): ConversationOut {
  return {
    id: 'conv-1',
    type: 'direct',
    title: null,
    avatar_url: null,
    owner_id: null,
    last_seq: 0,
    last_read_seq: 0,
    created_at: '2026-12-02T10:00:00.000Z',
    updated_at: '2026-12-02T10:00:00.000Z',
    unread: 0,
    my_role: 'member',
    pinned: false,
    muted: false,
    last_message: null,
    last_message_at: null,
    ...partial,
  };
}

describe('toConversationSummary', () => {
  it('映射 id 与展示标题', () => {
    const summary = toConversationSummary(conversation({ id: 'c1' }), '张三');
    expect(summary.id).toBe('c1');
    expect(summary.title).toBe('张三');
  });

  it('新建会话预览为空、未读 0、未置顶、非本人', () => {
    const summary = toConversationSummary(conversation({}), '张三');
    expect(summary.last_message_preview).toBe('');
    expect(summary.unread).toBe(0);
    expect(summary.pinned).toBe(false);
    expect(summary.last_message_is_mine).toBe(false);
  });

  it('last_message_at 为 null 时映射为 null', () => {
    const summary = toConversationSummary(conversation({ last_message_at: null }), '张三');
    expect(summary.last_message_at).toBeNull();
  });
});

function summary(partial: Partial<ConversationSummary> & { id: string }): ConversationSummary {
  return {
    title: '会话',
    type: 'direct',
    last_message_preview: '',
    last_message_at: null,
    last_seq: 0,
    unread: 0,
    pinned: false,
    last_message_is_mine: false,
    ...partial,
  };
}

describe('upsertConversation', () => {
  const pinnedExisting = summary({ id: 'c1', pinned: true, unread: 5 });
  const other = summary({ id: 'c2' });
  const list = [pinnedExisting, other];

  it('第一次创建会话加入列表', () => {
    const result = upsertConversation(list, summary({ id: 'c3' }));
    expect(result.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
  });

  it('再次返回相同 id 不产生重复项', () => {
    const result = upsertConversation(list, summary({ id: 'c1', pinned: false, unread: 0 }));
    expect(result.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(result.filter((c) => c.id === 'c1')).toHaveLength(1);
  });

  it('已存在会话保持原状态（不覆盖置顶/未读）', () => {
    const result = upsertConversation(list, summary({ id: 'c1', pinned: false, unread: 0 }));
    const c1 = result.find((c) => c.id === 'c1');
    expect(c1?.pinned).toBe(true);
    expect(c1?.unread).toBe(5);
  });

  it('不修改原数组', () => {
    const before = list.map((c) => c.id);
    upsertConversation(list, summary({ id: 'c3' }));
    expect(list.map((c) => c.id)).toEqual(before);
  });
});

type LastMessage = NonNullable<ConversationOut['last_message']>;

function lastMessage(partial: Partial<LastMessage> = {}): LastMessage {
  return {
    id: 'm1',
    seq: 1,
    sender_type: 'user',
    sender_id: 'other-user',
    sender_display_name: '对方',
    sender_avatar_url: null,
    kind: 'text',
    content: { v: 1, alg: 'ML-KEM-768', body: {}, keys: {} },
    status: 'active',
    created_at: '2026-12-02T10:00:00.000Z',
    ...partial,
  };
}

describe('toConversationSummaryFromList', () => {
  it('使用非空标题', () => {
    const s = toConversationSummaryFromList(conversation({ title: '项目组' }), 'me');
    expect(s.title).toBe('项目组');
  });

  it('标题为空时用类型占位', () => {
    expect(toConversationSummaryFromList(conversation({ title: null, type: 'direct' }), 'me').title).toBe(
      '单聊',
    );
    expect(toConversationSummaryFromList(conversation({ title: null, type: 'group' }), 'me').title).toBe(
      '群聊',
    );
  });

  it('密文 last_message 使用占位而非密文', () => {
    const s = toConversationSummaryFromList(
      conversation({ last_message: lastMessage() }),
      'me',
    );
    expect(s.last_message_preview).toBe('[加密消息]');
  });

  it('撤回消息使用撤回占位', () => {
    const s = toConversationSummaryFromList(
      conversation({ last_message: lastMessage({ status: 'recalled' }) }),
      'me',
    );
    expect(s.last_message_preview).toBe('[消息已撤回]');
  });

  it('无最后一条消息时预览为空', () => {
    const s = toConversationSummaryFromList(conversation({ last_message: null }), 'me');
    expect(s.last_message_preview).toBe('');
  });

  it('根据 sender_id 判断最后一条是否本人发送', () => {
    expect(
      toConversationSummaryFromList(conversation({ last_message: lastMessage({ sender_id: 'me' }) }), 'me')
        .last_message_is_mine,
    ).toBe(true);
    expect(
      toConversationSummaryFromList(
        conversation({ last_message: lastMessage({ sender_id: 'other' }) }),
        'me',
      ).last_message_is_mine,
    ).toBe(false);
  });

  it('映射置顶与未读数量', () => {
    const s = toConversationSummaryFromList(conversation({ pinned: true, unread: 5 }), 'me');
    expect(s.pinned).toBe(true);
    expect(s.unread).toBe(5);
  });
});

describe('mapConversationList', () => {
  it('成功映射多个会话', () => {
    const data: ConversationListOut = {
      total: 2,
      items: [
        conversation({ id: 'c1', title: '项目组', unread: 2 }),
        conversation({ id: 'c2', title: null, type: 'direct', pinned: true }),
      ],
    };
    const result = mapConversationList(data, 'me');
    expect(result).toHaveLength(2);
    expect(result[0]?.id).toBe('c1');
    expect(result[0]?.title).toBe('项目组');
    expect(result[1]?.title).toBe('单聊');
  });

  it('空列表返回空数组', () => {
    expect(mapConversationList({ total: 0, items: [] }, 'me')).toEqual([]);
  });
});

describe('updateConversationTitle', () => {
  it('更新指定会话标题', () => {
    const list = [summary({ id: 'c1', title: '单聊', type: 'direct' })];
    const result = updateConversationTitle(list, 'c1', 'Alice');
    expect(result[0]?.title).toBe('Alice');
  });

  it('标题未变化时返回原数组', () => {
    const list = [summary({ id: 'c1', title: '单聊', type: 'direct' })];
    expect(updateConversationTitle(list, 'c1', '单聊')).toBe(list);
  });

  it('会话不存在时返回原数组', () => {
    const list = [summary({ id: 'c1' })];
    expect(updateConversationTitle(list, 'unknown', 'x')).toBe(list);
  });
});
