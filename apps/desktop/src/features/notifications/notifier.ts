/**
 * 系统通知与未读角标（M3-NOTIFY-2 / M3-NOTIFY-3）。
 *
 * 两条运行路径：
 * - **Tauri 桌面端**：走 `@tauri-apps/plugin-notification`（WebView2 不实现 Web Notification API）；
 * - **浏览器开发模式**：走标准 `Notification` API，权限被拒时静默降级。
 *
 * 角标统一用窗口标题表达（`(3) RoboChat`）：浏览器与 Tauri 窗口都生效，
 * 不依赖托盘图标，也不需要额外的原生权限。
 */

import { getPlatform } from '../../shared/platform';

export interface IncomingNotification {
  title: string;
  body: string;
  conversationId: string;
  /** 点击通知后的跳转（选中会话）。 */
  onClick?: (conversationId: string) => void;
}

type TauriNotificationModule = {
  isPermissionGranted: () => Promise<boolean>;
  requestPermission: () => Promise<'granted' | 'denied' | 'default'>;
  sendNotification: (options: { id?: number; title: string; body: string }) => void;
  onAction?: (
    callback: (event: { notification?: { id?: number } }) => void,
  ) => Promise<unknown>;
};

let tauriModulePromise: Promise<TauriNotificationModule | null> | null = null;
let tauriActionRegistered = false;
let tauriNextId = 1;
const tauriClicks = new Map<number, IncomingNotification>();
const MAX_PENDING_CLICKS = 50;

/** 注册一次点击回调：Tauri 通知的 id 映射回会话，点击后跳转。 */
function registerTauriActions(tauri: TauriNotificationModule): void {
  if (tauriActionRegistered || tauri.onAction === undefined) return;
  tauriActionRegistered = true;
  void tauri
    .onAction((event) => {
      const id = event.notification?.id;
      if (id === undefined) return;
      const incoming = tauriClicks.get(id);
      if (incoming === undefined) return;
      tauriClicks.delete(id);
      incoming.onClick?.(incoming.conversationId);
    })
    .catch(() => {
      tauriActionRegistered = false;
    });
}

/** 动态加载 Tauri 通知插件；Web 环境或未安装时返回 null（不抛错）。 */
async function loadTauriNotifications(): Promise<TauriNotificationModule | null> {
  if (getPlatform().kind !== 'tauri') return null;
  if (tauriModulePromise === null) {
    tauriModulePromise = import('@tauri-apps/plugin-notification')
      .then((module) => module as unknown as TauriNotificationModule)
      .catch(() => null);
  }
  return tauriModulePromise;
}

export type PermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

/** 查询/申请通知权限（幂等；Tauri 与浏览器行为统一）。 */
export async function ensureNotificationPermission(): Promise<PermissionState> {
  const tauri = await loadTauriNotifications();
  if (tauri !== null) {
    try {
      if (await tauri.isPermissionGranted()) return 'granted';
      const result = await tauri.requestPermission();
      return result === 'granted' ? 'granted' : result === 'denied' ? 'denied' : 'default';
    } catch {
      return 'unsupported';
    }
  }
  const NotificationCtor = (globalThis as { Notification?: typeof Notification }).Notification;
  if (NotificationCtor === undefined) return 'unsupported';
  if (NotificationCtor.permission === 'granted') return 'granted';
  if (NotificationCtor.permission === 'denied') return 'denied';
  try {
    const result = await NotificationCtor.requestPermission();
    return result === 'granted' ? 'granted' : result === 'denied' ? 'denied' : 'default';
  } catch {
    return 'unsupported';
  }
}

/**
 * 弹一条系统通知。调用方负责先判断偏好（`shouldNotify`）与权限；
 * 这里只做"发出去"，失败返回 false（绝不抛错打断消息链路）。
 */
export async function showIncomingNotification(
  incoming: IncomingNotification,
): Promise<boolean> {
  const tauri = await loadTauriNotifications();
  if (tauri !== null) {
    try {
      if (!(await tauri.isPermissionGranted())) return false;
      registerTauriActions(tauri);
      const id = tauriNextId++;
      tauriClicks.set(id, incoming);
      while (tauriClicks.size > MAX_PENDING_CLICKS) {
        const oldest = tauriClicks.keys().next().value;
        if (oldest === undefined) break;
        tauriClicks.delete(oldest);
      }
      tauri.sendNotification({ id, title: incoming.title, body: incoming.body });
      return true;
    } catch {
      return false;
    }
  }

  const NotificationCtor = (globalThis as { Notification?: typeof Notification }).Notification;
  if (NotificationCtor === undefined || NotificationCtor.permission !== 'granted') return false;
  try {
    const notification = new NotificationCtor(incoming.title, { body: incoming.body, tag: incoming.conversationId });
    notification.onclick = () => {
      incoming.onClick?.(incoming.conversationId);
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}

const BASE_TITLE = 'RoboChat';

/**
 * 把应用窗口拉到前台（通知点击后调用）。
 *
 * Web 端 `window.focus()` 可能被浏览器忽略（无用户手势时），属正常降级；
 * Tauri 端用 `getCurrentWindow().setFocus()`，能真正把窗口提到最前。
 */
export function focusAppWindow(): void {
  if (getPlatform().kind === 'tauri') {
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().setFocus())
      .catch(() => undefined);
    return;
  }
  if (typeof window !== 'undefined') window.focus();
}

/** 未读角标：更新窗口标题（`(3) RoboChat`）；0 时还原。 */
export function setUnreadBadge(totalUnread: number): void {
  if (typeof document === 'undefined') return;
  const count = Number.isFinite(totalUnread) ? Math.max(0, Math.trunc(totalUnread)) : 0;
  const next = count > 0 ? `(${count > 99 ? '99+' : count}) ${BASE_TITLE}` : BASE_TITLE;
  if (document.title !== next) document.title = next;
}

export function resetUnreadBadge(): void {
  setUnreadBadge(0);
}
