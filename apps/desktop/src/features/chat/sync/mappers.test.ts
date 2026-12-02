import { describe, expect, it } from 'vitest';

import { mapSyncConversationToSummary, mapSyncMessageToChatMessage } from './mappers';

describe('mapSyncConversationToSummary', () => {
  it('映射 id/title/unread/pinned', () => {
    const s = mapSyncConversationToSummary({
      id: 'c1',
      title: '项目组',
      last_seq: 3,
      unread: 5,
      pinned: true,
    });
    expect(s.id).toBe('c1');
    expect(s.title).toBe('项目组');
    expect(s.unread).toBe(5);
    expect(s.pinned).toBe(true);
  });

  it('direct + title=null → 单聊', () => {
    expect(
      mapSyncConversationToSummary({ id: 'c1', last_seq: 0, type: 'direct', title: null }).title,
    ).toBe('单聊');
  });

  it('group + title=null → 群聊', () => {
    expect(
      mapSyncConversationToSummary({ id: 'c1', last_seq: 0, type: 'group', title: null }).title,
    ).toBe('群聊');
  });

  it('bot + title=null → Bot 会话', () => {
    expect(
      mapSyncConversationToSummary({ id: 'c1', last_seq: 0, type: 'bot', title: null }).title,
    ).toBe('Bot 会话');
  });

  it('服务端 title 非空时优先', () => {
    expect(
      mapSyncConversationToSummary({ id: 'c1', last_seq: 0, type: 'direct', title: '自定义' }).title,
    ).toBe('自定义');
  });

  it('有 last_message 且非撤回时预览为加密占位', () => {
    const s = mapSyncConversationToSummary({
      id: 'c1',
      last_seq: 1,
      last_message: { id: 'm1', conversation_id: 'c1', seq: 1, status: 'active' },
    });
    expect(s.last_message_preview).toBe('[加密消息]');
  });

  it('没有 last_message 时预览为空', () => {
    expect(mapSyncConversationToSummary({ id: 'c1', last_seq: 0 }).last_message_preview).toBe('');
  });

  it('recalled 消息显示撤回占位', () => {
    const s = mapSyncConversationToSummary({
      id: 'c1',
      last_seq: 1,
      last_message: { id: 'm1', conversation_id: 'c1', seq: 1, status: 'recalled' },
    });
    expect(s.last_message_preview).toBe('[消息已撤回]');
  });

  it('密文内容不泄露（预览仍为占位）', () => {
    const s = mapSyncConversationToSummary({
      id: 'c1',
      last_seq: 1,
      last_message: { id: 'm1', conversation_id: 'c1', seq: 1, status: 'active', content: { body: 'CIPHERTEXT' } },
    });
    expect(s.last_message_preview).toBe('[加密消息]');
  });

  it('旧缓存缺少 type/last_message 时安全恢复', () => {
    const s = mapSyncConversationToSummary({ id: 'c1', last_seq: 0 });
    expect(s.title).toBe('会话');
    expect(s.last_message_preview).toBe('');
  });
});

describe('mapSyncMessageToChatMessage', () => {
  it('密文内容使用占位而非密文', () => {
    const m = mapSyncMessageToChatMessage({
      id: 'm1',
      conversation_id: 'c1',
      seq: 1,
      content: { v: 1, alg: 'ML-KEM-768', body: {} },
      sender_id: 'u1',
      created_at: '2026-12-02T10:00:00.000Z',
    });
    expect(m.content).toBe('[加密消息]');
  });

  it('映射 id/seq/sender_id/send_state/created_at', () => {
    const m = mapSyncMessageToChatMessage({
      id: 'm1',
      conversation_id: 'c1',
      seq: 2,
      sender_id: 'u1',
      created_at: '2026-12-02T10:00:00.000Z',
      client_msg_id: 'cmsg-1',
    });
    expect(m.id).toBe('m1');
    expect(m.seq).toBe(2);
    expect(m.sender_id).toBe('u1');
    expect(m.send_state).toBe('sent');
    expect(m.client_msg_id).toBe('cmsg-1');
  });

  it('撤回消息映射为撤回占位，不进入待解密', () => {
    const m = mapSyncMessageToChatMessage({
      id: 'm1',
      conversation_id: 'c1',
      seq: 1,
      status: 'recalled',
      content: {},
      sender_id: 'u1',
      created_at: '2026-12-02T10:00:00.000Z',
    });
    expect(m.content).toBe('[消息已撤回]');
    expect(m.decrypt_state).toBe('decrypted');
    expect(m.ciphertext).toBeUndefined();
  });
});
