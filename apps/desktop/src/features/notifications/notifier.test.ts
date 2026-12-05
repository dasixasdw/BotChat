// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setUnreadBadge } from './notifier';
import {
  NOTIFICATION_STORAGE_KEY,
  shouldNotify,
  useNotificationSettings,
} from './settings';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  useNotificationSettings.setState({ enabled: true, dnd: false });
});

describe('shouldNotify', () => {
  const base = {
    enabled: true,
    dnd: false,
    muted: false,
    conversationId: 'c1',
    activeConversationId: null as string | null,
    windowFocused: false,
  };

  it('默认情况下应弹通知', () => {
    expect(shouldNotify(base)).toBe(true);
  });

  it('总开关关闭 / 免打扰 / 会话静音都不弹', () => {
    expect(shouldNotify({ ...base, enabled: false })).toBe(false);
    expect(shouldNotify({ ...base, dnd: true })).toBe(false);
    expect(shouldNotify({ ...base, muted: true })).toBe(false);
  });

  it('正在看的会话不弹（消息已在界面里显示）', () => {
    expect(shouldNotify({ ...base, activeConversationId: 'c1' })).toBe(false);
  });

  it('窗口处于焦点时不弹', () => {
    expect(shouldNotify({ ...base, windowFocused: true })).toBe(false);
  });
});

describe('通知偏好持久化', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('切换开关会写入 localStorage', () => {
    useNotificationSettings.getState().setDnd(true);
    const raw = localStorage.getItem(NOTIFICATION_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw ?? '{}')).toEqual({ enabled: true, dnd: true });
  });

  it('关闭总开关也会持久化', () => {
    useNotificationSettings.getState().setEnabled(false);
    expect(JSON.parse(localStorage.getItem(NOTIFICATION_STORAGE_KEY) ?? '{}')).toEqual({
      enabled: false,
      dnd: false,
    });
  });
});

describe('未读角标', () => {
  it('有未读时写入窗口标题，清零后还原', () => {
    setUnreadBadge(3);
    expect(document.title).toBe('(3) RoboChat');
    setUnreadBadge(0);
    expect(document.title).toBe('RoboChat');
  });

  it('超过 99 显示 99+，非法值按 0 处理', () => {
    setUnreadBadge(120);
    expect(document.title).toBe('(99+) RoboChat');
    setUnreadBadge(Number.NaN);
    expect(document.title).toBe('RoboChat');
  });
});
