/** 赛事图鉴入口：两批数据合并 + 检索。数据是人工整理的「结构化常识」，页面必须提示以官方通知为准 */
import { HUB_BATCH_A } from './data-a.ts';
import { HUB_BATCH_B } from './data-b.ts';
import { facetsOf, matchEvent, type CompetitionEvent, type CompetitionFacets, type CompetitionQuery } from './types.ts';

export type { CompetitionEvent, CompetitionFacets, CompetitionQuery } from './types.ts';

export const HUB_EVENTS: CompetitionEvent[] = [...HUB_BATCH_A, ...HUB_BATCH_B];

export interface HubView {
  items: CompetitionEvent[];
  facets: CompetitionFacets;
  total: number;
  note: string;
}

const NOTE = '本图鉴为结构化整理，报名时间与赛程节点均须以组委会当年正式通知为准；标注了官网的以官网为准，未标注的请通过学校教务/团委或组委会渠道核对。';

export function listHub(query: CompetitionQuery = {}): HubView {
  const items = HUB_EVENTS.filter((event) => matchEvent(event, query));
  return { items, facets: facetsOf(items), total: items.length, note: NOTE };
}

export function getHubEvent(id: string): CompetitionEvent | undefined {
  return HUB_EVENTS.find((event) => event.id === id);
}