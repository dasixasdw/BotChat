/** IndexedDB 后端：密钥句柄与密文分开存放（浏览器可结构化克隆 CryptoKey）。 */

import type { VaultBackend } from './vault';

const DB_NAME = 'botchat.secure.v1';
const DB_VERSION = 1;
const STORE = 'vault';
const DATA_RECORD = 'data';
const KEY_RECORD = 'key';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 打开失败'));
  });
}

export function createIndexedDbBackend(): VaultBackend {
  let database: Promise<IDBDatabase> | null = null;
  const db = (): Promise<IDBDatabase> => (database ??= openDatabase());

  async function read<T>(record: string): Promise<T | null> {
    const opened = await db();
    return new Promise<T | null>((resolve, reject) => {
      const request = opened.transaction(STORE, 'readonly').objectStore(STORE).get(record);
      request.onsuccess = () => resolve((request.result as T | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB 读取失败'));
    });
  }

  async function write(record: string, value: unknown): Promise<void> {
    const opened = await db();
    await new Promise<void>((resolve, reject) => {
      const transaction = opened.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).put(value, record);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB 写入失败'));
      transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB 事务中止'));
    });
  }

  return {
    async readData() {
      return await read<Uint8Array>(DATA_RECORD);
    },
    async writeData(data) {
      await write(DATA_RECORD, data);
    },
    async readKey() {
      return await read<CryptoKey>(KEY_RECORD);
    },
    async writeKey(key) {
      await write(KEY_RECORD, key);
    },
    async clear() {
      const opened = await db();
      await new Promise<void>((resolve, reject) => {
        const transaction = opened.transaction(STORE, 'readwrite');
        transaction.objectStore(STORE).clear();
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB 清空失败'));
      });
    },
  };
}
