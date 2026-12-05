import { SyncEngine, type SyncEngineSnapshot } from '@robochat/client-core';

/**
 * 创建绑定账号的同步引擎。
 * onChange 通过闭包捕获的 ownerId 判断快照归属：
 * 只有当前登录用户与引擎创建时的 ownerId 一致时，才应用快照，
 * 避免旧账号任务（组件不卸载换号等场景）更新当前账号 UI。
 */
export function createOwnedSyncEngine(
  ownerId: string,
  onApply: (snapshot: SyncEngineSnapshot) => void,
  getCurrentUserId: () => string,
): SyncEngine {
  return new SyncEngine({
    onChange: (snapshot) => {
      if (getCurrentUserId() !== ownerId) return;
      onApply(snapshot);
    },
  });
}
