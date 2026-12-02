import type { OutboxSnapshot } from './outbox';
import type { SyncEngineSnapshot } from './sync';

export interface ClientCacheState {
  version: 1;
  sync?: SyncEngineSnapshot | null;
  outbox?: OutboxSnapshot | null;
}

/** 可注入 localStorage / IndexedDB / Tauri SQL 的持久化接口。 */
export interface ClientCache {
  load(): Promise<ClientCacheState | null>;
  save(state: ClientCacheState): Promise<void>;
  clear(): Promise<void>;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class MemoryClientCache implements ClientCache {
  private state: ClientCacheState | null;

  constructor(initial: ClientCacheState | null = null) {
    this.state = cloneState(initial);
  }

  async load(): Promise<ClientCacheState | null> {
    return cloneState(this.state);
  }

  async save(state: ClientCacheState): Promise<void> {
    this.state = cloneState(state);
  }

  async clear(): Promise<void> {
    this.state = null;
  }
}

/**
 * 同步 KeyValueStorage 的 JSON 适配器。浏览器传 localStorage，其他平台可注入等价实现；
 * IndexedDB 直接实现 ClientCache 异步接口即可。
 */
export class StorageClientCache implements ClientCache {
  constructor(
    private readonly storage: KeyValueStorage,
    private readonly key = 'botchat.client-core.v1',
  ) {}

  async load(): Promise<ClientCacheState | null> {
    const raw = this.storage.getItem(this.key);
    if (raw === null) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return isClientCacheState(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  async save(state: ClientCacheState): Promise<void> {
    this.storage.setItem(this.key, JSON.stringify(state));
  }

  async clear(): Promise<void> {
    this.storage.removeItem(this.key);
  }
}

function cloneState(state: ClientCacheState | null): ClientCacheState | null {
  return state === null ? null : (JSON.parse(JSON.stringify(state)) as ClientCacheState);
}

function isClientCacheState(value: unknown): value is ClientCacheState {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as {
    version?: unknown;
    sync?: unknown;
    outbox?: unknown;
  };
  if (candidate.version !== 1) return false;
  if (candidate.sync !== undefined && candidate.sync !== null) {
    if (typeof candidate.sync !== 'object') return false;
    const sync = candidate.sync as {
      version?: unknown;
      cursor?: unknown;
      conversations?: unknown;
    };
    if (
      sync.version !== 1 ||
      (sync.cursor !== null && typeof sync.cursor !== 'string') ||
      !Array.isArray(sync.conversations)
    ) {
      return false;
    }
  }
  if (candidate.outbox !== undefined && candidate.outbox !== null) {
    if (typeof candidate.outbox !== 'object') return false;
    const outbox = candidate.outbox as {
      version?: unknown;
      items?: unknown;
      acknowledged?: unknown;
    };
    if (
      outbox.version !== 1 ||
      !Array.isArray(outbox.items) ||
      !Array.isArray(outbox.acknowledged)
    ) {
      return false;
    }
  }
  return true;
}
