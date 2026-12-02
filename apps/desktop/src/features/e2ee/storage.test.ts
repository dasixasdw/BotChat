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

afterEach(() => {
  clearIdentity(USER_A);
  clearIdentity(USER_B);
});

function identity(partial: Partial<KemIdentity> = {}): KemIdentity {
  return {
    publicKeyBundle: JSON.stringify({ v: 1, keys: { 'ml-kem-768': 'cHVibGlj' } }),
    secretKeys: { 'ml-kem-768': 'c2VjcmV0' },
    ...partial,
  };
}

describe('identity storage', () => {
  it('无身份时返回 null', () => {
    expect(loadIdentity(USER_A)).toBeNull();
  });

  it('保存后可正确恢复', () => {
    const id = identity();
    saveIdentity(USER_A, id);
    expect(loadIdentity(USER_A)).toEqual(id);
  });

  it('JSON 损坏时抛错', () => {
    getPlatform().storage.set(identityStorageKey(USER_A), 'not-json');
    expect(() => loadIdentity(USER_A)).toThrow(/损坏/);
  });

  it('结构非法时抛错', () => {
    getPlatform().storage.set(identityStorageKey(USER_A), JSON.stringify({ foo: 1 }));
    expect(() => loadIdentity(USER_A)).toThrow(/结构非法/);
  });

  it('公钥包 JSON 非法时抛错', () => {
    saveIdentity(USER_A, identity({ publicKeyBundle: 'not-json' }));
    expect(() => loadIdentity(USER_A)).toThrow(/结构非法/);
  });

  it('secretKeys 含非字符串值时结构非法', () => {
    expect(isKemIdentity({ publicKeyBundle: identity().publicKeyBundle, secretKeys: { a: 1 } })).toBe(
      false,
    );
  });

  it('清除后可恢复为 null', () => {
    saveIdentity(USER_A, identity());
    clearIdentity(USER_A);
    expect(loadIdentity(USER_A)).toBeNull();
  });

  it('A、B 的 identity 互不影响', () => {
    const idA = identity({ secretKeys: { 'ml-kem-768': 'a-secret' } });
    const idB = identity({ secretKeys: { 'ml-kem-768': 'b-secret' } });
    saveIdentity(USER_A, idA);
    saveIdentity(USER_B, idB);
    expect(loadIdentity(USER_A)).toEqual(idA);
    expect(loadIdentity(USER_B)).toEqual(idB);
  });

  it('清理 A 的 identity 不影响 B', () => {
    saveIdentity(USER_A, identity());
    saveIdentity(USER_B, identity());
    clearIdentity(USER_A);
    expect(loadIdentity(USER_A)).toBeNull();
    expect(loadIdentity(USER_B)).not.toBeNull();
  });
});
