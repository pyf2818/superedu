/**
 * 开发期代理口径：/api 透传给本地服务；后端没起来时返回 503 + 可读原因。
 * 为什么要拦：Vite 默认把「代理连不上」变成 500，浏览器只看到 `API 500 /auth/guest`，
 * 让人以为接口写错了——实际是后端进程没跑。这里把话说清楚。
 */
import type { ProxyOptions } from 'vite';

const BACKEND = 'http://localhost:8787';

export const apiProxy = (): Record<string, ProxyOptions> => ({
  '/api': {
    target: BACKEND,
    changeOrigin: true,
    configure: (proxy) => {
      proxy.on('error', (_err, _req, res) => {
        const target = res as unknown as { writeHead?: (code: number, headers: Record<string, string>) => void; end?: (body: string) => void };
        if (typeof target.writeHead !== 'function' || typeof target.end !== 'function') return;
        const body = JSON.stringify({
          error: 'backend_down',
          message: '后端没启动或已退出：先运行 npm run dev:api（或一条命令 npm run dev）',
        });
        target.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        target.end(body);
      });
    },
  },
});