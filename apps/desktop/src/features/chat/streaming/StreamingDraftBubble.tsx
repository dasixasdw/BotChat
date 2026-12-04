import { BotBadge, SenderAvatar } from '../messages/SenderAvatar';
import type { StreamingDraft } from './types';

export interface StreamingDraftBubbleProps {
  draft: StreamingDraft;
  /** 取消进行中的 run（仅 streaming 态提供） */
  onCancel?: (draft: StreamingDraft) => void;
  /** 重试失败 run（仅 failed 态提供） */
  onRetry?: (draft: StreamingDraft) => void;
}

const ACTION_BUTTON =
  'shrink-0 rounded-md border border-white/20 px-1.5 py-0.5 transition hover:border-white/50 disabled:cursor-not-allowed disabled:opacity-60';

/** 单条 Bot 流式草稿气泡（临时明文态，不落库、不占 seq）。 */
export function StreamingDraftBubble({ draft, onCancel, onRetry }: StreamingDraftBubbleProps) {
  const isFailed = draft.status === 'failed';
  const text = draft.chunks.join('');
  const pendingCancel = draft.pendingAction === 'cancel';
  const pendingRetry = draft.pendingAction === 'retry';
  const senderName = draft.sender_display_name?.trim() ?? '';
  const avatarName = senderName || 'Bot';

  return (
    <div className="flex items-start gap-2 justify-start">
      <SenderAvatar name={avatarName} avatarUrl={draft.sender_avatar_url} />
      <div className="min-w-0 max-w-[75%]">
        <div className="mb-1 flex items-center gap-1.5">
          {senderName.length > 0 ? (
            <span className="text-xs font-medium text-slate-300">{senderName}</span>
          ) : null}
          <BotBadge />
        </div>
        <div
          className={`rounded-2xl bg-slate-800 px-3 py-2 text-slate-100 ${
            isFailed ? 'border border-red-500/40' : ''
          }`}
        >
          {isFailed ? (
            <p className="break-words text-sm leading-relaxed">{draft.error?.message ?? ''}</p>
          ) : (
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
              {text.length === 0 ? '…' : text}
            </p>
          )}
          <div
            className={`mt-1 flex items-center gap-1.5 text-[11px] ${
              isFailed ? 'text-red-300' : 'text-slate-400'
            }`}
          >
            <span>{isFailed ? '生成失败' : '生成中…'}</span>
            {isFailed ? (
              onRetry ? (
                pendingRetry ? (
                  <button type="button" disabled className={ACTION_BUTTON}>
                    重试中…
                  </button>
                ) : (
                  <button type="button" onClick={() => onRetry(draft)} className={ACTION_BUTTON}>
                    重试
                  </button>
                )
              ) : null
            ) : onCancel ? (
              pendingCancel ? (
                <button type="button" disabled className={ACTION_BUTTON}>
                  取消中…
                </button>
              ) : (
                <button type="button" onClick={() => onCancel(draft)} className={ACTION_BUTTON}>
                  取消
                </button>
              )
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
