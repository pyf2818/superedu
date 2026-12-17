/**
 * 团队投影：把子智能体的分派/开工/进展/交付事件折叠成成员状态。
 * 从 transcript.ts 拆出来（单文件 300 行红线），界面与 runningLabel 共用同一份口径。
 */
import type { AgentEvent } from '@superedu/sdk';

export interface TeamMemberState {
  agentId: string;
  agentName: string;
  role: string;
  steps: string[];
  status: 'idle' | 'running' | 'ok' | 'blocked';
  step: string;
  line: string;
  delivered: number;
}

export interface TeamRow { kind: 'team'; key: string; members: TeamMemberState[] }

export function projectTeam(events: AgentEvent[]): TeamMemberState[] {
  const members: TeamMemberState[] = [];
  for (const event of events) {
    if (event.type === 'subagent.plan') {
      members.length = 0;
      for (const member of event.team) {
        members.push({
          agentId: member.agentId, agentName: member.agentName, role: member.role,
          steps: member.steps, status: 'idle', step: '', line: '', delivered: 0,
        });
      }
      continue;
    }
    if (event.type === 'subagent.start') {
      const hit = members.find((m) => m.agentId === event.agentId);
      if (hit) {
        hit.status = 'running';
        hit.step = event.stepTitle;
        hit.line = '';
      } else {
        members.push({ agentId: event.agentId, agentName: event.agentName, role: event.role, steps: [event.stepTitle], status: 'running', step: event.stepTitle, line: '', delivered: 0 });
      }
      continue;
    }
    if (event.type === 'subagent.progress') {
      const hit = members.find((m) => m.agentId === event.agentId);
      if (hit) hit.line = event.line;
      continue;
    }
    if (event.type === 'subagent.done') {
      const hit = members.find((m) => m.agentId === event.agentId);
      if (hit) {
        hit.status = event.status === 'ok' ? 'ok' : 'blocked';
        hit.line = event.digest;
        hit.delivered += event.artifacts.length;
      }
    }
  }
  return members;
}
