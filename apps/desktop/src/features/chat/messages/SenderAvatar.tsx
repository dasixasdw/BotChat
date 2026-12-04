/** 发送者头像：有 avatar_url 显示图片，否则用名称首字母兜底（不编造头像）。 */

function initial(name: string): string {
  return (name.trim().charAt(0) || '?').toUpperCase();
}

export interface SenderAvatarProps {
  /** 发送者展示名（用于图片 alt 与首字母兜底）。 */
  name: string;
  avatarUrl?: string | null;
  /** 头像尺寸（Tailwind 预设），默认 sm。 */
  size?: 'sm' | 'md';
}

export function SenderAvatar({ name, avatarUrl, size = 'sm' }: SenderAvatarProps) {
  const dimension = size === 'md' ? 'size-9' : 'size-7';
  if (avatarUrl != null && avatarUrl.length > 0) {
    return (
      <img
        src={avatarUrl}
        alt={name || '头像'}
        className={`${dimension} shrink-0 rounded-full object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${dimension} grid shrink-0 place-items-center rounded-full bg-slate-700 text-xs font-semibold text-slate-200`}
    >
      {initial(name)}
    </span>
  );
}

/** Bot 标识徽章（区分 Bot 与普通用户消息）。 */
export function BotBadge() {
  return (
    <span className="shrink-0 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
      Bot
    </span>
  );
}
