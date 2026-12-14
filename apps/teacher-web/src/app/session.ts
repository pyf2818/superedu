/** 最近任务会话：直接从服务端 /api/v1/tasks 拉取真实任务，不再写死假历史 */
import { ref } from 'vue';
import { fetchTasks } from '@superedu/sdk';

export interface RecentSession { id: string; title: string; platformLabel: string; time: string; to: string }

export const recentSessions = ref<RecentSession[]>([]);

const ROUTE_MAP: Record<string, string> = {
  teaching: '/teaching',
  office: '/office',
  competition: '/competition',
  study: '/teaching',
};
const LABEL_MAP: Record<string, string> = {
  teaching: '教学',
  office: '办公',
  competition: '竞赛',
  study: '助学',
};

function relativeTime(ts?: number): string {
  if (!ts) return '';
  const diff = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (diff < 1) return '刚刚';
  if (diff < 60) return diff + ' 分钟前';
  if (diff < 1440) return Math.round(diff / 60) + ' 小时前';
  return Math.round(diff / 1440) + ' 天前';
}

export async function refreshSessions(): Promise<void> {
  try {
    const res = await fetchTasks();
    recentSessions.value = res.items.slice(0, 12).map((t) => ({
      id: t.id,
      title: (t.prompt || t.intent || '未命名任务').slice(0, 26),
      platformLabel: LABEL_MAP[t.platform] ?? '任务',
      time: relativeTime(t.updatedAt),
      to: (ROUTE_MAP[t.platform] ?? '/teaching') + '?taskId=' + encodeURIComponent(t.id),
    }));
  } catch {
    recentSessions.value = [];
  }
}
