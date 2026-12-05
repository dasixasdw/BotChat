import { listKemAlgorithms, loadPolarLacProviders } from '@robochat/crypto';
import { create } from 'zustand';

export type WasmInitStatus = 'idle' | 'loading' | 'ready' | 'failed';

interface AlgorithmInitState {
  status: WasmInitStatus;
}

export const useAlgorithmInitStore = create<AlgorithmInitState>(() => ({ status: 'idle' }));

let initPromise: Promise<boolean> | null = null;

/**
 * 单飞初始化 PolarLAC WASM。
 * - 并发调用共享同一 Promise，避免重复加载；
 * - ready 后立即返回 true（不再重复加载）；
 * - failed 后下一次调用会重试。
 */
export function initPolarLac(): Promise<boolean> {
  const state = useAlgorithmInitStore.getState();
  if (state.status === 'ready') return Promise.resolve(true);
  if (initPromise !== null) return initPromise;
  useAlgorithmInitStore.setState({ status: 'loading' });
  initPromise = loadPolarLacProviders()
    .then((providers) => {
      const ok = providers.length > 0;
      useAlgorithmInitStore.setState({ status: ok ? 'ready' : 'failed' });
      return ok;
    })
    .catch(() => {
      useAlgorithmInitStore.setState({ status: 'failed' });
      return false;
    })
    .finally(() => {
      initPromise = null;
    });
  return initPromise;
}

/** 确认 polar-lac-256 provider 已注册且可用。 */
export function isPolarLacRegistered(): boolean {
  return listKemAlgorithms().some((info) => info.id === 'polar-lac-256' && info.available);
}
