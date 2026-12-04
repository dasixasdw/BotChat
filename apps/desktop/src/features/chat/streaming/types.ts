/**
 * Bot 流式草稿（M2-UI-3）类型。
 *
 * 草稿是纯 UI 内存态：不进入消息列表数据模型、sync、缓存或持久化存储。
 * 服务端每次 run 生成唯一 `draft_id`，`run_id` 用于 failed（无 draft_id）时的回退定位。
 */
export type StreamingDraftStatus = 'streaming' | 'failed';

/** 草稿上正在进行的操作（取消 / 重试）；存在时禁用对应控件防止重复提交。 */
export type StreamingDraftPendingAction = 'cancel' | 'retry';

export interface StreamingDraftError {
  code: string;
  message: string;
}

export interface StreamingDraft {
  draft_id: string;
  run_id: string;
  conversation_id: string;
  bot_id: string;
  /** 发送者类型：流式草稿恒为 Bot。 */
  sender_type?: 'bot';
  /**
   * Bot 展示名（`message.delta` 只有 `bot_id`，需从会话成员/资料解析；
   * 缺失时展示层回退为通用「Bot」标识，绝不伪造名称）。
   */
  sender_display_name?: string;
  /** Bot 头像（同上，可为空）。 */
  sender_avatar_url?: string | null;
  /** 按 index 有序的明文片段（临时态，join 后即完整回复）。 */
  chunks: string[];
  status: StreamingDraftStatus;
  error?: StreamingDraftError | null;
  /** 正在进行的操作（取消 / 重试）；undefined 表示无进行中操作。 */
  pendingAction?: StreamingDraftPendingAction;
}

/** 按会话 id 索引的草稿映射。 */
export type DraftsByConversation = Record<string, StreamingDraft[]>;
