import type { ConversationSummary } from './types';

/**
 * MOCK DATA（仅用于 M1-UI-1 本地演示，接入真实后端后应删除本文件及其引用）。
 *
 * 覆盖：置顶、普通单聊、群聊、Bot 会话、未读 0 / >0 / 99+、自己/对方最后一条、
 * 时间为空。
 */

export const mockConversations: ConversationSummary[] = [
  {
    id: 'conv-1',
    type: 'group',
    title: '项目组群聊',
    last_seq: 10,
    last_message_preview: '小明：本周五前提交设计稿',
    last_message_at: '2026-12-02T09:30:00.000Z',
    unread: 5,
    pinned: true,
    last_message_is_mine: false,
  },
  {
    id: 'conv-2',
    type: 'direct',
    title: '李华',
    last_seq: 5,
    last_message_preview: '好的，明天见',
    last_message_at: '2026-12-02T09:15:00.000Z',
    unread: 0,
    pinned: false,
    last_message_is_mine: true,
  },
  {
    id: 'conv-3',
    type: 'group',
    title: '前端讨论组',
    last_seq: 120,
    last_message_preview: '王芳：Composer 已通过评审',
    last_message_at: '2026-12-01T22:40:00.000Z',
    unread: 120,
    pinned: false,
    last_message_is_mine: false,
  },
  {
    id: 'conv-4',
    type: 'direct',
    title: '张伟',
    last_seq: 3,
    last_message_preview: '收到，谢谢',
    last_message_at: '2026-12-01T18:05:00.000Z',
    unread: 0,
    pinned: false,
    last_message_is_mine: false,
  },
  {
    id: 'conv-5',
    type: 'bot',
    title: '会议助手',
    last_seq: 2,
    last_message_preview: '帮我总结一下今天的会议',
    last_message_at: '2026-12-01T11:20:00.000Z',
    unread: 0,
    pinned: false,
    last_message_is_mine: true,
  },
  {
    id: 'conv-6',
    type: 'direct',
    title: '陈静',
    last_seq: 1,
    last_message_preview: '[图片]',
    last_message_at: null,
    unread: 2,
    pinned: false,
    last_message_is_mine: false,
  },
];

/** 会话列表加载状态。 */
export type ConversationLoadStatus = 'loading' | 'success' | 'error';

/**
 * 模拟异步加载会话列表（约 400ms 延迟）。
 * 默认成功返回 mockConversations；shouldFail 为 true 时确定性失败。
 */
export function loadMockConversations(
  options: { shouldFail?: boolean } = {},
): Promise<ConversationSummary[]> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (options.shouldFail) reject(new Error('模拟加载会话列表失败'));
      else resolve(mockConversations);
    }, 400);
  });
}
