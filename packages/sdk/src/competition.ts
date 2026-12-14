/** 赛事图鉴协议：结构化赛事信息（比什么、何时、交什么、看什么、去哪拿资料） */
import { api } from './api.ts';

export interface CompetitionSite {
  label: string;
  url: string;
}

export interface CompetitionEvent {
  id: string;
  name: string;
  alias: string[];
  level: '国家级' | '行业' | '省级';
  organizer: string;
  cycle: string;
  window: string;
  tracks: string[];
  eligibility: string[];
  materials: string[];
  judging: string[];
  channels: string[];
  prep: string[];
  sites: CompetitionSite[];
  caution: string;
}

export interface CompetitionHubView {
  items: CompetitionEvent[];
  facets: {
    levels: Array<{ key: string; count: number }>;
    tracks: Array<{ key: string; count: number }>;
    total: number;
  };
  total: number;
  note: string;
}

export interface CompetitionHubQuery {
  q?: string;
  level?: string;
  track?: string;
}

export function fetchCompetitionHub(query: CompetitionHubQuery = {}): Promise<CompetitionHubView> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.level) params.set('level', query.level);
  if (query.track) params.set('track', query.track);
  const qs = params.toString();
  return api.get('/competition/hub' + (qs ? '?' + qs : ''));
}

export function fetchCompetitionEvent(id: string): Promise<{ event: CompetitionEvent }> {
  return api.get('/competition/hub/' + encodeURIComponent(id));
}