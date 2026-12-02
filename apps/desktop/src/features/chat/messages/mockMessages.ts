import type { MessagesByConversation } from './conversationMessages';

/**
 * MOCK DATA（仅用于 M1-UI 本地演示，接入真实后端后应删除本文件及其引用）。
 *
 * 按会话 id 索引；会话 id 与 conversations/mockConversations.ts 保持一致（conv-1 ~ conv-6）。
 * conv-1 保留原 rich demo，覆盖 sent / sending / failed / 重复 client_msg_id（演示去重）。
 * conv-6 为空会话，用于演示空消息状态。
 */

/** 对方用户 id（Mock 固定值）。 */
export const MOCK_OTHER_USER_ID = '00000000-0000-0000-0000-000000000000';

export function buildMockMessagesByConversation(myId: string): MessagesByConversation {
  return {
    'conv-1': [
      {
        id: 'mock-1',
        client_msg_id: null,
        seq: 1,
        sender_id: MOCK_OTHER_USER_ID,
        send_state: 'sent',
        content: '项目组群聊：大家好，欢迎加入。',
        created_at: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'mock-2',
        client_msg_id: null,
        seq: 2,
        sender_id: myId,
        send_state: 'sent',
        content: '你好！',
        created_at: '2026-12-01T10:00:30.000Z',
      },
      {
        id: 'mock-3',
        client_msg_id: null,
        seq: 3,
        sender_id: MOCK_OTHER_USER_ID,
        send_state: 'sent',
        content:
          '这是一条比较长的消息，用来验证气泡对长文本的自动换行、连续多行内容以及深色主题下的可读性。\n这里换了一行。\n这里又换了一行。',
        created_at: '2026-12-01T10:01:00.000Z',
      },
      {
        id: null,
        client_msg_id: 'mock-pending',
        seq: null,
        sender_id: myId,
        send_state: 'sending',
        content: '这条消息正在发送中…（Mock，未真实发送）',
        created_at: '2026-12-01T10:02:00.000Z',
      },
      {
        id: 'mock-5',
        client_msg_id: null,
        seq: 5,
        sender_id: MOCK_OTHER_USER_ID,
        send_state: 'sent',
        content: '收到。',
        created_at: '2026-12-01T10:02:30.000Z',
      },
      {
        id: null,
        client_msg_id: 'mock-failed',
        seq: null,
        sender_id: myId,
        send_state: 'failed',
        content: '这条消息发送失败了。',
        created_at: '2026-12-01T10:03:00.000Z',
      },
      {
        id: null,
        client_msg_id: 'mock-dup',
        seq: null,
        sender_id: myId,
        send_state: 'sending',
        content: '重复演示（本地待发送，不应显示）',
        created_at: '2026-12-01T10:04:00.000Z',
      },
      {
        id: 'mock-8',
        client_msg_id: 'mock-dup',
        seq: 8,
        sender_id: myId,
        send_state: 'sent',
        content: '重复演示（服务端已确认，应显示这条）',
        created_at: '2026-12-01T10:04:01.000Z',
      },
    ],
    'conv-2': [
      {
        id: 'c2-1',
        client_msg_id: null,
        seq: 1,
        sender_id: myId,
        send_state: 'sent',
        content: '李华，明天有空吗？',
        created_at: '2026-12-02T09:10:00.000Z',
      },
      {
        id: 'c2-2',
        client_msg_id: null,
        seq: 2,
        sender_id: MOCK_OTHER_USER_ID,
        send_state: 'sent',
        content: '好的，明天见',
        created_at: '2026-12-02T09:15:00.000Z',
      },
    ],
    'conv-3': [
      {
        id: 'c3-1',
        client_msg_id: null,
        seq: 1,
        sender_id: MOCK_OTHER_USER_ID,
        send_state: 'sent',
        content: 'Composer 组件已经通过评审了。',
        created_at: '2026-12-01T22:30:00.000Z',
      },
      {
        id: 'c3-2',
        client_msg_id: null,
        seq: 2,
        sender_id: MOCK_OTHER_USER_ID,
        send_state: 'sent',
        content: '前端讨论组：下一步接入会话列表。',
        created_at: '2026-12-01T22:40:00.000Z',
      },
    ],
    'conv-4': [
      {
        id: 'c4-1',
        client_msg_id: null,
        seq: 1,
        sender_id: myId,
        send_state: 'sent',
        content: '张伟，文档我发你了。',
        created_at: '2026-12-01T18:00:00.000Z',
      },
      {
        id: 'c4-2',
        client_msg_id: null,
        seq: 2,
        sender_id: MOCK_OTHER_USER_ID,
        send_state: 'sent',
        content: '收到，谢谢',
        created_at: '2026-12-01T18:05:00.000Z',
      },
    ],
    'conv-5': [
      {
        id: 'c5-1',
        client_msg_id: null,
        seq: 1,
        sender_id: myId,
        send_state: 'sent',
        content: '帮我总结一下今天的会议',
        created_at: '2026-12-01T11:20:00.000Z',
      },
      {
        id: 'c5-2',
        client_msg_id: null,
        seq: 2,
        sender_id: MOCK_OTHER_USER_ID,
        send_state: 'sent',
        content: '好的，这是会议纪要……',
        created_at: '2026-12-01T11:21:00.000Z',
      },
    ],
    'conv-6': [],
  };
}
