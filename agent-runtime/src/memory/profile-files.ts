/**
 * 画像与 Agent 灵魂的读取：运行时注入与设置接口共用同一份文件格式。
 * 放在内核侧是因为模型上下文必须能脱离 API 层单独装配；这里只做读文件与清洗，不碰 HTTP。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultAgentSoul, type AgentSoulPref, type MindPlatform, type UserProfilePref } from '../../../packages/sdk/src/index.ts';

const PROFILE_LIMITS = { courses: 500, fields: 300, interests: 300, goals: 300, bio: 1000 } as const;
const SOUL_LIMIT = 1000;

/** 偏好文件里与画像有关的那一段：其余设置由 API 层负责，这里只取 profile */
interface PrefsFile { profile?: Partial<UserProfilePref> }

function cleanText(raw: unknown, max: number): string {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

/** 灵魂文件目录名：账号 id 里的路径字符一律替换，不能让 id 拼出目录穿越 */
function soulDirName(userId: string): string {
  return userId.replace(/[^\w-]/g, '_');
}

/**
 * 读取某个账号的画像。偏好按账号落盘、与角色无关，所以这里不需要知道角色：
 * 教师、学生与管理账号读的都是同一份 <userId>.json。
 * 文件名必须与 API 层 settings-prefs.ts 的 loadPrefs 一致，否则设置页保存后运行时读不到。
 * 返回的永远是完整对象：字段缺失补空串，开关默认开启。
 */
export function readUserProfile(stateRoot: string, userId: string): UserProfilePref {
  const empty: UserProfilePref = { enabled: true, courses: '', fields: '', interests: '', goals: '', bio: '' };
  let raw: PrefsFile | null = null;
  try {
    const file = join(stateRoot, '.data', 'prefs', userId + '.json');
    if (existsSync(file)) raw = JSON.parse(readFileSync(file, 'utf8')) as PrefsFile;
  } catch {
    // 偏好文件损坏时按「没有画像」处理：不让一条坏数据挡住任务启动
    return empty;
  }
  const profile = raw?.profile ?? {};
  return {
    enabled: profile.enabled !== false,
    courses: cleanText(profile.courses, PROFILE_LIMITS.courses),
    fields: cleanText(profile.fields, PROFILE_LIMITS.fields),
    interests: cleanText(profile.interests, PROFILE_LIMITS.interests),
    goals: cleanText(profile.goals, PROFILE_LIMITS.goals),
    bio: cleanText(profile.bio, PROFILE_LIMITS.bio),
  };
}

function soulFile(stateRoot: string, userId: string, platform: MindPlatform): string {
  return join(stateRoot, '.data', 'agent-minds', soulDirName(userId), platform + '.json');
}

/**
 * 读取某个账号在某个平台上的 Agent 灵魂。
 * 没保存过就用该平台的默认设定；旧版本写出的文件可能只有部分字段，缺的那几项同样回落到默认值，
 * 否则用户只改过角色，表达风格和行为边界就会变成空白。
 */
export function readAgentSoul(stateRoot: string, userId: string, platform: MindPlatform): AgentSoulPref {
  const base = defaultAgentSoul(platform);
  try {
    const file = soulFile(stateRoot, userId, platform);
    if (!existsSync(file)) return base;
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { soul?: Partial<AgentSoulPref> };
    const soul = raw.soul ?? {};
    const pick = (value: unknown): string => cleanText(value, SOUL_LIMIT);
    return {
      enabled: soul.enabled !== false,
      // 显式清空的字段保持为空：用户删掉某一项是有效操作，不能又被默认值填回来
      role: soul.role === undefined ? base.role : pick(soul.role),
      scope: soul.scope === undefined ? base.scope : pick(soul.scope),
      abilities: soul.abilities === undefined ? base.abilities : pick(soul.abilities),
      style: soul.style === undefined ? base.style : pick(soul.style),
      boundary: soul.boundary === undefined ? base.boundary : pick(soul.boundary),
    };
  } catch {
    return base;
  }
}

/** 保存灵魂设定。写入前先清洗：控制字符、超长内容都进不了文件 */
export function writeAgentSoul(stateRoot: string, userId: string, platform: MindPlatform, soul: AgentSoulPref): AgentSoulPref {
  const cleaned: AgentSoulPref = {
    enabled: soul.enabled !== false,
    role: cleanText(soul.role, SOUL_LIMIT),
    scope: cleanText(soul.scope, SOUL_LIMIT),
    abilities: cleanText(soul.abilities, SOUL_LIMIT),
    style: cleanText(soul.style, SOUL_LIMIT),
    boundary: cleanText(soul.boundary, SOUL_LIMIT),
  };
  const file = soulFile(stateRoot, userId, platform);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, JSON.stringify({ soul: cleaned }, null, 2));
  return cleaned;
}
