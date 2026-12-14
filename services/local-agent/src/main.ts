/**
 * 教师机上的本地代理：启动方式 `node services/local-agent/src/main.ts`。
 *
 * 它是「电脑控制」真正落地的那一端：只有它能发键鼠动作，服务端只能请它做，不能替它做。
 * 没有 token 就直接拒绝启动——一个「谁连上都能点的本地端口」不该存在。
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLocalAgent } from './server.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const token = (process.env.SUPEREDU_LOCAL_AGENT_TOKEN ?? '').trim();
const port = Number(process.env.SUPEREDU_LOCAL_AGENT_PORT ?? 8791);
const host = (process.env.SUPEREDU_LOCAL_AGENT_HOST ?? '127.0.0.1').trim();
const dataDir = process.env.SUPEREDU_LOCAL_AGENT_DATA
  ? resolve(process.env.SUPEREDU_LOCAL_AGENT_DATA)
  : join(repoRoot, '.local-agent');

if (token.length < 12) {
  console.error('[local-agent] 拒绝启动：SUPEREDU_LOCAL_AGENT_TOKEN 缺失或过短（至少 12 位）。');
  console.error('[local-agent] 生成一个：node -e "console.log(require(\'crypto\').randomBytes(24).toString(\'hex\'))"');
  process.exit(1);
}
if (host !== '127.0.0.1' && host !== 'localhost') {
  console.error('[local-agent] 拒绝启动：本机代理只允许监听 127.0.0.1（当前 ' + host + '）。');
  process.exit(1);
}

const agent = createLocalAgent({ token, dataDir });
const info = agent.describe();

agent.server.listen(port, host, () => {
  console.log('[local-agent] 已启动：http://' + host + ':' + port + '（仅本机可访问）');
  console.log('[local-agent] 数据目录：' + info.dataDir);
  console.log('[local-agent] token：' + info.token + '（与后端 SUPEREDU_LOCAL_AGENT_TOKEN 必须一致）');
  console.log('[local-agent] 键鼠通道：' + (info.input ? '可用（Windows）' : '不可用（非 Windows，只读观察仍可用）'));
  console.log('[local-agent] 停止开关：POST /stop（或在数据目录放置 STOP 文件）');
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    agent.guard.stop('进程退出');
    agent.server.close(() => process.exit(0));
  });
}