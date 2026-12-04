/** 明文消息中识别的提及/指令元数据（Bot 触发判定用，与密文正文无关）。 */

export type MentionKind = 'mention' | 'command';

export interface ParsedMention {
  /** `mention`：`@` 提及；`command`：以 `/` 开头的指令。 */
  kind: MentionKind;
  /** `mention` 为 `@` 后的名称；`command` 为 `/` 后的首个词。 */
  name: string;
}

/** `@name` 结尾常见的标点（如 `@bot,` → `bot`）。 */
const TRAILING_PUNCTUATION = /[.,!?;:，。！？；：、"')\]》」』】]+$/;

function stripTrailingPunctuation(raw: string): string {
  return raw.replace(TRAILING_PUNCTUATION, '');
}

/**
 * 解析明文输入中的提及/指令。
 *
 * - 以 `/` 开头（忽略前导空白）视为指令，取其首个词作为指令名；
 * - `@name` 视为提及，`name` 为 `@` 后到空白/`@` 前的连续文本（去掉结尾标点）。
 *
 * 只做结构化识别，不判断 `name` 是否真实指向某个 Bot/用户（由上层结合会话成员解析）。
 */
export function parseMentions(text: string): ParsedMention[] {
  const mentions: ParsedMention[] = [];

  const trimmed = text.trimStart();
  if (trimmed.startsWith('/')) {
    const body = trimmed.slice(1).trimStart();
    if (body.length > 0) {
      mentions.push({ kind: 'command', name: body.split(/\s+/)[0] ?? '' });
    }
  }

  for (const match of text.matchAll(/(?:^|\s)@([^\s@]+)/g)) {
    const name = stripTrailingPunctuation(match[1] ?? '');
    if (name.length > 0) mentions.push({ kind: 'mention', name });
  }

  return mentions;
}
