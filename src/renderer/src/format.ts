import { formatDate } from '../../core/dates';
import { locale, tr } from '../../core/i18n';

const eurFmt = new Intl.NumberFormat(locale(), { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur0Fmt = new Intl.NumberFormat(locale(), { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

export function eur(n: number | null | undefined, digits: 0 | 2 = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return digits === 0 ? eur0Fmt.format(n) : eurFmt.format(n);
}

export function num(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Compact axis numbers: 950, 1.200, 12,5 χιλ. */
export function compact(n: number): string {
  if (Math.abs(n) >= 10000) return tr('{0} χιλ.', (n / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 }));
  return n.toLocaleString(locale(), { maximumFractionDigits: 2 });
}

export function pricePerUnit(n: number | null | undefined, unit: string, digits = 3): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return `${n.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits })} €/${unit}`;
}

export function pct(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const s = (n * 100).toLocaleString(locale(), { maximumFractionDigits: digits, minimumFractionDigits: digits });
  return `${n > 0 ? '+' : ''}${s}%`;
}

export const date = formatDate;

/** Parses user input with either decimal separator: "12,5" or "12.5"; "1.234,5" too. */
export function parseNumberInput(raw: string): number | undefined {
  let s = raw.trim().replace(/\s|€/g, '');
  if (!s) return undefined;
  // With both separators, the last one is the decimal: "1.234,5" or "1,234.5".
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else s = s.replace(',', '.');
  if (!/^-?\d*\.?\d+$|^-?\d+\.$/.test(s)) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

export function formatNumberInput(n: number | undefined | null, maxDigits = 5): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return '';
  return n.toLocaleString(locale(), { maximumFractionDigits: maxDigits, useGrouping: false });
}
