import { dayOffset } from './history';

export type OverviewPeriod = 'today' | '7' | '30' | 'year' | 'custom';
export type OverviewRange = { from: string; to: string };
export type OverviewSelection = { period: OverviewPeriod; range: OverviewRange };
export const overviewPeriods = [['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['year', 'Year'], ['custom', 'Custom']] as const;

export function validOverviewRange(range: OverviewRange, today: string) {
  const valid = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= '0001-01-01' && Number.isFinite(Date.parse(day)) && new Date(day + 'T12:00:00Z').toISOString().slice(0, 10) === day;
  return valid(range.from) && valid(range.to) && range.from <= range.to && range.to <= today
    && Date.parse(range.to) - Date.parse(range.from) <= 365 * 86_400_000;
}

export function financialYearRange(today: string, startYear?: number): OverviewRange {
  const year = startYear ?? Number(today.slice(0, 4)) - (today.slice(5) < '04-01' ? 1 : 0);
  const from = String(year).padStart(4, '0') + '-04-01';
  const end = String(year + 1).padStart(4, '0') + '-03-31';
  return { from, to: end > today ? today : end };
}

export function currentOverviewRange(period: OverviewPeriod, today: string): OverviewRange {
  if (period === 'year') return financialYearRange(today);
  return { from: dayOffset(today, period === '7' ? -6 : period === '30' ? -29 : 0), to: today };
}

export function readOverviewSelection(params: Pick<URLSearchParams, 'get'>, today: string, prefix = 'overview'): OverviewSelection {
  const input = params.get(prefix + 'Period');
  const period = overviewPeriods.some(([value]) => value === input) ? input as OverviewPeriod : 'today';
  const from = params.get(prefix + 'From'), to = params.get(prefix + 'To');
  if (from && to && validOverviewRange({ from, to }, today)) {
    const days = 1 + (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if ((period === 'custom') || (period === 'today' && days === 1) || (period === '7' && days === 7) || (period === '30' && days === 30)
      || (period === 'year' && from === financialYearRange(today, Number(from.slice(0, 4))).from && to === financialYearRange(today, Number(from.slice(0, 4))).to)) {
      return { period, range: { from, to } };
    }
  }
  return { period, range: currentOverviewRange(period, today) };
}

export function moveOverviewRange(selection: OverviewSelection, direction: -1 | 1, today: string): OverviewRange | undefined {
  try {
    const { period, range } = selection;
    const days = 1 + (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000;
    const next = period === 'year' ? financialYearRange(today, Number(range.from.slice(0, 4)) + direction)
      : { from: dayOffset(range.from, days * direction), to: dayOffset(range.to, days * direction) };
    return validOverviewRange(next, today) ? next : undefined;
  } catch { return undefined; }
}

export function overviewPeriodLabel(selection: OverviewSelection) {
  if (selection.period === 'year') return `Financial year ${selection.range.from.slice(0, 4)}–${String(Number(selection.range.from.slice(0, 4)) + 1).slice(-2)}`;
  return selection.period === 'today' ? 'Day' : overviewPeriods.find(([key]) => key === selection.period)?.[1] ?? 'Custom';
}
