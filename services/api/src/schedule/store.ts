/**
 * 定时任务持久化：每个所有者工作区一份 <root>/schedule/jobs.json，
 * 另有一份全局索引 schedule-index.json（jobId → root + ownerId），
 * 用于后台 runner 跨用户扫描与路由侧归属判定。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { JobFields, ScheduleJob, ScheduleOwner, ScheduleRunRecord } from './types.ts';

export const HISTORY_LIMIT = 20;

interface JobsFile {
  jobs: ScheduleJob[];
}

export interface IndexEntry {
  root: string;
  ownerId: string;
}

interface IndexFile {
  entries: { [jobId: string]: IndexEntry };
}

export function scheduleJobsFile(root: string): string {
  return join(root, 'schedule', 'jobs.json');
}

export function scheduleIndexFile(dataDir: string): string {
  return join(dataDir, 'schedule-index.json');
}

function readJobs(root: string): ScheduleJob[] {
  const file = scheduleJobsFile(root);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as JobsFile;
    return Array.isArray(parsed.jobs) ? parsed.jobs : [];
  } catch {
    return [];
  }
}

function writeJobs(root: string, jobs: ScheduleJob[]): void {
  const file = scheduleJobsFile(root);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ jobs }, null, 2), 'utf8');
}

function newId(): string {
  return 'sch-' + randomUUID().replace(/-/g, '').slice(0, 12);
}

function nowIso(): string {
  return new Date().toISOString();
}

function trimHistory(history: ScheduleRunRecord[]): ScheduleRunRecord[] {
  return history.length <= HISTORY_LIMIT ? history : history.slice(history.length - HISTORY_LIMIT);
}

export interface ScheduleStore {
  list(root: string): ScheduleJob[];
  find(root: string, id: string): ScheduleJob | null;
  create(root: string, fields: JobFields, owner: ScheduleOwner): ScheduleJob;
  update(root: string, id: string, fields: JobFields): ScheduleJob | null;
  setEnabled(root: string, id: string, enabled: boolean): ScheduleJob | null;
  remove(root: string, id: string): boolean;
  appendRun(root: string, id: string, run: ScheduleRunRecord): ScheduleJob | null;
  patchRun(root: string, id: string, taskId: string, patch: Partial<ScheduleRunRecord>): ScheduleJob | null;
}

export function createScheduleStore(): ScheduleStore {
  function saveOne(root: string, job: ScheduleJob): void {
    const jobs = readJobs(root);
    const index = jobs.findIndex(function (item) {
      return item.id === job.id;
    });
    if (index >= 0) jobs[index] = job;
    else jobs.push(job);
    writeJobs(root, jobs);
  }

  return {
    list(root) {
      return readJobs(root).sort(function (a, b) {
        return a.createdAt < b.createdAt ? 1 : -1;
      });
    },
    find(root, id) {
      return readJobs(root).find(function (item) {
        return item.id === id;
      }) ?? null;
    },
    create(root, fields, owner) {
      const at = nowIso();
      const job: ScheduleJob = {
        ...fields,
        id: newId(),
        enabled: true,
        createdAt: at,
        updatedAt: at,
        ownerId: owner.id,
        ownerName: owner.name,
        ownerRole: owner.role,
        ownerOrgName: owner.orgName,
        history: []
      };
      const jobs = readJobs(root);
      jobs.push(job);
      writeJobs(root, jobs);
      return job;
    },
    update(root, id, fields) {
      const job = readJobs(root).find(function (item) {
        return item.id === id;
      });
      if (!job) return null;
      const next: ScheduleJob = { ...job, ...fields, updatedAt: nowIso() };
      saveOne(root, next);
      return next;
    },
    setEnabled(root, id, enabled) {
      const job = readJobs(root).find(function (item) {
        return item.id === id;
      });
      if (!job) return null;
      const next: ScheduleJob = { ...job, enabled, updatedAt: nowIso() };
      saveOne(root, next);
      return next;
    },
    remove(root, id) {
      const jobs = readJobs(root);
      const next = jobs.filter(function (item) {
        return item.id !== id;
      });
      if (next.length === jobs.length) return false;
      writeJobs(root, next);
      return true;
    },
    appendRun(root, id, run) {
      const job = readJobs(root).find(function (item) {
        return item.id === id;
      });
      if (!job) return null;
      const next: ScheduleJob = {
        ...job,
        history: trimHistory(job.history.concat([run])),
        lastRunAt: run.at,
        lastStatus: run.status,
        // 定时触发的一次性任务跑完即自动停用；手动试跑不停用
        enabled: job.kind === 'once' && run.trigger === 'schedule' ? false : job.enabled,
        updatedAt: nowIso()
      };
      saveOne(root, next);
      return next;
    },
    patchRun(root, id, taskId, patch) {
      const job = readJobs(root).find(function (item) {
        return item.id === id;
      });
      if (!job) return null;
      const history = job.history.map(function (record) {
        if (record.taskId === taskId) return { ...record, ...patch };
        return record;
      });
      const updated = history.find(function (record) {
        return record.taskId === taskId;
      });
      const next: ScheduleJob = {
        ...job,
        history,
        lastStatus: updated ? updated.status : job.lastStatus,
        updatedAt: nowIso()
      };
      saveOne(root, next);
      return next;
    }
  };
}

export interface ScheduleIndex {
  get(id: string): IndexEntry | null;
  entries(): Array<IndexEntry & { id: string }>;
  put(id: string, entry: IndexEntry): void;
  remove(id: string): void;
  prune(keep: Set<string>): void;
}

export function createScheduleIndex(file: string): ScheduleIndex {
  let state: IndexFile = { entries: {} };
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as IndexFile;
      if (parsed && typeof parsed.entries === 'object' && parsed.entries) state = parsed;
    } catch {
      state = { entries: {} };
    }
  }
  function save(): void {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');
  }
  return {
    get(id) {
      return state.entries[id] ?? null;
    },
    entries() {
      return Object.keys(state.entries).map(function (id) {
        return { id, ...state.entries[id] } as IndexEntry & { id: string };
      });
    },
    put(id, entry) {
      state = { entries: { ...state.entries, [id]: entry } };
      save();
    },
    remove(id) {
      if (!state.entries[id]) return;
      const entries = { ...state.entries };
      delete entries[id];
      state = { entries };
      save();
    },
    prune(keep) {
      const entries: { [jobId: string]: IndexEntry } = {};
      let changed = false;
      for (const id of Object.keys(state.entries)) {
        const entry = state.entries[id];
        if (!entry) continue;
        if (keep.has(id)) entries[id] = entry;
        else changed = true;
      }
      if (!changed) return;
      state = { entries };
      save();
    }
  };
}
