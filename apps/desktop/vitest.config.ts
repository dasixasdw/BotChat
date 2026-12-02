import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// 桌面端组件测试：jsdom + Testing Library；与 Vite 构建配置分离，避免影响 Tauri。
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    restoreMocks: true,
  },
});
