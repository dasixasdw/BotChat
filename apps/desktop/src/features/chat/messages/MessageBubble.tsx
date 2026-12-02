import { formatDateTime } from '@botchat/shared';

import type { ChatMessage, MessageSendState } from './types';

export interface MessageBubbleProps {
  message: ChatMessage;
  /** 是否为当前登录用户发送（决定左右布局与配色） */
  isMine: boolean;
  /** 重试回调（仅自己的 failed 消息触发） */
  onRetry?: (message: ChatMessage) => void;
}

/** 非默认态的发送状态文案；sent 为默认态，不额外标注。 */
const SEND_STATE_LABEL: Record<MessageSendState, string | null> = {
  sending: '发送中…',
  sent: null,
  failed: '发送失败',
};

/** 单条聊天消息气泡。 */
export function MessageBubble({ message, isMine, onRetry }: MessageBubbleProps) {
  const statusLabel = SEND_STATE_LABEL[message.send_state];
  const isFailed = message.send_state === 'failed';

  return (
    <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[75%] rounded-2xl px-3 py-2 ${
          isMine ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-100'
        } ${isFailed ? 'border border-red-500/40' : ''}`}
      >
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
          {message.content.trim().length === 0 ? '（空消息）' : message.content}
        </p>
        <div
          className={`mt-1 flex items-center gap-1.5 text-[11px] ${
            isMine ? 'text-indigo-200/80' : 'text-slate-400'
          }`}
        >
          {statusLabel !== null ? (
            <span className={isFailed ? 'font-medium text-red-300' : undefined}>{statusLabel}</span>
          ) : null}
          {isMine && isFailed && onRetry ? (
            <button
              type="button"
              onClick={() => onRetry(message)}
              className="text-indigo-300 underline-offset-2 hover:underline"
            >
              重试
            </button>
          ) : null}
          <span>{formatDateTime(message.created_at)}</span>
        </div>
      </div>
    </div>
  );
}
