// @vitest-environment node
/**
 * 加密仓库测试：Node 环境直接使用 Node 的 WebCrypto（浏览器里是同一套 API）。
 */
import { describe, expect, it } from 'vitest';

import { createMemoryVaultBackend, createVaultSecureStorage } from './vault';

describe('WebCrypto 加密仓库', () => {
  it('set/get/remove/clear 往返，落盘内容不含明文', async () => {
    const backend = createMemoryVaultBackend();
    const vault = createVaultSecureStorage(backend);

    await vault.set('botchat.session.v1', '{"refresh_token":"super-secret"}');
    expect(await vault.get('botchat.session.v1')).toBe('{"refresh_token":"super-secret"}');
    expect(await vault.get('missing')).toBeNull();

    const stored = await backend.readData();
    expect(stored).not.toBeNull();
    expect(new TextDecoder().decode(stored ?? new Uint8Array())).not.toContain('super-secret');

    // 同一 backend 的新实例（模拟重启）：密钥句柄持久化，仍可解密
    const reopened = createVaultSecureStorage(backend);
    expect(await reopened.get('botchat.session.v1')).toBe('{"refresh_token":"super-secret"}');

    await vault.remove('botchat.session.v1');
    expect(await vault.get('botchat.session.v1')).toBeNull();

    await vault.set('a', '1');
    await vault.clear();
    expect(await vault.get('a')).toBeNull();
  });

  it('密文被篡改时抛错，而不是静默清空用户数据', async () => {
    const backend = createMemoryVaultBackend();
    const vault = createVaultSecureStorage(backend);
    await vault.set('k', 'v');

    const stored = await backend.readData();
    const tampered = new Uint8Array(stored ?? new Uint8Array());
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
    await backend.writeData(tampered);

    await expect(vault.get('k')).rejects.toThrow('安全仓库解密失败');
  });

  it('密钥丢失但密文存在时抛错（不覆盖）', async () => {
    const first = createMemoryVaultBackend();
    await createVaultSecureStorage(first).set('k', 'v');
    const ciphertext = await first.readData();

    const keyless = createMemoryVaultBackend();
    if (ciphertext !== null) await keyless.writeData(ciphertext);
    await expect(createVaultSecureStorage(keyless).get('k')).rejects.toThrow('安全仓库解密失败');
  });

  it('并发写入串行化，不丢条目', async () => {
    const vault = createVaultSecureStorage(createMemoryVaultBackend());
    await Promise.all(
      Array.from({ length: 20 }, (_, index) => vault.set(`k${index}`, `v${index}`)),
    );
    for (let index = 0; index < 20; index += 1) {
      expect(await vault.get(`k${index}`)).toBe(`v${index}`);
    }
  });
});
