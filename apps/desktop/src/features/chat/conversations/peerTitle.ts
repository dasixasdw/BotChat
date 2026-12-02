import { apiClient } from '../../auth/api';

/**
 * 解析 direct 会话的对方名称（用于会话列表标题）。
 * - 通过 listMembers 找到除当前用户外的唯一 user 成员；
 * - 再取该成员公开资料，优先 display_name，缺失回退 username；
 * - 无法获取时返回「单聊」，绝不把当前用户或错误用户当作对方。
 */
export async function resolveDirectPeerTitle(
  conversationId: string,
  currentUserId: string,
): Promise<string> {
  try {
    const members = await apiClient.listMembers(conversationId);
    const peer = members.find(
      (member) => member.principal_type === 'user' && member.principal_id !== currentUserId,
    );
    if (peer == null) return '单聊';
    const user = await apiClient.getUser(peer.principal_id);
    return user.display_name?.trim() || user.username?.trim() || '单聊';
  } catch {
    return '单聊';
  }
}
