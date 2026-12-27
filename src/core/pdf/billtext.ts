import { norm, parseGreekDate, parseGreekNumber, rows, type Row } from './text';
import type { PdfDoc, PdfTextItem } from './types';

/**
 * A searchable view of a bill.
 *
 * Every visual row of every page is kept twice: as printed, and normalised
 * (upper case, no accents) for matching. Labels given as plain strings are
 * normalised the same way, so "Πάγια Χρέωση" matches "ΠΑΓΙΑ ΧΡΕΩΣΗ".
 * Regular expressions are applied to the normalised text as they are, so
 * write them in upper case without accents.
 */

export interface NRow extends Row {
  /** Normalised text of the row. */
  n: string;
}

export type Label = string | RegExp;

export interface AmountOpts {
  page?: number;
  /** Take the first amount after the label (default) or the last one on the row. */
  pick?: 'first' | 'last';
  /** Only rows whose label starts at x ≤ maxLabelX. */
  maxLabelX?: number;
  /** Only rows with y in [minY, maxY]. */
  minY?: number;
  maxY?: number;
}

/**
 * A money amount: exactly two decimals, with Greek separators. Not a unit
 * price (followed by "€/…"), a percentage, a quantity with a unit, or a date.
 */
const AMOUNT = /(?<![\d.,/])([-−–]?\s?\d{1,3}(?:\.\d{3})*,\d{2})(?!\d)/g;

function isRealAmount(text: string, end: number): boolean {
  const rest = text.slice(end, end + 12);
  if (/^\s*€?\s*\//.test(rest)) return false; // unit price €/kWh
  if (/^\s*%/.test(rest)) return false; // percentage
  if (/^\s*€?\s*[XΧ×*]/.test(rest)) return false; // a multiplicand ("100,00 € x 6%")
  if (/^\s*(KVA|KWH|KW\b|ΤΜ|Τ\.Μ|M3|LT)/.test(rest)) return false; // a quantity
  return true;
}

/** All money amounts in a (normalised) string, from position `from`. */
export function amountsIn(text: string, from = 0): Array<{ value: number; index: number }> {
  const out: Array<{ value: number; index: number }> = [];
  AMOUNT.lastIndex = from;
  let m: RegExpExecArray | null;
  while ((m = AMOUNT.exec(text))) {
    const end = m.index + m[0].length;
    if (!isRealAmount(text, end)) continue;
    const v = parseGreekNumber(m[1].replace(/\s/g, ''));
    if (v !== undefined) out.push({ value: v, index: m.index });
  }
  return out;
}

function labelRegex(label: Label): RegExp {
  if (label instanceof RegExp) return label;
  const escaped = norm(label)
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s*');
  return new RegExp(escaped);
}

export class BillText {
  readonly doc: PdfDoc;
  readonly rows: NRow[];
  /** All normalised rows joined by newlines. */
  readonly text: string;

  constructor(doc: PdfDoc) {
    this.doc = doc;
    this.rows = doc.pages.flatMap((p) => rows(p).map((r) => ({ ...r, n: norm(r.text) })));
    this.text = this.rows.map((r) => r.n).join('\n');
  }

  has(label: Label): boolean {
    return labelRegex(label).test(this.text);
  }

  /** Rows matching a label, with the position right after the label in the normalised text. */
  matches(label: Label, opts: AmountOpts = {}): Array<{ row: NRow; after: number; labelX: number }> {
    const re = labelRegex(label);
    const out: Array<{ row: NRow; after: number; labelX: number }> = [];
    for (const row of this.rows) {
      if (opts.page !== undefined && row.page !== opts.page) continue;
      if (opts.minY !== undefined && row.y < opts.minY) continue;
      if (opts.maxY !== undefined && row.y > opts.maxY) continue;
      const m = re.exec(row.n);
      if (!m) continue;
      const labelX = this.xAt(row, m.index);
      if (opts.maxLabelX !== undefined && labelX > opts.maxLabelX) continue;
      out.push({ row, after: m.index + m[0].length, labelX });
    }
    return out;
  }

  /** Approximate x of a character offset in a row's normalised text. */
  private xAt(row: NRow, offset: number): number {
    let pos = 0;
    for (const it of row.items) {
      const len = norm(it.str.trim()).length;
      if (offset <= pos + len) return it.x;
      pos += len + 1;
    }
    return row.items[row.items.length - 1]?.x ?? 0;
  }

  /** The amount that belongs to a label on the first matching row. */
  amount(label: Label, opts: AmountOpts = {}): number | undefined {
    for (const { row, after } of this.matches(label, opts)) {
      const found = amountsIn(row.n, after);
      if (found.length) return opts.pick === 'last' ? found[found.length - 1].value : found[0].value;
    }
    return undefined;
  }

  /** Sum of the amounts of every row matching the label (e.g. a charge split by month). */
  sumAmounts(label: Label, opts: AmountOpts = {}): number | undefined {
    let total: number | undefined;
    for (const { row, after } of this.matches(label, opts)) {
      const found = amountsIn(row.n, after);
      if (!found.length) continue;
      const v = opts.pick === 'last' ? found[found.length - 1].value : found[0].value;
      total = (total ?? 0) + v;
    }
    return total === undefined ? undefined : Math.round(total * 100) / 100;
  }

  /** Amount items on a page within an x band, top to bottom (for unlabeled summary columns). */
  column(page: number, minX: number, maxX: number, opts: { minY?: number; maxY?: number } = {}): number[] {
    const p = this.doc.pages[page];
    if (!p) return [];
    return p.items
      .filter((i) => i.x >= minX && i.x <= maxX)
      .filter((i) => (opts.minY === undefined || i.y >= opts.minY) && (opts.maxY === undefined || i.y <= opts.maxY))
      .filter((i) => /^[-−–]?\s?\d{1,3}(\.\d{3})*,\d{2}\s*€?$/.test(i.str.trim()))
      .sort((a, b) => a.y - b.y)
      .map((i) => parseGreekNumber(i.str)!)
      .filter((v) => v !== undefined);
  }

  /** Items on a page whose whole text matches a pattern (applied to the raw text). */
  items(page: number | undefined, pattern: RegExp): PdfTextItem[] {
    const pages = page === undefined ? this.doc.pages : [this.doc.pages[page]].filter(Boolean);
    return pages.flatMap((p) => p.items.filter((i) => pattern.test(i.str.trim())));
  }

  /** Single dates ("dd/mm/yyyy" on their own) on a page, with position. */
  dates(page?: number): Array<{ date: string; x: number; y: number; page: number }> {
    return this.items(page, /^\d{1,2}\/\d{1,2}\/\d{4}$/).map((i) => ({
      date: parseGreekDate(i.str)!,
      x: i.x,
      y: i.y,
      page: i.page,
    }));
  }

  /** First "dd/mm/yyyy - dd/mm/yyyy" range on any row (ranges may span items). */
  period(opts: { page?: number } = {}): { start: string; end: string } | undefined {
    const re = /(\d{1,2}\/\d{1,2}\/\d{4})\s*-\s*(\d{1,2}\/\d{1,2}\/\d{4})/;
    for (const row of this.rows) {
      if (opts.page !== undefined && row.page !== opts.page) continue;
      const m = re.exec(row.n);
      if (m) {
        const start = parseGreekDate(m[1]);
        const end = parseGreekDate(m[2]);
        if (start && end) return { start, end };
      }
    }
    return undefined;
  }

  /** The first row whose items contain an exact (normalised) token from the list. */
  exactToken(tokens: string[], opts: { page?: number; maxY?: number } = {}): string | undefined {
    const wanted = new Set(tokens.map(norm));
    for (const row of this.rows) {
      if (opts.page !== undefined && row.page !== opts.page) continue;
      if (opts.maxY !== undefined && row.y > opts.maxY) continue;
      for (const it of row.items) {
        const t = norm(it.str.trim());
        if (wanted.has(t)) return t;
      }
    }
    return undefined;
  }

  /** Captures group 1 of a regex over the normalised text. */
  capture(re: RegExp): string | undefined {
    const m = re.exec(this.text);
    return m?.[1];
  }

  /** All captures of a global regex over the normalised text. */
  captureAll(re: RegExp): string[][] {
    const flags = re.flags.includes('g') ? re.flags : re.flags + 'g';
    const g = new RegExp(re.source, flags);
    return [...this.text.matchAll(g)].map((m) => m.slice(1));
  }
}
