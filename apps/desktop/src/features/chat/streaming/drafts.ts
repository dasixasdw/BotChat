/**
 * Bot 流式草稿 reducer 与 store（M2-UI-3）。
 *
 * - reducer 为纯函数：不修改入参，返回新映射；
 * - 草稿仅存在于 UI 内存态（zustand store），不进 sync / 缓存 / 持久化；
 * - `draft_id` 是归并键；`message.failed` 无 `draft_id` 时按 `run_id` 回退定位。
 */
import { create } from 'zustand';
import type { MessageDeltaData, MessageFailedData } from '@robochat/ws-protocol';

import type {
  DraftsByConversation,
  StreamingDraft,
  StreamingDraftError,
  StreamingDraftPendingAction,
} from './types';

/** 读取某个会话的草稿；未选中或未知会话返回空数组。 */
export function getDraftsForConversation(
  map: DraftsByConversation,
  conversationId: string | null,
): StreamingDraft[] {
  if (conversationId == null) return [];
  return map[conversationId] ?? [];
}

/** 追加给草稿的 Bot 身份提示（`message.delta` 只有 `bot_id`，由上层解析后传入）。 */
export interface BotIdentityHint {
  display_name?: string;
  avatar_url?: string | null;
}

/** 按 draft_id 追加（或创建）草稿；chunk 按 index 落位，重复 index 忽略。 */
export function upsertDraftFromDelta(
  map: DraftsByConversation,
  delta: MessageDeltaData,
  botIdentity?: BotIdentityHint,
): DraftsByConversation {
  // 同一 run 重跑时 draft_id 会变化：先清掉同 run_id 的旧草稿（重试前遗留的 failed 草稿）
  const drafts = (map[delta.conversation_id] ?? []).filter(
    (draft) => draft.run_id !== delta.run_id || draft.draft_id === delta.draft_id,
  );
  const index = drafts.findIndex((draft) => draft.draft_id === delta.draft_id);

  if (index === -1) {
    const chunks: string[] = [];
    chunks[delta.index] = delta.chunk;
    const draft: StreamingDraft = {
      draft_id: delta.draft_id,
      run_id: delta.run_id,
      conversation_id: delta.conversation_id,
      bot_id: delta.bot_id,
      chunks,
      status: 'streaming',
      sender_type: 'bot',
      sender_display_name: botIdentity?.display_name,
      sender_avatar_url: botIdentity?.avatar_url ?? null,
    };
    return { ...map, [delta.conversation_id]: [...drafts, draft] };
  }

  const target = drafts[index];
  if (target == null) return map;
  if (target.chunks[delta.index] !== undefined) return map; // 重复 index 忽略

  const nextChunks = target.chunks.slice();
  nextChunks[delta.index] = delta.chunk;
  const nextDrafts = drafts.slice();
  nextDrafts[index] = {
    ...target,
    chunks: nextChunks,
    sender_display_name: botIdentity?.display_name ?? target.sender_display_name,
    sender_avatar_url: botIdentity?.avatar_url ?? target.sender_avatar_url ?? null,
  };
  return { ...map, [delta.conversation_id]: nextDrafts };
}

/** 标记草稿失败：优先按 draft_id，缺失时按 run_id 回退；无匹配则 no-op。 */
export function failDraft(
  map: DraftsByConversation,
  failed: MessageFailedData,
): DraftsByConversation {
  const drafts = map[failed.conversation_id];
  if (drafts == null) return map;

  const index =
    failed.draft_id != null
      ? drafts.findIndex((draft) => draft.draft_id === failed.draft_id)
      : drafts.findIndex((draft) => draft.run_id === failed.run_id);
  if (index === -1) return map;

  const target = drafts[index];
  if (target == null) return map;
  const nextDrafts = drafts.slice();
  nextDrafts[index] = {
    ...target,
    status: 'failed',
    error: { code: failed.error.code, message: failed.error.message },
  };
  return { ...map, [failed.conversation_id]: nextDrafts };
}

/** 按 draft_id 移除草稿（draft_id 全局唯一）；无匹配则 no-op。 */
export function removeDraft(map: DraftsByConversation, draftId: string): DraftsByConversation {
  let changed = false;
  const next: DraftsByConversation = {};
  for (const [conversationId, drafts] of Object.entries(map)) {
    const filtered = drafts.filter((draft) => draft.draft_id !== draftId);
    if (filtered.length !== drafts.length) changed = true;
    next[conversationId] = filtered;
  }
  return changed ? next : map;
}

/** 按 run_id 移除草稿（取消收尾 / 重试重跑时清理旧草稿）；无匹配则 no-op。 */
export function removeDraftByRunId(
  map: DraftsByConversation,
  runId: string,
): DraftsByConversation {
  let changed = false;
  const next: DraftsByConversation = {};
  for (const [conversationId, drafts] of Object.entries(map)) {
    const filtered = drafts.filter((draft) => draft.run_id !== runId);
    if (filtered.length !== drafts.length) changed = true;
    next[conversationId] = filtered;
  }
  return changed ? next : map;
}

/** 按 run_id 设置进行中的操作（cancel/retry），用于 loading/disabled 与防重复点击。 */
export function setDraftPending(
  map: DraftsByConversation,
  runId: string,
  action: StreamingDraftPendingAction,
): DraftsByConversation {
  const next: DraftsByConversation = { ...map };
  for (const [conversationId, drafts] of Object.entries(map)) {
    const idx = drafts.findIndex((draft) => draft.run_id === runId);
    if (idx === -1) continue;
    const target = drafts[idx];
    if (target == null) continue;
    const nextDrafts = drafts.slice();
    nextDrafts[idx] = { ...target, pendingAction: action };
    next[conversationId] = nextDrafts;
  }
  return next;
}

/** 按 run_id 清除进行中的操作（取消/重试被拒绝或完成时）。 */
export function clearDraftPending(
  map: DraftsByConversation,
  runId: string,
): DraftsByConversation {
  const next: DraftsByConversation = { ...map };
  for (const [conversationId, drafts] of Object.entries(map)) {
    const idx = drafts.findIndex((draft) => draft.run_id === runId);
    if (idx === -1) continue;
    const target = drafts[idx];
    if (target == null) continue;
    const nextDrafts = drafts.slice();
    nextDrafts[idx] = { ...target, pendingAction: undefined };
    next[conversationId] = nextDrafts;
  }
  return next;
}

/** 按 run_id 标记失败并记录 error（重试被服务端拒绝时用）。 */
export function failDraftByRunId(
  map: DraftsByConversation,
  runId: string,
  error: StreamingDraftError,
): DraftsByConversation {
  const next: DraftsByConversation = { ...map };
  for (const [conversationId, drafts] of Object.entries(map)) {
    const idx = drafts.findIndex((draft) => draft.run_id === runId);
    if (idx === -1) continue;
    const target = drafts[idx];
    if (target == null) continue;
    const nextDrafts = drafts.slice();
    nextDrafts[idx] = { ...target, status: 'failed', error, pendingAction: undefined };
    next[conversationId] = nextDrafts;
  }
  return next;
}

// ---------------------------------------------------------------------------
// store
// ---------------------------------------------------------------------------

interface StreamingState {
  draftsByConversation: DraftsByConversation;
}

export const useStreamingStore = create<StreamingState>(() => ({ draftsByConversation: {} }));

export function applyDelta(delta: MessageDeltaData, botIdentity?: BotIdentityHint): void {
  useStreamingStore.setState((state) => ({
    draftsByConversation: upsertDraftFromDelta(state.draftsByConversation, delta, botIdentity),
  }));
}

export function applyFailed(failed: MessageFailedData): void {
  useStreamingStore.setState((state) => ({
    draftsByConversation: failDraft(state.draftsByConversation, failed),
  }));
}

export function applyCompleted(draftId: string): void {
  useStreamingStore.setState((state) => ({
    draftsByConversation: removeDraft(state.draftsByConversation, draftId),
  }));
}

export function applyRemoveByRunId(runId: string): void {
  useStreamingStore.setState((state) => ({
    draftsByConversation: removeDraftByRunId(state.draftsByConversation, runId),
  }));
}

export function applySetPending(runId: string, action: StreamingDraftPendingAction): void {
  useStreamingStore.setState((state) => ({
    draftsByConversation: setDraftPending(state.draftsByConversation, runId, action),
  }));
}

export function applyClearPending(runId: string): void {
  useStreamingStore.setState((state) => ({
    draftsByConversation: clearDraftPending(state.draftsByConversation, runId),
  }));
}

export function applyFailByRunId(runId: string, code: string, message: string): void {
  useStreamingStore.setState((state) => ({
    draftsByConversation: failDraftByRunId(state.draftsByConversation, runId, { code, message }),
  }));
}

/** 清空全部草稿（断线/重连时清理失效的临时草稿；草稿为纯内存态，重连后由 sync 恢复正式消息）。 */
export function clearDrafts(): void {
  useStreamingStore.setState({ draftsByConversation: {} });
}
