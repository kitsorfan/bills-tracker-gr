import type { PdfDoc, PdfPage, PdfTextItem } from './types';

/**
 * Text helpers shared by the supplier parsers.
 *
 * Two views of a page are offered:
 *  - stream lines: items in the order the PDF draws them, which for most
 *    supplier templates keeps a label next to its value;
 *  - rows: items regrouped by their vertical position and sorted left to
 *    right, for templates whose labels are drawn separately from values.
 */

export interface Row {
  page: number;
  y: number;
  items: PdfTextItem[];
  text: string;
}

/** Items in draw order, one entry per non-blank item, trimmed. */
export function streamLines(page: PdfPage): string[] {
  const out: string[] = [];
  for (const it of page.items) {
    const s = it.str.trim();
    if (s) out.push(s);
  }
  return out;
}

export function allStreamLines(doc: PdfDoc): string[] {
  return doc.pages.flatMap((p) => streamLines(p));
}

/** Groups a page's items into visual rows (same baseline within `tol` points). */
export function rows(page: PdfPage, tol = 2.5): Row[] {
  const items = page.items.filter((i) => i.str.trim() !== '');
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const result: Row[] = [];
  for (const it of sorted) {
    const last = result[result.length - 1];
    if (last && Math.abs(last.y - it.y) <= tol) {
      last.items.push(it);
    } else {
      result.push({ page: page.index, y: it.y, items: [it], text: '' });
    }
  }
  for (const r of result) {
    r.items.sort((a, b) => a.x - b.x);
    r.text = r.items.map((i) => i.str.trim()).join(' ').replace(/\s+/g, ' ');
  }
  return result;
}

export function allRows(doc: PdfDoc): Row[] {
  return doc.pages.flatMap((p) => rows(p));
}

/** The whole document as one string, stream order, one item per line. */
export function fullText(doc: PdfDoc): string {
  return allStreamLines(doc).join('\n');
}

// ---------------------------------------------------------------------------
// Value parsing
// ---------------------------------------------------------------------------

const AMOUNT_RE = /^[-−–]?\s*\d{1,3}(?:\.\d{3})*(?:,\d+)?\s*€?$|^[-−–]?\s*\d+(?:,\d+)?\s*€?$/;

/**
 * Parses a Greek-formatted number: "1.234,56", "-17,26 €", "0,15 €/kWh", "€141,78".
 * Returns undefined when the text is not a number.
 */
export function parseGreekNumber(raw: string | undefined | null): number | undefined {
  if (raw == null) return undefined;
  let s = String(raw)
    .replace(/€\/kWh|€\/MWh|€\/τμ|€\/kVA/gi, '')
    .replace(/[€\s\u00a0]/g, '')
    .replace(/[−–]/g, '-');
  if (!s) return undefined;
  if (!/^-?[\d.,]+$/.test(s)) return undefined;
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    // "1.234" with dots as thousand separators and no decimals
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** True when the text looks like a money amount (with or without the € sign). */
export function isAmount(raw: string): boolean {
  return AMOUNT_RE.test(raw.trim().replace(/^€/, ''));
}

/** Parses "dd/mm/yyyy" (or dd.mm.yyyy) to ISO "yyyy-mm-dd". */
export function parseGreekDate(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const m = /(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(raw);
  if (!m) return undefined;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return undefined;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export const DATE_RANGE_RE =
  /(\d{1,2}[/.]\d{1,2}[/.]\d{4})\s*[-–]\s*(\d{1,2}[/.]\d{1,2}[/.]\d{4})/;

/** Finds the first "dd/mm/yyyy - dd/mm/yyyy" in the given lines. */
export function findDateRange(lines: string[]): { start: string; end: string } | undefined {
  // Some templates split the range over two items ("26/06/2025 -", "09/07/2025").
  const joined = lines.join(' ');
  const m = DATE_RANGE_RE.exec(joined);
  if (!m) return undefined;
  const start = parseGreekDate(m[1]);
  const end = parseGreekDate(m[2]);
  return start && end ? { start, end } : undefined;
}

/** Normalises Greek text for matching: upper case, accents and final sigma removed. */
export function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Index of the first line whose normalised text matches `label` (string = prefix/contains). */
export function findLine(lines: string[], label: string | RegExp, from = 0): number {
  for (let i = from; i < lines.length; i++) {
    const l = lines[i];
    if (typeof label === 'string' ? norm(l).includes(norm(label)) : label.test(l)) return i;
  }
  return -1;
}

/** The first amount found in the `window` lines after (and not including) the label line. */
export function amountAfter(
  lines: string[],
  label: string | RegExp,
  opts: { window?: number; from?: number } = {},
): number | undefined {
  const i = findLine(lines, label, opts.from ?? 0);
  if (i < 0) return undefined;
  // The label line itself may carry the value ("Πάγια Χρέωση 10,56€").
  const inline = trailingAmount(lines[i]);
  if (inline !== undefined) return inline;
  const end = Math.min(lines.length, i + 1 + (opts.window ?? 3));
  for (let j = i + 1; j < end; j++) {
    if (isAmount(lines[j])) return parseGreekNumber(lines[j]);
  }
  return undefined;
}

/** The first amount found in the `window` lines before the label line. */
export function amountBefore(
  lines: string[],
  label: string | RegExp,
  opts: { window?: number; from?: number } = {},
): number | undefined {
  const i = findLine(lines, label, opts.from ?? 0);
  if (i < 0) return undefined;
  const start = Math.max(0, i - (opts.window ?? 3));
  for (let j = i - 1; j >= start; j--) {
    if (isAmount(lines[j])) return parseGreekNumber(lines[j]);
  }
  return undefined;
}

/** A trailing money value on a line like "Πάγια Χρέωση: 10,56€" (requires a decimal comma). */
export function trailingAmount(line: string): number | undefined {
  const m = /([-−–]?\d{1,3}(?:\.\d{3})*,\d{2})\s*€?\s*$/.exec(line);
  if (!m) return undefined;
  // Avoid picking unit prices such as "0,11900€/kWh".
  if (/€\/\w+\s*$/.test(line)) return undefined;
  return parseGreekNumber(m[1]);
}

/** All "<n> kWh" values in a text. */
export function kwhValues(text: string): number[] {
  const out: number[] = [];
  const re = /(\d[\d.]*(?:,\d+)?)\s*kWh(?!\s*[x×X])/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const n = parseGreekNumber(m[1]);
    if (n !== undefined) out.push(n);
  }
  return out;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function sum(values: Array<number | undefined>): number {
  return round2(values.reduce<number>((a, b) => a + (b ?? 0), 0));
}
