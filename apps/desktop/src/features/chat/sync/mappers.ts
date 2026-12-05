import type { SyncConversation, SyncMessage } from '@robochat/client-core';

import { fallbackTitle, previewOf } from '../conversations/conversationMappers';
import type { ConversationSummary } from '../conversations/types';
import type { ChatMessage } from '../messages/types';

/**
 * 把 client-core 的同步会话元数据映射为 UI 会话摘要。
 * 标题用服务端 title，缺省时按 type 兜底；预览用 last_message 生成（密文占位）。
 */
export function mapSyncConversationToSummary(sync: SyncConversation): ConversationSummary {
  return {
    id: sync.id,
    title: sync.title ?? fallbackTitle(sync.type),
    type: sync.type ?? '',
    last_message_preview: previewOf(sync.last_message),
    last_message_at: sync.last_message_at ?? null,
    last_seq: sync.last_seq ?? 0,
    unread: sync.unread ?? 0,
    pinned: sync.pinned ?? false,
    muted: sync.muted ?? false,
    last_message_is_mine: false,
  };
}

/**
 * 把 client-core 的同步消息映射为 UI 消息。
 * content 是密文信封：撤回消息直接给占位；否则进入「待解密」状态，
 * 由上层异步解密后替换为明文（解密失败给「无法解密」占位，绝不展示密文）。
 */
export function mapSyncMessageToChatMessage(sync: SyncMessage): ChatMessage {
  const base = {
    id: sync.id,
    client_msg_id: sync.client_msg_id ?? null,
    seq: sync.seq,
    sender_id: sync.sender_id ?? sync.sender?.id ?? '',
    sender_type: sync.sender_type ?? sync.sender?.type,
    sender_display_name: sync.sender?.display_name,
    sender_avatar_url: sync.sender?.avatar_url ?? null,
    send_state: 'sent' as const,
    created_at: sync.created_at ?? '',
    status: sync.status ?? 'active',
  };

  if (sync.status === 'recalled') {
    return { ...base, content: '[消息已撤回]', decrypt_state: 'decrypted' };
  }
  if (sync.content != null && typeof sync.content === 'object') {
    return { ...base, content: '[加密消息]', ciphertext: sync.content, decrypt_state: 'pending' };
  }
  return { ...base, content: '', decrypt_state: 'decrypted' };
}

