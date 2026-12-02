import type { ConversationSummary } from './types';

/** 把 ISO 时间字符串转成毫秒时间戳；为空/无效返回 null。 */
function toTimestamp(iso: string | null): number | null {
  if (iso == null || iso === '') return null;
  const timestamp = new Date(iso).getTime();
  return Number.isNaN(timestamp) ? null : timestamp;
}

/**
 * 会话排序（纯函数）：
 * 1. 置顶会话排在普通会话之前；
 * 2. 同一分组内按 `last_message_at` 降序；
 * 3. 时间为空/无效的会话排在同组末尾，并保持原相对顺序；
 * 4. 时间相同时保持原始相对顺序（稳定）。
 *
 * 不修改传入数组，返回新数组。
 */
export function sortConversations<T extends ConversationSummary>(conversations: readonly T[]): T[] {
  return [...conversations].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;

    const at = toTimestamp(a.last_message_at);
    const bt = toTimestamp(b.last_message_at);
    if (at !== null && bt !== null) return bt - at; // 都有效：降序
    if (at !== null) return -1; // 仅 a 有效：a 在前
    if (bt !== null) return 1; // 仅 b 有效：b 在前
    return 0; // 都无效：保持稳定
  });
}
