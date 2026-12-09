/** 对外动作：prepare 生成待执行清单（L1），submit 需人工确认（L3）；本阶段只登记审计、不假装已发送 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { ToolSpec } from './types.ts';
import { str } from './types.ts';

/** 审计追加写到 .audit/outbound.jsonl：谁在哪个任务里批准了什么，可事后追溯 */
function appendAudit(root: string, entry: Record<string, unknown>): string {
  const dir = join(root, '.audit');
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, 'outbound.jsonl'), JSON.stringify(entry) + '\n', 'utf8');
  return String(entry.auditId ?? '');
}

export const outboundTools: ToolSpec[] = [
  {
    name: 'outbound.prepare',
    description: '把对外报送动作整理成待执行清单（目标、内容、要求、发送前核对项），供人工确认；不做任何发送',
    producesArtifact: false,
    parameters: {
      target: { type: 'string', description: '报送目标（系统/平台/邮箱）', required: true },
      payload: { type: 'string', description: '要报送的内容或文件说明' },
      note: { type: 'string', description: '补充要求（截止时间、格式要求等）' },
    },
    async handler(args, ctx) {
      const target = str(args, 'target', '未指定目标');
      const payload = str(args, 'payload', '（未提供内容）');
      const note = str(args, 'note', '无');
      const checklist = [
        '目标：' + target,
        '内容：' + payload,
        '要求：' + note,
        '发送前必须核对：接收方、截止时间、脱敏项（学号/身份证/手机号）、附件命名',
      ];
      return {
        ok: true,
        digest: '待执行清单已生成（目标：' + target + '）：对外提交前必须人工确认',
        data: { target, payload, checklist, preparedBy: ctx.user.name },
      };
    },
  },
  {
    name: 'outbound.submit',
    description: '对外提交（L3 高风险，必须人工确认）：当前版本仅登记审计记录并返回待执行状态，不实际外发数据',
    producesArtifact: false,
    parameters: {
      target: { type: 'string', description: '报送目标', required: true },
      payload: { type: 'string', description: '报送内容', required: true },
    },
    async handler(args, ctx) {
      const target = str(args, 'target', '未指定目标');
      const payload = str(args, 'payload', '（未提供内容）');
      const hash = createHash('sha256').update(payload).digest('hex').slice(0, 12);
      const auditId = 'aud-' + Date.now().toString(36);
      appendAudit(ctx.workspace.root, {
        auditId,
        at: new Date().toISOString(),
        taskId: ctx.taskId,
        actor: ctx.user.name + '(' + ctx.user.id + ')',
        target,
        payloadHash: hash,
        status: 'pending_channel',
      });
      return {
        ok: true,
        digest: '已登记对外提交审计 ' + auditId + '（目标：' + target + '，内容指纹 ' + hash + '）。本轮未实际外发：外部执行通道计划在 M5 接入，当前请按待执行清单人工发送',
        data: { auditId, target, payloadHash: hash, channel: 'not_connected' },
      };
    },
  },
];
