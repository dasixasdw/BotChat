import { useState, type ChangeEvent, type KeyboardEvent } from 'react';

import { Button } from '@botchat/ui';

export interface ComposerProps {
  /** 输入内容（受控，由父组件管理，组件不负责清空） */
  value: string;
  /** 内容变化时回调 */
  onChange: (value: string) => void;
  /** 发送回调：内容已 trim 且保证非空 */
  onSend: (content: string) => void;
  disabled?: boolean;
  /** 字数上限；不传则不限制、不显示计数 */
  maxLength?: number;
  placeholder?: string;
}

/**
 * 聊天消息输入框。
 *
 * - Enter 发送，Shift+Enter 换行；
 * - 中文输入法组合（composition）期间 Enter 不触发发送；
 * - 只做展示与回调，不包含网络请求或业务状态，value 由父组件管理。
 */
export function Composer({
  value,
  onChange,
  onSend,
  disabled = false,
  maxLength,
  placeholder,
}: ComposerProps) {
  const [composing, setComposing] = useState(false);

  const canSend = !disabled && value.trim().length > 0;

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const next = event.target.value;
    // 受控输入 + maxLength 兜底：超出上限不向上传递（原生 maxLength 之外的第二层保护）
    if (maxLength !== undefined && next.length > maxLength) return;
    onChange(next);
  }

  function send() {
    const content = value.trim();
    if (disabled || content.length === 0) return;
    onSend(content);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter') return;
    if (event.shiftKey) return; // Shift+Enter：换行
    // IME 组合中不发送；nativeEvent.isComposing 兜底 compositionend 晚于 keydown 的浏览器
    if (composing || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  }

  return (
    <div className="flex items-end gap-2 rounded-xl border border-slate-700 bg-slate-900/70 p-2 transition focus-within:border-indigo-400">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <textarea
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          disabled={disabled}
          maxLength={maxLength}
          placeholder={placeholder}
          rows={1}
          className="max-h-40 min-h-[2.75rem] w-full resize-none bg-transparent px-2 py-1.5 text-sm text-slate-100 outline-none placeholder:text-slate-500 disabled:cursor-not-allowed disabled:text-slate-500"
        />
        {maxLength !== undefined ? (
          <span className="self-end px-1 text-[11px] tabular-nums text-slate-500">
            {value.length} / {maxLength}
          </span>
        ) : null}
      </div>
      <Button
        type="button"
        variant="primary"
        disabled={!canSend}
        onClick={send}
        className="shrink-0"
      >
        发送
      </Button>
    </div>
  );
}
