/**
 * 前端加密仓库：AES-256-GCM + 不可导出密钥。
 *
 * - 密钥由 WebCrypto 生成（`extractable=false`），只能通过后台句柄做加解密，
 *   即使脚本被注入也无法把密钥字节读出去；
 * - 密钥与密文分开存放（IndexedDB 两个 record），仓库内容整体加密；
 * - AAD 固定为 `botchat.secure.vault.v1`，防止密文被挪用到其他用途。
 *
 * 该实现也用于测试（内存 backend）和非 Windows 平台兜底。
 */

import { base64ToBytes, bytesToBase64, utf8 } from '@robochat/crypto/bytes';

import type { SecureStorageAdapter } from './types';

const AAD = utf8('botchat.secure.vault.v1');
const FORMAT_VERSION = 1;
const IV_BYTES = 12;

/** 仓库持久化后端：只负责存取「密文字节」与「密钥句柄」。 */
export interface VaultBackend {
  readData(): Promise<Uint8Array | null>;
  writeData(data: Uint8Array): Promise<void>;
  readKey(): Promise<CryptoKey | null>;
  writeKey(key: CryptoKey): Promise<void>;
  clear(): Promise<void>;
}

interface VaultFile {
  v: number;
  iv: string;
  ct: string;
}

export function createMemoryVaultBackend(): VaultBackend {
  let data: Uint8Array | null = null;
  let key: CryptoKey | null = null;
  return {
    async readData() {
      return data;
    },
    async writeData(next) {
      data = next;
    },
    async readKey() {
      return key;
    },
    async writeKey(next) {
      key = next;
    },
    async clear() {
      data = null;
    },
  };
}

function toBytes(value: string): Uint8Array {
  return utf8(value);
}

/** 统一转成 WebCrypto 接受的 BufferSource（TS 5.9 对 Uint8Array 泛型更严格）。 */
function asBufferSource(bytes: Uint8Array): BufferSource {
  return new Uint8Array(bytes) as BufferSource;
}

async function loadOrCreateKey(backend: VaultBackend): Promise<CryptoKey> {
  const existing = await backend.readKey();
  if (existing !== null) return existing;
  const created = await globalThis.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false, // 不可导出：密钥字节永远不会出现在 JS 里
    ['encrypt', 'decrypt'],
  );
  await backend.writeKey(created);
  return created;
}

async function decryptVault(backend: VaultBackend, raw: Uint8Array): Promise<Map<string, string>> {
  const file = JSON.parse(new TextDecoder().decode(raw)) as VaultFile;
  if (file.v !== FORMAT_VERSION) throw new Error(`安全仓库版本不受支持：${String(file.v)}`);
  const key = await loadOrCreateKey(backend);
  const plaintext = await globalThis.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: asBufferSource(base64ToBytes(file.iv)),
      additionalData: asBufferSource(AAD),
    },
    key,
    asBufferSource(base64ToBytes(file.ct)),
  );
  const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as {
    entries?: Record<string, unknown>;
  };
  const entries = new Map<string, string>();
  for (const [key_, value] of Object.entries(parsed.entries ?? {})) {
    if (typeof value === 'string') entries.set(key_, value);
  }
  return entries;
}

async function encryptVault(
  backend: VaultBackend,
  entries: Map<string, string>,
): Promise<Uint8Array> {
  const key = await loadOrCreateKey(backend);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plaintext = toBytes(JSON.stringify({ entries: Object.fromEntries(entries) }));
  const ciphertext = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: asBufferSource(iv), additionalData: asBufferSource(AAD) },
    key,
    asBufferSource(plaintext),
  );
  const file: VaultFile = {
    v: FORMAT_VERSION,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ciphertext)),
  };
  return toBytes(JSON.stringify(file));
}

export function createVaultSecureStorage(backend: VaultBackend): SecureStorageAdapter {
  // 读改写必须串行，否则并发 set 会互相覆盖
  let queue: Promise<unknown> = Promise.resolve();
  function serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function loadEntries(): Promise<Map<string, string>> {
    const raw = await backend.readData();
    if (raw === null) return new Map();
    try {
      return await decryptVault(backend, raw);
    } catch (error) {
      // 密文损坏或密钥丢失：不能静默当作空仓库，否则会把用户数据覆盖掉
      throw new Error(
        `安全仓库解密失败：${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  async function saveEntries(entries: Map<string, string>): Promise<void> {
    await backend.writeData(await encryptVault(backend, entries));
  }

  return {
    kind: 'vault',
    get(key) {
      return serialize(async () => (await loadEntries()).get(key) ?? null);
    },
    set(key, value) {
      return serialize(async () => {
        const entries = await loadEntries();
        entries.set(key, value);
        await saveEntries(entries);
      });
    },
    remove(key) {
      return serialize(async () => {
        const entries = await loadEntries();
        if (entries.delete(key)) await saveEntries(entries);
      });
    },
    clear() {
      return serialize(async () => {
        await backend.clear();
      });
    },
    isAvailable() {
      return Promise.resolve(typeof globalThis.crypto?.subtle !== 'undefined');
    },
  };
}

/** 纯内存实现：测试与「无持久化能力」时的最后兜底。 */
export function createMemorySecureStorage(): SecureStorageAdapter {
  const entries = new Map<string, string>();
  return {
    kind: 'vault',
    async get(key) {
      return entries.get(key) ?? null;
    },
    async set(key, value) {
      entries.set(key, value);
    },
    async remove(key) {
      entries.delete(key);
    },
    async clear() {
      entries.clear();
    },
    async isAvailable() {
      return true;
    },
  };
}
