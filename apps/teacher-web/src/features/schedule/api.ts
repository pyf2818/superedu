/**
 * 定时任务接口封装：统一走 @superedu/sdk 的 api，自动带同源 Cookie。
 */
import { api } from '@superedu/sdk';
import type { ScheduleJob, ScheduleDraft } from './types.ts';

export const scheduleApi = {
  async list(): Promise<ScheduleJob[]> {
    const data = await api.get<{ items: ScheduleJob[] }>('/schedule');
    return data.items;
  },
  async create(draft: ScheduleDraft): Promise<ScheduleJob> {
    const data = await api.post<{ item: ScheduleJob }>('/schedule', draft);
    return data.item;
  },
  async update(id: string, draft: ScheduleDraft): Promise<ScheduleJob> {
    const data = await api.patch<{ item: ScheduleJob }>('/schedule/' + id, draft);
    return data.item;
  },
  async setEnabled(id: string, enabled: boolean): Promise<ScheduleJob> {
    const data = await api.post<{ item: ScheduleJob }>(`/schedule/${id}/enabled`, { enabled });
    return data.item;
  },
  async runNow(id: string): Promise<string> {
    const data = await api.post<{ taskId: string }>('/schedule/' + id + '/run');
    return data.taskId;
  },
  async remove(id: string): Promise<void> {
    await api.del<{ ok: boolean }>('/schedule/' + id);
  }
};
