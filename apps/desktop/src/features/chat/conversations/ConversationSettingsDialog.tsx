import type { ConversationOut } from '@robochat/api-client';
import { Button } from '@robochat/ui';
import { useState } from 'react';

import { apiClient } from '../../auth/api';

export interface ConversationUpdateInput {
  title?: string;
  announcement?: string | null;
  avatar_url?: string | null;
}

export interface ConversationSettingsDialogProps {
  conversationId: string;
  title?: string | null;
  announcement?: string | null;
  avatarUrl?: string | null;
  onClose: () => void;
  /** 保存成功后回调（父组件据此刷新会话标题/公告）。 */
  onSaved?: (conversation: ConversationOut) => void;
  /** 测试注入 */
  updateConversation?: (
    conversationId: string,
    payload: ConversationUpdateInput,
  ) => Promise<ConversationOut>;
}

/**
 * 群资料编辑（M3-GROUP-C5）：群名称 / 群公告 / 群头像 URL。
 *
 * 权限由调用方门控（仅 owner/admin 能打开）；服务端 `PATCH /conversations/{id}`
 * 对 title/avatar_url/announcement 分别校验 `conversation.update`。
 */
export function ConversationSettingsDialog({
  conversationId,
  title,
  announcement,
  avatarUrl,
  onClose,
  onSaved,
  updateConversation,
}: ConversationSettingsDialogProps) {
  const doUpdate =
    updateConversation ??
    ((id: string, payload: ConversationUpdateInput) => apiClient.updateConversation(id, payload));

  const [name, setName] = useState(title ?? '');
  const [notice, setNotice] = useState(announcement ?? '');
  const [avatar, setAvatar] = useState(avatarUrl ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSave = !saving;

  async function handleSave() {
    const nextName = name.trim();
    if (nextName.length === 0) {
      setError('群名称不能为空');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await doUpdate(conversationId, {
        title: nextName,
        announcement: notice.trim(),
        avatar_url: avatar.trim() === '' ? null : avatar.trim(),
      });
      onSaved?.(updated);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-6">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-100">群资料</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="text-slate-500 transition hover:text-slate-300"
          >
            ✕
          </button>
        </header>

        <div className="space-y-4 px-5 py-4">
          <label className="block space-y-1 text-xs text-slate-400">
            <span>群名称</span>
            <input
              aria-label="群名称"
              value={name}
              maxLength={64}
              onChange={(event) => setName(event.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            />
          </label>

          <label className="block space-y-1 text-xs text-slate-400">
            <span>群公告</span>
            <textarea
              aria-label="群公告"
              value={notice}
              rows={4}
              maxLength={2000}
              onChange={(event) => setNotice(event.target.value)}
              className="w-full resize-none rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            />
          </label>

          <label className="block space-y-1 text-xs text-slate-400">
            <span>群头像（URL）</span>
            <input
              aria-label="群头像"
              value={avatar}
              maxLength={512}
              placeholder="https://…（留空表示清除）"
              onChange={(event) => setAvatar(event.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
            />
          </label>

          {error !== null ? (
            <p data-testid="conversation-settings-error" className="text-xs text-red-400">
              {error}
            </p>
          ) : null}
        </div>

        <footer className="flex justify-end gap-2 border-t border-slate-800 px-5 py-3">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" onClick={() => void handleSave()} disabled={!canSave}>
            {saving ? '保存中…' : '保存'}
          </Button>
        </footer>
      </div>
    </div>
  );
}
