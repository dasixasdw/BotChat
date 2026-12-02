// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import { isCachedPeerKey, loadPeerKey, PEER_KEY_TTL_MS, savePeerKey } from './peerKeyCache';

const KEY = 'botchat.peer-key.v1.alice.c1';

beforeEach(() => {
  localStorage.clear();
});

describe('peerKeyCache', () => {
  it('保存后可读取', () => {
    savePeerKey('alice', 'c1', 'bob', '{"v":1,"keys":{}}');
    const cached = loadPeerKey('alice', 'c1');
    expect(cached?.peerUserId).toBe('bob');
    expect(cached?.publicKeyBundle).toBe('{"v":1,"keys":{}}');
  });

  it('按 userId + conversationId 隔离', () => {
    savePeerKey('alice', 'c1', 'bob', 'bob-bundle');
    savePeerKey('alice', 'c2', 'carol', 'carol-bundle');
    expect(loadPeerKey('alice', 'c1')?.peerUserId).toBe('bob');
    expect(loadPeerKey('alice', 'c2')?.peerUserId).toBe('carol');
    // 账号隔离：bob 读不到 alice 的缓存
    expect(loadPeerKey('bob', 'c1')).toBeNull();
  });

  it('损坏数据返回 null', () => {
    localStorage.setItem(KEY, 'not-json');
    expect(loadPeerKey('alice', 'c1')).toBeNull();
  });

  it('过期缓存返回 null', () => {
    savePeerKey('alice', 'c1', 'bob', 'bundle');
    const raw = localStorage.getItem(KEY)!;
    const parsed = JSON.parse(raw) as { cachedAt: number };
    parsed.cachedAt = Date.now() - PEER_KEY_TTL_MS - 1;
    localStorage.setItem(KEY, JSON.stringify(parsed));
    expect(loadPeerKey('alice', 'c1')).toBeNull();
  });

  it('格式不合法返回 null（isCachedPeerKey）', () => {
    expect(isCachedPeerKey({ peerUserId: 'bob' })).toBe(false);
    expect(isCachedPeerKey({ peerUserId: '', publicKeyBundle: 'x', cachedAt: 1 })).toBe(false);
    localStorage.setItem(KEY, JSON.stringify({ peerUserId: 'bob' }));
    expect(loadPeerKey('alice', 'c1')).toBeNull();
  });
});
