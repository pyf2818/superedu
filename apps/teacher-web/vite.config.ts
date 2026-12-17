import { fileURLToPath, URL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { apiProxy } from '../../tools/vite-api-proxy.ts';

const pkg = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  base: './',
  root: pkg('./'),
  plugins: [vue()],
  resolve: {
    alias: {
      '@superedu/design-tokens/tokens.css': pkg('../../packages/design-tokens/generated/tokens.css'),
      '@superedu/design-tokens': pkg('../../packages/design-tokens/src/index.ts'),
      '@superedu/ui/styles/base.css': pkg('../../packages/ui/src/styles/base.css'),
      '@superedu/ui': pkg('../../packages/ui/src/index.ts'),
      '@superedu/sdk': pkg('../../packages/sdk/src/index.ts'),
      '@': pkg('./src'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    open: false,
    // 局域网试点：SUPEREDU_LAN=1 时开发服务器也监听全网卡，同事/学生机可直接访问（默认只本机）
    host: process.env.SUPEREDU_LAN === '1' ? true : 'localhost',
    // 开发期把 /api 透传给本地服务，前端与后端同源，避免 CORS 与 cookie 问题；后端没起时返回 503 + 可读原因
    proxy: apiProxy(),
  },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
});
