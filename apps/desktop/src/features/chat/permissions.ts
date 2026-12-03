/**
 * 会话内权限矩阵（客户端镜像）。
 *
 * 与后端 `apps/server/app/core/authz.py` 保持一致——**服务端才是唯一裁决点**，
 * 这里的判断只用于「显示/隐藏按钮」，不能作为安全边界。
 * 两边不一致时以后端为准；因此本文件与后端矩阵一一对应，改动需同步。
 */

export type ConversationRole = 'owner' | 'admin' | 'member' | 'bot';

export type ConversationAction =
  | 'conversation.read'
  | 'conversation.update'
  | 'conversation.member_add'
  | 'conversation.member_remove'
  | 'message.send'
  | 'message.read'
  | 'message.recall'
  | 'member.mute'
  | 'member.pin'
  | 'member.role_change';

const ALL_OWNER_ACTIONS: readonly ConversationAction[] = [
  'conversation.read',
  'conversation.update',
  'conversation.member_add',
  'conversation.member_remove',
  'message.send',
  'message.read',
  'message.recall',
  'member.mute',
  'member.pin',
  'member.role_change',
];

/** 角色 → 允许的动作（默认拒绝：不在集合里即禁止）。 */
export const CONVERSATION_PERMISSIONS: Record<ConversationRole, readonly ConversationAction[]> = {
  owner: ALL_OWNER_ACTIONS,
  admin: [
    'conversation.read',
    'conversation.update',
    'conversation.member_add',
    'conversation.member_remove',
    'message.send',
    'message.read',
    'message.recall',
    'member.mute',
    'member.pin',
  ],
  member: ['conversation.read', 'message.send', 'message.read', 'message.recall', 'member.mute', 'member.pin'],
  bot: ['conversation.read', 'message.send', 'message.read'],
};

const PERMISSION_SETS: Record<string, ReadonlySet<string>> = Object.fromEntries(
  Object.entries(CONVERSATION_PERMISSIONS).map(([role, actions]) => [role, new Set(actions)]),
);

/** 未知/缺失角色按最小权限处理（空集）。 */
export function can(role: string | null | undefined, action: ConversationAction): boolean {
  if (role === null || role === undefined) return false;
  const granted = PERMISSION_SETS[role];
  return granted !== undefined && granted.has(action);
}

/** 群主或管理员：可邀请、可踢人、可改群资料。 */
export function isManager(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

const ROLE_LABELS: Record<string, string> = {
  owner: '群主',
  admin: '管理员',
  member: '成员',
  bot: 'Bot',
};

export function roleLabel(role: string | null | undefined): string {
  if (role === null || role === undefined) return '成员';
  return ROLE_LABELS[role] ?? role;
}
