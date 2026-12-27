import { useMemo, useState } from 'react';
import { addDays, formatDate, monthLabel, today } from '../../../core/dates';
import { newId, nowStamp, waterCost, waterDays, zeroWaterCharges } from '../../../core/model';
import { waterMonthly, waterStats } from '../../../core/stats';
import type { WaterBill } from '../../../core/types';
import { columns } from '../charts';
import { PageTitle, PaymentBadge, PeriodPicker, shortPeriod, toCsv, yearsOf } from '../components/common';
import { Badge, Button, Card, EmptyState, IconButton, IconTile, Modal, Notice, useToast } from '../components/ui';
import { ChartCard, DataTable, Kpi, type Column } from '../components/widgets';
import { overlaps, periodLabel, periodRange, useApp, type PeriodKey } from '../context';
import { finaliseWater, validateWater, WaterForm, type WaterEdit } from '../forms/WaterForm';
import { eur, num } from '../format';
import { useStore } from '../store';
import { UTILITY_SLOT } from '../theme';
import { tr } from '../../../core/i18n';

const GROUPS: Array<{ key: string; label: string; of: (c: WaterBill['charges']) => number }> = [
  { key: 'water', label: tr('Νερό'), of: (c) => c.tierA + c.tierB },
  { key: 'fixed', label: tr('Πάγιο'), of: (c) => c.fixed },
  { key: 'sewage', label: tr('Αποχέτευση'), of: (c) => c.sewage },
  { key: 'vat', label: tr('ΦΠΑ'), of: (c) => c.vatReduced + c.vatStandard },
  { key: 'other', label: tr('Λοιπά'), of: (c) => c.other + c.fees },
];

function newWaterBill(last: WaterBill | undefined, propertyId: string): WaterEdit {
  return {
    id: newId(),
    propertyId,
    supplier: last?.supplier ?? 'ΕΥΔΑΠ',
    issueDate: today(),
    periodStart: last ? addDays(last.periodEnd, 1) : '',
    periodEnd: '',
    m3: 0,
    charges: zeroWaterCharges(),
    total: 0,
    payment: { status: 'unpaid' },
    source: { kind: 'manual' },
  };
}

export function Water() {
  const { file, update } = useStore();
  const { theme: t, propertyId } = useApp();
  const toast = useToast();
  const [period, setPeriod] = useState<PeriodKey>('all');
  const [editing, setEditing] = useState<{ bill: WaterEdit; isNew: boolean } | null>(null);
  const property = file.properties.find((p) => p.id === propertyId);
  const bills = useMemo(() => file.water.filter((b) => b.propertyId === propertyId), [file.water, propertyId]);
  const latest = [...bills].sort((a, b) => (a.periodStart < b.periodStart ? 1 : -1))[0];
  const color = t.series[UTILITY_SLOT.water];

  const head = (
    <div className="page-head">
      <PageTitle icon="drop" tone="water" title={tr('Νερό{0}', property ? ` · ${property.name}` : '')} sub={tr('Οι λογαριασμοί νερού καταχωρίζονται με το χέρι.')} />
      <div className="toolbar">
        {bills.length > 0 && <PeriodPicker value={period} onChange={setPeriod} years={yearsOf(bills.flatMap((b) => [b.periodStart, b.periodEnd]))} />}
        <Button icon="plus" variant="primary" onClick={() => setEditing({ bill: newWaterBill(latest, propertyId), isNew: true })}>
          {tr('Νέος λογαριασμός')}
        </Button>
      </div>
    </div>
  );
  const editor = editing && <WaterEditor {...editing} onClose={() => setEditing(null)} />;

  if (!bills.length)
    return (
      <div className="page">
        {head}
        <Card>
          <EmptyState icon="drop" title={tr('Δεν υπάρχουν λογαριασμοί νερού')}>
            {tr('Πατήστε «Νέος λογαριασμός» και συμπληρώστε περίοδο, κυβικά και ποσό.')}
          </EmptyState>
        </Card>
        {editor}
      </div>
    );

  const allStats = waterStats(bills);
  const firstMonth = allStats[0]?.bill.periodStart.slice(0, 7);
  const lastMonth = allStats.at(-1)?.bill.periodEnd.slice(0, 7);
  const range = periodRange(period, firstMonth, lastMonth);
  const stats = allStats.filter((s) => overlaps(s.bill.periodStart, addDays(s.bill.periodEnd, 1), range));
  const monthly = waterMonthly(bills, range.from, range.to);
  const covered = monthly.filter((p) => p.coverage > 0);
  const m3 = monthly.reduce((a, p) => a + (p.values.m3 ?? 0), 0);
  const cost = monthly.reduce((a, p) => a + (p.values.cost ?? 0), 0);
  const days = stats.reduce((a, s) => a + s.days, 0);
  const avgLpd = days > 0 ? (stats.reduce((a, s) => a + s.m3, 0) * 1000) / days : null;

  const perBillCats = stats.map((s) => shortPeriod(s.bill.periodStart, s.bill.periodEnd));
  const lpdOption = columns(t, {
    categories: perBillCats,
    format: (v) => tr('{0} λίτρα/ημέρα', num(v)),
    series: [{ name: tr('Λίτρα ανά ημέρα'), color, data: stats.map((s) => Math.round(s.litresPerDay)) }],
  });
  const costOption = columns(t, {
    categories: perBillCats,
    stacked: true,
    format: (v) => eur(v),
    axisFormat: (v) => `${num(v)} €`,
    series: GROUPS.map((g, i) => ({ name: g.label, color: t.series[i], data: stats.map((s) => Math.round(g.of(s.bill.charges) * 100) / 100) })),
  });
  const monthOption = columns(t, {
    categories: monthly.map((p) => monthLabel(p.month)),
    coverage: monthly.map((p) => p.coverage),
    format: (v) => eur(v),
    axisFormat: (v) => `${num(v)} €`,
    series: [{ name: tr('Κόστος'), color, data: monthly.map((p) => p.values.cost ?? 0) }],
  });

  const tableRange = periodRange(period, firstMonth);
  const shown = bills.filter((b) => period === 'all' || overlaps(b.periodStart, addDays(b.periodEnd, 1), tableRange));
  const remove = (b: WaterBill) => {
    update((d) => {
      d.water = d.water.filter((x) => x.id !== b.id);
    });
    toast(tr('Διαγράφηκε ο λογαριασμός {0}', shortPeriod(b.periodStart, b.periodEnd)), { label: tr('Αναίρεση'), run: () => update((d) => void d.water.push(b)) });
  };
  const cols: Array<Column<WaterBill>> = [
    { key: 'issue', label: tr('Έκδοση'), render: (b) => formatDate(b.issueDate), sort: (b) => b.issueDate },
    {
      key: 'period',
      label: tr('Περίοδος'),
      sort: (b) => b.periodStart,
      render: (b) => (
        <span title={b.notes}>
          {shortPeriod(b.periodStart, b.periodEnd)} {b.excludeFromStats && <Badge>{tr('εκτός στατιστικών')}</Badge>}
        </span>
      ),
    },
    { key: 'days', label: tr('Ημέρες'), num: true, render: (b) => waterDays(b), sort: (b) => waterDays(b) },
    { key: 'm3', label: 'm³', num: true, render: (b) => num(b.m3, b.m3 % 1 ? 1 : 0), sort: (b) => b.m3 },
    { key: 'lpd', label: tr('Λίτρα/ημ.'), num: true, render: (b) => num((b.m3 * 1000) / Math.max(1, waterDays(b))), sort: (b) => b.m3 / Math.max(1, waterDays(b)) },
    { key: 'cost', label: tr('Κόστος'), num: true, render: (b) => eur(waterCost(b)), sort: (b) => waterCost(b) },
    { key: 'ppm', label: '€/m³', num: true, render: (b) => (b.m3 > 0 ? num(waterCost(b) / b.m3, 2) : '—'), sort: (b) => (b.m3 > 0 ? waterCost(b) / b.m3 : 0) },
    { key: 'total', label: tr('Πληρωτέο'), num: true, render: (b) => eur(b.total), sort: (b) => b.total },
    { key: 'status', label: tr('Πληρωμή'), render: (b) => <PaymentBadge payment={b.payment} due={b.dueDate} />, sort: (b) => b.payment.status },
    {
      key: 'actions',
      label: '',
      width: 80,
      render: (b) => (
        <>
          <IconButton icon="edit" label={tr('Επεξεργασία')} onClick={() => setEditing({ bill: structuredClone(b), isNew: false })} />
          <IconButton icon="trash" label={tr('Διαγραφή')} danger onClick={() => remove(b)} />
        </>
      ),
    },
  ];

  const exportCsv = async () => {
    const csv = toCsv(
      [tr('Πάροχος'), tr('Έκδοση'), tr('Λήξη πληρωμής'), tr('Από'), tr('Έως'), tr('Ημέρες'), 'm³', tr('Νερό Α'), tr('Νερό Β'), tr('Πάγιο'), tr('Αποχέτευση'), tr('Λοιπά'), tr('ΦΠΑ μειωμένος'), tr('ΦΠΑ κανονικός'), tr('Προμήθειες'), tr('Κόστος'), tr('Πληρωτέο'), tr('Πληρωμή'), tr('Ημ. πληρωμής'), tr('Σημειώσεις')],
      [...bills]
        .sort((a, b) => (a.periodStart < b.periodStart ? -1 : 1))
        .map((b) => [b.supplier, b.issueDate, b.dueDate, b.periodStart, b.periodEnd, waterDays(b), b.m3, b.charges.tierA, b.charges.tierB, b.charges.fixed, b.charges.sewage, b.charges.other, b.charges.vatReduced, b.charges.vatStandard, b.charges.fees, waterCost(b), b.total, b.payment.status, b.payment.date, b.notes]),
    );
    if (await window.api.saveText(tr('νερό-{0}.csv', property?.name ?? ''), csv, 'CSV', ['csv'])) toast(tr('Εξήχθη το CSV'));
  };

  const stale = latest && latest.periodEnd < addDays(today(), -150);

  return (
    <div className="page">
      {head}
      {stale && <Notice tone="info">{tr('Ο τελευταίος λογαριασμός νερού καλύπτει έως {0}. Συνήθως εκδίδεται ένας κάθε 3–4 μήνες.', formatDate(latest.periodEnd))}</Notice>}
      <div className="grid kpis">
        <Kpi
          label={tr('Κόστος · {0}', periodLabel(period))}
          value={eur(cost, 0)}
          foot={covered.length < monthly.length ? <span>{tr('στοιχεία για {0} από {1} μήνες', covered.length, monthly.length)}</span> : undefined}
        />
        <Kpi label={tr('Κατανάλωση')} value={num(m3, 1)} unit="m³" />
        <Kpi label={tr('Μέση τιμή')} value={m3 > 0 ? num(cost / m3, 2) : '—'} unit="€/m³" />
        <Kpi label={tr('Μέση ημερήσια')} value={num(avgLpd)} unit={tr('λίτρα/ημέρα')} />
        {latest && <Kpi label={tr('Τελευταίος λογαριασμός')} value={eur(latest.total)} foot={<span>{shortPeriod(latest.periodStart, latest.periodEnd)} · {num(latest.m3, 1)} m³</span>} />}
      </div>
      <div className="grid two">
        <ChartCard
          title={tr('Κατανάλωση ανά λογαριασμό')}
          sub={tr('Λίτρα την ημέρα, για να συγκρίνονται περίοδοι διαφορετικής διάρκειας')}
          option={lpdOption}
          table={{ columns: [{ label: tr('Περίοδος') }, { label: tr('Ημέρες'), num: true }, { label: 'm³', num: true }, { label: tr('Λίτρα/ημέρα'), num: true }], rows: stats.map((s) => [shortPeriod(s.bill.periodStart, s.bill.periodEnd), String(s.days), num(s.m3, 1), num(s.litresPerDay)]) }}
        />
        <ChartCard
          title={tr('Ανάλυση κόστους ανά λογαριασμό')}
          option={costOption}
          table={{
            columns: [{ label: tr('Περίοδος') }, ...GROUPS.map((g) => ({ label: g.label, num: true })), { label: tr('Σύνολο'), num: true }],
            rows: stats.map((s) => [shortPeriod(s.bill.periodStart, s.bill.periodEnd), ...GROUPS.map((g) => eur(g.of(s.bill.charges))), eur(s.cost)]),
          }}
        />
      </div>
      <ChartCard
        title={tr('Κόστος ανά μήνα')}
        sub={tr('Κάθε λογαριασμός μοιράζεται στους μήνες που καλύπτει· αχνές στήλες = μήνες χωρίς πλήρη στοιχεία')}
        option={monthOption}
        table={{ columns: [{ label: tr('Μήνας') }, { label: tr('Κόστος'), num: true }, { label: 'm³', num: true }], rows: monthly.map((p) => [monthLabel(p.month), eur(p.values.cost ?? 0), num(p.values.m3 ?? 0, 1)]) }}
      />
      <Card
        title={tr('Λογαριασμοί')}
        sub={tr('{0} λογαριασμοί · {1}', shown.length, periodLabel(period))}
        flush
        actions={
          <Button size="sm" icon="download" onClick={() => void exportCsv()}>
            CSV
          </Button>
        }
      >
        <DataTable rows={shown} columns={cols} rowKey={(b) => b.id} rowClass={(b) => (b.excludeFromStats ? 'dim' : undefined)} initialSort={{ key: 'period', dir: 'desc' }} />
      </Card>
      {editor}
    </div>
  );
}

function WaterEditor({ bill, isNew, onClose }: { bill: WaterEdit; isNew: boolean; onClose: () => void }) {
  const { update } = useStore();
  const toast = useToast();
  const [value, setValue] = useState(bill);
  const [tried, setTried] = useState(false);
  const errors = tried ? validateWater(value) : {};
  const save = () => {
    setTried(true);
    if (Object.keys(validateWater(value)).length) return;
    const now = nowStamp();
    const saved: WaterBill = { ...finaliseWater(value), createdAt: value.createdAt ?? now, updatedAt: now };
    update((d) => {
      const i = d.water.findIndex((x) => x.id === saved.id);
      if (i >= 0) d.water[i] = saved;
      else d.water.push(saved);
    });
    toast(isNew ? tr('Προστέθηκε ο λογαριασμός νερού') : tr('Αποθηκεύτηκαν οι αλλαγές'));
    onClose();
  };
  return (
    <Modal
      title={
        <>
          <IconTile icon="drop" tone="water" size="sm" />
          {isNew ? tr('Νέος λογαριασμός νερού') : tr('Λογαριασμός νερού · {0}', shortPeriod(bill.periodStart, bill.periodEnd))}
        </>
      }
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{tr('Άκυρο')}</Button>
          <Button variant="primary" onClick={save}>
            {isNew ? tr('Προσθήκη') : tr('Αποθήκευση')}
          </Button>
        </>
      }
    >
      {tried && Object.keys(errors).length > 0 && <Notice tone="bad">{tr('Διορθώστε τα πεδία με κόκκινο.')}</Notice>}
      <WaterForm value={value} onChange={setValue} errors={errors} />
    </Modal>
  );
}
