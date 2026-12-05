import type { MemberOut, Schemas } from '@robochat/api-client';

import type { ParsedMention } from '../composer/mentionParser';

/** 会话内仍活跃的 Bot 成员快照（用于把 `@` / `/` 输入解析到目标 Bot）。 */
export interface SessionBot {
  bot_id: string;
  name: string;
}

/** API 提及元数据（`mentions` 数组元素，与 `apiClient.sendMessage` 的契约一致）。 */
export type Mention = Schemas['Mention'];

/**
 * 从会话成员中提取仍活跃（未退出）的 Bot 成员。
 * `name` 取成员 `meta.name`（绑定时的展示名快照），缺失时为空字符串。
 */
export function sessionBotsFromMembers(members: readonly MemberOut[]): SessionBot[] {
  const bots: SessionBot[] = [];
  for (const member of members) {
    if (member.principal_type !== 'bot') continue;
    if (member.left_at !== null && member.left_at !== undefined) continue;
    const meta = member.meta;
    bots.push({
      bot_id: member.principal_id,
      name: typeof meta?.name === 'string' ? meta.name : '',
    });
  }
  return bots;
}

/**
 * 把明文阶段解析出的提及/指令映射到目标 Bot 的 API 提及元数据。
 *
 * - `mention`：按 `@` 后名称精确匹配 Bot 展示名（仅匹配仍活跃的 Bot，不匹配用户/未知名称）；
 * - `command`：仅当会话内恰好一个 Bot 时命中该 Bot（无 Bot 或多 Bot 无法唯一确定 → 不产生提及）；
 * - 去重（按 principal_type + principal_id + kind）。
 *
 * 只负责「识别目标 Bot 并校验其有效性（仍活跃的 Bot 成员）」；触发策略由服务端判定，
 * 客户端不重复判断，避免与服务端逻辑分叉。
 */
export function resolveBotMentions(
  parsed: readonly ParsedMention[],
  bots: readonly SessionBot[],
): Mention[] {
  const result: Mention[] = [];
  const seen = new Set<string>();

  for (const item of parsed) {
    if (item.kind === 'command') {
      if (bots.length !== 1) continue;
      const bot = bots[0];
      if (bot === undefined) continue;
      pushUnique(result, seen, {
        principal_type: 'bot',
        principal_id: bot.bot_id,
        kind: 'command',
      });
      continue;
    }

    const target = bots.find((bot) => bot.name.length > 0 && bot.name === item.name);
    if (target !== undefined) {
      pushUnique(result, seen, {
        principal_type: 'bot',
        principal_id: target.bot_id,
        kind: 'mention',
      });
    }
  }

  return result;
}

function pushUnique(target: Mention[], seen: Set<string>, mention: Mention): void {
  const key = `${mention.principal_type}:${mention.principal_id}:${mention.kind}`;
  if (seen.has(key)) return;
  seen.add(key);
  target.push(mention);
}
