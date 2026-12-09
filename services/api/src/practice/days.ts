/** 日期工具：学习报告按「本地自然日」聚合，避免用 UTC 造成夜间记录错位 */
export function dayKey(ts: number): string {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mm + '-' + dd;
}

/** 生成最近 windowDays 天（含今天）的日期桶，值为 0；顺序由早到晚 */
export function emptyWindow(windowDays: number, now = Date.now()): { date: string; count: number }[] {
  const out: { date: string; count: number }[] = [];
  for (let i = windowDays - 1; i >= 0; i -= 1) out.push({ date: dayKey(now - i * 86400000), count: 0 });
  return out;
}

export function fillWindow(buckets: Map<string, number>, windowDays: number, now = Date.now()): { date: string; count: number }[] {
  return emptyWindow(windowDays, now).map((d) => ({ date: d.date, count: buckets.get(d.date) ?? 0 }));
}