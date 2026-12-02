/**
 * 本机文件地址（含解密密钥）的密钥环。
 *
 * 说明：
 * - 地址片段里含文件密钥，服务端拿不到；列表里「再复制一次地址」需要它，
 *   因此按 fileId 存在平台本地存储（Web localStorage / Tauri 本地目录）。
 * - 这是开发期的折中：M3 后续可切到系统安全存储（keyring/stronghold），接口不变。
 */

const ADDRESS_PREFIX = 'botchat.files.address.';

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function saveFileAddress(fileId: string, address: string): void {
  try {
    storage()?.setItem(`${ADDRESS_PREFIX}${fileId}`, address);
  } catch {
    // 存储不可用时静默降级：本次会话内仍可复制
  }
}

export function loadFileAddress(fileId: string): string | null {
  return storage()?.getItem(`${ADDRESS_PREFIX}${fileId}`) ?? null;
}

export function removeFileAddress(fileId: string): void {
  try {
    storage()?.removeItem(`${ADDRESS_PREFIX}${fileId}`);
  } catch {
    // ignore
  }
}
