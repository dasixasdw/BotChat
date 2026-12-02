export interface AlgorithmOption {
  id: string;
  label: string;
  /** 当前是否有本地私钥可切换（未初始化时为 false）。 */
  available: boolean;
}

export interface AlgorithmSettingsProps {
  /** 是否已初始化 E2EE（有客户端与密钥）。 */
  initialized: boolean;
  /** 当前发送算法 id；未初始化时为 null。 */
  currentAlgorithmId: string | null;
  algorithms: readonly AlgorithmOption[];
  /** 正在切换的算法 id；null 表示无切换中。 */
  switchingAlgorithmId: string | null;
  error: string | null;
  onSwitch: (algorithmId: string) => void;
}

const TONE_CLASS: Record<string, string> = {
  current: 'text-indigo-300',
  switching: 'text-slate-400',
  available: 'text-slate-400',
  unavailable: 'text-slate-500',
};

function statusOf(
  option: AlgorithmOption,
  currentAlgorithmId: string | null,
  switchingAlgorithmId: string | null,
): { label: string; tone: keyof typeof TONE_CLASS } {
  if (option.id === currentAlgorithmId) return { label: '使用中', tone: 'current' };
  if (option.id === switchingAlgorithmId) return { label: '切换中…', tone: 'switching' };
  if (option.available) return { label: '可用', tone: 'available' };
  return { label: '暂不可用', tone: 'unavailable' };
}

/** 算法设置面板（纯展示 + 回调，状态由父组件注入，便于独立测试）。 */
export function AlgorithmSettings({
  initialized,
  currentAlgorithmId,
  algorithms,
  switchingAlgorithmId,
  error,
  onSwitch,
}: AlgorithmSettingsProps) {
  const currentLabel = algorithms.find((a) => a.id === currentAlgorithmId)?.label ?? null;
  const busy = switchingAlgorithmId !== null;

  return (
    <div className="space-y-4">
      {!initialized ? (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          加密功能尚未初始化：密钥生成与公钥上报将在后续接入，当前无法切换算法。
        </p>
      ) : null}

      <div>
        <p className="text-xs text-slate-400">当前发送算法</p>
        <p className="text-sm font-medium text-slate-100">{currentLabel ?? '未初始化'}</p>
      </div>

      <ul className="space-y-1">
        {algorithms.map((option) => {
          const status = statusOf(option, currentAlgorithmId, switchingAlgorithmId);
          const canSwitch = option.available && !busy && option.id !== currentAlgorithmId;
          return (
            <li
              key={option.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-sm text-slate-100">{option.label}</p>
                <p className={`text-xs ${TONE_CLASS[status.tone]}`}>{status.label}</p>
              </div>
              {canSwitch ? (
                <button
                  type="button"
                  onClick={() => onSwitch(option.id)}
                  className="shrink-0 rounded-md border border-indigo-500/40 bg-indigo-500/10 px-3 py-1 text-xs text-indigo-300 transition hover:bg-indigo-500/20"
                >
                  切换
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>

      {error !== null ? <p className="text-xs text-red-400">{error}</p> : null}
    </div>
  );
}
