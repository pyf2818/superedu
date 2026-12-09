/** XML 小工具：只做 OOXML 需要的那几件事——转义、反转义、取标签内容，避免引入解析库 */

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&');
}

/** 取出所有 <tag ...>…</tag> 的内部内容（不处理嵌套同名标签，OOXML 里够用） */
export function innerOf(xml: string, tag: string): string[] {
  const re = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'g');
  const out: string[] = [];
  for (const match of xml.matchAll(re)) out.push(match[1] ?? '');
  return out;
}

export function firstInner(xml: string, tag: string): string {
  return innerOf(xml, tag)[0] ?? '';
}

/** 去掉全部标签，仅保留文本（用于把 <w:p> 之类压成纯文本） */
export function stripTags(xml: string): string {
  return unescapeXml(xml.replace(/<[^>]+>/g, ''));
}

export function attrOf(tagXml: string, attr: string): string {
  const match = new RegExp(attr + '="([^"]*)"').exec(tagXml);
  return match?.[1] ? unescapeXml(match[1]) : '';
}

/** 自闭合或成对标签的原始片段列表，便于按属性筛选（如 <w:val="Heading1">） */
export function tagSlices(xml: string, tag: string): string[] {
  const re = new RegExp('<' + tag + '(?:\\s[^>]*)?(?:/>|>[\\s\\S]*?</' + tag + '>)', 'g');
  return xml.match(re) ?? [];
}