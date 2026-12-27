import { getLang } from './i18n';
import type { ISODate } from './types';

const DAY_MS = 86_400_000;

/** Milliseconds since epoch for an ISO date at UTC midnight. */
export function toUtc(date: ISODate): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function fromUtc(ms: number): ISODate {
  const dt = new Date(ms);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function isISODate(s: unknown): s is ISODate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return fromUtc(toUtc(s)) === s;
}

/** Whole days from a to b (b − a). */
export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

export function addDays(date: ISODate, n: number): ISODate {
  return fromUtc(toUtc(date) + n * DAY_MS);
}

export function today(): ISODate {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "YYYY-MM" of a date. */
export function monthKey(date: ISODate): string {
  return date.slice(0, 7);
}

export function addMonths(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
}

/** Inclusive list of month keys from a to b. */
export function monthRange(a: string, b: string): string[] {
  const out: string[] = [];
  for (let k = a; k <= b; k = addMonths(k, 1)) out.push(k);
  return out;
}

export function daysInMonth(key: string): number {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Splits `value` over calendar months in proportion to the number of days of
 * the half-open interval [start, endExclusive) that fall in each month.
 */
export function splitByMonth(start: ISODate, endExclusive: ISODate, value: number): Map<string, number> {
  const out = new Map<string, number>();
  const total = daysBetween(start, endExclusive);
  if (total <= 0) {
    out.set(monthKey(start), value);
    return out;
  }
  let cursor = start;
  while (toUtc(cursor) < toUtc(endExclusive)) {
    const key = monthKey(cursor);
    const nextMonthStart = `${addMonths(key, 1)}-01`;
    const segEnd = toUtc(nextMonthStart) < toUtc(endExclusive) ? nextMonthStart : endExclusive;
    const days = daysBetween(cursor, segEnd);
    out.set(key, (out.get(key) ?? 0) + (value * days) / total);
    cursor = segEnd;
  }
  return out;
}

const MONTHS = {
  el: ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};
const MONTHS_FULL = {
  el: [
    'Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος',
    'Ιούλιος', 'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος',
  ],
  en: [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ],
};

export function monthLabel(key: string, withYear = true): string {
  const [y, m] = key.split('-').map(Number);
  return withYear ? `${MONTHS[getLang()][m - 1]} ${String(y).slice(2)}` : MONTHS[getLang()][m - 1];
}

export function monthName(m: number): string {
  return MONTHS_FULL[getLang()][m - 1];
}

export function shortMonth(m: number): string {
  return MONTHS[getLang()][m - 1];
}

/** dd/mm/yyyy */
export function formatDate(date: ISODate | undefined): string {
  if (!date) return '';
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

/** Accepts dd/mm/yyyy, d/m/yy, yyyy-mm-dd; returns ISO or undefined. */
export function parseUserDate(raw: string): ISODate | undefined {
  const s = raw.trim();
  if (isISODate(s)) return s;
  const m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})$/.exec(s);
  if (!m) return undefined;
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  const iso = `${y}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  return isISODate(iso) ? iso : undefined;
}

/** ISO date from a JS Date, using its local calendar day. */
export function fromLocalDate(d: Date): ISODate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** ISO date from a JS Date, using its UTC calendar day (spreadsheet dates). */
export function fromUtcDate(d: Date): ISODate {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}
