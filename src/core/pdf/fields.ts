import { addDays, daysBetween } from '../dates';
import { canonicalTariff, round2, zeroElectricityCharges } from '../model';
import type { BillType, ElectricityBill, Tariff } from '../types';
import type { BillText } from './billtext';
import { tr } from '../i18n';

/** What a supplier parser extracts. Every field is optional: parsers fill what they find. */
export interface BillFields {
  supplier: string;
  tariff?: Tariff;
  plan?: string;
  billType?: BillType;
  issueDate?: string;
  dueDate?: string;
  periodStart?: string;
  periodEnd?: string;
  kwh?: number;
  kwhDay?: number;
  kwhNight?: number;
  priceDayA?: number;
  priceNightA?: number;
  priceDayB?: number;
  priceNightB?: number;
  energyDay?: number;
  energyNight?: number;
  fixed?: number;
  regulated?: number;
  misc?: number;
  municipal?: number;
  adjustments?: number;
  vat?: number;
  deposit?: number;
  balance?: number;
  /** Amount to pay. */
  total?: number;
  /** Number of days printed on the bill, used to tell inclusive from exclusive period ends. */
  printedDays?: number;
}

export interface SupplierParser {
  id: string;
  supplier: string;
  detect(t: BillText): boolean;
  parse(t: BillText, warn: (message: string) => void): BillFields;
}

/** A bill as parsed from a PDF, before it is attached to a property and saved. */
export type ElectricityDraft = Omit<ElectricityBill, 'id' | 'propertyId' | 'createdAt' | 'updatedAt'>;

export interface Check {
  label: string;
  ok: boolean;
  detail?: string;
}

export interface ParseResult {
  parser: string;
  supplier: string;
  draft: ElectricityDraft;
  /** Required fields the parser could not find. */
  missing: string[];
  warnings: string[];
  checks: Check[];
  confidence: 'high' | 'medium' | 'low';
}

const REQUIRED: Array<[keyof BillFields, string]> = [
  ['issueDate', 'Ημερομηνία έκδοσης'],
  ['periodStart', 'Έναρξη περιόδου'],
  ['periodEnd', 'Λήξη περιόδου'],
  ['kwh', 'Κατανάλωση (kWh)'],
  ['total', 'Ποσό πληρωμής'],
];

/** Turns parser output into a draft bill plus consistency checks. */
export function finalize(parserId: string, f: BillFields, warnings: string[]): ParseResult {
  const fields: BillFields = { ...f };
  // The app stores the period end as the day the next period starts. Some
  // suppliers print the last day instead; their day count gives it away.
  if (fields.periodStart && fields.periodEnd && fields.printedDays) {
    const diff = daysBetween(fields.periodStart, fields.periodEnd);
    if (fields.printedDays === diff + 1) fields.periodEnd = addDays(fields.periodEnd, 1);
  }
  if (fields.kwh === undefined && fields.kwhDay !== undefined) fields.kwh = (fields.kwhDay ?? 0) + (fields.kwhNight ?? 0);

  const charges = zeroElectricityCharges();
  charges.energyDay = round2(fields.energyDay ?? 0);
  charges.energyNight = round2(fields.energyNight ?? 0);
  charges.fixed = round2(fields.fixed ?? 0);
  charges.regulated = round2(fields.regulated ?? 0);
  charges.misc = round2(fields.misc ?? 0);
  charges.municipal = round2(fields.municipal ?? 0);
  charges.adjustments = round2(fields.adjustments ?? 0);
  charges.vat = round2(fields.vat ?? 0);
  const deposit = round2(fields.deposit ?? 0);
  const balance = round2(fields.balance ?? 0);
  const cost = round2(Object.values(charges).reduce((a, b) => a + b, 0));

  const draft: ElectricityDraft = {
    supplier: fields.supplier,
    tariff: fields.tariff ?? canonicalTariff(fields.plan),
    plan: fields.plan,
    billType: fields.billType ?? 'ΕΚΚΑΘΑΡΙΣΤΙΚΟΣ',
    issueDate: fields.issueDate ?? fields.periodEnd ?? '',
    dueDate: fields.dueDate,
    periodStart: fields.periodStart ?? '',
    periodEnd: fields.periodEnd ?? '',
    kwh: fields.kwh ?? 0,
    kwhDay: fields.kwhDay,
    kwhNight: fields.kwhNight,
    priceDayA: fields.priceDayA,
    priceNightA: fields.priceNightA,
    priceDayB: fields.priceDayB,
    priceNightB: fields.priceNightB,
    charges,
    deposit,
    balance,
    total: round2(fields.total ?? cost + deposit + balance),
    payment: { status: 'unpaid' },
  };

  const missing = REQUIRED.filter(([k]) => fields[k] === undefined || fields[k] === '').map(([, label]) => tr(label));
  if (!fields.supplier) missing.unshift(tr('Πάροχος'));

  const checks: Check[] = [];
  if (fields.total !== undefined) {
    const expected = round2(cost + deposit + balance);
    checks.push({
      label: tr('Οι χρεώσεις αθροίζουν στο ποσό πληρωμής'),
      ok: Math.abs(expected - draft.total) <= 0.02,
      detail: tr('{0} € από τις χρεώσεις, {1} € στον λογαριασμό', expected.toFixed(2), draft.total.toFixed(2)),
    });
  }
  if (fields.kwhDay !== undefined && fields.kwhNight !== undefined && fields.kwh !== undefined) {
    checks.push({
      label: tr('Ημέρα + νύχτα = συνολική κατανάλωση'),
      ok: fields.kwhDay + fields.kwhNight === fields.kwh,
      detail: tr('{0} + {1} kWh, σύνολο {2} kWh', fields.kwhDay, fields.kwhNight, fields.kwh),
    });
  }
  if (draft.periodStart && draft.periodEnd) {
    const days = daysBetween(draft.periodStart, draft.periodEnd);
    checks.push({ label: tr('Λογική διάρκεια περιόδου'), ok: days > 0 && days <= 130, detail: tr('{0} ημέρες', days) });
  }
  if (fields.priceDayA && fields.kwhDay && fields.energyDay && fields.priceDayB === undefined) {
    const expected = fields.kwhDay * fields.priceDayA;
    checks.push({
      label: tr('Χρέωση ημέρας ≈ kWh × τιμή'),
      ok: Math.abs(expected - fields.energyDay) <= Math.max(0.05, expected * 0.01),
      detail: tr('{0} × {1} = {2} €, τυπωμένο {3} €', fields.kwhDay, fields.priceDayA, expected.toFixed(2), fields.energyDay.toFixed(2)),
    });
  }

  const failed = checks.filter((c) => !c.ok).length;
  const confidence = missing.length ? 'low' : failed ? 'medium' : 'high';
  return { parser: parserId, supplier: fields.supplier, draft, missing, warnings, checks, confidence };
}

/** adjustments = what is left of the printed total after the known parts. */
export function residual(total: number | undefined, parts: Array<number | undefined>): number | undefined {
  if (total === undefined) return undefined;
  return round2(total - parts.reduce<number>((a, b) => a + (b ?? 0), 0));
}

export function tariffFromText(text: string): Tariff | undefined {
  const t = text.toUpperCase();
  if (/YELLOW|ΚΙΤΡΙΝ/.test(t)) return 'Κίτρινο';
  if (/BLUE|ΜΠΛΕ/.test(t)) return 'Μπλε';
  if (/GREEN|ΠΡΑΣΙΝ/.test(t)) return 'Πράσινο';
  if (/ORANGE|ΠΟΡΤΟΚΑΛ/.test(t)) return 'Πορτοκαλί';
  if (/ΣΤΑΘΕΡΟ/.test(t)) return 'Μπλε';
  return undefined;
}

const BILL_TYPE_TOKENS = ['ΕΚΚΑΘΑΡΙΣΤΙΚΟΣ', 'ΕΝΑΝΤΙ', 'ΤΕΛΙΚΟΣ', 'ΠΙΣΤΩΤΙΚΟΣ', 'ΠΙΣΤΩΤΙΚΟ'];

export function billTypeOf(t: BillText, opts: { page?: number; maxY?: number } = {}): BillType | undefined {
  const tok = t.exactToken(BILL_TYPE_TOKENS, opts);
  if (!tok) return undefined;
  if (tok.startsWith('ΠΙΣΤΩΤΙΚ')) return 'ΠΙΣΤΩΤΙΚΟΣ';
  return tok as BillType;
}

/** "(\d+) KWH X (price)" pairs on rows after a section label, until another label. */
export function energyLines(
  t: BillText,
  page: number,
  section: RegExp,
  stop: RegExp,
): Array<{ kwh: number; price: number }> {
  const out: Array<{ kwh: number; price: number }> = [];
  let inSection = false;
  for (const row of t.rows) {
    if (row.page !== page) continue;
    if (section.test(row.n)) inSection = true;
    else if (inSection && stop.test(row.n)) inSection = false;
    if (!inSection) continue;
    const re = /(\d+)\s*KWH\s*[XΧ×]\s*(\d+[.,]\d+)\s*€\s*\/\s*KWH/g;
    for (const m of row.n.matchAll(re)) {
      out.push({ kwh: Number(m[1]), price: Number(m[2].replace(',', '.')) });
    }
  }
  return out;
}

/** Day/night prices A and B from energy lines (B only when the price changed within the period). */
export function pricesAB(lines: Array<{ price: number }>): [number | undefined, number | undefined] {
  const distinct = [...new Set(lines.map((l) => l.price))];
  return [distinct[0], distinct[1]];
}
