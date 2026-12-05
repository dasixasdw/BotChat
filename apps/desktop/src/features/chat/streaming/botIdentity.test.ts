import { describe, expect, it } from 'vitest';
import type { MemberOut } from '@robochat/api-client';

import { botIdentitiesFromMembers } from './botIdentity';

function member(partial: Partial<MemberOut>): MemberOut {
  return {
    joined_at: '2026-12-02T10:00:00.000Z',
    last_read_seq: 0,
    principal_id: 'b1',
    principal_type: 'bot',
    role: 'member',
    ...partial,
  };
}

describe('botIdentitiesFromMembers', () => {
  it('提取仍在本会话的 Bot 成员身份（meta.name / avatar_url）', () => {
    const identities = botIdentitiesFromMembers([
      member({
        principal_id: 'b1',
        meta: { name: '会议助手', avatar_url: 'https://x/a.png', trigger: 'mention' },
      }),
    ]);
    expect(identities).toEqual([
      { bot_id: 'b1', display_name: '会议助手', avatar_url: 'https://x/a.png' },
    ]);
  });

  it('忽略普通用户成员', () => {
    const identities = botIdentitiesFromMembers([
      member({ principal_id: 'u1', principal_type: 'user', meta: { name: '小明' } }),
      member({ principal_id: 'b1', meta: { name: '会议助手', avatar_url: null } }),
    ]);
    expect(identities.map((i) => i.bot_id)).toEqual(['b1']);
  });

  it('忽略已离开的 Bot 成员', () => {
    const identities = botIdentitiesFromMembers([
      member({ principal_id: 'b1', left_at: '2026-12-03T00:00:00.000Z', meta: { name: '会议助手' } }),
    ]);
    expect(identities).toEqual([]);
  });

  it('meta 缺失名称/头像时返回空字符串与 null，不伪造', () => {
    const identities = botIdentitiesFromMembers([member({ principal_id: 'b1', meta: null })]);
    expect(identities).toEqual([{ bot_id: 'b1', display_name: '', avatar_url: null }]);
  });

  it('空成员列表返回空数组', () => {
    expect(botIdentitiesFromMembers([])).toEqual([]);
  });
});
