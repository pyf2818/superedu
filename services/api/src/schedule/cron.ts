/**
 * 自研 5 段 cron 解析（分 时 日 月 周）。
 * 不用第三方日期库；解析失败给出中文原因，由路由回 400。
 */
export interface CronFields {
  minutes: number[];
  hours: number[];
  doms: number[] | null;
  months: number[] | null;
  dows: number[] | null;
}

export type Parsed = { ok: true; value: CronFields } | { ok: false; message: string };

const FIELD_LABELS = ['分钟', '小时', '日', '月', '星期'] as const;

/** 单字段：支持 *、a、a-b、步长 n、a-b 步长 n 与逗号组合 */
function parseField(raw: string, min: number, max: number, label: string): number[] | string {
  const values = new Set<number>();
  for (const part of raw.split(',')) {
    if (!part) return label + '里有空片段（逗号多余）';
    const slash = part.split('/');
    if (slash.length > 2) return label + '的步长写法应为 区间/数字';
    const range = slash[0] ?? '';
    const step = slash.length === 2 ? Number(slash[1]) : 1;
    if (!Number.isInteger(step) || step < 1) return label + '的步长必须是正整数';
    let low: number;
    let high: number;
    if (range === '*') {
      low = min;
      high = max;
    } else if (range.includes('-')) {
      const ends = range.split('-');
      low = Number(ends[0]);
      high = ends.length === 2 ? Number(ends[1]) : NaN;
    } else {
      low = Number(range);
      high = low;
    }
    if (!Number.isInteger(low) || !Number.isInteger(high)) {
      return label + '只支持数字、*、区间与步长';
    }
    if (low < min || high > max) return label + '应在 ' + min + '-' + max + ' 之间';
    if (low > high) return label + '的区间起点不能大于终点';
    for (let v = low; v <= high; v += step) values.add(v);
  }
  return Array.from(values).sort(function (a, b) {
    return a - b;
  });
}

export function parseCron(expr: string): Parsed {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return { ok: false, message: 'cron 需要 5 段：分 时 日 月 周' };
  const bounds: Array<[number, number]> = [
    [0, 59],
    [0, 23],
    [1, 31],
    [1, 12],
    [0, 7]
  ];
  const parsed: number[][] = [];
  for (let i = 0; i < 5; i += 1) {
    const raw = parts[i] ?? '';
    const bound = bounds[i] ?? [0, 0];
    const result = parseField(raw, bound[0], bound[1], FIELD_LABELS[i] ?? '字段');
    if (typeof result === 'string') return { ok: false, message: 'cron 有误：' + result };
    parsed.push(result);
  }
  const dowRaw = parsed[4] ?? [];
  const dows = dowRaw.indexOf(7) >= 0 ? Array.from(new Set(dowRaw.map(function (d) {
    return d === 7 ? 0 : d;
  }))).sort(function (a, b) {
    return a - b;
  }) : dowRaw;
  const isAll = function (raw: string): boolean {
    return raw.trim() === '*';
  };
  return {
    ok: true,
    value: {
      minutes: parsed[0] ?? [],
      hours: parsed[1] ?? [],
      doms: isAll(parts[2] ?? '') ? null : parsed[2] ?? [],
      months: isAll(parts[3] ?? '') ? null : parsed[3] ?? [],
      dows: isAll(parts[4] ?? '') ? null : dows
    }
  };
}
