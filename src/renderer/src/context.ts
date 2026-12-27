import { createContext, useContext } from 'react';
import { addMonths, monthKey, today } from '../../core/dates';
import type { AppInfo, Settings } from '../../shared/api';
import type { ChartTheme } from './theme';
import { tr } from '../../core/i18n';

export type PageKey = 'overview' | 'electricity' | 'water' | 'fuel' | 'internet' | 'mobile' | 'assets' | 'settings';

export interface AppCtx {
  theme: ChartTheme;
  info: AppInfo;
  settings: Settings;
  setSettings: (patch: Partial<Settings>) => void;
  propertyId: string;
  setPropertyId: (id: string) => void;
  vehicleId: string;
  setVehicleId: (id: string) => void;
  navigate: (page: PageKey) => void;
  /** Parse PDFs (picked in a dialog when no paths are given) and open the review dialog. */
  importPdfs: (paths?: string[]) => void;
}

export const AppContext = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const c = useContext(AppContext);
  if (!c) throw new Error('useApp outside AppContext');
  return c;
}

// ---------------------------------------------------------------------------
// Period filter
// ---------------------------------------------------------------------------

export type PeriodKey = string; // '12m' | '24m' | 'all' | 'y2025'

export function periodOptions(years: number[]): Array<{ value: PeriodKey; label: string }> {
  return [
    { value: '12m', label: tr('12 μήνες') },
    { value: '24m', label: tr('24 μήνες') },
    ...years.map((y) => ({ value: `y${y}`, label: String(y) })),
    { value: 'all', label: tr('Όλα') },
  ];
}

export interface MonthRange {
  from: string;
  to: string;
  /** Number of months in the range. */
  months: number;
  /** The same number of months right before, for comparisons: only when the history covers all of it (never for 'all'). */
  previous?: { from: string; to: string };
}

/**
 * Month range for a period key. Rolling windows end at `anchor` (the last
 * month with bills) when given, so a bill that has not arrived yet does not
 * look like a drop in spending.
 */
export function periodRange(key: PeriodKey, firstMonth: string | undefined, anchor?: string): MonthRange {
  const now = monthKey(today());
  const end = anchor && anchor < now ? anchor : now;
  const make = (from: string, to: string, withPrev: boolean): MonthRange => {
    const months = Math.max(1, monthDiff(from, to) + 1);
    const prevFrom = addMonths(from, -months);
    // A partly covered previous period would make any new history look like a rise in spending.
    const covered = !!firstMonth && firstMonth <= prevFrom;
    return { from, to, months, previous: withPrev && covered ? { from: prevFrom, to: addMonths(from, -1) } : undefined };
  };
  if (key.startsWith('y')) {
    const y = key.slice(1);
    return make(`${y}-01`, `${y}-12`, true);
  }
  if (key === 'all') return make(firstMonth && firstMonth < end ? firstMonth : addMonths(end, -11), end, false);
  const n = key === '24m' ? 24 : 12;
  return make(addMonths(end, -(n - 1)), end, true);
}

function monthDiff(a: string, b: string): number {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (yb - ya) * 12 + (mb - ma);
}

/** True when a bill period [start, end) touches the month range. */
export function overlaps(start: string, end: string, range: { from: string; to: string }): boolean {
  return end > `${range.from}-01` && start <= `${range.to}-31`;
}

export function periodLabel(key: PeriodKey): string {
  if (key === '12m') return tr('τελευταίοι 12 μήνες');
  if (key === '24m') return tr('τελευταίοι 24 μήνες');
  if (key === 'all') return tr('όλη η περίοδος');
  return key.slice(1);
}
