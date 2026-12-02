import type { UserOut } from '@botchat/api-client';
import { Button } from '@botchat/ui';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { fetchMe, logout } from '../../features/auth/api';
import { useAuthStore } from '../../features/auth/store';
import { getPlatform } from '../../shared/platform';

// TODO(M1-UI): 会话列表 / 消息流 / 输入框 / 发送状态 / 本地缓存，
// 任务清单见仓库根目录 TODO.md 的「M1-UI · 桌面聊天界面」。

function Sidebar({ user }: { user: UserOut }) {
  return (
    <aside className="flex w-72 flex-col border-r border-slate-800 bg-slate-950/60">
      <div className="border-b border-slate-800 p-4">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-full bg-indigo-500/20 text-sm font-semibold text-indigo-300">
            {user.display_name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-100">{user.display_name}</p>
            <p className="truncate text-xs text-slate-500">@{user.username}</p>
          </div>
        </div>
      </div>
      <div className="flex-1 space-y-2 p-3">
        <p className="px-2 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
          会话
        </p>
        <div className="rounded-lg border border-dashed border-slate-800 px-3 py-6 text-center text-xs text-slate-500">
          会话列表将在 M1 接入
        </div>
      </div>
      <footer className="border-t border-slate-800 p-3">
        <Button
          variant="ghost"
          className="w-full justify-start"
          onClick={() => {
            void logout();
          }}
        >
          退出登录
        </Button>
      </footer>
    </aside>
  );
}

export function ChatPage() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const [platformVersion, setPlatformVersion] = useState<string>('');

  useEffect(() => {
    if (user === null) {
      navigate('/login', { replace: true });
      return;
    }
    // 用 /me 校验 token 仍然有效（同时验证端到端 REST 链路）
    void fetchMe()
      .then((fresh) => setUser(fresh))
      .catch(() => {
        /* 401 已由 apiClient.onUnauthorized 清理登录态 */
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void getPlatform()
      .getVersion()
      .then(setPlatformVersion)
      .catch(() => setPlatformVersion('unknown'));
  }, []);

  if (user === null) return null;

  return (
    <div className="flex h-full">
      <Sidebar user={user} />
      <main className="flex flex-1 flex-col bg-[radial-gradient(circle_at_70%_20%,_#111c33_0%,_#070b14_60%)]">
        <header className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h1 className="text-sm font-semibold text-slate-100">聊天主界面</h1>
            <p className="text-xs text-slate-500">
              {getPlatform().kind} · v{platformVersion || '…'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/files"
              className="rounded-full border border-slate-700 bg-slate-900/60 px-3 py-1 text-xs text-slate-300 transition hover:border-slate-600 hover:text-slate-100"
            >
              📁 文件传输
            </Link>
            <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs text-indigo-300">
              M0 骨架 · 登录链路已打通
            </span>
          </div>
        </header>

        <section className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
          <div className="grid size-16 place-items-center rounded-2xl border border-slate-800 bg-slate-900/60 text-2xl">
            💬
          </div>
          <h2 className="text-lg font-semibold text-slate-200">基础框架已就绪</h2>
          <p className="max-w-md text-sm leading-relaxed text-slate-400">
            下一步（M1）：单聊会话、消息发送与 WebSocket 实时投递、离线增量同步。
            当前版本已完成账号注册/登录、令牌轮换、单端登录踢下线与 WS 鉴权契约。
          </p>
          <ul className="mt-2 grid gap-1.5 text-left text-xs text-slate-500">
            <li>✅ FastAPI 模块化单体（core / identity / users / realtime 契约）</li>
            <li>✅ 契约生成：OpenAPI → TS 类型，WS Schema → TS 类型</li>
            <li>✅ Tauri 2 壳 + React 19 + Tailwind 4</li>
            <li>⬜ M1：conversations / messages / realtime 业务实现</li>
          </ul>
        </section>
      </main>
    </div>
  );
}
