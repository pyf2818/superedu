/**
 * 联网检索：把公开搜索结果页解析成「候选官方入口」，供竞赛模块挑选后再走采集。
 * 只做只读抓取，不登录、不提交；解析不到就返回空数组，绝不编造结果。
 */
export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
  host: string;
  /** 域名像官方站点（gov.cn / edu.cn / .org 行业组织）时为 true，用于置顶与标记 */
  official: boolean;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36';
const MAX_HITS = 10;

function unescapeHtml(text: string): string {
  return text
    .replace(/<em[^>]*>|<\/em>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

/** 官方性只按域名做启发式提示；谁说的算仍以抓到的原文为准 */
const OFFICIAL_PATTERNS: RegExp[] = [
  /(^|\.)gov\.cn$/i, /(^|\.)edu\.cn$/i, /(^|\.)org\.cn$/i, /(^|\.)org$/i, /(^|\.)gov$/i, /(^|\.)edu$/i,
  // 赛事主办与官方平台常用自有域名，后缀看不出来，只能按站点关键字补一刀
  /worldskills/i, /chinaskills/i, /(^|\.)nvsc\./i, /mohrss/i, /(^|\.)jyt\./i,
];

export function looksOfficial(host: string): boolean {
  return OFFICIAL_PATTERNS.some((re) => re.test(host));
}

/** 结果页里的链接有两种：data-mdurl 是真实地址，/link?m= 是跳转壳，优先用前者 */
function realUrl(block: string, href: string): string {
  const md = block.match(/data-mdurl="([^"]+)"/);
  const candidate = md?.[1] ?? href;
  if (!/^https?:\/\//.test(candidate)) return '';
  if (/^https?:\/\/(www\.)?so\.com\//i.test(candidate)) return '';
  return candidate;
}

export function parseSoResults(html: string): SearchHit[] {
  const blocks = html.split('class="res-list').slice(1);
  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  for (const block of blocks) {
    const anchor = block.match(/<h3[^>]*class="[^"]*res-title[^"]*"[^>]*>\s*<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/);
    if (!anchor) continue;
    const url = realUrl(block, anchor[1] ?? '');
    if (!url || seen.has(url)) continue;
    const title = unescapeHtml(anchor[2] ?? '');
    if (!title) continue;
    const desc = block.match(/<p class="res-desc">([\s\S]*?)<\/p>/);
    const host = hostOf(url);
    seen.add(url);
    hits.push({
      title,
      url,
      snippet: desc?.[1] ? unescapeHtml(desc[1]).slice(0, 240) : '',
      host,
      official: looksOfficial(host),
    });
    if (hits.length >= MAX_HITS) break;
  }
  return hits.sort((a, b) => Number(b.official) - Number(a.official));
}

export async function searchOfficial(
  term: string,
  timeoutMs = 9000,
): Promise<{ ok: true; hits: SearchHit[]; note: string } | { ok: false; error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('https://www.so.com/s?q=' + encodeURIComponent(term), {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'user-agent': UA, 'accept-language': 'zh-CN,zh;q=0.9' },
    });
    if (!res.ok) return { ok: false, error: '搜索页返回 HTTP ' + res.status };
    const hits = parseSoResults(await res.text());
    return {
      ok: true,
      hits,
      note: hits.length
        ? '结果来自公开搜索页，官方域名已置顶；加入信息源前请点开原文核对。'
        : '搜索页没有解析到结果，换更具体的赛事名或直接粘贴官方链接。',
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}