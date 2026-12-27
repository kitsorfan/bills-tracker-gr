import { daysBetween, fromUtcDate, isISODate, parseUserDate } from '../dates';
import {
  canonicalBillType,
  canonicalSupplier,
  canonicalTariff,
  electricityExpectedTotal,
  newId,
  nowStamp,
  round2,
  zeroElectricityCharges,
  zeroWaterCharges,
} from '../model';
import type { ElectricityBill, FuelEntry, ISODate, Payment, WaterBill } from '../types';
import { tr } from '../i18n';

/**
 * Spreadsheet import. The Electron main process reads the workbook and hands
 * over a plain matrix of cell values (formula cells give their cached result);
 * everything here is pure and testable.
 *
 * Columns are found by their header text, so reordered or renamed
 * columns still work as long as the (Greek) headers are recognisable.
 */

export type Cell = string | number | boolean | Date | null;
export type Matrix = Cell[][];

export type SheetKind = 'electricity' | 'water' | 'fuel';

export interface ImportResult<T> {
  records: T[];
  warnings: string[];
}

function normHeader(v: Cell): string {
  if (v === null || v === undefined) return '';
  return String(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Finds the header row (the first row with at least 3 text cells) and returns its index. */
function headerRowIndex(m: Matrix): number {
  for (let i = 0; i < Math.min(m.length, 10); i++) {
    const textCells = m[i].filter((c) => typeof c === 'string' && c.trim() !== '').length;
    if (textCells >= 3) return i;
  }
  return 0;
}

export function detectSheetKind(m: Matrix): SheetKind | undefined {
  const h = m[headerRowIndex(m)]?.map(normHeader).join(' | ') ?? '';
  if (/ΠΑΡΟΧΟΣ/.test(h) && /ΚΑΤΑΝΑΛΩΣΗ/.test(h)) return 'electricity';
  if (/ΑΠΟΧΕΤΕΥΣΗ/.test(h) || (/ΚΑΤΑΝΑΛΩΣΗ/.test(h) && /1000L/.test(h))) return 'water';
  if (/ΛΙΤΡΑ/.test(h) || /ΒΕΝΖΙΝ/.test(h)) return 'fuel';
  return undefined;
}

class Columns {
  readonly headers: string[];
  private used = new Set<number>();
  constructor(row: Cell[]) {
    this.headers = row.map(normHeader);
  }
  /** Index of the first unused header equal to (exact) or containing each candidate, in candidate order. */
  find(...candidates: Array<string | { exact: string }>): number {
    for (const c of candidates) {
      const idx = this.headers.findIndex((h, i) => {
        if (this.used.has(i)) return false;
        return typeof c === 'string' ? h.includes(normHeader(c)) : h === normHeader(c.exact);
      });
      if (idx >= 0) {
        this.used.add(idx);
        return idx;
      }
    }
    return -1;
  }
  /** Columns that have data but no recognised header: used for notes. */
  unclaimed(): number[] {
    return this.headers.map((_, i) => i).filter((i) => !this.used.has(i));
  }
}

function cellDate(v: Cell): ISODate | undefined {
  if (v instanceof Date) return fromUtcDate(v);
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    // Excel serial date
    return fromUtcDate(new Date(Date.UTC(1899, 11, 30) + v * 86_400_000));
  }
  if (typeof v === 'string') return parseUserDate(v) ?? (isISODate(v) ? v : undefined);
  return undefined;
}

function cellNum(v: Cell): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const s = v.trim().replace(/€/g, '').replace(/\s/g, '');
    if (!s || s === '-' || s === '?') return undefined;
    const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function cellStr(v: Cell): string | undefined {
  if (v === null || v === undefined) return undefined;
  if (v instanceof Date) return fromUtcDate(v);
  const s = String(v).trim();
  return s === '' ? undefined : s;
}

const get = (row: Cell[], i: number): Cell => (i >= 0 ? (row[i] ?? null) : null);

function isEmptyRow(row: Cell[]): boolean {
  return row.every((c) => c === null || c === undefined || (typeof c === 'string' && c.trim() === ''));
}

function paymentFromCell(v: Cell): Payment {
  const s = normHeader(v);
  if (!s) return { status: 'unpaid' };
  if (/^(ΝΑΙ|NAI|ΝΙΑ|YES|OK|✓)$/.test(s)) return { status: 'paid' };
  if (/ΣΥΜΨΗΦ|^-$/.test(s)) return { status: 'offset', note: s === '-' ? undefined : String(v) };
  if (/^(ΟΧΙ|OXI|NO)$/.test(s)) return { status: 'unpaid' };
  const d = cellDate(v);
  if (d) return { status: 'paid', date: d };
  return { status: 'unknown', note: String(v) };
}

function notesFrom(row: Cell[], cols: number[]): string | undefined {
  const parts = cols.map((i) => cellStr(get(row, i))).filter((s): s is string => !!s && !/^#/.test(s));
  return parts.length ? parts.join(' · ') : undefined;
}

// ---------------------------------------------------------------------------
// Electricity: "Πίνακας Κατανάλωσης Ρεύματος"
// ---------------------------------------------------------------------------

export function importElectricitySheet(m: Matrix, propertyId: string, file?: string): ImportResult<ElectricityBill> {
  const warnings: string[] = [];
  const hi = headerRowIndex(m);
  const cols = new Columns(m[hi] ?? []);
  const c = {
    supplier: cols.find('ΠΑΡΟΧΟΣ', 'ΠΡΟΜΗΘΕΥΤΗΣ'),
    billType: cols.find('ΕΙΔΟΣ ΛΟΓΑΡΙΑΣΜΟΥ', 'ΤΥΠΟΣ'),
    tariff: cols.find({ exact: 'ΕΙΔΟΣ' }, 'ΤΙΜΟΛΟΓΙΟ', 'ΧΡΩΜΑ'),
    issue: cols.find('ΗΜΕΡΟΜΗΝΙΑ ΕΚΔΟΣΗΣ', 'ΕΚΔΟΣΗ'),
    start: cols.find('ΕΝΑΡΞΗ', 'ΑΠΟ'),
    end: cols.find('ΛΗΞΗ', 'ΕΩΣ'),
    days: cols.find({ exact: 'ΗΜΕΡΕΣ' }),
    perDay: cols.find('ΚΑΤΑΝΑΛΩΣΗ ΑΝΑ ΗΜΕΡΑ'),
    kwh: cols.find({ exact: 'ΚΑΤΑΝΑΛΩΣΗ' }, 'KWH'),
    dayA: cols.find('ΗΜΕΡΗΣΙΟ Α'),
    nightA: cols.find('ΝΥΧΤΕΡΙΝΟ Α'),
    dayB: cols.find('ΗΜΕΡΗΣΙΟ Β'),
    nightB: cols.find('ΝΥΧΤΕΡΙΝΟ Β'),
    energyDay: cols.find('ΕΝΕΡΓΕΙΑΣ ΗΜΕΡΑΣ'),
    energyNight: cols.find('ΕΝΕΡΓΕΙΑΣ ΝΥΧΤΑΣ'),
    fixed: cols.find('ΠΑΓΙΟ'),
    regulated: cols.find('ΡΥΘΜΙΖΟΜΕΝΕΣ'),
    misc: cols.find('ΔΙΑΦΟΡΕΣ'),
    municipal: cols.find('ΔΗΜΟΣ', 'ΕΡΤ'),
    other: cols.find('ΛΟΙΠΕΣ'),
    vat: cols.find('ΦΠΑ'),
    perKwh: cols.find('ΑΝΑ KWH'),
    total: cols.find('ΓΕΝΙΚΟ ΣΥΝΟΛΟ', 'ΣΥΝΟΛΟ'),
    payment: cols.find('ΠΛΗΡΩΜΗ'),
  };
  if (c.start < 0 || c.end < 0 || c.kwh < 0) {
    return { records: [], warnings: [tr('Δεν βρέθηκαν οι στήλες ΕΝΑΡΞΗ / ΛΗΞΗ / ΚΑΤΑΝΑΛΩΣΗ.')] };
  }
  const noteCols = cols.unclaimed();
  const now = nowStamp();
  const records: ElectricityBill[] = [];

  for (let r = hi + 1; r < m.length; r++) {
    const row = m[r];
    if (!row || isEmptyRow(row)) continue;
    const excelRow = r + 1;
    const periodStart = cellDate(get(row, c.start));
    const periodEnd = cellDate(get(row, c.end));
    const issueDate = cellDate(get(row, c.issue)) ?? periodEnd;
    if (!periodStart || !periodEnd || !issueDate) {
      warnings.push(tr('Γραμμή {0}: παραλείφθηκε (λείπουν ημερομηνίες).', excelRow));
      continue;
    }
    const charges = zeroElectricityCharges();
    charges.energyDay = cellNum(get(row, c.energyDay)) ?? 0;
    charges.energyNight = cellNum(get(row, c.energyNight)) ?? 0;
    charges.fixed = cellNum(get(row, c.fixed)) ?? 0;
    charges.regulated = cellNum(get(row, c.regulated)) ?? 0;
    charges.misc = cellNum(get(row, c.misc)) ?? 0;
    charges.municipal = cellNum(get(row, c.municipal)) ?? 0;
    charges.adjustments = cellNum(get(row, c.other)) ?? 0;
    charges.vat = cellNum(get(row, c.vat)) ?? 0;

    const bill: ElectricityBill = {
      id: newId(),
      propertyId,
      supplier: canonicalSupplier(cellStr(get(row, c.supplier))),
      tariff: canonicalTariff(cellStr(get(row, c.tariff))),
      billType: canonicalBillType(cellStr(get(row, c.billType))),
      issueDate,
      periodStart,
      periodEnd,
      kwh: cellNum(get(row, c.kwh)) ?? 0,
      priceDayA: cellNum(get(row, c.dayA)),
      priceNightA: cellNum(get(row, c.nightA)),
      priceDayB: cellNum(get(row, c.dayB)),
      priceNightB: cellNum(get(row, c.nightB)),
      charges,
      deposit: 0,
      balance: 0,
      total: 0,
      payment: paymentFromCell(get(row, c.payment)),
      notes: notesFrom(row, noteCols),
      source: { kind: 'excel', file, row: excelRow, importedAt: now },
      createdAt: now,
      updatedAt: now,
    };
    const expected = electricityExpectedTotal(bill);
    const sheetTotal = cellNum(get(row, c.total));
    bill.total = sheetTotal !== undefined ? round2(sheetTotal) : expected;
    if (sheetTotal !== undefined && Math.abs(sheetTotal - expected) > 0.011) {
      warnings.push(
        tr('Γραμμή {0}: το ΓΕΝΙΚΟ ΣΥΝΟΛΟ ({1}) διαφέρει από το άθροισμα των χρεώσεων ({2}).', excelRow, sheetTotal.toFixed(2), expected.toFixed(2)),
      );
    }
    if (daysBetween(periodStart, periodEnd) <= 0) warnings.push(tr('Γραμμή {0}: η ΛΗΞΗ δεν είναι μετά την ΕΝΑΡΞΗ.', excelRow));
    records.push(bill);
  }
  return { records, warnings };
}

// ---------------------------------------------------------------------------
// Water: "Πίνακας Κατανάλωσης Νερού"
// ---------------------------------------------------------------------------

export function importWaterSheet(m: Matrix, propertyId: string, file?: string): ImportResult<WaterBill> {
  const warnings: string[] = [];
  const hi = headerRowIndex(m);
  const cols = new Columns(m[hi] ?? []);
  const c = {
    issue: cols.find('ΗΜΕΡΟΜΗΝΙΑ ΕΚΔΟΣΗΣ', 'ΕΚΔΟΣΗ'),
    paid: cols.find('ΗΜΕΡΟΜΗΝΙΑ ΠΛΗΡΩΜΗΣ', 'ΠΛΗΡΩΜΗ'),
    start: cols.find('ΕΝΑΡΞΗ'),
    end: cols.find('ΛΗΞΗ'),
    days: cols.find({ exact: 'ΗΜΕΡΕΣ' }),
    perDay: cols.find('ΚΑΤΑΝΑΛΩΣΗ ΑΝΑ ΗΜΕΡΑ'),
    volume: cols.find({ exact: 'ΚΑΤΑΝΑΛΩΣΗ' }, 'M3', 'ΚΥΒΙΚΑ'),
    tierA: cols.find('Α ΚΛΙΜΑΚΑ', 'A ΚΛΙΜΑΚΑ'),
    tierB: cols.find('Β ΚΛΙΜΑΚΑ', 'B ΚΛΙΜΑΚΑ'),
    fixed: cols.find('ΠΑΓΙΟ'),
    sewage: cols.find('ΑΠΟΧΕΤΕΥΣΗ'),
    other: cols.find('ΛΟΙΠΕΣ'),
    vatReduced: cols.find('ΦΠΑ ΕΠΙ ΤΜΗΜΑΤΟΣ', '13%'),
    vatStandard: cols.find('ΦΠΑ ΕΠΙ ΛΟΙΠΩΝ', '24%'),
    fees: cols.find('ΠΡΟΜΗΘΕΙΑ'),
    total: cols.find('ΓΕΝΙΚΟ ΣΥΝΟΛΟ', 'ΣΥΝΟΛΟ'),
  };
  if (c.start < 0 || c.end < 0) return { records: [], warnings: [tr('Δεν βρέθηκαν οι στήλες ΕΝΑΡΞΗ / ΛΗΞΗ.')] };
  const noteCols = cols.unclaimed();
  const now = nowStamp();
  const records: WaterBill[] = [];
  for (let r = hi + 1; r < m.length; r++) {
    const row = m[r];
    if (!row || isEmptyRow(row)) continue;
    const excelRow = r + 1;
    const periodStart = cellDate(get(row, c.start));
    const periodEnd = cellDate(get(row, c.end));
    const issueDate = cellDate(get(row, c.issue)) ?? periodEnd;
    if (!periodStart || !periodEnd || !issueDate) {
      warnings.push(tr('Γραμμή {0}: παραλείφθηκε (λείπουν ημερομηνίες).', excelRow));
      continue;
    }
    const rawVolume = cellNum(get(row, c.volume)) ?? 0;
    // The sheet records litres; anything above 500 cannot be m³ for a home.
    const m3 = rawVolume > 500 ? rawVolume / 1000 : rawVolume;
    const charges = zeroWaterCharges();
    charges.tierA = cellNum(get(row, c.tierA)) ?? 0;
    charges.tierB = cellNum(get(row, c.tierB)) ?? 0;
    charges.fixed = cellNum(get(row, c.fixed)) ?? 0;
    charges.sewage = cellNum(get(row, c.sewage)) ?? 0;
    charges.other = cellNum(get(row, c.other)) ?? 0;
    charges.vatReduced = cellNum(get(row, c.vatReduced)) ?? 0;
    charges.vatStandard = cellNum(get(row, c.vatStandard)) ?? 0;
    charges.fees = cellNum(get(row, c.fees)) ?? 0;
    const paidCell = get(row, c.paid);
    const paidDate = cellDate(paidCell);
    const total = cellNum(get(row, c.total));
    const sumCharges = round2(Object.values(charges).reduce((a, b) => a + b, 0));
    records.push({
      id: newId(),
      propertyId,
      supplier: 'ΕΥΔΑΠ',
      issueDate,
      periodStart,
      periodEnd,
      m3: round2(m3 * 1000) / 1000,
      charges,
      total: total !== undefined ? round2(total) : sumCharges,
      payment: paidDate ? { status: 'paid', date: paidDate } : { status: 'unknown' },
      notes: notesFrom(row, noteCols),
      source: { kind: 'excel', file, row: excelRow, importedAt: now },
      createdAt: now,
      updatedAt: now,
    });
  }
  return { records, warnings };
}

// ---------------------------------------------------------------------------
// Fuel: "Πίνακας κατανάλωσης βενζίνης"
// ---------------------------------------------------------------------------

export function importFuelSheet(m: Matrix, vehicleId: string, file?: string): ImportResult<FuelEntry> {
  const warnings: string[] = [];
  const hi = headerRowIndex(m);
  const cols = new Columns(m[hi] ?? []);
  const c = {
    date: cols.find({ exact: 'DATE' }, 'ΗΜΕΡΟΜΗΝΙΑ'),
    station: cols.find('ΠΡΑΤΗΡΙΟ', 'STATION'),
    daysBetween: cols.find('DAYS'),
    litres: cols.find('ΛΙΤΡΑ', 'LITRES', 'LITERS'),
    octane: cols.find('ΟΚΤΑΝΙΑ', 'OCTANE'),
    km: cols.find('ΧΙΛΙΟΜΕΤΡΑ', 'KM'),
    price: cols.find({ exact: 'ΤΙΜΗ' }, 'ΤΙΜΗ ΛΙΤΡΟΥ', '€/L'),
    total: cols.find('ΣΥΝΟΛΙΚΗ ΤΙΜΗ', 'ΣΥΝΟΛΟ', 'ΠΟΣΟ'),
    costPerKm: cols.find('ΚΟΣΤΟΣ ΧΙΛΙΟΜΕΤΡΟΥ'),
  };
  if (c.date < 0 || c.litres < 0) return { records: [], warnings: [tr('Δεν βρέθηκαν οι στήλες Date / Λίτρα.')] };
  // Only columns next to the data count as notes (the sheet keeps summary formulas further right).
  const noteCols = cols.unclaimed().filter((i) => i <= Math.max(...Object.values(c)) + 1);
  const now = nowStamp();
  const records: FuelEntry[] = [];
  for (let r = hi + 1; r < m.length; r++) {
    const row = m[r];
    if (!row || isEmptyRow(row)) continue;
    const excelRow = r + 1;
    const date = cellDate(get(row, c.date));
    const litres = cellNum(get(row, c.litres));
    if (!date || litres === undefined) continue;
    const price = cellNum(get(row, c.price));
    const totalCell = cellNum(get(row, c.total));
    const total = totalCell ?? (price !== undefined ? round2(price * litres) : 0);
    const pricePerLitre = price ?? (litres > 0 ? round2((total / litres) * 1000) / 1000 : 0);
    if (price !== undefined && totalCell !== undefined && Math.abs(price * litres - totalCell) > Math.max(0.5, totalCell * 0.01)) {
      warnings.push(
        tr('Γραμμή {0}: λίτρα × τιμή ({1} €) ≠ συνολική τιμή ({2} €).', excelRow, (price * litres).toFixed(2), totalCell.toFixed(2)),
      );
    }
    records.push({
      id: newId(),
      vehicleId,
      date,
      station: cellStr(get(row, c.station)),
      litres,
      octane: cellNum(get(row, c.octane)),
      pricePerLitre,
      total: round2(total),
      tripKm: cellNum(get(row, c.km)),
      notes: notesFrom(row, noteCols),
      source: { kind: 'excel', file, row: excelRow, importedAt: now },
      createdAt: now,
      updatedAt: now,
    });
  }
  return { records, warnings };
}
