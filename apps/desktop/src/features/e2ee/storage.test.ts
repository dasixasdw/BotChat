import { afterEach, describe, expect, it } from 'vitest';

import { getPlatform } from '../../shared/platform';
import {
  clearIdentity,
  identityStorageKey,
  isKemIdentity,
  loadIdentity,
  saveIdentity,
  type KemIdentity,
} from './storage';

const USER_A = 'user-a';
const USER_B = 'user-b';

afterEach(async () => {
  await clearIdentity(USER_A);
  await clearIdentity(USER_B);
  localStorage.clear();
});

function identity(partial: Partial<KemIdentity> = {}): KemIdentity {
  return {
    publicKeyBundle: JSON.stringify({ v: 1, keys: { 'ml-kem-768': 'cHVibGlj' } }),
    secretKeys: { 'ml-kem-768': 'c2VjcmV0' },
    ...partial,
  };
}

describe('identity storage（安全存储）', () => {
  it('无身份时返回 null', async () => {
    expect(await loadIdentity(USER_A)).toBeNull();
  });

  it('保存后可正确恢复，且不落 localStorage 明文', async () => {
    const id = identity();
    await saveIdentity(USER_A, id);

    expect(await loadIdentity(USER_A)).toEqual(id);
    expect(localStorage.getItem(identityStorageKey(USER_A))).toBeNull();
    expect(await getPlatform().secure.get(identityStorageKey(USER_A))).toContain('c2VjcmV0');
  });

  it('安全存储内容 JSON 损坏时抛错', async () => {
    await getPlatform().secure.set(identityStorageKey(USER_A), 'not-json');
    await expect(loadIdentity(USER_A)).rejects.toThrow(/损坏/);
  });

  it('结构非法时抛错', async () => {
    await getPlatform().secure.set(identityStorageKey(USER_A), JSON.stringify({ foo: 1 }));
    await expect(loadIdentity(USER_A)).rejects.toThrow(/结构非法/);
  });

  it('公钥包 JSON 非法时抛错', async () => {
    await saveIdentity(USER_A, identity({ publicKeyBundle: 'not-json' }));
    await expect(loadIdentity(USER_A)).rejects.toThrow(/结构非法/);
  });

  it('secretKeys 含非字符串值时结构非法', () => {
    expect(
      isKemIdentity({ publicKeyBundle: identity().publicKeyBundle, secretKeys: { a: 1 } }),
    ).toBe(false);
  });

  it('清除后可恢复为 null', async () => {
    await saveIdentity(USER_A, identity());
    await clearIdentity(USER_A);
    expect(await loadIdentity(USER_A)).toBeNull();
  });

  it('迁移旧版 localStorage 明文身份，并删除明文', async () => {
    const legacy = identity({ secretKeys: { 'ml-kem-768': 'legacy-secret' } });
    getPlatform().storage.set(identityStorageKey(USER_A), JSON.stringify(legacy));

    expect(await loadIdentity(USER_A)).toEqual(legacy);
    expect(getPlatform().storage.get(identityStorageKey(USER_A))).toBeNull();
    expect(await getPlatform().secure.get(identityStorageKey(USER_A))).toContain('legacy-secret');
  });

  it('A、B 的 identity 互不影响', async () => {
    const idA = identity({ secretKeys: { 'ml-kem-768': 'a-secret' } });
    const idB = identity({ secretKeys: { 'ml-kem-768': 'b-secret' } });
    await saveIdentity(USER_A, idA);
    await saveIdentity(USER_B, idB);
    expect(await loadIdentity(USER_A)).toEqual(idA);
    expect(await loadIdentity(USER_B)).toEqual(idB);
  });

  it('清理 A 的 identity 不影响 B', async () => {
    await saveIdentity(USER_A, identity());
    await saveIdentity(USER_B, identity());
    await clearIdentity(USER_A);
    expect(await loadIdentity(USER_A)).toBeNull();
    expect(await loadIdentity(USER_B)).not.toBeNull();
  });
});
