/**
 * 同站链接发现：赛事源的「首页」往往只是入口，报名通知、赛程安排、规程详情都在列表页的链接里。
 * 只把同站、同一根域的 HTML 页面当作可跟进的候选，附件/图片/脚本交给附件流程。
 */

const ROOT_TWO_LEVEL = /\.(com|net|org|gov|edu|io|info)\.[a-z]{2}$/i;
const SKIP_EXT = /\.(pdf|docx?|xlsx?|pptx?|zip|rar|7z|jpe?g|png|gif|webp|svg|mp4|mp3|css|js|ico|woff2?)(\?|#|$)/i;

const ENTITY_MAP: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', mdash: '—', ndash: '–', hellip: '…', middot: '·', bull: '•', ensp: ' ', emsp: ' ', thinsp: ' ' };

function safeCodePoint(raw: number): string | null {
  if (!Number.isFinite(raw) || raw < 0 || raw > 0x10ffff || (raw >= 0xd800 && raw <= 0xdfff)) return null;
  return String.fromCodePoint(raw);
}

export function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (all, hex: string) => safeCodePoint(parseInt(hex, 16)) ?? all)
    .replace(/&#(\d+);/g, (all, dec: string) => safeCodePoint(Number(dec)) ?? all)
    .replace(/&([a-z]+);/gi, (all, name: string) => ENTITY_MAP[name.toLowerCase()] ?? all);
}

/** 去掉脚本、样式、导航、注释与标签后得到的纯文本（保留换行，交给调用方归一化） */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|template|svg|canvas|select|option|button|nav|footer|aside|iframe)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<(script|style|noscript|template|svg|canvas|select|option|button|nav|footer|aside|iframe)\b[^>]*\/>/gi, ' ')
      // 块级标签保留换行：否则导航、正文会粘成一行，清洗时无法按行丢弃
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article|table|ul|ol|dd|dt|blockquote)>/gi, '\n')
      .replace(/<(p|div|li|h[1-6]|tr|section|article|table|ul|ol|dd|dt|blockquote)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  );
}

/** 站点导航 / 页脚常见词：整行就是这些词的，一律判为版面噪声 */
const NOISE_LINE = /^(国务院|教育部|省政府|闽政通\s*APP|繁体版|简体版|English|登录|注册|邮箱登录|网站支持\s*IPv6|首页|首页专题专栏.*|.*欢迎您！?|机构概况|机构职能|领导信息|发展简介|机关处室|直属单位|公告公示|重要文件|人事信息|计划总结|财政资金|政府信息公开|在线咨询|网上调查|意见征集|在线访谈|常见问题|热点回应|政务公开|解读回应|办事服务|互动交流|专题专栏|无障碍(浏览)?|长者模式|退出长者模式|热门搜索|历史搜索|全省|本站|搜索|微信|微博|QQ\s*空间|扫一扫|分享|分享到|打印本页?|关闭窗口?|返回顶部|字体|字号|大|中|小|【?字体：?.*|当前位置：?.*|您的位置：?.*|相关链接：?.*|.*[|_]$)$/i;
/** 赛事内容关键词：短行里出现这些词时保留，别把「报名时间」这类小标题当噪声删掉 */
const KEEP_HINT = /(规程|报名|比赛|竞赛|大赛|赛项|赛事|赛程|通知|公告|公示|名单|材料|举办|承办|时间|日期|评审|评分|奖项|赛道|选手|教练|指导|院校|学院|学校|名额|组队)/;
/** 导航条/面包屑特征：短词堆叠、没有句读、没有日期 */
const NAV_TOKEN = (token: string): boolean => token.length <= 8 && !/\d{4}/.test(token) && !KEEP_HINT.test(token);

/**
 * 清洗抓取正文：去掉站点导航、页脚、面包屑、分享栏与残留注释符号，只留正文与有用元信息。
 * 规则按行判断（导航在 HTML 里多为独立短行），同一条重复出现只留一次。
 */
export function cleanPageText(text: string): string {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw
      .replace(/<!--|-->/g, ' ')
      .replace(/&nbsp;?/gi, ' ')
      .replace(/<[^>]+>/g, ' ') // 转义后的标签残片（&lt;p&gt; 之类）同样去掉
      .replace(/(?<![\d/.:-])(\d{2,})\s+(\d{1,3})(?![\d:/.-])/g, '$1$2')
      .replace(/\s+([，。；：、）】》])/g, '$1')
      .replace(/([（【《])\s+/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
    if (!line) continue;
    if (NOISE_LINE.test(line) || NOISE_LINE.test(line.replace(/[：:！!]+$/, ''))) continue;
    const hasSentence = /[，。；：！？、,.;:!?]/.test(line);
    const hasDate = /(19|20)\d{2}\s*[-年./]/.test(line);
    // 一整行全是空格分隔的短词（如「国务院 教育部 省政府 闽政通APP 繁体版 登录 注册」）：站点导航条
    const tokens = line.split(' ');
    if (!hasSentence && tokens.length >= 4 && tokens.filter(NAV_TOKEN).length >= tokens.length - 1) continue;
    // 单个短词、没有句读没有日期也不是赛事关键词：导航项 / 栏目标题
    if (!hasSentence && !hasDate && line.length <= 14 && !KEEP_HINT.test(line)) continue;
    if (line.length <= 4 && !hasDate && !KEEP_HINT.test(line)) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    out.push(line);
  }
  return out.join('\n');
}

function siteOf(hostname: string): string {
  const h = hostname.toLowerCase().replace(/^www\./, '');
  const two = h.match(ROOT_TWO_LEVEL);
  if (two) return h.slice(-two[0].length);
  return h.split('.').slice(-2).join('.');
}

/** 从页面里挑出同站链接（去重、排除当前页与附件），最多 limit 条 */
export function discoverLinks(html: string, baseUrl: string, limit: number): string[] {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }
  const site = siteOf(base.hostname);
  const self = base.toString().replace(/#.*$/, '');
  const out: string[] = [];
  const seen = new Set<string>([self]);
  for (const match of html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) {
    const href = match[1];
    if (!href) continue;
    let url: URL;
    try {
      url = new URL(href, base);
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    if (siteOf(url.hostname) !== site) continue;
    if (SKIP_EXT.test(url.pathname)) continue;
    url.hash = '';
    const key = url.toString();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= limit) break;
  }
  return out;
}