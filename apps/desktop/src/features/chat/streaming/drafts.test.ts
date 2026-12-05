import { beforeEach, describe, expect, it } from 'vitest';
import type { MessageDeltaData, MessageFailedData } from '@robochat/ws-protocol';

import {
  applyClearPending,
  applyCompleted,
  applyDelta,
  applyFailByRunId,
  applyFailed,
  applyRemoveByRunId,
  applySetPending,
  clearDraftPending,
  clearDrafts,
  failDraft,
  failDraftByRunId,
  getDraftsForConversation,
  removeDraft,
  removeDraftByRunId,
  setDraftPending,
  upsertDraftFromDelta,
  useStreamingStore,
} from './drafts';
import type { DraftsByConversation } from './types';

/**
 * 流式草稿（M2-UI-3）reducer / store 契约测试。
 *
 * 草稿是纯 UI 内存态：不进入 sync、消息缓存或持久化存储；
 * 键为 draft_id（服务端每次 run 生成唯一 draft_id），映射按 conversation_id 分桶。
 */
function delta(partial: Partial<MessageDeltaData> = {}): MessageDeltaData {
  return {
    run_id: 'run-1',
    conversation_id: 'conv-1',
    draft_id: 'draft-1',
    bot_id: 'bot-1',
    index: 0,
    chunk: '你好',
    ...partial,
  };
}

function failed(partial: Partial<MessageFailedData> = {}): MessageFailedData {
  return {
    run_id: 'run-1',
    conversation_id: 'conv-1',
    draft_id: 'draft-1',
    error: { code: 'PROVIDER_ERROR', message: 'AI 生成失败' },
    ...partial,
  };
}

function resetStore(): void {
  useStreamingStore.setState({ draftsByConversation: {} });
}

beforeEach(resetStore);

describe('upsertDraftFromDelta：chunk 追加', () => {
  it('首个 delta 创建草稿并写入第一个 chunk', () => {
    const map = upsertDraftFromDelta({}, delta({ index: 0, chunk: '你' }));
    const drafts = getDraftsForConversation(map, 'conv-1');
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      draft_id: 'draft-1',
      run_id: 'run-1',
      conversation_id: 'conv-1',
      bot_id: 'bot-1',
      status: 'streaming',
      chunks: ['你'],
    });
  });

  it('相同 draft_id 的后续 delta 追加 chunk', () => {
    let map = upsertDraftFromDelta({}, delta({ index: 0, chunk: '你' }));
    map = upsertDraftFromDelta(map, delta({ index: 1, chunk: '好' }));
    const drafts = getDraftsForConversation(map, 'conv-1');
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.chunks).toEqual(['你', '好']);
  });
});

describe('upsertDraftFromDelta：index 排序与重复处理', () => {
  it('乱序到达时按 index 排序', () => {
    let map = upsertDraftFromDelta({}, delta({ index: 0, chunk: 'A' }));
    map = upsertDraftFromDelta(map, delta({ index: 2, chunk: 'C' }));
    map = upsertDraftFromDelta(map, delta({ index: 1, chunk: 'B' }));
    expect(getDraftsForConversation(map, 'conv-1')[0]?.chunks).toEqual(['A', 'B', 'C']);
  });

  it('重复 index 被忽略（不重复追加 chunk）', () => {
    let map = upsertDraftFromDelta({}, delta({ index: 0, chunk: 'A' }));
    map = upsertDraftFromDelta(map, delta({ index: 0, chunk: 'A' }));
    expect(getDraftsForConversation(map, 'conv-1')[0]?.chunks).toEqual(['A']);
  });
});

describe('upsertDraftFromDelta：draft_id / run_id 隔离', () => {
  it('不同 draft_id 在同会话内互不影响', () => {
    let map = upsertDraftFromDelta({}, delta({ draft_id: 'd1', run_id: 'r1', chunk: 'A' }));
    map = upsertDraftFromDelta(map, delta({ draft_id: 'd2', run_id: 'r2', chunk: 'B' }));
    const drafts = getDraftsForConversation(map, 'conv-1');
    expect(drafts).toHaveLength(2);
    expect(drafts.find((d) => d.draft_id === 'd1')?.chunks).toEqual(['A']);
    expect(drafts.find((d) => d.draft_id === 'd2')?.chunks).toEqual(['B']);
  });

  it('draft_id 是归并键：相同 draft_id 的 delta 归入同一条草稿', () => {
    let map = upsertDraftFromDelta({}, delta({ draft_id: 'd1', run_id: 'r1', index: 0, chunk: 'A' }));
    map = upsertDraftFromDelta(map, delta({ draft_id: 'd1', run_id: 'r1', index: 1, chunk: 'B' }));
    expect(getDraftsForConversation(map, 'conv-1')).toHaveLength(1);
    expect(getDraftsForConversation(map, 'conv-1')[0]?.chunks).toEqual(['A', 'B']);
  });
});

describe('upsertDraftFromDelta：多会话隔离', () => {
  it('不同 conversation_id 的草稿互不影响', () => {
    let map = upsertDraftFromDelta({}, delta({ conversation_id: 'conv-1', chunk: 'A' }));
    map = upsertDraftFromDelta(map, delta({ conversation_id: 'conv-2', chunk: 'B' }));
    expect(getDraftsForConversation(map, 'conv-1')).toHaveLength(1);
    expect(getDraftsForConversation(map, 'conv-2')).toHaveLength(1);
    expect(getDraftsForConversation(map, 'conv-1')[0]?.chunks).toEqual(['A']);
    expect(getDraftsForConversation(map, 'conv-2')[0]?.chunks).toEqual(['B']);
  });

  it('不修改原映射', () => {
    const before: DraftsByConversation = {};
    upsertDraftFromDelta(before, delta());
    expect(before).toEqual({});
  });
});

describe('upsertDraftFromDelta：Bot 身份', () => {
  it('首个 delta 携带身份时写入 sender_type / display_name / avatar_url', () => {
    const map = upsertDraftFromDelta({}, delta(), {
      display_name: '会议助手',
      avatar_url: 'https://x/a.png',
    });
    const d = getDraftsForConversation(map, 'conv-1')[0];
    expect(d?.sender_type).toBe('bot');
    expect(d?.sender_display_name).toBe('会议助手');
    expect(d?.sender_avatar_url).toBe('https://x/a.png');
  });

  it('身份缺失时不伪造：display_name 为 undefined、avatar 为 null', () => {
    const map = upsertDraftFromDelta({}, delta());
    const d = getDraftsForConversation(map, 'conv-1')[0];
    expect(d?.sender_type).toBe('bot');
    expect(d?.sender_display_name).toBeUndefined();
    expect(d?.sender_avatar_url).toBeNull();
  });

  it('后续 delta 补全之前缺失的身份', () => {
    let map = upsertDraftFromDelta({}, delta({ index: 0, chunk: 'A' }));
    map = upsertDraftFromDelta(map, delta({ index: 1, chunk: 'B' }), {
      display_name: '会议助手',
      avatar_url: null,
    });
    const d = getDraftsForConversation(map, 'conv-1')[0];
    expect(d?.sender_display_name).toBe('会议助手');
    expect(d?.chunks).toEqual(['A', 'B']);
  });
});

describe('failDraft', () => {
  it('按 draft_id 标记失败并记录 error', () => {
    let map = upsertDraftFromDelta({}, delta());
    map = failDraft(map, failed({ draft_id: 'draft-1' }));
    const d = getDraftsForConversation(map, 'conv-1')[0];
    expect(d?.status).toBe('failed');
    expect(d?.error).toEqual({ code: 'PROVIDER_ERROR', message: 'AI 生成失败' });
  });

  it('draft_id 为 null 时按 run_id 回退定位（协议允许 draft_id 缺失）', () => {
    let map = upsertDraftFromDelta({}, delta());
    map = failDraft(map, failed({ draft_id: null }));
    expect(getDraftsForConversation(map, 'conv-1')[0]?.status).toBe('failed');
  });

  it('draft_id 为 null 且无匹配 run_id 时 no-op（返回原映射）', () => {
    const map = upsertDraftFromDelta({}, delta());
    const result = failDraft(map, failed({ draft_id: null, run_id: 'unknown-run' }));
    expect(result).toBe(map);
    expect(getDraftsForConversation(result, 'conv-1')[0]?.status).toBe('streaming');
  });

  it('draft_id 命中但不存在时 no-op', () => {
    const map = upsertDraftFromDelta({}, delta());
    expect(failDraft(map, failed({ draft_id: 'missing' }))).toBe(map);
  });
});

describe('removeDraft', () => {
  it('按 draft_id 移除草稿，不影响其他草稿', () => {
    let map = upsertDraftFromDelta({}, delta({ draft_id: 'd1', chunk: 'A' }));
    map = upsertDraftFromDelta(map, delta({ draft_id: 'd2', chunk: 'B' }));
    const result = removeDraft(map, 'd1');
    const drafts = getDraftsForConversation(result, 'conv-1');
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.draft_id).toBe('d2');
  });

  it('移除不存在的 draft_id 时 no-op', () => {
    const map = upsertDraftFromDelta({}, delta());
    expect(removeDraft(map, 'missing')).toBe(map);
  });
});

describe('getDraftsForConversation', () => {
  it('null 或未知会话返回空数组', () => {
    const map = upsertDraftFromDelta({}, delta());
    expect(getDraftsForConversation(map, null)).toEqual([]);
    expect(getDraftsForConversation(map, 'unknown')).toEqual([]);
  });
});

describe('upsertDraftFromDelta：重跑清理旧草稿', () => {
  it('同 run_id 新 draft_id 的 delta 替换旧 failed 草稿', () => {
    let map = upsertDraftFromDelta({}, delta({ draft_id: 'd1', run_id: 'r1', chunk: '旧' }));
    map = failDraft(map, failed({ draft_id: 'd1', run_id: 'r1' }));
    map = upsertDraftFromDelta(map, delta({ draft_id: 'd2', run_id: 'r1', chunk: '新' }));
    const drafts = getDraftsForConversation(map, 'conv-1');
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.draft_id).toBe('d2');
    expect(drafts[0]?.status).toBe('streaming');
    expect(drafts[0]?.chunks).toEqual(['新']);
  });

  it('不同 run_id 的草稿不受清理影响', () => {
    let map = upsertDraftFromDelta({}, delta({ draft_id: 'd1', run_id: 'r1', chunk: 'A' }));
    map = upsertDraftFromDelta(map, delta({ draft_id: 'd2', run_id: 'r2', chunk: 'B' }));
    map = upsertDraftFromDelta(map, delta({ draft_id: 'd3', run_id: 'r1', chunk: 'C' }));
    const drafts = getDraftsForConversation(map, 'conv-1');
    expect(drafts).toHaveLength(2);
    expect(drafts.find((d) => d.run_id === 'r1')?.draft_id).toBe('d3');
    expect(drafts.find((d) => d.run_id === 'r2')?.draft_id).toBe('d2');
  });
});

describe('removeDraftByRunId', () => {
  it('按 run_id 移除草稿，不影响其他 run', () => {
    let map = upsertDraftFromDelta({}, delta({ draft_id: 'd1', run_id: 'r1', chunk: 'A' }));
    map = upsertDraftFromDelta(map, delta({ draft_id: 'd2', run_id: 'r2', chunk: 'B' }));
    const result = removeDraftByRunId(map, 'r1');
    const drafts = getDraftsForConversation(result, 'conv-1');
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.run_id).toBe('r2');
  });

  it('移除不存在的 run_id 时 no-op', () => {
    const map = upsertDraftFromDelta({}, delta());
    expect(removeDraftByRunId(map, 'missing')).toBe(map);
  });
});

describe('setDraftPending / clearDraftPending', () => {
  it('按 run_id 设置 pendingAction', () => {
    let map = upsertDraftFromDelta({}, delta({ run_id: 'r1' }));
    map = setDraftPending(map, 'r1', 'retry');
    expect(getDraftsForConversation(map, 'conv-1')[0]?.pendingAction).toBe('retry');
  });

  it('clearDraftPending 清除 pendingAction', () => {
    let map = upsertDraftFromDelta({}, delta({ run_id: 'r1' }));
    map = setDraftPending(map, 'r1', 'cancel');
    map = clearDraftPending(map, 'r1');
    expect(getDraftsForConversation(map, 'conv-1')[0]?.pendingAction).toBeUndefined();
  });
});

describe('failDraftByRunId', () => {
  it('按 run_id 标记失败并记录 error', () => {
    let map = upsertDraftFromDelta({}, delta({ run_id: 'r1' }));
    map = failDraftByRunId(map, 'r1', { code: 'RUN_NOT_RETRYABLE', message: '不可重试' });
    const d = getDraftsForConversation(map, 'conv-1')[0];
    expect(d?.status).toBe('failed');
    expect(d?.error).toEqual({ code: 'RUN_NOT_RETRYABLE', message: '不可重试' });
  });
});

describe('store（applyDelta / applyFailed / applyCompleted）', () => {
  it('初始为空', () => {
    expect(useStreamingStore.getState().draftsByConversation).toEqual({});
  });

  it('applyDelta 更新 store 中的草稿', () => {
    applyDelta(delta({ index: 0, chunk: '你' }));
    applyDelta(delta({ index: 1, chunk: '好' }));
    const drafts = getDraftsForConversation(useStreamingStore.getState().draftsByConversation, 'conv-1');
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.chunks).toEqual(['你', '好']);
  });

  it('applyDelta 把 Bot 身份写入草稿', () => {
    applyDelta(delta({ index: 0, chunk: '你' }), { display_name: '会议助手' });
    const d = getDraftsForConversation(useStreamingStore.getState().draftsByConversation, 'conv-1')[0];
    expect(d?.sender_display_name).toBe('会议助手');
    expect(d?.sender_type).toBe('bot');
  });

  it('applyFailed 标记失败', () => {
    applyDelta(delta());
    applyFailed(failed({ draft_id: 'draft-1' }));
    const d = getDraftsForConversation(useStreamingStore.getState().draftsByConversation, 'conv-1')[0];
    expect(d?.status).toBe('failed');
  });

  it('applyCompleted 移除草稿', () => {
    applyDelta(delta());
    applyCompleted('draft-1');
    expect(getDraftsForConversation(useStreamingStore.getState().draftsByConversation, 'conv-1')).toHaveLength(0);
  });

  it('草稿不进入同步/持久化结构（store 仅持有内存态，无 sync/cache 字段）', () => {
    applyDelta(delta());
    const state = useStreamingStore.getState();
    expect(Object.keys(state)).toEqual(['draftsByConversation']);
  });
});

describe('store（applyRemoveByRunId / applySetPending / applyClearPending / applyFailByRunId）', () => {
  beforeEach(resetStore);

  it('applySetPending 设置 pendingAction', () => {
    applyDelta(delta({ run_id: 'r1' }));
    applySetPending('r1', 'cancel');
    const d = getDraftsForConversation(useStreamingStore.getState().draftsByConversation, 'conv-1')[0];
    expect(d?.pendingAction).toBe('cancel');
  });

  it('applyClearPending 清除 pendingAction', () => {
    applyDelta(delta({ run_id: 'r1' }));
    applySetPending('r1', 'retry');
    applyClearPending('r1');
    const d = getDraftsForConversation(useStreamingStore.getState().draftsByConversation, 'conv-1')[0];
    expect(d?.pendingAction).toBeUndefined();
  });

  it('applyRemoveByRunId 移除草稿', () => {
    applyDelta(delta({ run_id: 'r1' }));
    applyRemoveByRunId('r1');
    expect(getDraftsForConversation(useStreamingStore.getState().draftsByConversation, 'conv-1')).toHaveLength(0);
  });

  it('applyFailByRunId 按 run_id 标记失败', () => {
    applyDelta(delta({ run_id: 'r1' }));
    applyFailByRunId('r1', 'RUN_MAX_ATTEMPTS', '已达上限');
    const d = getDraftsForConversation(useStreamingStore.getState().draftsByConversation, 'conv-1')[0];
    expect(d?.status).toBe('failed');
    expect(d?.error).toEqual({ code: 'RUN_MAX_ATTEMPTS', message: '已达上限' });
  });

  it('clearDrafts 清空全部草稿', () => {
    applyDelta(delta({ run_id: 'r1', conversation_id: 'conv-1' }));
    applyDelta(delta({ run_id: 'r2', conversation_id: 'conv-2' }));
    clearDrafts();
    expect(useStreamingStore.getState().draftsByConversation).toEqual({});
  });
});
