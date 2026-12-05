import { formatDateTime } from '@robochat/shared';

import type { ConversationSummary } from './types';

export interface ConversationItemProps {
  conversation: ConversationSummary;
  selected: boolean;
  onSelect: (id: string) => void;
}

const EMPTY_TIME_PLACEHOLDER = '—';

/** 复用 formatDateTime，但先对空/无效时间做安全兜底。 */
function formatTime(iso: string | null): string {
  if (iso == null || iso === '') return EMPTY_TIME_PLACEHOLDER;
  return Number.isNaN(new Date(iso).getTime()) ? EMPTY_TIME_PLACEHOLDER : formatDateTime(iso);
}

/** 未读数展示：0 不显示，超过 99 显示 99+。 */
function formatUnread(unread: number): string | null {
  if (unread <= 0) return null;
  return unread > 99 ? '99+' : String(unread);
}

/** 单条会话列表项。 */
export function ConversationItem({ conversation, selected, onSelect }: ConversationItemProps) {
  const unreadLabel = formatUnread(conversation.unread);
  const preview = conversation.last_message_is_mine
    ? `你：${conversation.last_message_preview}`
    : conversation.last_message_preview;

  return (
    <button
      type="button"
      onClick={() => onSelect(conversation.id)}
      aria-current={selected ? 'true' : undefined}
      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition ${
        selected
          ? 'bg-indigo-500/20 ring-1 ring-inset ring-indigo-500/40'
          : 'hover:bg-slate-800/60'
      }`}
    >
      <div
        className={`grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold ${
          selected ? 'bg-indigo-500/40 text-indigo-100' : 'bg-slate-700 text-slate-200'
        }`}
      >
        {(conversation.title.charAt(0) || '?').toUpperCase()}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`min-w-0 truncate text-sm font-medium ${
              selected ? 'text-white' : 'text-slate-100'
            }`}
          >
            {conversation.title}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {conversation.pinned ? (
              <span className="text-[10px] text-amber-400/80" title="置顶">
                置顶
              </span>
            ) : null}
            <span className="text-[11px] text-slate-500">{formatTime(conversation.last_message_at)}</span>
          </div>
        </div>

        <div className="mt-0.5 flex items-center justify-between gap-2">
          <span className={`min-w-0 truncate text-xs ${selected ? 'text-slate-300' : 'text-slate-400'}`}>
            {preview}
          </span>
          {unreadLabel !== null ? (
            <span className="shrink-0 rounded-full bg-indigo-500 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
              {unreadLabel}
            </span>
          ) : null}
        </div>
      </div>
    </button>
  );
}
