export type ConnectionStatus = 'online' | 'offline' | 'reconnecting';

export interface ConnectionBadgeProps {
  status: ConnectionStatus;
}

const STATUS_META: Record<
  ConnectionStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  online: { label: '在线', dotClass: 'bg-emerald-400', textClass: 'text-emerald-300' },
  offline: { label: '离线', dotClass: 'bg-slate-500', textClass: 'text-slate-400' },
  reconnecting: { label: '重连中', dotClass: 'bg-amber-400 animate-pulse', textClass: 'text-amber-300' },
};

/**
 * 连接状态徽标。
 * 只负责展示，不读取网络状态、不调用 API、不触发重连；
 * 状态由父组件通过 Props 注入（未注入时不渲染）。
 */
export function ConnectionBadge({ status }: ConnectionBadgeProps) {
  const meta = STATUS_META[status];
  return (
    <span
      role="status"
      aria-label={`连接状态：${meta.label}`}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900/70 px-2.5 py-1 text-xs"
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${meta.dotClass}`} />
      <span className={meta.textClass}>{meta.label}</span>
    </span>
  );
}
