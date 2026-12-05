import type { ConversationListOut, ConversationOut } from '@robochat/api-client';

import type { ConversationSummary } from './types';

/**
 * 把服务端 `ConversationOut` + 展示标题映射为 UI 会话摘要。
 * 新建会话尚无消息：preview 为空、未读 0、未置顶、非本人最后一条。
 */
export function toConversationSummary(
  conversation: ConversationOut,
  title: string,
): ConversationSummary {
  return {
    id: conversation.id,
    title,
    type: conversation.type,
    last_message_preview: '',
    last_message_at: conversation.last_message_at ?? null,
    last_seq: conversation.last_seq,
    unread: conversation.unread,
    pinned: conversation.pinned,
    last_message_is_mine: false,
  };
}

/**
 * 按会话 id 幂等加入列表：
 * - 已存在同 id 会话 → 保留原条目（不重复、不覆盖其置顶/未读等状态）；
 * - 不存在 → 追加新会话。
 * 返回新数组，不修改入参。
 */
export function upsertConversation(
  conversations: readonly ConversationSummary[],
  conversation: ConversationSummary,
): ConversationSummary[] {
  if (conversations.some((item) => item.id === conversation.id)) {
    return [...conversations];
  }
  return [...conversations, conversation];
}

/** 更新某会话的标题；标题未变化时返回原数组（避免无意义的重新渲染）。 */
export function updateConversationTitle(
  conversations: ConversationSummary[],
  conversationId: string,
  title: string,
): ConversationSummary[] {
  const index = conversations.findIndex((item) => item.id === conversationId);
  if (index === -1) return conversations;
  const target = conversations[index];
  if (target == null || target.title === title) return conversations;
  const next = conversations.slice();
  next[index] = { ...target, title };
  return next;
}

/** 会话缺省标题（直接会话 title 为 null，用类型占位，不编造联系人名）。 */
export function fallbackTitle(type: string | undefined): string {
  switch (type) {
    case 'direct':
      return '单聊';
    case 'group':
      return '群聊';
    case 'bot':
      return 'Bot 会话';
    default:
      return '会话';
  }
}

/** 最后一条消息预览：正文是密文，不解密、不当作明文展示。 */
export function previewOf(lastMessage: { status?: string } | null | undefined): string {
  if (lastMessage == null) return '';
  if (lastMessage.status === 'recalled') return '[消息已撤回]';
  return '[加密消息]';
}

/** 把服务端会话（列表返回）映射为 UI 会话摘要。 */
export function toConversationSummaryFromList(
  conversation: ConversationOut,
  currentUserId: string,
): ConversationSummary {
  return {
    id: conversation.id,
    title: conversation.title ?? fallbackTitle(conversation.type),
    type: conversation.type,
    last_message_preview: previewOf(conversation.last_message),
    last_message_at: conversation.last_message_at ?? null,
    last_seq: conversation.last_seq,
    unread: conversation.unread,
    pinned: conversation.pinned,
    last_message_is_mine: conversation.last_message?.sender_id === currentUserId,
  };
}

/** 把会话列表响应映射为 UI 会话摘要数组。 */
export function mapConversationList(
  data: ConversationListOut,
  currentUserId: string,
): ConversationSummary[] {
  return data.items.map((conversation) => toConversationSummaryFromList(conversation, currentUserId));
}
