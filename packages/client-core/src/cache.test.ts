import { describe, expect, it } from 'vitest';

import { MemoryClientCache, StorageClientCache, type KeyValueStorage } from './cache';

class MemoryStorage implements KeyValueStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe('client cache', () => {
  it('round-trips through the injectable memory cache', async () => {
    const cache = new MemoryClientCache();
    await cache.save({ version: 1, sync: null, outbox: null });
    expect(await cache.load()).toEqual({ version: 1, sync: null, outbox: null });
    await cache.clear();
    expect(await cache.load()).toBeNull();
  });

  it('serializes state through a localStorage-compatible adapter', async () => {
    const storage = new MemoryStorage();
    const cache = new StorageClientCache(storage, 'core-state');
    await cache.save({
      version: 1,
      sync: {
        version: 1,
        cursor: 'cursor-1',
        conversations: [],
      },
    });

    const restored = await cache.load();
    expect(restored?.sync?.cursor).toBe('cursor-1');
    await cache.clear();
    expect(await cache.load()).toBeNull();
  });

  it('ignores corrupt or incompatible cached data', async () => {
    const storage = new MemoryStorage();
    const cache = new StorageClientCache(storage);
    storage.setItem('botchat.client-core.v1', '{broken');
    expect(await cache.load()).toBeNull();
    storage.setItem('botchat.client-core.v1', JSON.stringify({ version: 2 }));
    expect(await cache.load()).toBeNull();
    storage.setItem('botchat.client-core.v1', JSON.stringify({ version: 1, sync: { version: 1 } }));
    expect(await cache.load()).toBeNull();
  });
});
