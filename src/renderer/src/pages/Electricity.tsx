import { useMemo, useState } from 'react';
import { addDays, daysBetween, daysInMonth, formatDate, monthLabel, shortMonth, today } from '../../../core/dates';
import { countsInElectricityStats, electricityCost, newId, nowStamp, zeroElectricityCharges } from '../../../core/model';
import { byYear, ELECTRICITY_GROUPS, electricityMonthly, electricityStats, lastCoveredMonth, supplierSummaries, type MonthPoint } from '../../../core/stats';
import type { ElectricityBill } from '../../../core/types';
import { columns, hbars, lines } from '../charts';
import { basename, PageTitle, PaymentBadge, PeriodPicker, shortPeriod, toCsv, yearsOf } from '../components/common';
import { Badge, Button, Card, EmptyState, Icon, IconButton, IconTile, Modal, Notice, useToast } from '../components/ui';
import { ChartCard, DataTable, Kpi, type Column } from '../components/widgets';
import { overlaps, periodLabel, periodRange, useApp, type PeriodKey } from '../context';
import { ElectricityForm, validateElectricity, type ElectricityEdit } from '../forms/ElectricityForm';
import { eur, num } from '../format';
import { useStore } from '../store';
import { UTILITY_SLOT } from '../theme';
import { locale, tr } from '../../../core/i18n';

function sumValues(points: MonthPoint[], key: string): number {
  return points.reduce((a, p) => a + (p.values[key] ?? 0), 0);
}

function coveredDays(points: MonthPoint[]): number {
  return points.reduce((a, p) => a + p.coverage * daysInMonth(p.month), 0);
}

function totalDays(points: MonthPoint[]): number {
  return points.reduce((a, p) => a + daysInMonth(p.month), 0);
}

function rel(cur: number, prev: number | undefined): number | null {
  return prev && prev > 0 ? cur / prev - 1 : null;
}

const price3 = (v: number) => `${v.toLocaleString(locale(), { minimumFractionDigits: 3, maximumFractionDigits: 3 })} €/kWh`;

export function newElectricityBill(last: ElectricityBill | undefined, propertyId: string): ElectricityEdit {
  return {
    id: newId(),
    propertyId,
    supplier: last?.supplier ?? '',
    tariff: last?.tariff ?? 'Κίτρινο',
    plan: last?.plan,
    billType: 'ΕΚΚΑΘΑΡΙΣΤΙΚΟΣ',
    issueDate: today(),
    periodStart: last?.periodEnd ?? '',
    periodEnd: '',
    kwh: 0,
    priceDayA: last?.priceDayA,
    priceNightA: last?.priceNightA,
    charges: zeroElectricityCharges(),
    deposit: 0,
    balance: 0,
    total: 0,
    payment: { status: 'unpaid' },
    source: { kind: 'manual' },
  };
}

export function Electricity() {
  const { file, update } = useStore();
  const { theme: t, propertyId, importPdfs } = useApp();
  const toast = useToast();
  const [period, setPeriod] = useState<PeriodKey>('12m');
  const [editing, setEditing] = useState<{ bill: ElectricityEdit; isNew: boolean } | null>(null);

  const property = file.properties.find((p) => p.id === propertyId);
  const bills = useMemo(() => file.electricity.filter((b) => b.propertyId === propertyId), [file.electricity, propertyId]);
  const allMonthly = useMemo(() => electricityMonthly(bills), [bills]);
  const anchor = lastCoveredMonth(allMonthly);
  const years = yearsOf(bills.flatMap((b) => [b.periodStart, b.periodEnd ? addDays(b.periodEnd, -1) : '']));
  const range = periodRange(period, allMonthly[0]?.month, anchor);
  const monthly = useMemo(() => electricityMonthly(bills, range.from, range.to), [bills, range.from, range.to]);
  const prevMonthly = useMemo(() => (range.previous ? electricityMonthly(bills, range.previous.from, range.previous.to) : undefined), [bills, range.previous?.from, range.previous?.to]);
  const latest = [...bills].sort((a, b) => (a.periodStart < b.periodStart ? 1 : -1))[0];

  if (!bills.length)
    return (
      <div className="page">
        <Head property={property?.name} onImport={() => importPdfs()} onNew={() => setEditing({ bill: newElectricityBill(undefined, propertyId), isNew: true })} />
        <Card>
          <EmptyState icon="bolt" title={tr('Δεν υπάρχουν λογαριασμοί ρεύματος')}>
            {tr('Σύρετε εδώ τα PDF των λογαριασμών ή πατήστε «Εισαγωγή PDF». Διαβάζονται οι λογαριασμοί των Volton, Ζενίθ, Elpedison, Eunice και nrg· οι υπόλοιποι περνούν από γενική ανάγνωση που ελέγχετε πριν την αποθήκευση.')}
          </EmptyState>
        </Card>
        {editing && <ElectricityEditor {...editing} onClose={() => setEditing(null)} />}
      </div>
    );

  // ---- KPIs ----
  const kwh = sumValues(monthly, 'kwh');
  const cost = sumValues(monthly, 'cost');
  const days = coveredDays(monthly);
  const coverage = days / totalDays(monthly);
  const prevOk = prevMonthly && coveredDays(prevMonthly) / totalDays(prevMonthly) >= 0.9 && coverage >= 0.9;
  const pKwh = prevOk ? sumValues(prevMonthly!, 'kwh') : undefined;
  const pCost = prevOk ? sumValues(prevMonthly!, 'cost') : undefined;
  const deltaLabel = period.startsWith('y') ? tr('από {0}', Number(period.slice(1)) - 1) : tr('από την προηγούμενη περίοδο');
  const coverageFoot = coverage < 0.95 ? <span>{tr('καλύπτεται το {0}% της περιόδου', Math.round(coverage * 100))}</span> : undefined;

  // ---- Charts ----
  const cats = monthly.map((p) => monthLabel(p.month));
  const cov = monthly.map((p) => p.coverage);
  const kwhOption = columns(t, { categories: cats, coverage: cov, format: (v) => `${num(v)} kWh`, series: [{ name: tr('Κατανάλωση'), color: t.series[UTILITY_SLOT.electricity], data: monthly.map((p) => p.values.kwh ?? 0) }] });
  const groupSeries = ELECTRICITY_GROUPS.map((g, i) => ({ name: g.label, color: t.series[i], data: monthly.map((p) => p.values[g.key] ?? 0) }));
  const costOption = columns(t, { categories: cats, coverage: cov, stacked: true, format: (v) => eur(v), axisFormat: (v) => `${num(v)} €`, series: groupSeries });

  const yearly = byYear(allMonthly, 'kwh');
  const firstYear = Math.min(...yearly.keys());
  const yoyYears = [...yearly.keys()].sort().slice(-4);
  const yoySeries = yoyYears.map((y) => ({ name: String(y), color: t.series[(y - firstYear) % 8], data: yearly.get(y)!.map((v) => (v === null ? null : Math.round(v))) }));
  const months12 = Array.from({ length: 12 }, (_, i) => shortMonth(i + 1));
  const yoyOption = lines(t, { categories: months12, series: yoySeries, format: (v) => `${num(v)} kWh` });

  const stats = electricityStats(bills).filter((s) => overlaps(s.bill.periodStart, s.bill.periodEnd, range));
  const priceCats = stats.map((s) => formatDate(s.bill.periodStart).slice(0, 6) + s.bill.periodStart.slice(2, 4));
  const avgPrice = kwh > 0 ? cost / kwh : undefined;
  const priceOption = lines(t, {
    categories: priceCats,
    format: price3,
    axisFormat: (v) => v.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    yMin: 0,
    refLine: avgPrice ? { value: avgPrice, label: tr('μέσος όρος {0}', num(avgPrice, 3)) } : undefined,
    series: [
      { name: tr('Συνολικό κόστος ανά kWh'), color: t.series[UTILITY_SLOT.electricity], data: stats.map((s) => s.eurPerKwh) },
      { name: tr('Μόνο προμήθεια ανά kWh'), color: t.text2, data: stats.map((s) => s.supplyPerKwh) },
    ],
  });

  const suppliers = supplierSummaries(bills);
  const supplierOption = hbars(t, { labels: suppliers.map((s) => s.supplier), values: suppliers.map((s) => Math.round((s.eurPerKwh ?? 0) * 1000) / 1000), color: t.series[UTILITY_SLOT.electricity], format: price3 });

  // ---- Table ----
  // The table runs to today, so a bill newer than the last full month is listed too.
  const tableRange = periodRange(period, allMonthly[0]?.month);
  const shown = bills.filter((b) => period === 'all' || overlaps(b.periodStart, b.periodEnd, tableRange)).sort((a, b) => (a.periodStart < b.periodStart ? 1 : -1));
  const remove = (b: ElectricityBill) => {
    update((d) => {
      d.electricity = d.electricity.filter((x) => x.id !== b.id);
    });
    toast(tr('Διαγράφηκε ο λογαριασμός {0} {1}', b.supplier, shortPeriod(b.periodStart, b.periodEnd)), {
      label: tr('Αναίρεση'),
      run: () =>
        update((d) => {
          d.electricity.push(b);
        }),
    });
  };

  const cols: Array<Column<ElectricityBill>> = [
    { key: 'issue', label: tr('Έκδοση'), render: (b) => formatDate(b.issueDate), sort: (b) => b.issueDate, width: 96 },
    {
      key: 'supplier',
      label: tr('Πάροχος'),
      sort: (b) => b.supplier,
      render: (b) => (
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }} title={b.notes}>
          {b.supplier}
          {b.billType !== 'ΕΚΚΑΘΑΡΙΣΤΙΚΟΣ' && <Badge tone={b.billType === 'ΕΝΑΝΤΙ' ? 'warn' : 'info'}>{tr(b.billType)}</Badge>}
          {b.excludeFromStats && <Badge>{tr('εκτός στατιστικών')}</Badge>}
          {b.notes && <Icon name="info" size={13} />}
        </span>
      ),
    },
    { key: 'period', label: tr('Περίοδος'), render: (b) => shortPeriod(b.periodStart, b.periodEnd), sort: (b) => b.periodStart },
    { key: 'days', label: tr('Ημέρες'), num: true, render: (b) => daysBetween(b.periodStart, b.periodEnd), sort: (b) => daysBetween(b.periodStart, b.periodEnd) },
    { key: 'kwh', label: 'kWh', num: true, render: (b) => num(b.kwh), sort: (b) => b.kwh },
    {
      key: 'kwhday',
      label: tr('kWh/ημ.'),
      num: true,
      render: (b) => num(b.kwh / Math.max(1, daysBetween(b.periodStart, b.periodEnd)), 1),
      sort: (b) => b.kwh / Math.max(1, daysBetween(b.periodStart, b.periodEnd)),
    },
    { key: 'cost', label: tr('Κόστος'), num: true, render: (b) => eur(electricityCost(b)), sort: (b) => electricityCost(b) },
    { key: 'ppk', label: '€/kWh', num: true, render: (b) => (b.kwh > 0 ? num(electricityCost(b) / b.kwh, 3) : '—'), sort: (b) => (b.kwh > 0 ? electricityCost(b) / b.kwh : 0) },
    {
      key: 'total',
      label: tr('Πληρωτέο'),
      num: true,
      sort: (b) => b.total,
      render: (b) => <span title={b.deposit || b.balance ? tr('εγγύηση {0}, υπόλοιπα {1}', eur(b.deposit), eur(b.balance)) : undefined}>{eur(b.total)}</span>,
    },
    { key: 'status', label: tr('Πληρωμή'), render: (b) => <PaymentBadge payment={b.payment} due={b.dueDate} />, sort: (b) => b.payment.status },
    {
      key: 'actions',
      label: '',
      width: 110,
      render: (b) => (
        <>
          {b.source?.file && (
            <IconButton
              icon="file"
              label={tr('Άνοιγμα PDF ({0})', basename(b.source.file))}
              onClick={() =>
                void window.api.openExternalPath(b.source!.file!).then((err) => {
                  if (err) toast(tr('Δεν άνοιξε το αρχείο: {0}', err));
                })
              }
            />
          )}
          <IconButton icon="edit" label={tr('Επεξεργασία')} onClick={() => setEditing({ bill: structuredClone(b), isNew: false })} />
          <IconButton icon="trash" label={tr('Διαγραφή')} danger onClick={() => remove(b)} />
        </>
      ),
    },
  ];

  const exportCsv = async () => {
    const csv = toCsv(
      [tr('Πάροχος'), tr('Τιμολόγιο'), tr('Πρόγραμμα'), tr('Είδος'), tr('Έκδοση'), tr('Λήξη πληρωμής'), tr('Έναρξη'), tr('Λήξη'), tr('Ημέρες'), 'kWh', tr('kWh ημέρας'), tr('kWh νύχτας'), tr('Ενέργεια ημέρας'), tr('Ενέργεια νύχτας'), tr('Πάγιο'), tr('Ρυθμιζόμενες'), tr('Διάφορες'), tr('Δήμος & ΕΡΤ'), tr('Εκπτώσεις & λοιπά'), tr('ΦΠΑ'), tr('Κόστος'), tr('Εγγύηση'), tr('Υπόλοιπα'), tr('Πληρωτέο'), tr('Πληρωμή'), tr('Ημ. πληρωμής'), tr('Σημειώσεις')],
      [...bills]
        .sort((a, b) => (a.periodStart < b.periodStart ? -1 : 1))
        .map((b) => [
          b.supplier, tr(b.tariff), b.plan, tr(b.billType), b.issueDate, b.dueDate, b.periodStart, b.periodEnd, daysBetween(b.periodStart, b.periodEnd), b.kwh, b.kwhDay, b.kwhNight,
          b.charges.energyDay, b.charges.energyNight, b.charges.fixed, b.charges.regulated, b.charges.misc, b.charges.municipal, b.charges.adjustments, b.charges.vat,
          electricityCost(b), b.deposit, b.balance, b.total, b.payment.status, b.payment.date, b.notes,
        ]),
    );
    const saved = await window.api.saveText(tr('ρεύμα-{0}.csv', property?.name ?? ''), csv, 'CSV', ['csv']);
    if (saved) toast(tr('Εξήχθη το CSV'));
  };

  const lastEnd = latest?.periodEnd;
  const stale = lastEnd && daysBetween(lastEnd, today()) > 45;

  return (
    <div className="page">
      <Head
        property={property?.name}
        sub={latest ? tr('Τρέχων πάροχος: {0}{1} · {2}', latest.supplier, latest.plan ? ` · ${latest.plan}` : '', tr(latest.tariff)) : undefined}
        onImport={() => importPdfs()}
        onNew={() => setEditing({ bill: newElectricityBill(latest, propertyId), isNew: true })}
        period={<PeriodPicker value={period} onChange={setPeriod} years={years} />}
      />

      {stale && (
        <Notice tone="info">
          {tr('Ο τελευταίος λογαριασμός καλύπτει έως')} {formatDate(addDays(lastEnd, -1))}{tr('. Αν ήρθε νεότερος, σύρετε το PDF οπουδήποτε στο παράθυρο.')}
        </Notice>
      )}

      <div className="grid kpis">
        <Kpi label={tr('Κόστος · {0}', periodLabel(period))} value={eur(cost, 0)} delta={rel(cost, pCost)} deltaLabel={deltaLabel} foot={coverageFoot} />
        <Kpi label={tr('Κατανάλωση')} value={num(kwh)} unit="kWh" delta={rel(kwh, pKwh)} deltaLabel={deltaLabel} />
        <Kpi
          label={tr('Μέση τιμή')}
          value={kwh > 0 ? num(cost / kwh, 3) : '—'}
          unit="€/kWh"
          delta={pKwh && pCost && kwh > 0 ? rel(cost / kwh, pCost / pKwh) : null}
          deltaLabel={deltaLabel}
        />
        <Kpi label={tr('Ημερήσια κατανάλωση')} value={days > 0 ? num(kwh / days, 1) : '—'} unit={tr('kWh/ημέρα')} foot={days > 0 ? <span>{eur(cost / days)} {tr('την ημέρα')}</span> : undefined} />
        {latest && (
          <Kpi
            label={tr('Τελευταίος λογαριασμός')}
            value={eur(latest.total)}
            foot={
              <span>
                {latest.supplier} · {shortPeriod(latest.periodStart, latest.periodEnd)} · {num(latest.kwh)} kWh
              </span>
            }
          />
        )}
      </div>

      <div className="grid two">
        <ChartCard
          title={tr('Κατανάλωση ανά μήνα')}
          sub={tr('Κάθε λογαριασμός μοιράζεται στους μήνες που καλύπτει· αχνές στήλες = μήνες χωρίς πλήρη στοιχεία')}
          option={kwhOption}
          table={{ columns: [{ label: tr('Μήνας') }, { label: 'kWh', num: true }, { label: tr('Κάλυψη'), num: true }], rows: monthly.map((p) => [monthLabel(p.month), num(p.values.kwh ?? 0), `${Math.round(p.coverage * 100)}%`]) }}
        />
        <ChartCard
          title={tr('Κόστος ανά μήνα')}
          sub={tr('Χωρίς εγγυήσεις και μεταφερόμενα υπόλοιπα')}
          option={costOption}
          table={{
            columns: [{ label: tr('Μήνας') }, ...ELECTRICITY_GROUPS.map((g) => ({ label: g.label, num: true })), { label: tr('Σύνολο'), num: true }],
            rows: monthly.map((p) => [monthLabel(p.month), ...ELECTRICITY_GROUPS.map((g) => eur(p.values[g.key] ?? 0)), eur(p.values.cost ?? 0)]),
          }}
        />
        <ChartCard
          title={tr('Σύγκριση ανά έτος')}
          sub={tr('kWh ανά ημερολογιακό μήνα (μήνες με λιγότερο από μισή κάλυψη παραλείπονται)')}
          option={yoyOption}
          table={{
            columns: [{ label: tr('Μήνας') }, ...yoyYears.map((y) => ({ label: String(y), num: true }))],
            rows: months12.map((m, i) => [m, ...yoyYears.map((y) => num(yearly.get(y)![i]))]),
          }}
        />
        <ChartCard
          title={tr('Τιμή ανά kWh ανά λογαριασμό')}
          sub={tr('Συνολικό κόστος ή μόνο ενέργεια + πάγιο + εκπτώσεις, διά τις kWh')}
          option={priceOption}
          table={{
            columns: [{ label: tr('Περίοδος') }, { label: tr('Πάροχος') }, { label: tr('Συνολικό €/kWh'), num: true }, { label: tr('Προμήθεια €/kWh'), num: true }],
            rows: stats.map((s) => [shortPeriod(s.bill.periodStart, s.bill.periodEnd), s.bill.supplier, num(s.eurPerKwh, 3), num(s.supplyPerKwh, 3)]),
          }}
        />
      </div>

      <div className="grid two">
        <ChartCard
          title={tr('Πάροχοι')}
          sub={tr('Συνολικό κόστος ανά kWh, σε όλη τη διάρκεια κάθε παρόχου')}
          option={supplierOption}
          table={{
            columns: [{ label: tr('Πάροχος') }, { label: tr('Από') }, { label: tr('Έως') }, { label: tr('Λογ.'), num: true }, { label: 'kWh', num: true }, { label: tr('Κόστος'), num: true }, { label: '€/kWh', num: true }, { label: tr('Προμήθεια'), num: true }],
            rows: suppliers.map((s) => [s.supplier, formatDate(s.from), formatDate(addDays(s.to, -1)), String(s.bills), num(s.kwh), eur(s.cost), num(s.eurPerKwh, 3), num(s.supplyPerKwh, 3)]),
          }}
        />
        <Card title={tr('Ανά πάροχο')} sub={tr('Ημερήσια μέσα στοιχεία κάθε περιόδου')} flush>
          <DataTable
            rows={suppliers}
            rowKey={(s) => s.supplier}
            columns={[
              { key: 's', label: tr('Πάροχος'), render: (s) => s.supplier },
              { key: 'p', label: tr('Περίοδος'), render: (s) => shortPeriod(s.from, addDays(s.to, -1)) },
              { key: 'kd', label: tr('kWh/ημ.'), num: true, render: (s) => num(s.kwh / s.days, 1) },
              { key: 'cd', label: tr('€/ημέρα'), num: true, render: (s) => eur(s.cost / s.days) },
              { key: 'e', label: '€/kWh', num: true, render: (s) => num(s.eurPerKwh, 3) },
            ]}
          />
        </Card>
      </div>

      <Card
        title={tr('Λογαριασμοί')}
        sub={tr('{0} λογαριασμοί · {1}. Οι ΕΝΑΝΤΙ είναι εκτιμήσεις και δεν μετρούν στα στατιστικά.', shown.length, periodLabel(period))}
        flush
        actions={
          <Button size="sm" icon="download" onClick={() => void exportCsv()}>
            CSV
          </Button>
        }
      >
        <DataTable rows={shown} columns={cols} rowKey={(b) => b.id} rowClass={(b) => (countsInElectricityStats(b) ? undefined : 'dim')} initialSort={{ key: 'period', dir: 'desc' }} />
      </Card>

      {editing && <ElectricityEditor {...editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Head({ property, sub, onImport, onNew, period }: { property?: string; sub?: string; onImport: () => void; onNew: () => void; period?: React.ReactNode }) {
  return (
    <div className="page-head">
      <PageTitle icon="bolt" tone="electricity" title={tr('Ρεύμα{0}', property ? ` · ${property}` : '')} sub={sub} />
      <div className="toolbar">
        {period}
        <Button icon="plus" onClick={onNew}>
          {tr('Νέος λογαριασμός')}
        </Button>
        <Button icon="upload" variant="primary" onClick={onImport}>
          {tr('Εισαγωγή PDF')}
        </Button>
      </div>
    </div>
  );
}

export function ElectricityEditor({ bill, isNew, onClose }: { bill: ElectricityEdit; isNew: boolean; onClose: () => void }) {
  const { update } = useStore();
  const toast = useToast();
  const [value, setValue] = useState(bill);
  const [tried, setTried] = useState(false);
  const errors = tried ? validateElectricity(value) : {};
  const save = () => {
    setTried(true);
    if (Object.keys(validateElectricity(value)).length) return;
    const now = nowStamp();
    const saved: ElectricityBill = { ...value, createdAt: value.createdAt ?? now, updatedAt: now };
    update((d) => {
      const i = d.electricity.findIndex((x) => x.id === saved.id);
      if (i >= 0) d.electricity[i] = saved;
      else d.electricity.push(saved);
    });
    toast(isNew ? tr('Προστέθηκε ο λογαριασμός') : tr('Αποθηκεύτηκαν οι αλλαγές'));
    onClose();
  };
  return (
    <Modal
      title={
        <>
          <IconTile icon="bolt" tone="electricity" size="sm" />
          {isNew ? tr('Νέος λογαριασμός ρεύματος') : tr('Λογαριασμός {0} · {1}', bill.supplier, shortPeriod(bill.periodStart, bill.periodEnd))}
        </>
      }
      onClose={onClose}
      footer={
        <>
          {bill.source?.file && <span className="spacer small muted">{tr('Πηγή:')} {basename(bill.source.file)}</span>}
          <Button onClick={onClose}>{tr('Άκυρο')}</Button>
          <Button variant="primary" onClick={save}>
            {isNew ? tr('Προσθήκη') : tr('Αποθήκευση')}
          </Button>
        </>
      }
    >
      {tried && Object.keys(errors).length > 0 && <Notice tone="bad">{tr('Διορθώστε τα πεδία με κόκκινο.')}</Notice>}
      <ElectricityForm value={value} onChange={setValue} errors={errors} />
    </Modal>
  );
}
