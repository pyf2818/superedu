import { fileURLToPath, URL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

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
    open: false,
    // 开发期把 /api 透传给本地服务，前端与后端同源，避免 CORS 与 cookie 问题
    proxy: { '/api': { target: 'http://localhost:8787', changeOrigin: true } },
  },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
});
