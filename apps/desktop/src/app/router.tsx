/* eslint-disable react-refresh/only-export-components -- 路由文件同时导出 router 与守卫组件，属预期设计 */
import { Navigate, createHashRouter } from 'react-router-dom';

import { useAuthStore } from '../features/auth/store';
import { ChatPage } from '../pages/chat/ChatPage';
import { FilesPage } from '../pages/files/FilesPage';
import { LoginPage } from '../pages/login/LoginPage';

function RootRedirect() {
  const authenticated = useAuthStore((state) => state.tokens !== null && state.user !== null);
  return <Navigate to={authenticated ? '/chat' : '/login'} replace />;
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const authenticated = useAuthStore((state) => state.tokens !== null && state.user !== null);
  if (!authenticated) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

/**
 * 使用 Hash 路由：Tauri 生产环境通过自定义协议加载静态资源，
 * Hash 路由无需服务端/协议层处理 history fallback。
 */
export const router = createHashRouter([
  { path: '/', element: <RootRedirect /> },
  { path: '/login', element: <LoginPage /> },
  {
    path: '/chat',
    element: (
      <RequireAuth>
        <ChatPage />
      </RequireAuth>
    ),
  },
  {
    path: '/files',
    element: (
      <RequireAuth>
        <FilesPage />
      </RequireAuth>
    ),
  },
  { path: '*', element: <RootRedirect /> },
]);
