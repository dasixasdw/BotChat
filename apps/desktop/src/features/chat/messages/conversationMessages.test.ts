import { describe, expect, it } from 'vitest';

import {
  ackMessage,
  appendMessageToConversation,
  getMessagesForConversation,
  prependHistoryMessages,
  updateMessageDecrypt,
  updateMessageFileByClientId,
  updateMessageSendState,
} from './conversationMessages';
import { buildMockMessagesByConversation } from './mockMessages';
import type { ChatMessage } from './types';

function msg(partial: Partial<ChatMessage>): ChatMessage {
  return {
    content: 'hi',
    sender_id: 'me',
    send_state: 'sent',
    created_at: '2026-12-01T10:00:00.000Z',
    ...partial,
  };
}

describe('buildMockMessagesByConversation', () => {
  it('为多个会话生成独立消息数组', () => {
    const map = buildMockMessagesByConversation('me');
    expect(Object.keys(map).sort()).toEqual([
      'conv-1',
      'conv-2',
      'conv-3',
      'conv-4',
      'conv-5',
      'conv-6',
    ]);
  });

  it('不同会话的初始消息可以区分', () => {
    const map = buildMockMessagesByConversation('me');
    const conv1 = getMessagesForConversation(map, 'conv-1');
    const conv2 = getMessagesForConversation(map, 'conv-2');
    expect(conv1.length).toBeGreaterThan(0);
    expect(conv2.length).toBeGreaterThan(0);
    expect(conv1[0]?.content).not.toBe(conv2[0]?.content);
  });

  it('空会话的消息数组为空', () => {
    const map = buildMockMessagesByConversation('me');
    expect(getMessagesForConversation(map, 'conv-6')).toEqual([]);
  });
});

describe('getMessagesForConversation', () => {
  const map = buildMockMessagesByConversation('me');

  it('未选中会话（null）返回空数组', () => {
    expect(getMessagesForConversation(map, null)).toEqual([]);
  });

  it('未知会话返回空数组', () => {
    expect(getMessagesForConversation(map, 'unknown-id')).toEqual([]);
  });

  it('已存在的会话返回非空消息数组', () => {
    expect(getMessagesForConversation(map, 'conv-2').length).toBeGreaterThan(0);
  });
});

describe('appendMessageToConversation', () => {
  const map = buildMockMessagesByConversation('me');

  it('向某会话追加消息不影响其他会话', () => {
    const before = getMessagesForConversation(map, 'conv-2').length;
    const result = appendMessageToConversation(map, 'conv-2', msg({ content: '新消息' }));
    expect(getMessagesForConversation(result, 'conv-2').length).toBe(before + 1);
    expect(getMessagesForConversation(result, 'conv-3')).toBe(getMessagesForConversation(map, 'conv-3'));
  });

  it('不修改原映射', () => {
    const before = getMessagesForConversation(map, 'conv-2').length;
    appendMessageToConversation(map, 'conv-2', msg({ content: 'x' }));
    expect(getMessagesForConversation(map, 'conv-2').length).toBe(before);
  });

  it('向空会话追加消息只写该会话', () => {
    const result = appendMessageToConversation(map, 'conv-6', msg({ content: '第一条' }));
    expect(getMessagesForConversation(result, 'conv-6').length).toBe(1);
    expect(getMessagesForConversation(result, 'conv-6')[0]?.content).toBe('第一条');
    expect(getMessagesForConversation(result, 'conv-1').length).toBe(
      getMessagesForConversation(map, 'conv-1').length,
    );
  });
});

describe('updateMessageSendState', () => {
  it('能正确更新指定会话中的指定消息', () => {
    const map = buildMockMessagesByConversation('me');
    const result = updateMessageSendState(map, 'conv-1', 'mock-failed', 'sending');
    const updated = getMessagesForConversation(result, 'conv-1').find(
      (m) => m.client_msg_id === 'mock-failed',
    );
    expect(updated?.send_state).toBe('sending');
  });

  it('不影响其他会话', () => {
    const map = buildMockMessagesByConversation('me');
    const result = updateMessageSendState(map, 'conv-1', 'mock-failed', 'sending');
    expect(getMessagesForConversation(result, 'conv-2')).toBe(getMessagesForConversation(map, 'conv-2'));
  });

  it('不影响同一会话中的其他消息', () => {
    const map = buildMockMessagesByConversation('me');
    const before = getMessagesForConversation(map, 'conv-1');
    const result = updateMessageSendState(map, 'conv-1', 'mock-failed', 'sending');
    const after = getMessagesForConversation(result, 'conv-1');
    expect(after.length).toBe(before.length);
    const targetIndex = before.findIndex((m) => m.client_msg_id === 'mock-failed');
    before.forEach((message, i) => {
      if (i !== targetIndex) expect(after[i]).toBe(message);
    });
  });

  it('不修改原映射及原消息对象', () => {
    const map = buildMockMessagesByConversation('me');
    const target = getMessagesForConversation(map, 'conv-1').find(
      (m) => m.client_msg_id === 'mock-failed',
    );
    updateMessageSendState(map, 'conv-1', 'mock-failed', 'sending');
    expect(target?.send_state).toBe('failed');
    expect(
      getMessagesForConversation(map, 'conv-1').find((m) => m.client_msg_id === 'mock-failed')
        ?.send_state,
    ).toBe('failed');
  });

  it('会话不存在时返回原映射', () => {
    const map = buildMockMessagesByConversation('me');
    const result = updateMessageSendState(map, 'unknown-conv', 'mock-failed', 'sending');
    expect(result).toBe(map);
  });

  it('消息不存在时返回原映射', () => {
    const map = buildMockMessagesByConversation('me');
    const result = updateMessageSendState(map, 'conv-1', 'unknown-msg', 'sending');
    expect(result).toBe(map);
  });

  it('使用同一 client_msg_id 更新状态后不产生重复消息', () => {
    const map = buildMockMessagesByConversation('me');
    const before = getMessagesForConversation(map, 'conv-1').length;
    const result = updateMessageSendState(map, 'conv-1', 'mock-failed', 'sending');
    expect(getMessagesForConversation(result, 'conv-1').length).toBe(before);
  });
});

describe('ackMessage', () => {
  it('按 client_msg_id 标记为 sent 并回填 id/seq/时间', () => {
    const map = {
      c1: [msg({ client_msg_id: 'cmsg-1', send_state: 'sending', id: null, seq: null })],
    };
    const result = ackMessage(map, 'c1', 'cmsg-1', {
      id: 'm1',
      seq: 3,
      created_at: '2026-12-02T10:00:00.000Z',
    });
    const updated = result.c1?.[0];
    expect(updated?.send_state).toBe('sent');
    expect(updated?.id).toBe('m1');
    expect(updated?.seq).toBe(3);
    expect(updated?.created_at).toBe('2026-12-02T10:00:00.000Z');
  });

  it('消息不存在时返回原映射', () => {
    const map = { c1: [msg({ client_msg_id: 'a' })] };
    expect(ackMessage(map, 'c1', 'unknown', { id: 'm1', seq: 1, created_at: 'x' })).toBe(map);
  });
});

describe('updateMessageDecrypt', () => {
  it('按 id 更新解密结果', () => {
    const map = {
      c1: [msg({ id: 'm1', content: '[加密消息]', decrypt_state: 'pending' })],
    };
    const result = updateMessageDecrypt(map, 'c1', 'm1', '明文', 'decrypted');
    expect(result.c1?.[0]?.content).toBe('明文');
    expect(result.c1?.[0]?.decrypt_state).toBe('decrypted');
  });

  it('消息不存在时返回原映射', () => {
    const map = { c1: [msg({ id: 'm1' })] };
    expect(updateMessageDecrypt(map, 'c1', 'unknown', 'x', 'failed')).toBe(map);
  });
});

describe('prependHistoryMessages', () => {
  it('把更早消息前置并按 seq 排序', () => {
    const map = {
      c1: [msg({ id: 'm3', seq: 3 }), msg({ id: 'm2', seq: 2 })],
    };
    const older = [msg({ id: 'm1', seq: 1 })];
    const result = prependHistoryMessages(map, 'c1', older);
    expect(result.c1?.map((m) => m.seq)).toEqual([1, 2, 3]);
  });

  it('重复 id 去重', () => {
    const map = { c1: [msg({ id: 'm2', seq: 2 })] };
    const older = [msg({ id: 'm2', seq: 2 }), msg({ id: 'm1', seq: 1 })];
    const result = prependHistoryMessages(map, 'c1', older);
    expect(result.c1).toHaveLength(2);
    expect(result.c1?.map((m) => m.seq)).toEqual([1, 2]);
  });

  it('保留本地无 seq 的 sending/failed 消息（排最后）', () => {
    const map = {
      c1: [
        msg({ id: 'm2', seq: 2 }),
        msg({ client_msg_id: 'sending-1', seq: null, send_state: 'sending' }),
      ],
    };
    const older = [msg({ id: 'm1', seq: 1 })];
    const result = prependHistoryMessages(map, 'c1', older);
    expect(result.c1?.map((m) => m.seq)).toEqual([1, 2, null]);
    expect(result.c1?.[2]?.send_state).toBe('sending');
  });
});

describe('updateMessageFileByClientId（M3-FILES-CHAT-12）', () => {
  it('按 client_msg_id 回填文件元数据，发送者可直接下载', () => {
    const map = {
      c1: [msg({ client_msg_id: 'cm-1', kind: 'file', content: 'a.pdf', file: undefined })],
    };
    const file = {
      fileId: 'file-1',
      name: 'a.pdf',
      size: 3,
      mime: 'application/pdf',
      keyB64: 'k',
      ivB64: 'i',
      sha256: 's',
    };
    const next = updateMessageFileByClientId(map, 'c1', 'cm-1', file);
    expect(next.c1?.[0]?.file).toEqual(file);
    expect(next.c1?.[0]?.kind).toBe('file');
    expect(next.c1?.[0]?.content).toBe('a.pdf');
    // 不可变：原映射不变
    expect(map.c1[0]?.file).toBeUndefined();
  });

  it('找不到 client_msg_id 时原样返回', () => {
    const map = { c1: [msg({ client_msg_id: 'other' })] };
    const file = {
      fileId: 'f',
      name: 'a.pdf',
      size: 1,
      mime: 'application/pdf',
      keyB64: 'k',
      ivB64: 'i',
    };
    expect(updateMessageFileByClientId(map, 'c1', 'missing', file)).toBe(map);
  });
});
