/** 平台无关的同步数据模型。REST 与 WS 消息均可直接赋给该结构。 */

export interface SyncMessage {
  id: string;
  conversation_id: string;
  seq: number;
  kind?: string;
  content?: unknown;
  status?: string;
  sender_type?: string;
  sender_id?: string;
  sender?: {
    type: string;
    id: string;
    display_name: string;
    avatar_url?: string | null;
  };
  client_msg_id?: string | null;
  reply_to_message_id?: string | null;
  created_at?: string;
  edited_at?: string | null;
  deleted_at?: string | null;
}

export interface SyncConversation {
  id: string;
  last_seq: number;
  last_read_seq?: number;
  unread?: number;
  pinned?: boolean;
  muted?: boolean;
  title?: string | null;
  /** 会话类型：direct / group / bot（UI 标题兜底用，旧缓存可能缺失）。 */
  type?: string;
  /** 最后一条消息摘要（UI 预览用，旧缓存可能缺失）。 */
  last_message?: SyncMessage | null;
  last_message_at?: string | null;
  updated_at?: string;
}

export interface SyncStateResponse {
  server_time: string;
  cursor: string;
  conversations: SyncConversation[];
  total: number;
}

export interface SyncConversationBatch {
  conversation_id: string;
  items?: SyncMessage[];
  has_more?: boolean;
  latest_seq: number;
}

export interface SyncAfterResponse {
  server_time: string;
  cursor: string;
  full_resync_required?: boolean;
  has_more?: boolean;
  conversations?: SyncConversation[];
  messages?: SyncConversationBatch[];
}

export interface MessageAck {
  client_msg_id: string;
  message_id: string;
  seq: number;
  created_at: string;
  duplicate?: boolean;
}
