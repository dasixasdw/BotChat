import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './app/App';
import { AppProviders } from './app/providers';
import { bootstrapAuth } from './features/auth/store';
import { bootstrapFileKeyring } from './features/files/keyring';
import './styles.css';

// 敏感数据只在安全存储里：渲染前完成装载（含旧 localStorage 明文的迁移）
await Promise.all([bootstrapAuth(), bootstrapFileKeyring()]);

const container = document.getElementById('root');
if (container === null) throw new Error('未找到 #root 挂载节点');

createRoot(container).render(
  <StrictMode>
    <AppProviders>
      <App />
    </AppProviders>
  </StrictMode>,
);
