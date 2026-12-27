import { addDays, addMonths, daysBetween, monthKey, monthRange, splitByMonth, today } from '../dates';
import {
  countsInElectricityStats,
  electricityCost,
  electricityDays,
  round2,
  waterCost,
  waterDays,
} from '../model';
import type { ElectricityBill, FuelEntry, ISODate, TelecomBill, WaterBill } from '../types';
import { tr } from '../i18n';

/**
 * Statistics.
 *
 * Bills cover irregular periods, so monthly figures spread each bill over the
 * calendar months it covers, in proportion to days. Only bills based on a
 * real meter reading count (ΕΚΚΑΘΑΡΙΣΤΙΚΟΣ, ΤΕΛΙΚΟΣ); estimated ΕΝΑΝΤΙ bills
 * are settled by the next real bill and would count twice. "Cost" is the sum of
 * charges, without deposits and carried balances.
 */

export interface MonthPoint {
  month: string;
  /** Fraction of the month's days covered by bills (0–1). */
  coverage: number;
  values: Record<string, number>;
}

interface Span {
  start: ISODate;
  endExclusive: ISODate;
  values: Record<string, number>;
}

/** Spreads spans over calendar months. Months without data inside the range are kept with zero coverage. */
export function allocateMonthly(spans: Span[], from?: string, to?: string): MonthPoint[] {
  const acc = new Map<string, { days: number; values: Record<string, number> }>();
  for (const s of spans) {
    const total = daysBetween(s.start, s.endExclusive);
    if (total <= 0) continue;
    const dayShare = splitByMonth(s.start, s.endExclusive, total);
    for (const [month, days] of dayShare) {
      const cur = acc.get(month) ?? { days: 0, values: {} };
      cur.days += days;
      for (const [k, v] of Object.entries(s.values)) cur.values[k] = (cur.values[k] ?? 0) + (v * days) / total;
      acc.set(month, cur);
    }
  }
  const keys = [...acc.keys()].sort();
  if (!keys.length && (!from || !to)) return [];
  const first = from ?? keys[0];
  const last = to ?? keys[keys.length - 1];
  return monthRange(first, last).map((month) => {
    const cur = acc.get(month);
    const [y, m] = month.split('-').map(Number);
    const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      month,
      coverage: cur ? Math.min(1, cur.days / dim) : 0,
      values: Object.fromEntries(Object.entries(cur?.values ?? {}).map(([k, v]) => [k, round2(v)])),
    };
  });
}

// ---------------------------------------------------------------------------
// Electricity
// ---------------------------------------------------------------------------

export interface ElectricityBillStat {
  bill: ElectricityBill;
  days: number;
  kwh: number;
  cost: number;
  kwhPerDay: number;
  costPerDay: number;
  /** Effective price: everything you paid for the electricity, per kWh. */
  eurPerKwh: number | null;
  /** Supply-only price: energy + fixed + adjustments, per kWh. */
  supplyPerKwh: number | null;
}

export function electricityStats(bills: ElectricityBill[]): ElectricityBillStat[] {
  return bills
    .filter(countsInElectricityStats)
    .sort((a, b) => (a.periodStart < b.periodStart ? -1 : 1))
    .map((bill) => {
      const days = electricityDays(bill);
      const cost = electricityCost(bill);
      const c = bill.charges;
      const supply = c.energyDay + c.energyNight + c.fixed + c.adjustments;
      return {
        bill,
        days,
        kwh: bill.kwh,
        cost,
        kwhPerDay: bill.kwh / days,
        costPerDay: cost / days,
        eurPerKwh: bill.kwh > 0 ? cost / bill.kwh : null,
        supplyPerKwh: bill.kwh > 0 ? supply / bill.kwh : null,
      };
    });
}

/** Charge groups used by the cost-breakdown chart. */
export const ELECTRICITY_GROUPS = [
  { key: 'energy', label: tr('Ενέργεια') },
  { key: 'fixed', label: tr('Πάγιο') },
  { key: 'regulated', label: tr('Ρυθμιζόμενες') },
  { key: 'taxes', label: tr('ΦΠΑ & φόροι') },
  { key: 'municipal', label: tr('Δήμος & ΕΡΤ') },
  { key: 'adjustments', label: tr('Εκπτώσεις & λοιπά') },
] as const;

export function electricityGroups(b: ElectricityBill): Record<(typeof ELECTRICITY_GROUPS)[number]['key'], number> {
  const c = b.charges;
  return {
    energy: round2(c.energyDay + c.energyNight),
    fixed: c.fixed,
    regulated: c.regulated,
    taxes: round2(c.vat + c.misc),
    municipal: c.municipal,
    adjustments: c.adjustments,
  };
}

export function electricityMonthly(bills: ElectricityBill[], from?: string, to?: string): MonthPoint[] {
  return allocateMonthly(
    bills.filter(countsInElectricityStats).map((b) => ({
      start: b.periodStart,
      endExclusive: b.periodEnd,
      values: { kwh: b.kwh, cost: electricityCost(b), ...electricityGroups(b) },
    })),
    from,
    to,
  );
}

/** kWh (or another value) per calendar month, one series per year, for year-over-year comparison. */
export function byYear(points: MonthPoint[], key: string, minCoverage = 0.5): Map<number, Array<number | null>> {
  const out = new Map<number, Array<number | null>>();
  for (const p of points) {
    const [y, m] = p.month.split('-').map(Number);
    const row = out.get(y) ?? Array<number | null>(12).fill(null);
    row[m - 1] = p.coverage >= minCoverage ? (p.values[key] ?? 0) / p.coverage : null;
    out.set(y, row);
  }
  return out;
}

export interface SupplierSummary {
  supplier: string;
  bills: number;
  days: number;
  kwh: number;
  cost: number;
  eurPerKwh: number | null;
  supplyPerKwh: number | null;
  from: ISODate;
  to: ISODate;
}

export function supplierSummaries(bills: ElectricityBill[]): SupplierSummary[] {
  const map = new Map<string, SupplierSummary & { supply: number }>();
  for (const s of electricityStats(bills)) {
    const c = s.bill.charges;
    const cur =
      map.get(s.bill.supplier) ??
      ({ supplier: s.bill.supplier, bills: 0, days: 0, kwh: 0, cost: 0, supply: 0, eurPerKwh: null, supplyPerKwh: null, from: s.bill.periodStart, to: s.bill.periodEnd } as SupplierSummary & { supply: number });
    cur.bills += 1;
    cur.days += s.days;
    cur.kwh += s.kwh;
    cur.cost += s.cost;
    cur.supply += c.energyDay + c.energyNight + c.fixed + c.adjustments;
    if (s.bill.periodStart < cur.from) cur.from = s.bill.periodStart;
    if (s.bill.periodEnd > cur.to) cur.to = s.bill.periodEnd;
    map.set(s.bill.supplier, cur);
  }
  return [...map.values()]
    .map(({ supply, ...s }) => ({
      ...s,
      cost: round2(s.cost),
      eurPerKwh: s.kwh > 0 ? s.cost / s.kwh : null,
      supplyPerKwh: s.kwh > 0 ? supply / s.kwh : null,
    }))
    .sort((a, b) => (a.from < b.from ? -1 : 1));
}

export interface PeriodTotals {
  kwh: number;
  cost: number;
  days: number;
  eurPerKwh: number | null;
  kwhPerDay: number | null;
}

/** Totals over the last `months` full months before `asOf`, from pro-rated monthly data. */
export function trailingTotals(points: MonthPoint[], asOfMonth: string, months: number, key = 'kwh'): {
  value: number;
  cost: number;
  coverage: number;
} {
  const from = addMonths(asOfMonth, -months + 1);
  const window = points.filter((p) => p.month >= from && p.month <= asOfMonth);
  return {
    value: round2(window.reduce((a, p) => a + (p.values[key] ?? 0), 0)),
    cost: round2(window.reduce((a, p) => a + (p.values.cost ?? 0), 0)),
    coverage: window.length ? window.reduce((a, p) => a + p.coverage, 0) / months : 0,
  };
}

/** The last month that is fully covered by bills (or the latest with any coverage). */
export function lastCoveredMonth(points: MonthPoint[]): string | undefined {
  for (let i = points.length - 1; i >= 0; i--) if (points[i].coverage >= 0.95) return points[i].month;
  return points.at(-1)?.month;
}

// ---------------------------------------------------------------------------
// Water
// ---------------------------------------------------------------------------

export interface WaterBillStat {
  bill: WaterBill;
  days: number;
  m3: number;
  cost: number;
  litresPerDay: number;
  eurPerM3: number | null;
}

export function waterStats(bills: WaterBill[]): WaterBillStat[] {
  return bills
    .filter((b) => !b.excludeFromStats && waterDays(b) > 0)
    .sort((a, b) => (a.periodStart < b.periodStart ? -1 : 1))
    .map((bill) => {
      const days = waterDays(bill);
      const cost = waterCost(bill);
      return {
        bill,
        days,
        m3: bill.m3,
        cost,
        litresPerDay: (bill.m3 * 1000) / days,
        eurPerM3: bill.m3 > 0 ? cost / bill.m3 : null,
      };
    });
}

export function waterMonthly(bills: WaterBill[], from?: string, to?: string): MonthPoint[] {
  return allocateMonthly(
    bills
      .filter((b) => !b.excludeFromStats)
      .map((b) => ({ start: b.periodStart, endExclusive: addDays(b.periodEnd, 1), values: { m3: b.m3, cost: waterCost(b) } })),
    from,
    to,
  );
}

// ---------------------------------------------------------------------------
// Fuel
// ---------------------------------------------------------------------------

export interface FuelSegment {
  /** Refuels whose fuel was used over this distance. */
  entries: FuelEntry[];
  start: ISODate;
  km: number;
  litres: number;
  cost: number;
  litresPer100: number;
  costPerKm: number;
}

/**
 * Consumption segments. A refuel's trip km is the distance driven on it; a
 * refuel with no km between two that have km was a top-up, so its litres and
 * cost join the previous segment. Refuels after the last known km are still
 * being driven on and are left out.
 */
export function fuelSegments(entries: FuelEntry[]): FuelSegment[] {
  const sorted = [...entries].sort((a, b) => (a.date + a.createdAt < b.date + b.createdAt ? -1 : 1));
  let lastKnown = -1;
  sorted.forEach((e, i) => {
    if (e.tripKm && e.tripKm > 0) lastKnown = i;
  });
  const segments: FuelSegment[] = [];
  let cur: FuelSegment | null = null;
  sorted.forEach((e, i) => {
    if (e.tripKm && e.tripKm > 0) {
      cur = { entries: [e], start: e.date, km: e.tripKm, litres: e.litres, cost: e.total, litresPer100: 0, costPerKm: 0 };
      segments.push(cur);
    } else if (cur && i < lastKnown) {
      cur.entries.push(e);
      cur.litres += e.litres;
      cur.cost += e.total;
    }
  });
  for (const s of segments) {
    s.litresPer100 = (s.litres / s.km) * 100;
    s.costPerKm = s.cost / s.km;
    s.cost = round2(s.cost);
  }
  return segments;
}

export function fuelMonthly(entries: FuelEntry[], from?: string, to?: string): MonthPoint[] {
  const acc = new Map<string, Record<string, number>>();
  for (const e of entries) {
    const k = monthKey(e.date);
    const cur = acc.get(k) ?? { cost: 0, litres: 0, fills: 0 };
    cur.cost += e.total;
    cur.litres += e.litres;
    cur.fills += 1;
    acc.set(k, cur);
  }
  const keys = [...acc.keys()].sort();
  if (!keys.length && (!from || !to)) return [];
  return monthRange(from ?? keys[0], to ?? keys[keys.length - 1]).map((month) => ({
    month,
    coverage: 1,
    values: Object.fromEntries(Object.entries(acc.get(month) ?? { cost: 0, litres: 0, fills: 0 }).map(([k, v]) => [k, round2(v)])),
  }));
}

export interface FuelTotals {
  fills: number;
  litres: number;
  cost: number;
  km: number;
  litresPer100: number | null;
  costPerKm: number | null;
  avgPrice: number | null;
}

export function fuelTotals(entries: FuelEntry[]): FuelTotals {
  const segs = fuelSegments(entries);
  const km = segs.reduce((a, s) => a + s.km, 0);
  const segLitres = segs.reduce((a, s) => a + s.litres, 0);
  const segCost = segs.reduce((a, s) => a + s.cost, 0);
  const litres = entries.reduce((a, e) => a + e.litres, 0);
  const cost = entries.reduce((a, e) => a + e.total, 0);
  return {
    fills: entries.length,
    litres: round2(litres),
    cost: round2(cost),
    km: round2(km),
    litresPer100: km > 0 ? (segLitres / km) * 100 : null,
    costPerKm: km > 0 ? segCost / km : null,
    avgPrice: litres > 0 ? cost / litres : null,
  };
}

const byFuelDate = (a: FuelEntry, b: FuelEntry) => (a.date + a.createdAt < b.date + b.createdAt ? -1 : 1);

/**
 * Km driven per calendar month. A segment's km were driven between its first refuel and the
 * refuel after it (where the trip counter was read), so they are spread over those days.
 * Months after the last known km have no coverage.
 */
export function fuelKmMonthly(entries: FuelEntry[], from?: string, to?: string): MonthPoint[] {
  const sorted = [...entries].sort(byFuelDate);
  const index = new Map(sorted.map((e, i) => [e.id, i]));
  const spans: Span[] = [];
  for (const s of fuelSegments(sorted)) {
    const next = sorted[(index.get(s.entries[s.entries.length - 1].id) ?? -2) + 1];
    if (next && next.date > s.start) spans.push({ start: s.start, endExclusive: next.date, values: { km: s.km } });
  }
  return allocateMonthly(spans, from, to);
}

export interface FuelPeriodStats {
  fills: number;
  litres: number;
  cost: number;
  /** Months of history inside the range, up to today (in days / 30.44), for the per-month figures. */
  months: number;
  /** Km driven inside the range (spread by days), and how many months of it are known. */
  km: number;
  kmMonths: number;
  kmPerMonth: number | null;
  fillsPerMonth: number | null;
  costPerMonth: number | null;
  /** Average days between two refuels. */
  daysBetweenFills: number | null;
  /** Average distance on one tank (a refuel with its top-ups). */
  kmPerFill: number | null;
  litresPer100: number | null;
  costPerKm: number | null;
  avgPrice: number | null;
}

const AVG_MONTH_DAYS = 365.25 / 12;

/** Everything the fuel page shows for a month range [from, to]. */
export function fuelPeriodStats(entries: FuelEntry[], from: string, to: string, now: ISODate = today()): FuelPeriodStats {
  const sorted = [...entries].sort(byFuelDate);
  const inRange = (d: ISODate) => monthKey(d) >= from && monthKey(d) <= to;
  const fills = sorted.filter((e) => inRange(e.date));
  const segs = fuelSegments(sorted).filter((s) => inRange(s.start));
  const kmMonthly = fuelKmMonthly(sorted, from, to);
  const km = kmMonthly.reduce((a, p) => a + (p.values.km ?? 0), 0);
  const kmMonths = kmMonthly.reduce((a, p) => a + p.coverage, 0);

  const rangeStart = `${from}-01`;
  const rangeEnd = `${addMonths(to, 1)}-01`;
  const start = sorted[0] && sorted[0].date > rangeStart ? sorted[0].date : rangeStart;
  const tomorrow = addDays(now, 1);
  const end = tomorrow < rangeEnd ? tomorrow : rangeEnd;
  const months = sorted.length && end > start ? daysBetween(start, end) / AVG_MONTH_DAYS : 0;

  const litres = fills.reduce((a, e) => a + e.litres, 0);
  const cost = fills.reduce((a, e) => a + e.total, 0);
  const segKm = segs.reduce((a, s) => a + s.km, 0);
  const segLitres = segs.reduce((a, s) => a + s.litres, 0);
  const segCost = segs.reduce((a, s) => a + s.cost, 0);
  return {
    fills: fills.length,
    litres: round2(litres),
    cost: round2(cost),
    months,
    km: round2(km),
    kmMonths,
    kmPerMonth: kmMonths >= 0.5 ? km / kmMonths : null,
    fillsPerMonth: months >= 0.5 ? fills.length / months : null,
    costPerMonth: months >= 0.5 ? cost / months : null,
    daysBetweenFills: fills.length >= 2 ? daysBetween(fills[0].date, fills[fills.length - 1].date) / (fills.length - 1) : null,
    kmPerFill: segs.length ? segKm / segs.length : null,
    litresPer100: segKm > 0 ? (segLitres / segKm) * 100 : null,
    costPerKm: segKm > 0 ? segCost / segKm : null,
    avgPrice: litres > 0 ? cost / litres : null,
  };
}

export interface FuelBrandStat {
  /** The most used spelling, e.g. ΕΤΕΚΑ. */
  name: string;
  fills: number;
  litres: number;
  cost: number;
  avgPrice: number | null;
  lastDate: ISODate;
  /** Station names as written, most used first. */
  stations: string[];
}

// Greek capitals that look like Latin ones: "ETEKA" and "ΕΤΕΚΑ" are the same company.
const LOOKALIKE: Record<string, string> = { Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X' };

/** Company of a station ("ΕΤΕΚΑ Κέντρο" → ΕΤΕΚΑ): the first word, compared without case, accents or alphabet. */
export function stationBrand(station: string | undefined): { key: string; name: string } | null {
  const name = station?.trim().split(/\s+/)[0];
  if (!name) return null;
  const upper = name.toLocaleUpperCase('el').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return { key: [...upper].map((c) => LOOKALIKE[c] ?? c).join(''), name };
}

const mostUsed = (counts: Map<string, number>) => [...counts].sort((a, b) => b[1] - a[1]).map(([k]) => k);

/** Refuels per company, most used first; `unnamed` counts refuels without a station. */
export function fuelBrands(entries: FuelEntry[]): { brands: FuelBrandStat[]; unnamed: number } {
  const acc = new Map<string, { names: Map<string, number>; stations: Map<string, number>; fills: number; litres: number; cost: number; lastDate: ISODate }>();
  let unnamed = 0;
  for (const e of entries) {
    const b = stationBrand(e.station);
    if (!b) {
      unnamed++;
      continue;
    }
    const cur = acc.get(b.key) ?? { names: new Map(), stations: new Map(), fills: 0, litres: 0, cost: 0, lastDate: e.date };
    cur.names.set(b.name, (cur.names.get(b.name) ?? 0) + 1);
    const st = e.station!.trim();
    cur.stations.set(st, (cur.stations.get(st) ?? 0) + 1);
    cur.fills++;
    cur.litres += e.litres;
    cur.cost += e.total;
    if (e.date > cur.lastDate) cur.lastDate = e.date;
    acc.set(b.key, cur);
  }
  const brands = [...acc.values()]
    .map((c) => ({
      name: mostUsed(c.names)[0],
      fills: c.fills,
      litres: round2(c.litres),
      cost: round2(c.cost),
      avgPrice: c.litres > 0 ? c.cost / c.litres : null,
      lastDate: c.lastDate,
      stations: mostUsed(c.stations),
    }))
    .sort((a, b) => b.fills - a.fills || b.litres - a.litres);
  return { brands, unnamed };
}

// ---------------------------------------------------------------------------
// Internet and mobile
// ---------------------------------------------------------------------------

/**
 * Monthly cost of fixed-price bills. A bill with a service period is spread
 * over it; one without counts in its issue month. `byKey` splits the values
 * (e.g. per line); the total is always in "cost".
 */
export function telecomMonthly(bills: TelecomBill[], from?: string, to?: string, byKey?: (b: TelecomBill) => string): MonthPoint[] {
  const spans = bills.map((b) => {
    const values: Record<string, number> = { cost: b.amount, bills: 1 };
    if (byKey) values[byKey(b)] = b.amount;
    if (b.periodStart && b.periodEnd) return { start: b.periodStart, endExclusive: addDays(b.periodEnd, 1), values };
    const m = monthKey(b.issueDate);
    return { start: `${m}-01`, endExclusive: `${addMonths(m, 1)}-01`, values };
  });
  // Fixed bills cover every month they are paid for, so coverage is not shown as partial.
  return allocateMonthly(spans, from, to).map((p) => ({ ...p, coverage: 1 }));
}

// ---------------------------------------------------------------------------
// Overview: cost per month across utilities
// ---------------------------------------------------------------------------

export type OverviewMode = 'usage' | 'payments';

/**
 * Monthly cost per utility. "usage" spreads electricity and water over the
 * period they cover (fuel counts on the day of the refuel). "payments" puts the
 * full amount of every bill in the month it was issued, deposits and balances included.
 */
export function overviewMonthly(
  data: { electricity: ElectricityBill[]; water: WaterBill[]; fuel: FuelEntry[]; internet: TelecomBill[]; mobile: TelecomBill[] },
  mode: OverviewMode,
  from: string,
  to: string,
): Array<{ month: string; electricity: number; water: number; fuel: number; internet: number; mobile: number }> {
  const months = monthRange(from, to);
  const fuel = new Map(fuelMonthly(data.fuel, from, to).map((p) => [p.month, p.values.cost ?? 0]));
  let elec: Map<string, number>;
  let water: Map<string, number>;
  const telecom = (bills: TelecomBill[]) => {
    if (mode === 'usage') return new Map(telecomMonthly(bills, from, to).map((p) => [p.month, p.values.cost ?? 0]));
    const m = new Map<string, number>();
    for (const b of bills) m.set(monthKey(b.issueDate), (m.get(monthKey(b.issueDate)) ?? 0) + b.amount);
    return m;
  };
  const internet = telecom(data.internet);
  const mobile = telecom(data.mobile);
  if (mode === 'usage') {
    elec = new Map(electricityMonthly(data.electricity, from, to).map((p) => [p.month, p.values.cost ?? 0]));
    water = new Map(waterMonthly(data.water, from, to).map((p) => [p.month, p.values.cost ?? 0]));
  } else {
    elec = new Map();
    for (const b of data.electricity) elec.set(monthKey(b.issueDate), (elec.get(monthKey(b.issueDate)) ?? 0) + b.total);
    water = new Map();
    for (const b of data.water) water.set(monthKey(b.issueDate), (water.get(monthKey(b.issueDate)) ?? 0) + b.total);
  }
  return months.map((month) => ({
    month,
    electricity: round2(elec.get(month) ?? 0),
    water: round2(water.get(month) ?? 0),
    fuel: round2(fuel.get(month) ?? 0),
    internet: round2(internet.get(month) ?? 0),
    mobile: round2(mobile.get(month) ?? 0),
  }));
}
