import { describe, expect, it } from 'vitest';

import { deriveWsUrl, mapSocketStatus } from './runtimeManager';

describe('deriveWsUrl', () => {
  it('HTTP → WS', () => {
    expect(deriveWsUrl('http://127.0.0.1:8000')).toBe('ws://127.0.0.1:8000/ws');
  });

  it('HTTPS → WSS', () => {
    expect(deriveWsUrl('https://example.com')).toBe('wss://example.com/ws');
  });

  it('去除末尾斜杠', () => {
    expect(deriveWsUrl('http://127.0.0.1:8000/')).toBe('ws://127.0.0.1:8000/ws');
  });
});

describe('mapSocketStatus', () => {
  it('connected → online', () => {
    expect(mapSocketStatus('connected')).toBe('online');
  });

  it('connecting/authenticating/reconnecting → reconnecting', () => {
    expect(mapSocketStatus('connecting')).toBe('reconnecting');
    expect(mapSocketStatus('authenticating')).toBe('reconnecting');
    expect(mapSocketStatus('reconnecting')).toBe('reconnecting');
  });

  it('offline/idle → offline', () => {
    expect(mapSocketStatus('offline')).toBe('offline');
    expect(mapSocketStatus('idle')).toBe('offline');
  });
});
