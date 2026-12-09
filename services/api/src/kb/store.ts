/** 知识库持久化：单文件 JSON（M2 规模足够），结构上与后续数据库表一一对应 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type KbVisibility = 'public' | 'private';

export interface KbBase {
  id: string;
  name: string;
  ownerId: string;
  visibility: KbVisibility;
  course?: string;
  createdAt: number;
}

export interface KbDoc {
  id: string;
  baseId: string;
  title: string;
  mime: string;
  size: number;
  createdAt: number;
  text: string;
}

export interface KbState { bases: KbBase[]; docs: KbDoc[] }

export interface KbStore {
  state: KbState;
  save(): void;
}

export function createKbStore(file: string, initial: KbState): KbStore {
  mkdirSync(dirname(file), { recursive: true });
  let state: KbState = initial;
  if (existsSync(file)) {
    try {
      state = JSON.parse(readFileSync(file, 'utf8')) as KbState;
    } catch {
      state = initial;
    }
  }
  return {
    get state() {
      return state;
    },
    save() {
      writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');
    },
  };
}
