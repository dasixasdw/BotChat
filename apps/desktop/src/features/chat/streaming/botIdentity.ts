import type { MemberOut } from '@robochat/api-client';

/** Bot 成员的身份快照（来自会话成员的 `meta`，供流式草稿展示 Bot 名称/头像）。 */
export interface BotIdentity {
  bot_id: string;
  display_name: string;
  avatar_url: string | null;
}

/**
 * 从会话成员中提取仍在本会话（`left_at` 为空）的 Bot 成员身份。
 *
 * `message.delta` 只带 `bot_id`，不含名称/头像；Bot 成员在绑定时的
 * `meta.name` / `meta.avatar_url` 是同一 `bot_id` 下的可靠身份快照。
 * 快照缺失时返回空字符串 / null，由展示层回退为通用「Bot」标识，不伪造名称。
 */
export function botIdentitiesFromMembers(members: readonly MemberOut[]): BotIdentity[] {
  const identities: BotIdentity[] = [];
  for (const member of members) {
    if (member.principal_type !== 'bot') continue;
    if (member.left_at != null) continue;
    const meta = member.meta;
    identities.push({
      bot_id: member.principal_id,
      display_name: typeof meta?.name === 'string' ? meta.name : '',
      avatar_url: typeof meta?.avatar_url === 'string' ? meta.avatar_url : null,
    });
  }
  return identities;
}
