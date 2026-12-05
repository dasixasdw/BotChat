import { describe, expect, it } from 'vitest';
import type { MemberOut } from '@robochat/api-client';

import { resolveBotMentions, sessionBotsFromMembers } from './sessionBot';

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

const bot = { bot_id: 'b1', name: '会议助手' };

describe('sessionBotsFromMembers', () => {
  it('提取仍活跃的 Bot 成员及其展示名', () => {
    expect(
      sessionBotsFromMembers([
        member({ principal_id: 'b1', meta: { name: '会议助手', trigger: 'mention' } }),
      ]),
    ).toEqual([bot]);
  });

  it('忽略普通用户成员', () => {
    expect(
      sessionBotsFromMembers([
        member({ principal_id: 'u1', principal_type: 'user', meta: { name: '小明' } }),
        member({ principal_id: 'b1', meta: { name: '会议助手' } }),
      ]),
    ).toEqual([bot]);
  });

  it('忽略已解绑（left_at）的 Bot 成员', () => {
    expect(
      sessionBotsFromMembers([
        member({
          principal_id: 'b1',
          left_at: '2026-12-03T00:00:00.000Z',
          meta: { name: '会议助手' },
        }),
      ]),
    ).toEqual([]);
  });

  it('meta 缺失名称时 name 为空字符串', () => {
    expect(sessionBotsFromMembers([member({ principal_id: 'b1', meta: null })])).toEqual([
      { bot_id: 'b1', name: '' },
    ]);
  });

  it('空成员列表返回空数组', () => {
    expect(sessionBotsFromMembers([])).toEqual([]);
  });
});

describe('resolveBotMentions', () => {
  it('mention 命中 Bot 展示名时生成 bot 提及', () => {
    expect(
      resolveBotMentions([{ kind: 'mention', name: '会议助手' }], [bot]),
    ).toEqual([{ principal_type: 'bot', principal_id: 'b1', kind: 'mention' }]);
  });

  it('mention 名称不匹配任何 Bot 时不产生提及', () => {
    expect(resolveBotMentions([{ kind: 'mention', name: '不存在' }], [bot])).toEqual([]);
  });

  it('mention 名称匹配的是用户而非 Bot 时不产生提及', () => {
    expect(resolveBotMentions([{ kind: 'mention', name: '小明' }], [bot])).toEqual([]);
  });

  it('command 且会话内恰好一个 Bot 时命中该 Bot', () => {
    expect(resolveBotMentions([{ kind: 'command', name: 'help' }], [bot])).toEqual([
      { principal_type: 'bot', principal_id: 'b1', kind: 'command' },
    ]);
  });

  it('command 但会话内无 Bot 时不产生提及', () => {
    expect(resolveBotMentions([{ kind: 'command', name: 'help' }], [])).toEqual([]);
  });

  it('command 但会话内多个 Bot 时无法唯一确定目标，不产生提及', () => {
    const bots = [bot, { bot_id: 'b2', name: '另一个' }];
    expect(resolveBotMentions([{ kind: 'command', name: 'help' }], bots)).toEqual([]);
  });

  it('同一提及去重', () => {
    expect(
      resolveBotMentions(
        [
          { kind: 'mention', name: '会议助手' },
          { kind: 'mention', name: '会议助手' },
        ],
        [bot],
      ),
    ).toEqual([{ principal_type: 'bot', principal_id: 'b1', kind: 'mention' }]);
  });

  it('空 parsed 返回空数组', () => {
    expect(resolveBotMentions([], [bot])).toEqual([]);
  });

  it('名称精确匹配（区分大小写与空白）', () => {
    expect(resolveBotMentions([{ kind: 'mention', name: '会议 助手' }], [bot])).toEqual([]);
    expect(resolveBotMentions([{ kind: 'mention', name: '会议助手' }], [bot])).toHaveLength(1);
  });
});
