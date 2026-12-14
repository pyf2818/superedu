/** 赛事图鉴的类型与检索：结构化收录「比什么、什么时候、要交什么、看什么、去哪拿资料」 */

export interface CompetitionSite {
  label: string;
  url: string;
}

export interface CompetitionEvent {
  id: string;
  name: string;
  alias: string[];
  /** 主办层级：国家级 / 行业（学会、协会）/ 省级 */
  level: '国家级' | '行业' | '省级';
  organizer: string;
  /** 举办周期 */
  cycle: string;
  /** 时间窗：只写「通常月份」，具体以当年通知为准 */
  window: string;
  tracks: string[];
  eligibility: string[];
  /** 需要提交的材料清单 */
  materials: string[];
  /** 评审关注点 */
  judging: string[];
  /** 资料来源渠道：从哪拿到规程、往年题目与优秀作品 */
  channels: string[];
  /** 备赛资料与课件建议：教师可直接拿去做课 */
  prep: string[];
  sites: CompetitionSite[];
  /** 合规与风险提示：什么不能做 */
  caution: string;
}

export interface CompetitionFacets {
  levels: Array<{ key: string; count: number }>;
  tracks: Array<{ key: string; count: number }>;
  total: number;
}

export interface CompetitionQuery {
  q?: string;
  level?: string;
  track?: string;
}

const norm = (text: string): string => text.toLowerCase();

export function matchEvent(event: CompetitionEvent, query: CompetitionQuery): boolean {
  const level = (query.level ?? '').trim();
  const track = (query.track ?? '').trim();
  if (level && event.level !== level) return false;
  if (track && !event.tracks.some((item) => item.includes(track))) return false;
  const q = norm((query.q ?? '').trim());
  if (!q) return true;
  const pool = norm([
    event.name, event.organizer, event.window, event.caution,
    event.alias.join(' '), event.tracks.join(' '), event.materials.join(' '),
    event.judging.join(' '), event.channels.join(' '), event.prep.join(' '),
  ].join(' '));
  return q.split(/\s+/).every((term) => pool.includes(term));
}

export function facetsOf(events: CompetitionEvent[]): CompetitionFacets {
  const levels = new Map<string, number>();
  const tracks = new Map<string, number>();
  for (const event of events) {
    levels.set(event.level, (levels.get(event.level) ?? 0) + 1);
    for (const track of event.tracks) tracks.set(track, (tracks.get(track) ?? 0) + 1);
  }
  return {
    levels: [...levels].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count),
    tracks: [...tracks].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count),
    total: events.length,
  };
}