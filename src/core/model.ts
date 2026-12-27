import { daysBetween, isISODate } from './dates';
import {
  BILL_TYPES,
  FILE_FORMAT,
  SCHEMA_VERSION,
  TARIFFS,
  TELECOM_KINDS,
  type BillType,
  type DataFile,
  type ElectricityBill,
  type ElectricityCharges,
  type FuelEntry,
  type Payment,
  type Property,
  type Subscription,
  type Tariff,
  type TelecomBill,
  type Vehicle,
  type WaterBill,
  type WaterCharges,
} from './types';
import { tr } from './i18n';

export function newId(): string {
  return globalThis.crypto.randomUUID();
}

export function nowStamp(): string {
  return new Date().toISOString();
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// ---------------------------------------------------------------------------
// New file
// ---------------------------------------------------------------------------

/** The property and vehicle a new file starts with; renamed and completed in the app. */
export function defaultProperty(): Property {
  return { id: newId(), name: 'Το σπίτι μου' };
}

export function defaultVehicle(): Vehicle {
  return { id: newId(), name: 'Το αυτοκίνητό μου', fuelType: 'Βενζίνη' };
}

export function emptyDataFile(): DataFile {
  const now = nowStamp();
  return {
    format: FILE_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    properties: [],
    vehicles: [],
    electricity: [],
    water: [],
    fuel: [],
    subscriptions: [],
    telecom: [],
  };
}

export function newDataFile(): DataFile {
  const file = emptyDataFile();
  file.properties.push(defaultProperty());
  file.vehicles.push(defaultVehicle());
  return file;
}

// ---------------------------------------------------------------------------
// Electricity maths
// ---------------------------------------------------------------------------

export const ELECTRICITY_CHARGE_KEYS: Array<keyof ElectricityCharges> = [
  'energyDay',
  'energyNight',
  'fixed',
  'regulated',
  'misc',
  'municipal',
  'adjustments',
  'vat',
];

export function zeroElectricityCharges(): ElectricityCharges {
  return { energyDay: 0, energyNight: 0, fixed: 0, regulated: 0, misc: 0, municipal: 0, adjustments: 0, vat: 0 };
}

/** The real cost of a bill: every charge, without deposits and carried balances. */
export function electricityCost(b: Pick<ElectricityBill, 'charges'>): number {
  return round2(ELECTRICITY_CHARGE_KEYS.reduce((a, k) => a + (b.charges[k] || 0), 0));
}

/** What the bill should total from its parts. */
export function electricityExpectedTotal(b: Pick<ElectricityBill, 'charges' | 'deposit' | 'balance'>): number {
  return round2(electricityCost(b) + (b.deposit || 0) + (b.balance || 0));
}

export function electricityDays(b: Pick<ElectricityBill, 'periodStart' | 'periodEnd'>): number {
  return daysBetween(b.periodStart, b.periodEnd);
}

/** Bills whose kWh come from a meter reading (not an estimate). */
export function isSettledBill(b: Pick<ElectricityBill, 'billType'>): boolean {
  return b.billType === 'ΕΚΚΑΘΑΡΙΣΤΙΚΟΣ' || b.billType === 'ΤΕΛΙΚΟΣ';
}

/** Bills that the statistics use. */
export function countsInElectricityStats(b: ElectricityBill): boolean {
  return isSettledBill(b) && !b.excludeFromStats && electricityDays(b) > 0;
}

// ---------------------------------------------------------------------------
// Water maths
// ---------------------------------------------------------------------------

export const WATER_CHARGE_KEYS: Array<keyof WaterCharges> = [
  'tierA',
  'tierB',
  'fixed',
  'sewage',
  'other',
  'vatReduced',
  'vatStandard',
  'fees',
];

export function zeroWaterCharges(): WaterCharges {
  return { tierA: 0, tierB: 0, fixed: 0, sewage: 0, other: 0, vatReduced: 0, vatStandard: 0, fees: 0 };
}

export function waterCost(b: Pick<WaterBill, 'charges'>): number {
  return round2(WATER_CHARGE_KEYS.reduce((a, k) => a + (b.charges[k] || 0), 0));
}

/** Water periods are inclusive of both ends. */
export function waterDays(b: Pick<WaterBill, 'periodStart' | 'periodEnd'>): number {
  return daysBetween(b.periodStart, b.periodEnd) + 1;
}

// ---------------------------------------------------------------------------
// Normalisation of names
// ---------------------------------------------------------------------------

const SUPPLIER_ALIASES: Array<[RegExp, string]> = [
  [/volton/i, 'Volton'],
  [/zeni[θt]h?|ζενι[θΘ]|ζενίθ/i, 'Ζενίθ'],
  [/elpedison/i, 'Elpedison'],
  [/eunice/i, 'Eunice'],
  [/^\s*nrg\b/i, 'NRG'],
  [/^\s*(δεη|δεη|dei|ppc)\b/i, 'ΔΕΗ'],
  [/protergia/i, 'Protergia'],
  [/heron/i, 'Heron'],
  [/watt\s*\+?\s*volt/i, 'Watt+Volt'],
  [/ευδαπ|eydap/i, 'ΕΥΔΑΠ'],
];

export function canonicalSupplier(raw: string | undefined): string {
  const s = (raw ?? '').trim();
  if (!s) return '';
  const plain = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const [re, name] of SUPPLIER_ALIASES) if (re.test(s) || re.test(plain)) return name;
  return s;
}

export function canonicalTariff(raw: string | undefined): Tariff {
  const s = (raw ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  if (/ΚΙΤΡΙΝ|YELLOW/.test(s)) return 'Κίτρινο';
  if (/ΜΠΛΕ|BLUE/.test(s)) return 'Μπλε';
  if (/ΠΡΑΣΙΝ|GREEN/.test(s)) return 'Πράσινο';
  if (/ΠΟΡΤΟΚΑΛ|ORANGE/.test(s)) return 'Πορτοκαλί';
  return (TARIFFS as readonly string[]).includes(raw ?? '') ? (raw as Tariff) : 'Άλλο';
}

export function canonicalBillType(raw: string | undefined): BillType {
  const s = (raw ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  if (/ΤΕΛΙΚ/.test(s)) return 'ΤΕΛΙΚΟΣ';
  if (/ΕΝΑΝΤΙ/.test(s)) return 'ΕΝΑΝΤΙ';
  if (/ΠΙΣΤΩΤ/.test(s)) return 'ΠΙΣΤΩΤΙΚΟΣ';
  if (/ΕΚΚΑΘ/.test(s)) return 'ΕΚΚΑΘΑΡΙΣΤΙΚΟΣ';
  return (BILL_TYPES as readonly string[]).includes(raw ?? '') ? (raw as BillType) : 'ΑΛΛΟ';
}

// ---------------------------------------------------------------------------
// Loading: validate and normalise a parsed JSON document
// ---------------------------------------------------------------------------

export class DataFileError extends Error {}

function num(v: unknown, fallback = 0): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

function optNum(v: unknown): number | undefined {
  if (v === null || v === undefined || v === '') return undefined;
  const n = num(v, NaN);
  return Number.isFinite(n) ? n : undefined;
}

function optStr(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v : undefined;
}

function payment(v: unknown): Payment {
  const p = (v ?? {}) as Partial<Payment>;
  const status = ['paid', 'unpaid', 'offset', 'unknown'].includes(p.status as string) ? p.status! : 'unknown';
  return { status, date: isISODate(p.date) ? p.date : undefined, note: optStr(p.note) };
}

/**
 * Turns parsed JSON into a DataFile, filling defaults and dropping records
 * that are unusable. Throws DataFileError when the document is not a bills file.
 */
export function normaliseDataFile(raw: unknown): { file: DataFile; warnings: string[] } {
  const warnings: string[] = [];
  if (!raw || typeof raw !== 'object') throw new DataFileError(tr('Το αρχείο δεν περιέχει έγκυρο JSON αντικείμενο.'));
  const r = raw as Record<string, unknown>;
  if (r.format !== FILE_FORMAT) throw new DataFileError(tr('Το αρχείο δεν είναι αρχείο δεδομένων της εφαρμογής (λείπει το "format").'));
  const version = num(r.schemaVersion, 0);
  if (version > SCHEMA_VERSION)
    throw new DataFileError(
      tr('Το αρχείο γράφτηκε από νεότερη έκδοση της εφαρμογής (σχήμα {0}). Ενημερώστε την εφαρμογή.', version),
    );
  const now = nowStamp();
  const arr = (k: string): Record<string, unknown>[] =>
    Array.isArray(r[k]) ? (r[k] as unknown[]).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [];

  const properties: Property[] = arr('properties').map((p) => ({
    ...(p as unknown as Property),
    id: optStr(p.id) ?? newId(),
    name: optStr(p.name) ?? tr('Ακίνητο'),
    areaM2: optNum(p.areaM2),
  }));
  const vehicles: Vehicle[] = arr('vehicles').map((v) => ({
    ...(v as unknown as Vehicle),
    id: optStr(v.id) ?? newId(),
    name: optStr(v.name) ?? tr('Όχημα'),
    tankLitres: optNum(v.tankLitres),
  }));

  const electricity: ElectricityBill[] = [];
  for (const b of arr('electricity')) {
    if (!isISODate(b.periodStart) || !isISODate(b.periodEnd) || !isISODate(b.issueDate)) {
      warnings.push(tr('Παραλείφθηκε λογαριασμός ρεύματος με μη έγκυρες ημερομηνίες (id {0}).', String(b.id)));
      continue;
    }
    const c = (b.charges ?? {}) as Record<string, unknown>;
    const charges = zeroElectricityCharges();
    for (const k of ELECTRICITY_CHARGE_KEYS) charges[k] = num(c[k]);
    electricity.push({
      ...(b as unknown as ElectricityBill),
      id: optStr(b.id) ?? newId(),
      propertyId: optStr(b.propertyId) ?? properties[0]?.id ?? '',
      supplier: canonicalSupplier(optStr(b.supplier)),
      tariff: canonicalTariff(optStr(b.tariff)),
      billType: canonicalBillType(optStr(b.billType)),
      dueDate: isISODate(b.dueDate) ? b.dueDate : undefined,
      kwh: num(b.kwh),
      kwhDay: optNum(b.kwhDay),
      kwhNight: optNum(b.kwhNight),
      priceDayA: optNum(b.priceDayA),
      priceNightA: optNum(b.priceNightA),
      priceDayB: optNum(b.priceDayB),
      priceNightB: optNum(b.priceNightB),
      charges,
      deposit: num(b.deposit),
      balance: num(b.balance),
      total: num(b.total),
      payment: payment(b.payment),
      createdAt: optStr(b.createdAt) ?? now,
      updatedAt: optStr(b.updatedAt) ?? now,
    });
  }

  const water: WaterBill[] = [];
  for (const b of arr('water')) {
    if (!isISODate(b.periodStart) || !isISODate(b.periodEnd) || !isISODate(b.issueDate)) {
      warnings.push(tr('Παραλείφθηκε λογαριασμός νερού με μη έγκυρες ημερομηνίες (id {0}).', String(b.id)));
      continue;
    }
    const c = (b.charges ?? {}) as Record<string, unknown>;
    const charges = zeroWaterCharges();
    for (const k of WATER_CHARGE_KEYS) charges[k] = num(c[k]);
    water.push({
      ...(b as unknown as WaterBill),
      id: optStr(b.id) ?? newId(),
      propertyId: optStr(b.propertyId) ?? properties[0]?.id ?? '',
      supplier: canonicalSupplier(optStr(b.supplier)) || 'ΕΥΔΑΠ',
      dueDate: isISODate(b.dueDate) ? b.dueDate : undefined,
      m3: num(b.m3),
      charges,
      total: num(b.total),
      payment: payment(b.payment),
      createdAt: optStr(b.createdAt) ?? now,
      updatedAt: optStr(b.updatedAt) ?? now,
    });
  }

  const fuel: FuelEntry[] = [];
  for (const f of arr('fuel')) {
    if (!isISODate(f.date)) {
      warnings.push(tr('Παραλείφθηκε ανεφοδιασμός με μη έγκυρη ημερομηνία (id {0}).', String(f.id)));
      continue;
    }
    fuel.push({
      ...(f as unknown as FuelEntry),
      id: optStr(f.id) ?? newId(),
      vehicleId: optStr(f.vehicleId) ?? vehicles[0]?.id ?? '',
      litres: num(f.litres),
      octane: optNum(f.octane),
      pricePerLitre: num(f.pricePerLitre),
      total: num(f.total),
      tripKm: optNum(f.tripKm),
      odometerKm: optNum(f.odometerKm),
      createdAt: optStr(f.createdAt) ?? now,
      updatedAt: optStr(f.updatedAt) ?? now,
    });
  }

  const subscriptions: Subscription[] = [];
  for (const s of arr('subscriptions')) {
    const kind = TELECOM_KINDS.find((k) => k === s.kind);
    if (!kind) {
      warnings.push(tr('Παραλείφθηκε σύνδεση άγνωστου είδους ({0}).', String(s.kind)));
      continue;
    }
    const day = optNum(s.billingDay);
    subscriptions.push({
      ...(s as unknown as Subscription),
      id: optStr(s.id) ?? newId(),
      kind,
      name: optStr(s.name) ?? (kind === 'internet' ? tr('Ίντερνετ') : tr('Κινητό')),
      provider: optStr(s.provider) ?? '',
      monthlyAmount: optNum(s.monthlyAmount),
      billingDay: day && day >= 1 && day <= 31 ? Math.round(day) : undefined,
      autopay: s.autopay === true || undefined,
    });
  }
  const subIds = new Set(subscriptions.map((s) => s.id));
  const telecom: TelecomBill[] = [];
  for (const b of arr('telecom')) {
    if (!isISODate(b.issueDate) || !subIds.has(b.subscriptionId as string)) {
      warnings.push(tr('Παραλείφθηκε λογαριασμός ίντερνετ/κινητού με μη έγκυρη ημερομηνία ή σύνδεση (id {0}).', String(b.id)));
      continue;
    }
    const period = isISODate(b.periodStart) && isISODate(b.periodEnd) && b.periodEnd >= b.periodStart;
    telecom.push({
      ...(b as unknown as TelecomBill),
      id: optStr(b.id) ?? newId(),
      dueDate: isISODate(b.dueDate) ? b.dueDate : undefined,
      periodStart: period ? (b.periodStart as string) : undefined,
      periodEnd: period ? (b.periodEnd as string) : undefined,
      amount: num(b.amount),
      payment: payment(b.payment),
      createdAt: optStr(b.createdAt) ?? now,
      updatedAt: optStr(b.updatedAt) ?? now,
    });
  }

  return {
    file: {
      format: FILE_FORMAT,
      schemaVersion: SCHEMA_VERSION,
      createdAt: optStr(r.createdAt) ?? now,
      updatedAt: optStr(r.updatedAt) ?? now,
      properties,
      vehicles,
      electricity: sortBy(electricity, (b) => b.periodStart + b.issueDate),
      water: sortBy(water, (b) => b.periodStart + b.issueDate),
      fuel: sortBy(fuel, (f) => f.date + f.createdAt),
      subscriptions,
      telecom: sortBy(telecom, (b) => b.issueDate + b.createdAt),
    },
    warnings,
  };
}

export function sortBy<T>(items: T[], key: (t: T) => string): T[] {
  return [...items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** Pretty JSON with a stable key order for the top level, friendly to diffs and backups. */
export function serialiseDataFile(file: DataFile): string {
  const ordered: DataFile = {
    format: file.format,
    schemaVersion: file.schemaVersion,
    createdAt: file.createdAt,
    updatedAt: file.updatedAt,
    properties: file.properties,
    vehicles: file.vehicles,
    electricity: sortBy(file.electricity, (b) => b.periodStart + b.issueDate),
    water: sortBy(file.water, (b) => b.periodStart + b.issueDate),
    fuel: sortBy(file.fuel, (f) => f.date + f.createdAt),
    subscriptions: file.subscriptions,
    telecom: sortBy(file.telecom, (b) => b.issueDate + b.createdAt),
  };
  return JSON.stringify(ordered, null, 2) + '\n';
}
