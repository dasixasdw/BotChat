import type { SyncMessage } from '@robochat/client-core';
import { describe, expect, it, vi } from 'vitest';

import { createOwnedSyncEngine } from './engineFactory';

function msg(partial: Partial<SyncMessage> = {}): SyncMessage {
  return {
    id: 'm1',
    conversation_id: 'c1',
    seq: 1,
    sender_id: 'u1',
    created_at: '2026-12-02T10:00:00.000Z',
    ...partial,
  };
}

describe('createOwnedSyncEngine', () => {
  it('A 引擎在当前用户为 B 时丢弃快照', async () => {
    const onApply = vi.fn();
    const engine = createOwnedSyncEngine('A', onApply, () => 'B');
    await engine.applyMessage(msg());
    expect(onApply).not.toHaveBeenCalled();
  });

  it('B 引擎在当前用户为 B 时应用快照', async () => {
    const onApply = vi.fn();
    const engine = createOwnedSyncEngine('B', onApply, () => 'B');
    await engine.applyMessage(msg());
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it('同账号正常同步有效', async () => {
    const onApply = vi.fn();
    const engine = createOwnedSyncEngine('A', onApply, () => 'A');
    await engine.applyMessage(msg());
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it('A 的旧引擎不会覆盖 B 的状态', async () => {
    const onApplyA = vi.fn();
    const engineA = createOwnedSyncEngine('A', onApplyA, () => 'B');
    await engineA.applyMessage(msg({ seq: 1 }));
    expect(onApplyA).not.toHaveBeenCalled();
  });
});
