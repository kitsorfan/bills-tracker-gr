import { describe, expect, it } from 'vitest';
import { addMonths, daysBetween, splitByMonth } from '../src/core/dates';
import { importFuelSheet } from '../src/core/import/excel';
import { DataFileError, electricityCost, newDataFile, normaliseDataFile, serialiseDataFile, zeroElectricityCharges } from '../src/core/model';
import { norm, parseGreekDate, parseGreekNumber } from '../src/core/pdf/text';
import { allocateMonthly, electricityStats, fuelBrands, fuelKmMonthly, fuelPeriodStats, fuelSegments, fuelTotals, overviewMonthly, telecomMonthly } from '../src/core/stats';
import type { ElectricityBill, FuelEntry, TelecomBill } from '../src/core/types';

describe('Greek text parsing', () => {
  it('reads Greek-formatted amounts', () => {
    expect(parseGreekNumber('1.234,56')).toBe(1234.56);
    expect(parseGreekNumber('-12,34 €')).toBe(-12.34);
    expect(parseGreekNumber('−3,10')).toBe(-3.1);
    expect(parseGreekNumber('€123,45')).toBe(123.45);
    expect(parseGreekNumber('0,15 €/kWh')).toBe(0.15);
    expect(parseGreekNumber('1.234')).toBe(1234);
    expect(parseGreekNumber('12.5')).toBe(12.5);
    expect(parseGreekNumber('ΣΥΝΟΛΟ')).toBeUndefined();
  });
  it('reads dates', () => {
    expect(parseGreekDate('Περίοδος 9/7/2025')).toBe('2025-07-09');
    expect(parseGreekDate('31.12.2024')).toBe('2024-12-31');
    expect(parseGreekDate('45/13/2024')).toBeUndefined();
  });
  it('normalises accents and case', () => {
    expect(norm('Χρέωση  Ενέργειας')).toBe('ΧΡΕΩΣΗ ΕΝΕΡΓΕΙΑΣ');
  });
});

describe('dates', () => {
  it('counts days and months', () => {
    expect(daysBetween('2025-01-28', '2025-02-10')).toBe(13);
    expect(addMonths('2025-11', 3)).toBe('2026-02');
    expect(addMonths('2025-01', -1)).toBe('2024-12');
  });
  it('splits a value over months by days', () => {
    const m = splitByMonth('2025-01-21', '2025-02-11', 21);
    expect(m.get('2025-01')).toBeCloseTo(11);
    expect(m.get('2025-02')).toBeCloseTo(10);
  });
});

function bill(p: Partial<ElectricityBill>): ElectricityBill {
  return {
    id: Math.random().toString(36),
    propertyId: 'p',
    supplier: 'X',
    tariff: 'Κίτρινο',
    billType: 'ΕΚΚΑΘΑΡΙΣΤΙΚΟΣ',
    issueDate: '2025-02-01',
    periodStart: '2025-01-01',
    periodEnd: '2025-02-01',
    kwh: 310,
    charges: { ...zeroElectricityCharges(), energyDay: 50, fixed: 5, vat: 3 },
    deposit: 0,
    balance: 0,
    total: 58,
    payment: { status: 'paid' },
    createdAt: '',
    updatedAt: '',
    ...p,
  };
}

describe('statistics', () => {
  it('leaves estimated (ΕΝΑΝΤΙ) and excluded bills out', () => {
    const stats = electricityStats([bill({}), bill({ billType: 'ΕΝΑΝΤΙ' }), bill({ excludeFromStats: true })]);
    expect(stats).toHaveLength(1);
    expect(stats[0].kwhPerDay).toBe(10);
    expect(stats[0].eurPerKwh).toBeCloseTo(58 / 310);
  });
  it('keeps deposits and balances out of the cost', () => {
    expect(electricityCost(bill({ deposit: 20, balance: -60, total: 58 + 20 - 60 }))).toBe(58);
  });
  it('spreads bills over months and reports coverage', () => {
    const pts = allocateMonthly([{ start: '2025-01-16', endExclusive: '2025-02-16', values: { kwh: 310 } }], '2024-12', '2025-02');
    expect(pts.map((p) => p.month)).toEqual(['2024-12', '2025-01', '2025-02']);
    expect(pts[0].coverage).toBe(0);
    expect(pts[1].values.kwh).toBe(160);
    expect(pts[2].values.kwh).toBe(150);
    expect(pts[1].coverage).toBeCloseTo(16 / 31);
  });
});

function fill(date: string, litres: number, total: number, tripKm?: number): FuelEntry {
  return { id: date, vehicleId: 'v', date, litres, pricePerLitre: total / litres, total, tripKm, createdAt: '', updatedAt: '' };
}

describe('fuel consumption', () => {
  it('joins a top-up to the previous fill and leaves the pending one out', () => {
    const entries = [fill('2025-01-01', 40, 70, 500), fill('2025-01-10', 10, 18), fill('2025-01-20', 30, 54, 400), fill('2025-02-01', 35, 63), fill('2025-02-03', 5, 9)];
    const segs = fuelSegments(entries);
    expect(segs).toHaveLength(2);
    expect(segs[0].litres).toBe(50);
    expect(segs[0].km).toBe(500);
    expect(segs[0].litresPer100).toBe(10);
    expect(segs[1].litresPer100).toBe(7.5);
    const t = fuelTotals(entries);
    expect(t.km).toBe(900);
    expect(t.litresPer100).toBeCloseTo((80 / 900) * 100);
    expect(t.litres).toBe(120);
  });
  it('spreads km over the days until the next refuel', () => {
    const m = fuelKmMonthly([fill('2025-01-21', 40, 70, 620), fill('2025-02-10', 40, 72)]);
    expect(m.map((p) => p.values.km)).toEqual([341, 279]);
    expect(m[0].coverage).toBeCloseTo(11 / 31);
  });
  it('gives per-month figures for a period', () => {
    const entries = [fill('2025-01-01', 40, 70, 600), fill('2025-01-31', 40, 72, 600), fill('2025-03-02', 40, 74)];
    const s = fuelPeriodStats(entries, '2025-01', '2025-03', '2025-03-31');
    expect(s.fills).toBe(3);
    expect(s.km).toBe(1200);
    expect(s.kmMonths).toBeCloseTo(2 + 1 / 31);
    expect(s.kmPerMonth).toBeCloseTo(1200 / (2 + 1 / 31));
    expect(s.months).toBeCloseTo(90 / (365.25 / 12));
    expect(s.fillsPerMonth).toBeCloseTo(3 / (90 / (365.25 / 12)));
    expect(s.daysBetweenFills).toBe(30);
    expect(s.kmPerFill).toBe(600);
    expect(s.litresPer100).toBeCloseTo((80 / 1200) * 100);
    expect(s.avgPrice).toBeCloseTo(1.8);
    // nothing before the first refuel counts towards the months
    expect(fuelPeriodStats(entries, '2024-10', '2025-03', '2025-03-31').months).toBeCloseTo(s.months);
  });
  it('groups stations by company across Greek and Latin spellings', () => {
    const at = (day: number, station?: string): FuelEntry => ({ ...fill(`2025-01-${String(day).padStart(2, '0')}`, 30, 54), station });
    const { brands, unnamed } = fuelBrands([at(1, 'ETEKA Κέντρο'), at(2, 'ΕΤΕΚΑ Λιμάνι'), at(3, 'ΕΤΕΚΑ Κέντρο'), at(4, 'ΕΤΕΚΑ Κέντρο'), at(5, 'Aegean Λιμάνι'), at(6)]);
    expect(brands.map((b) => [b.name, b.fills])).toEqual([
      ['ΕΤΕΚΑ', 4],
      ['Aegean', 1],
    ]);
    expect(brands[0].stations[0]).toBe('ΕΤΕΚΑ Κέντρο');
    expect(brands[0].lastDate).toBe('2025-01-04');
    expect(unnamed).toBe(1);
  });
  it('imports the refuel sheet', () => {
    const m = [
      ['Date', 'ΠΡΑΤΗΡΙΟ', 'Days between', 'Λίτρα', 'Οκτάνια', 'Χιλιόμετρα', 'Τιμή', 'Συνολική Τιμή', 'Κόστος χιλιομέτρου'],
      [new Date(Date.UTC(2025, 0, 3)), 'ΕΚΟ', null, 40, 95, 500, 1.75, 70, 0.14],
      [new Date(Date.UTC(2025, 0, 20)), 'ΕΚΟ', 17, 47.5, 95, null, 1.74, 66.5, null],
    ];
    const r = importFuelSheet(m, 'v');
    expect(r.records).toHaveLength(2);
    expect(r.records[0]).toMatchObject({ date: '2025-01-03', litres: 40, tripKm: 500, total: 70, octane: 95 });
    expect(r.records[1].tripKm).toBeUndefined();
    expect(r.warnings.join(' ')).toMatch(/66[.,]5/);
  });
});

describe('data file', () => {
  it('round-trips through JSON', () => {
    const f = newDataFile();
    f.electricity.push(bill({ propertyId: f.properties[0].id }));
    const back = normaliseDataFile(JSON.parse(serialiseDataFile(f)));
    expect(back.warnings).toEqual([]);
    expect(back.file.electricity[0].kwh).toBe(310);
    expect(back.file.properties[0].name).toBe('Το σπίτι μου');
    expect(back.file.vehicles[0].name).toBe('Το αυτοκίνητό μου');
  });
  it('refuses other JSON and newer schemas', () => {
    expect(() => normaliseDataFile({ hello: 1 })).toThrow(DataFileError);
    expect(() => normaliseDataFile({ ...newDataFile(), schemaVersion: 99 })).toThrow(/νεότερη/);
  });
  it('drops records with broken dates and says so', () => {
    const f = { ...newDataFile(), electricity: [{ ...bill({}), periodStart: 'χθες' }] };
    const r = normaliseDataFile(JSON.parse(JSON.stringify(f)));
    expect(r.file.electricity).toHaveLength(0);
    expect(r.warnings).toHaveLength(1);
  });
});

function tb(issueDate: string, amount: number, period?: [string, string]): TelecomBill {
  return { id: issueDate, subscriptionId: 's', issueDate, amount, periodStart: period?.[0], periodEnd: period?.[1], payment: { status: 'paid' }, createdAt: '', updatedAt: '' };
}

describe('internet and mobile', () => {
  it('counts a bill in its issue month, or over its period when given', () => {
    const pts = telecomMonthly([tb('2026-01-10', 30), tb('2026-02-10', 31, ['2026-02-16', '2026-03-15'])], '2026-01', '2026-03');
    expect(pts.map((p) => p.values.cost ?? 0)).toEqual([30, 14.39, 16.61]);
  });
  it('adds them to the overview', () => {
    const rows = overviewMonthly({ electricity: [], water: [], fuel: [], internet: [tb('2026-01-10', 30)], mobile: [tb('2026-01-05', 15)] }, 'payments', '2026-01', '2026-01');
    expect(rows[0]).toMatchObject({ internet: 30, mobile: 15 });
  });
  it('keeps subscriptions and their bills through a save, and upgrades old files', () => {
    const f = newDataFile();
    f.subscriptions.push({ id: 's', kind: 'internet', name: 'Fiber', provider: 'Nova', monthlyAmount: 30, autopay: true });
    f.telecom.push(tb('2026-01-10', 30), { ...tb('2026-02-10', 30), subscriptionId: 'missing' });
    const back = normaliseDataFile(JSON.parse(serialiseDataFile(f)));
    expect(back.file.subscriptions[0]).toMatchObject({ kind: 'internet', provider: 'Nova', monthlyAmount: 30, autopay: true });
    expect(back.file.telecom).toHaveLength(1);
    expect(back.warnings).toHaveLength(1);
    const old = { ...newDataFile(), schemaVersion: 1 } as Record<string, unknown>;
    delete old.subscriptions;
    delete old.telecom;
    const up = normaliseDataFile(old);
    expect(up.file.schemaVersion).toBe(2);
    expect(up.file.subscriptions).toEqual([]);
  });
});
