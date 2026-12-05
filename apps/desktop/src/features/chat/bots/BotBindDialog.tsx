import type { BotListOut, BotOut, BotTrigger, MemberOut } from '@robochat/api-client';
import { Button } from '@robochat/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { apiClient } from '../../auth/api';
import { can, roleLabel } from '../permissions';

export interface BotBindDialogProps {
  conversationId: string;
  myRole: string;
  title?: string | null;
  onClose: () => void;
  /** 绑定/解绑成功后回调（父组件用于刷新会话）。 */
  onChanged?: () => void;
  /** 测试注入 */
  listBots?: () => Promise<BotListOut>;
  listMembers?: (conversationId: string) => Promise<MemberOut[]>;
  bindBot?: (conversationId: string, botId: string, trigger?: BotTrigger) => Promise<BotOut>;
  unbindBot?: (conversationId: string, botId: string) => Promise<void>;
}

type LoadStatus = 'loading' | 'success' | 'error';

const TRIGGER_LABELS: Record<BotTrigger, string> = {
  mention: '@提及',
  all: '全量',
  command: '指令',
};

const TRIGGER_OPTIONS: BotTrigger[] = ['mention', 'all', 'command'];

function initial(name: string): string {
  return (name.charAt(0) || '?').toUpperCase();
}

function readTrigger(meta: { [key: string]: unknown } | null | undefined): BotTrigger {
  const value = meta?.trigger;
  return value === 'all' || value === 'command' || value === 'mention' ? value : 'mention';
}

/**
 * 会话 Bot 绑定面板（M2-UI-2）。
 *
 * 展示当前用户可管理的 Bot（`listBots` 服务端已按 owner 过滤），
 * 通过与 `listMembers` 的 bot 成员交叉得到「已绑定」状态；
 * 绑定/解绑按 `features/chat/permissions.ts` 门控（owner/admin）。
 */
export function BotBindDialog({
  conversationId,
  myRole,
  title,
  onClose,
  onChanged,
  listBots,
  listMembers,
  bindBot,
  unbindBot,
}: BotBindDialogProps) {
  const doListBots = useMemo(() => listBots ?? (() => apiClient.listBots()), [listBots]);
  const doListMembers = useMemo(
    () => listMembers ?? ((id: string) => apiClient.listMembers(id)),
    [listMembers],
  );
  const doBind = useMemo(
    () =>
      bindBot ??
      ((cid: string, bid: string, trigger?: BotTrigger) => apiClient.bindBot(cid, bid, trigger)),
    [bindBot],
  );
  const doUnbind = useMemo(
    () => unbindBot ?? ((cid: string, bid: string) => apiClient.unbindBot(cid, bid)),
    [unbindBot],
  );

  const [status, setStatus] = useState<LoadStatus>('loading');
  const [bots, setBots] = useState<BotOut[]>([]);
  const [bound, setBound] = useState<Record<string, BotTrigger>>({});
  const [selected, setSelected] = useState<Record<string, BotTrigger>>({});
  const [error, setError] = useState<string | null>(null);
  const [busyBotId, setBusyBotId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const [list, members] = await Promise.all([doListBots(), doListMembers(conversationId)]);
      const boundMap: Record<string, BotTrigger> = {};
      for (const member of members) {
        if (member.principal_type !== 'bot') continue;
        if (member.left_at !== null && member.left_at !== undefined) continue;
        boundMap[member.principal_id] = readTrigger(member.meta);
      }
      setBots(list.items);
      setBound(boundMap);
      setStatus('success');
    } catch (cause) {
      setStatus('error');
      setError(cause instanceof Error ? cause.message : '加载 Bot 失败');
    }
  }, [conversationId, doListBots, doListMembers]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function handleBind(botId: string) {
    setBusyBotId(botId);
    setError(null);
    try {
      await doBind(conversationId, botId, selected[botId] ?? 'mention');
      await reload();
      onChanged?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '绑定失败');
    } finally {
      setBusyBotId(null);
    }
  }

  async function handleUnbind(botId: string) {
    setBusyBotId(botId);
    setError(null);
    try {
      await doUnbind(conversationId, botId);
      await reload();
      onChanged?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '解绑失败');
    } finally {
      setBusyBotId(null);
    }
  }

  function selectTrigger(botId: string, trigger: BotTrigger) {
    setSelected((prev) => ({ ...prev, [botId]: trigger }));
  }

  const canBind = can(myRole, 'conversation.member_add');
  const canUnbind = can(myRole, 'conversation.member_remove');
  const canManage = canBind || canUnbind;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6">
      <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-100">
              {title !== null && title !== undefined && title.length > 0 ? title : 'Bot 绑定'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              我的角色：{roleLabel(myRole)} · {bots.length} 个 Bot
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

        {!canManage ? (
          <div className="border-b border-slate-800 bg-slate-950/40 px-5 py-3">
            <p className="text-xs text-slate-400">当前角色无权限管理会话 Bot（需群主/管理员）。</p>
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {status === 'loading' ? (
            <p className="px-2 py-6 text-center text-xs text-slate-500">加载中…</p>
          ) : null}
          {status === 'error' ? (
            <div className="space-y-2 px-2 py-4 text-center">
              <p className="text-xs text-red-400">{error ?? '加载 Bot 失败'}</p>
              <Button variant="secondary" onClick={() => void reload()}>
                重试
              </Button>
            </div>
          ) : null}
          {status === 'success' && bots.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-slate-500">
              还没有可管理的 Bot，请先在 Bot 管理页创建。
            </p>
          ) : null}
          {status === 'success' && bots.length > 0 ? (
            <ul className="space-y-1">
              {bots.map((bot) => {
                const isBound = bound[bot.id] !== undefined;
                const busy = busyBotId === bot.id;
                const boundTrigger = bound[bot.id] ?? 'mention';
                const selectedTrigger = selected[bot.id] ?? 'mention';
                return (
                  <li
                    key={bot.id}
                    data-testid={`bot-${bot.id}`}
                    className="flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-slate-800/40"
                  >
                    {bot.avatar_url ? (
                      <img
                        src={bot.avatar_url}
                        alt={bot.name}
                        className="size-8 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-slate-700 text-xs font-semibold text-slate-200">
                        {initial(bot.name)}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-slate-100">{bot.name}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {[bot.provider, bot.model].filter(Boolean).join(' · ') || '未配置模型'}
                      </span>
                    </span>
                    {isBound ? (
                      <span className="shrink-0 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] text-indigo-300">
                        {TRIGGER_LABELS[boundTrigger]}
                      </span>
                    ) : null}
                    {canManage && !isBound ? (
                      <label className="shrink-0">
                        <select
                          value={selectedTrigger}
                          disabled={busy}
                          aria-label={`${bot.name} 触发策略`}
                          onChange={(event) => selectTrigger(bot.id, event.target.value as BotTrigger)}
                          className="rounded-md border border-slate-700 bg-slate-950/60 px-1.5 py-1 text-[11px] text-slate-200 outline-none transition focus:border-indigo-400"
                        >
                          {TRIGGER_OPTIONS.map((option) => (
                            <option key={option} value={option}>
                              {TRIGGER_LABELS[option]}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                    {canManage && !isBound ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleBind(bot.id)}
                        className="shrink-0 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-indigo-300 transition hover:border-indigo-500 disabled:opacity-50"
                      >
                        绑定
                      </button>
                    ) : null}
                    {canUnbind && isBound ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleUnbind(bot.id)}
                        className="shrink-0 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-red-300 transition hover:border-red-500 disabled:opacity-50"
                      >
                        解绑
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>

        {error !== null && status === 'success' ? (
          <p data-testid="bot-bind-error" className="px-5 pb-2 text-xs text-red-400">
            {error}
          </p>
        ) : null}

        <footer className="flex items-center justify-end border-t border-slate-800 px-5 py-3">
          <Button variant="ghost" onClick={onClose}>
            关闭
          </Button>
        </footer>
      </div>
    </div>
  );
}
