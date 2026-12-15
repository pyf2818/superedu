/**
 * 开发期代理口径：/api 透传给本地服务；后端没起来时返回 503 + 可读原因。
 * 为什么要拦：Vite 默认把「代理连不上」变成 500，浏览器只看到 `API 500 /auth/guest`，
 * 让人以为接口写错了——实际是后端进程没跑。这里把话说清楚。
 *
 * 为什么写 127.0.0.1 而不是 localhost：localhost 会同时解析出 ::1 与 127.0.0.1，
 * 客户端（Node 默认 autoSelectFamily）会先试 IPv6，两族各开一半连接。
 * 高并发时这会把服务端的接受队列顶满，表现为一批 ECONNREFUSED。
 * 指名 IPv4 回环就只走一条路径，行为稳定可预期。
 */
import type { ProxyOptions } from 'vite';

const BACKEND = process.env.SUPEREDU_API_BASE ?? 'http://127.0.0.1:8787';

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