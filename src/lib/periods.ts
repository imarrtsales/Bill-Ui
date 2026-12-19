import { localDate } from './business-report';

/** Date-range presets for registers (purchase bills, payment-in, …). */
export type Period = 'ALL' | 'TODAY' | 'THIS_MONTH' | 'LAST_MONTH' | 'THIS_QUARTER' | 'THIS_FY' | 'CUSTOM';

export const PERIOD_OPTIONS: Array<[Period, string]> = [
  ['ALL', 'All time'],
  ['TODAY', 'Today'],
  ['THIS_MONTH', 'This month'],
  ['LAST_MONTH', 'Last month'],
  ['THIS_QUARTER', 'This quarter'],
  ['THIS_FY', 'This financial year'],
  ['CUSTOM', 'Custom'],
];

/** Inclusive YYYY-MM-DD range for a preset; Indian financial years start in April. "All" and "Custom" give empty dates. */
export function periodRange(period: Period, now = new Date()): { from: string; to: string } {
  const y = now.getFullYear();
  const m = now.getMonth();
  const day = (year: number, month: number, date: number) => localDate(new Date(year, month, date));
  switch (period) {
    case 'TODAY':
      return { from: localDate(now), to: localDate(now) };
    case 'THIS_MONTH':
      return { from: day(y, m, 1), to: day(y, m + 1, 0) };
    case 'LAST_MONTH':
      return { from: day(y, m - 1, 1), to: day(y, m, 0) };
    case 'THIS_QUARTER': {
      const start = m - (m % 3);
      return { from: day(y, start, 1), to: day(y, start + 3, 0) };
    }
    case 'THIS_FY': {
      const startYear = m >= 3 ? y : y - 1;
      return { from: day(startYear, 3, 1), to: day(startYear + 1, 2, 31) };
    }
    default:
      return { from: '', to: '' };
  }
}

/** Whether a YYYY-MM-DD day falls between `from` and `to` (both inclusive, either may be empty). */
export function dayInRange(day: string, from: string, to: string) {
  return (!from || day >= from) && (!to || day <= to);
}
