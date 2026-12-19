/**
 * 联网检索的 API 侧入口：实现只在内核那一份（agent-runtime/src/tools/search.ts），
 * 这里保留竞赛模块沿用的名字，避免出现「路由一套解析、运行时另一套解析」。
 */
export { looksOfficial, parseSearchResults as parseSoResults, searchWeb as searchOfficial } from '../../../../agent-runtime/src/tools/search.ts';
export type { WebSearchHit as SearchHit } from '../../../../agent-runtime/src/tools/search.ts';
