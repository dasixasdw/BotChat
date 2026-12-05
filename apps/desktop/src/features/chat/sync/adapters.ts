import {
  StorageClientCache,
  type ClientCache,
  type KeyValueStorage,
  type SyncAfterResponse,
  type SyncConversation,
  type SyncConversationBatch,
  type SyncMessage,
  type SyncStateResponse,
  type SyncTransport,
} from '@robochat/client-core';
import type {
  ConversationOut,
  MessageOut,
  SyncAfterOut,
  SyncStateOut,
} from '@robochat/api-client';

import { apiClient } from '../../auth/api';
import type { StorageAdapter } from '../../../shared/platform/types';

/** 把桌面 StorageAdapter（get/set/remove）适配为 client-core 的 KeyValueStorage。 */
export function toKeyValueStorage(storage: StorageAdapter): KeyValueStorage {
  return {
    getItem: (key) => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.remove(key),
  };
}

/** 账号专属同步缓存键。 */
export function userCacheKey(userId: string): string {
  return `botchat.client-core.v1.${userId}`;
}

/** 创建账号专属缓存；userId 为空时返回 null（拒绝恢复旧缓存）。 */
export function createUserScopedCache(
  storage: KeyValueStorage,
  userId: string,
): ClientCache | null {
  if (userId.trim().length === 0) return null;
  return new StorageClientCache(storage, userCacheKey(userId));
}

function toSyncConversation(conversation: ConversationOut): SyncConversation {
  return {
    id: conversation.id,
    last_seq: conversation.last_seq,
    last_read_seq: conversation.last_read_seq,
    unread: conversation.unread,
    pinned: conversation.pinned,
    muted: conversation.muted,
    title: conversation.title,
    type: conversation.type,
    last_message: toSyncLastMessage(conversation.id, conversation.last_message),
    last_message_at: conversation.last_message_at,
  };
}

function toSyncLastMessage(
  conversationId: string,
  lastMessage: ConversationOut['last_message'],
): SyncMessage | null {
  if (lastMessage == null) return null;
  return {
    id: lastMessage.id,
    conversation_id: conversationId,
    seq: lastMessage.seq,
    kind: lastMessage.kind,
    content: lastMessage.content,
    status: lastMessage.status,
    sender_type: lastMessage.sender_type,
    sender_id: lastMessage.sender_id,
    sender: {
      type: lastMessage.sender_type,
      id: lastMessage.sender_id,
      display_name: lastMessage.sender_display_name ?? '',
      avatar_url: lastMessage.sender_avatar_url ?? null,
    },
    created_at: lastMessage.created_at,
  };
}

function toSyncMessage(message: MessageOut): SyncMessage {
  return {
    id: message.id,
    conversation_id: message.conversation_id,
    seq: message.seq,
    kind: message.kind,
    content: message.content,
    status: message.status,
    sender_type: message.sender_type,
    sender_id: message.sender_id,
    sender: {
      type: message.sender_type,
      id: message.sender_id,
      display_name: message.sender_display_name ?? '',
      avatar_url: message.sender_avatar_url ?? null,
    },
    client_msg_id: message.client_msg_id,
    reply_to_message_id: message.reply_to_message_id,
    created_at: message.created_at,
    edited_at: message.edited_at,
    deleted_at: message.deleted_at,
  };
}

function toSyncBatch(
  batch: NonNullable<SyncAfterOut['messages']>[number],
): SyncConversationBatch {
  return {
    conversation_id: batch.conversation_id,
    latest_seq: batch.latest_seq,
    has_more: batch.has_more,
    items: batch.items?.map(toSyncMessage),
  };
}

/** 最小同步 API 接口（默认用全局 apiClient，测试注入 mock）。 */
export interface SyncApiClient {
  syncState(): Promise<SyncStateOut>;
  syncAfter(cursor: string, limit?: number): Promise<SyncAfterOut>;
}

/** 把 api-client 的同步 API 适配为 client-core 的 SyncTransport。 */
export function createSyncTransport(client: SyncApiClient = apiClient): SyncTransport {
  return {
    async state(): Promise<SyncStateResponse> {
      const out = await client.syncState();
      return {
        server_time: out.server_time,
        cursor: out.cursor,
        total: out.total,
        conversations: out.conversations.map(toSyncConversation),
      };
    },
    async after(cursor: string, limit?: number): Promise<SyncAfterResponse> {
      const out = await client.syncAfter(cursor, limit);
      return {
        server_time: out.server_time,
        cursor: out.cursor,
        full_resync_required: out.full_resync_required,
        has_more: out.has_more,
        conversations: out.conversations?.map(toSyncConversation),
        messages: out.messages?.map(toSyncBatch),
      };
    },
  };
}
