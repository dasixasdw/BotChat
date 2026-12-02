import type { ConversationCreateRequest, ConversationOut, PublicUser } from '@botchat/api-client';
import { Button } from '@botchat/ui';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';

import { apiClient } from '../../auth/api';
import { toConversationSummary } from './conversationMappers';
import type { ConversationSummary } from './types';

export interface NewConversationDialogProps {
  onCreated: (conversation: ConversationSummary) => void;
  onClose: () => void;
  /** 测试注入：搜索用户 */
  searchUsers?: (query: string) => Promise<PublicUser[]>;
  /** 测试注入：创建会话 */
  createConversation?: (payload: ConversationCreateRequest) => Promise<ConversationOut>;
}

type SearchStatus = 'idle' | 'loading' | 'success' | 'error';

const SEARCH_DEBOUNCE_MS = 300;

/** 联系人搜索 + 新建单聊（真实 API）。 */
export function NewConversationDialog({
  onCreated,
  onClose,
  searchUsers,
  createConversation,
}: NewConversationDialogProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicUser[]>([]);
  const [searchStatus, setSearchStatus] = useState<SearchStatus>('idle');
  const [searchError, setSearchError] = useState<string | null>(null);
  const [idInput, setIdInput] = useState('');
  const [creating, setCreating] = useState(false);
  const [searchCreateError, setSearchCreateError] = useState<string | null>(null);
  const [idCreateError, setIdCreateError] = useState<string | null>(null);
  const searchSeqRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);
  const creatingRef = useRef(false);

  const doSearch = searchUsers ?? ((q: string) => apiClient.searchUsers(q));
  const doCreate =
    createConversation ?? ((payload: ConversationCreateRequest) => apiClient.createConversation(payload));

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
    };
  }, []);

  function runSearch(value: string) {
    const seq = (searchSeqRef.current += 1);
    setSearchStatus('loading');
    setSearchError(null);
    doSearch(value)
      .then((users) => {
        if (seq !== searchSeqRef.current) return; // 忽略过期响应
        setResults(users);
        setSearchStatus('success');
      })
      .catch((cause: unknown) => {
        if (seq !== searchSeqRef.current) return; // 忽略过期响应
        setResults([]);
        setSearchStatus('error');
        setSearchError(cause instanceof Error ? cause.message : '搜索失败');
      });
  }

  function handleQueryChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;
    setQuery(value);
    if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);

    const trimmed = value.trim();
    if (trimmed.length === 0) {
      setResults([]);
      setSearchStatus('idle');
      setSearchError(null);
      searchSeqRef.current += 1; // 使未完成的搜索失效
      return;
    }

    debounceTimerRef.current = window.setTimeout(() => runSearch(trimmed), SEARCH_DEBOUNCE_MS);
  }

  async function handleCreate(userId: string, title: string, source: 'search' | 'id') {
    if (creatingRef.current) return; // 防止重复创建（ref 同步守卫）
    creatingRef.current = true;
    setCreating(true);
    setSearchCreateError(null); // 新一次创建，清除旧错误
    setIdCreateError(null);
    try {
      const conversation = await doCreate({ type: 'direct', member_ids: [userId] });
      onCreated(toConversationSummary(conversation, title));
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '创建会话失败';
      if (source === 'search') setSearchCreateError(message);
      else setIdCreateError(message);
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  }

  function handleIdCreate() {
    const id = idInput.trim();
    if (id.length === 0 || creating) return;
    void handleCreate(id, id, 'id');
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6">
      <div className="flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-100">新建会话</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-500 transition hover:text-slate-300"
            aria-label="关闭"
          >
            ✕
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
          <div className="space-y-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-400">搜索用户</span>
              <input
                value={query}
                onChange={handleQueryChange}
                placeholder="输入用户名搜索"
                className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none transition focus:border-indigo-400"
              />
            </label>

            {searchStatus === 'loading' ? (
              <p className="px-1 text-xs text-slate-500">搜索中…</p>
            ) : null}
            {searchStatus === 'error' ? (
              <p className="px-1 text-xs text-red-400">{searchError ?? '搜索失败'}</p>
            ) : null}
            {searchStatus === 'success' && results.length === 0 ? (
              <p className="px-1 text-xs text-slate-500">未找到用户</p>
            ) : null}
            {searchStatus === 'success' && results.length > 0 ? (
              <ul className="space-y-1">
                {results.map((user) => (
                  <li key={user.id}>
                    <button
                      type="button"
                      disabled={creating}
                      onClick={() => void handleCreate(user.id, user.display_name, 'search')}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition hover:bg-slate-800/60 disabled:cursor-not-allowed"
                    >
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-slate-700 text-xs font-semibold text-slate-200">
                        {(user.display_name.charAt(0) || '?').toUpperCase()}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm text-slate-100">{user.display_name}</span>
                        <span className="block truncate text-xs text-slate-500">@{user.username}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {searchCreateError !== null ? (
              <p data-testid="search-create-error" className="px-1 text-xs text-red-400">
                {searchCreateError}
              </p>
            ) : null}
          </div>

          <div className="border-t border-slate-800 pt-4">
            <span className="mb-1.5 block text-xs font-medium text-slate-400">按用户 ID 创建</span>
            <div className="flex gap-2">
              <input
                value={idInput}
                onChange={(event) => setIdInput(event.target.value)}
                placeholder="输入用户 ID"
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none transition focus:border-indigo-400"
              />
              <Button
                variant="secondary"
                onClick={handleIdCreate}
                disabled={creating || idInput.trim().length === 0}
                className="shrink-0"
              >
                创建
              </Button>
            </div>
            {idCreateError !== null ? (
              <p data-testid="id-create-error" className="mt-1.5 text-xs text-red-400">
                {idCreateError}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
