import { createTauriSecureStorage } from '../secure-store';
import type { PlatformAdapter } from './types';
import { webPlatform } from './web';

/**
 * Tauri 实现：M0 只接只读能力（版本号/本地存储/外部链接）。
 * M1 起敏感数据走系统安全存储（Windows DPAPI），不可用时自动退回前端加密仓库。
 */
export function createTauriPlatform(): PlatformAdapter {
  return {
    ...webPlatform,
    kind: 'tauri',
    secure: createTauriSecureStorage({ fallback: webPlatform.secure }),
    async getVersion() {
      try {
        const appApi = await import('@tauri-apps/api/app');
        return await appApi.getVersion();
      } catch {
        return webPlatform.getVersion();
      }
    },
    async openExternal(url) {
      // M1 接入 @tauri-apps/plugin-opener；当前退化为系统浏览器打开
      await webPlatform.openExternal(url);
    },
  };
}
