/**
 * 会话摘要 UI 视图模型（M1-UI-1 专用）。
 *
 * 与服务端 `ConversationOut` 的对应关系：
 * - `id` / `unread` / `pinned` 直接对应服务端字段；
 * - `last_message_at` 对应服务端 `last_message_at`，允许为空；
 * - `title` 是**展示标题**：单聊时服务端 `title` 为 null，需用对方 display_name 派生，
 *   Mock 阶段直接提供；
 * - `last_message_preview` 是 **UI Mock 字段**：服务端 `last_message.content` 是
 *   E2EE 密文信封，真实接入需解密后才得到明文预览；
 * - `last_message_is_mine` 是 UI 展示辅助字段：真实接入时由 `last_message.sender_id`
 *   与当前用户 id 派生，Mock 阶段直接提供。
 */
export interface ConversationSummary {
  id: string;
  title: string;
  /** 会话类型：direct / group / bot（direct 标题需用对方名称派生）。 */
  type: string;
  last_message_preview: string;
  last_message_at: string | null;
  /** 会话当前最大 seq（用于标记已读）。 */
  last_seq: number;
  unread: number;
  pinned: boolean;
  /** 是否免打扰（免打扰会话不弹系统通知，但仍计入未读）。 */
  muted?: boolean;
  last_message_is_mine: boolean;
}

