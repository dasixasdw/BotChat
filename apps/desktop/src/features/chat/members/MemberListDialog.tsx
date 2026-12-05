import type { ConversationOut, MemberOut, PublicUser } from '@robochat/api-client';
import { Button } from '@robochat/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { apiClient } from '../../auth/api';
import {
  ConversationSettingsDialog,
  type ConversationUpdateInput,
} from '../conversations/ConversationSettingsDialog';
import { can, roleLabel } from '../permissions';
import { InviteMembersDialog } from './InviteMembersDialog';

export interface MemberListDialogProps {
  conversationId: string;
  currentUserId: string;
  myRole: string;
  title?: string | null;
  announcement?: string | null;
  avatarUrl?: string | null;
  onClose: () => void;
  /** 成员变更后回调（父组件用于刷新会话列表/成员数）。 */
  onChanged?: () => void;
  /** 本人退群/被移出后回调（父组件用于退出会话、禁用输入）。 */
  onLeft?: () => void;
  /** 测试注入 */
  listMembers?: (conversationId: string) => Promise<MemberOut[]>;
  getUsersBatch?: (userIds: string[]) => Promise<PublicUser[]>;
  removeMember?: (conversationId: string, memberId: string) => Promise<void>;
  updateMemberRole?: (
    conversationId: string,
    memberId: string,
    role: 'admin' | 'member',
  ) => Promise<MemberOut>;
  updateConversation?: (
    conversationId: string,
    payload: ConversationUpdateInput,
  ) => Promise<ConversationOut>;
}

type LoadStatus = 'loading' | 'success' | 'error';

function initial(name: string): string {
  return (name.charAt(0) || '?').toUpperCase();
}

/**
 * 群成员管理面板（M3-GROUP-C2 / 权限管理）。
 *
 * 权限完全按 `features/chat/permissions.ts`（= 后端 authz 矩阵）决定按钮可见性：
 * - 群主：邀请 / 移除 / 设为管理员 / 取消管理员
 * - 管理员：邀请 / 移除（不能动角色、不能移除群主）
 * - 成员：只能退出群聊
 */
export function MemberListDialog({
  conversationId,
  currentUserId,
  myRole,
  title,
  announcement,
  avatarUrl,
  onClose,
  onChanged,
  onLeft,
  listMembers,
  getUsersBatch,
  removeMember,
  updateMemberRole,
  updateConversation,
}: MemberListDialogProps) {
  const doListMembers = useMemo(
    () => listMembers ?? ((id: string) => apiClient.listMembers(id)),
    [listMembers],
  );
  const doGetUsers = useMemo(
    () => getUsersBatch ?? ((ids: string[]) => apiClient.getUsersBatch(ids)),
    [getUsersBatch],
  );
  const doRemove =
    removeMember ?? ((cid: string, uid: string) => apiClient.removeMember(cid, uid));
  const doUpdateRole =
    updateMemberRole ??
    ((cid: string, uid: string, role: 'admin' | 'member') =>
      apiClient.updateMemberRole(cid, uid, { role }));

  const [status, setStatus] = useState<LoadStatus>('loading');
  const [members, setMembers] = useState<MemberOut[]>([]);
  const [profiles, setProfiles] = useState<Record<string, PublicUser>>({});
  const [error, setError] = useState<string | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [displayTitle, setDisplayTitle] = useState<string | null>(title ?? null);
  const [displayNotice, setDisplayNotice] = useState<string | null>(announcement ?? null);

  const reload = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const list = await doListMembers(conversationId);
      const active = list.filter((member) => member.left_at === null || member.left_at === undefined);
      setMembers(active);
      const ids = [...new Set(active.map((member) => member.principal_id))];
      if (ids.length > 0) {
        const users = await doGetUsers(ids);
        setProfiles(Object.fromEntries(users.map((user) => [user.id, user])));
      } else {
        setProfiles({});
      }
      setStatus('success');
    } catch (cause) {
      setStatus('error');
      setError(cause instanceof Error ? cause.message : '加载成员失败');
    }
  }, [conversationId, doListMembers, doGetUsers]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    setDisplayTitle(title ?? null);
  }, [title]);

  useEffect(() => {
    setDisplayNotice(announcement ?? null);
  }, [announcement]);

  async function handleRemove(memberId: string) {
    setBusyMemberId(memberId);
    setError(null);
    try {
      await doRemove(conversationId, memberId);
      if (memberId === currentUserId) {
        onLeft?.();
        return;
      }
      await reload();
      onChanged?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败');
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleRole(memberId: string, role: 'admin' | 'member') {
    setBusyMemberId(memberId);
    setError(null);
    try {
      await doUpdateRole(conversationId, memberId, role);
      await reload();
      onChanged?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败');
    } finally {
      setBusyMemberId(null);
    }
  }

  const canInvite = can(myRole, 'conversation.member_add');
  const canRemove = can(myRole, 'conversation.member_remove');
  const canChangeRole = can(myRole, 'member.role_change');
  const canLeave = myRole !== 'owner';
  const canEditProfile = can(myRole, 'conversation.update');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6">
      <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-100">
              {displayTitle !== null && displayTitle.length > 0 ? displayTitle : '群成员'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              我的角色：{roleLabel(myRole)} · {members.length} 人
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-500 transition hover:text-slate-300"
            aria-label="关闭"
          >
            ✕
          </button>
        </header>

        {displayNotice !== null && displayNotice.length > 0 ? (
          <div className="border-b border-slate-800 bg-slate-950/40 px-5 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">群公告</p>
            <p className="mt-1 whitespace-pre-wrap text-xs text-slate-300">{displayNotice}</p>
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {status === 'loading' ? <p className="px-2 py-6 text-center text-xs text-slate-500">加载中…</p> : null}
          {status === 'error' ? (
            <div className="space-y-2 px-2 py-4 text-center">
              <p className="text-xs text-red-400">{error ?? '加载成员失败'}</p>
              <Button variant="secondary" onClick={() => void reload()}>
                重试
              </Button>
            </div>
          ) : null}
          {status === 'success' ? (
            <ul className="space-y-1">
              {members.map((member) => {
                const profile = profiles[member.principal_id];
                const displayName = profile?.display_name ?? member.principal_id.slice(0, 8);
                const isSelf = member.principal_id === currentUserId;
                const isOwner = member.role === 'owner';
                const busy = busyMemberId === member.principal_id;
                return (
                  <li
                    key={member.principal_id}
                    data-testid={`member-${member.principal_id}`}
                    className="flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-slate-800/40"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-slate-700 text-xs font-semibold text-slate-200">
                      {initial(displayName)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-slate-100">
                        {displayName}
                        {isSelf ? <span className="ml-1 text-xs text-slate-500">（我）</span> : null}
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        {profile !== undefined ? `@${profile.username}` : member.principal_id.slice(0, 8)}
                      </span>
                    </span>
                    <span
                      className={
                        isOwner
                          ? 'shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-300'
                          : member.role === 'admin'
                            ? 'shrink-0 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] text-indigo-300'
                            : 'shrink-0 rounded-full bg-slate-700/40 px-2 py-0.5 text-[11px] text-slate-400'
                      }
                    >
                      {roleLabel(member.role)}
                    </span>
                    {!isSelf && canChangeRole && !isOwner ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleRole(member.principal_id, member.role === 'admin' ? 'member' : 'admin')
                        }
                        className="shrink-0 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-300 transition hover:border-indigo-500 hover:text-indigo-300 disabled:opacity-50"
                      >
                        {member.role === 'admin' ? '取消管理员' : '设为管理员'}
                      </button>
                    ) : null}
                    {!isSelf && canRemove && !isOwner ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRemove(member.principal_id)}
                        className="shrink-0 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-red-300 transition hover:border-red-500 disabled:opacity-50"
                      >
                        移除
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>

        {error !== null && status === 'success' ? (
          <p data-testid="member-error" className="px-5 pb-2 text-xs text-red-400">
            {error}
          </p>
        ) : null}

        <footer className="flex items-center justify-between gap-2 border-t border-slate-800 px-5 py-3">
          <div className="flex gap-2">
            {canEditProfile ? (
              <Button variant="secondary" onClick={() => setShowSettings(true)}>
                群资料
              </Button>
            ) : null}
            {canInvite ? (
              <Button variant="secondary" onClick={() => setShowInvite(true)}>
                邀请成员
              </Button>
            ) : null}
            {canLeave ? (
              <Button
                variant="ghost"
                onClick={() => void handleRemove(currentUserId)}
                disabled={busyMemberId === currentUserId}
              >
                退出群聊
              </Button>
            ) : null}
          </div>
          <Button variant="ghost" onClick={onClose}>
            关闭
          </Button>
        </footer>
      </div>

      {showSettings ? (
        <ConversationSettingsDialog
          conversationId={conversationId}
          title={displayTitle}
          announcement={displayNotice}
          avatarUrl={avatarUrl}
          onClose={() => setShowSettings(false)}
          onSaved={(conversation) => {
            setDisplayTitle(conversation.title ?? null);
            setDisplayNotice(conversation.announcement ?? null);
            onChanged?.();
          }}
          updateConversation={updateConversation}
        />
      ) : null}

      {showInvite ? (
        <InviteMembersDialog
          conversationId={conversationId}
          existingMemberIds={members.map((member) => member.principal_id)}
          onClose={() => setShowInvite(false)}
          onInvited={() => {
            setShowInvite(false);
            void reload();
            onChanged?.();
          }}
        />
      ) : null}
    </div>
  );
}
