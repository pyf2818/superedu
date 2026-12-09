/** 离线脚本模型：未配置真实模型时的确定性回退，用于打通流程、回归评测与离线演示 */
import type { ModelChunk, ModelProvider, ModelRequest } from './provider.ts';
import { ALL_CAPABILITIES } from './provider.ts';

const LABEL = '离线脚本模型（未配置外部模型时的回退，仅验证流程，不产生教学结论）';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function lastOf(req: ModelRequest, role: string): string {
  for (let i = req.messages.length - 1; i >= 0; i -= 1) {
    const msg = req.messages[i];
    if (msg && msg.role === role) return msg.content;
  }
  return '';
}

function composeNote(req: ModelRequest): string {
  const user = lastOf(req, 'user');
  const stepLine = user.split('\n').find((l) => l.startsWith('本步任务')) ?? '';
  const toolNote = lastOf(req, 'tool');
  const head = '（离线脚本模型）' + (stepLine ? stepLine.replace('本步任务：', '正在处理：') : '正在处理当前步骤');
  const tail = toolNote ? ' 已获取材料：' + toolNote.slice(0, 100).replace(/\s+/g, ' ') : '';
  return head + '。' + tail;
}

export function createScriptedProvider(): ModelProvider {
  return {
    id: 'scripted',
    label: LABEL,
    kind: 'scripted',
    capabilities: [...ALL_CAPABILITIES],
    available: () => true,
    async *stream(req: ModelRequest): AsyncIterable<ModelChunk> {
      if (req.hint) {
        yield { type: 'delta', text: '准备调用工具 ' + req.hint.tool + ' …' };
        await sleep(80);
        yield { type: 'tool_call', call: { id: 'c-' + req.hint.tool + '-' + Date.now().toString(36), name: req.hint.tool, args: req.hint.args } };
        yield { type: 'done', reason: 'tool_calls' };
        return;
      }
      const note = composeNote(req);
      for (const piece of note.match(/[^。；]+[。；]?/g) ?? [note]) {
        yield { type: 'delta', text: piece };
        await sleep(40);
      }
      yield { type: 'done', reason: 'stop' };
    },
  };
}
