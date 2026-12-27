import { useMemo, useState } from 'react';
import { daysInMonth, formatDate, monthKey, monthLabel, today } from '../../../core/dates';
import { newId, nowStamp } from '../../../core/model';
import { fuelBrands, fuelKmMonthly, fuelMonthly, fuelPeriodStats, fuelSegments, type FuelPeriodStats, type FuelSegment } from '../../../core/stats';
import type { FuelEntry } from '../../../core/types';
import { columns, hbars, lines } from '../charts';
import { PageTitle, PeriodPicker, toCsv, yearsOf } from '../components/common';
import { Badge, Button, Card, EmptyState, IconButton, IconTile, Modal, Notice, useToast } from '../components/ui';
import { ChartCard, DataTable, Kpi, type Column } from '../components/widgets';
import { periodLabel, periodRange, useApp, type PeriodKey } from '../context';
import { FuelForm, fuelMismatch, validateFuel, type FuelEdit, type PrevKm } from '../forms/FuelForm';
import { eur, num } from '../format';
import { useStore } from '../store';
import { UTILITY_SLOT } from '../theme';
import { tr } from '../../../core/i18n';

const byDate = (a: FuelEntry, b: FuelEntry) => (a.date + a.createdAt < b.date + b.createdAt ? -1 : 1);
const shortDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;

function rel(cur: number | null, prev: number | null | undefined): number | null {
  return cur !== null && prev ? cur / prev - 1 : null;
}

const fillsWord = (n: number) => (n === 1 ? tr('γέμισμα') : tr('γεμίσματα'));
/** Integer axis labels only (counts). */
const intAxis = (v: number) => (Number.isInteger(v) ? String(v) : '');

/** Refuels still waiting for their km: after the last one that has km, up to `date`. */
export function pendingKm(entries: FuelEntry[], vehicleId: string, date: string, excludeId?: string): FuelEntry[] {
  const list = entries.filter((e) => e.vehicleId === vehicleId && e.id !== excludeId).sort(byDate);
  let lastKnown = -1;
  list.forEach((e, i) => {
    if (e.tripKm && e.tripKm > 0) lastKnown = i;
  });
  return list.slice(lastKnown + 1).filter((e) => !date || e.date <= date);
}

export function Fuel() {
  const { file, update } = useStore();
  const { theme: t, vehicleId } = useApp();
  const toast = useToast();
  const [period, setPeriod] = useState<PeriodKey>('12m');
  const [editing, setEditing] = useState<{ entry: FuelEdit; isNew: boolean } | null>(null);
  const vehicle = file.vehicles.find((v) => v.id === vehicleId);
  const entries = useMemo(() => file.fuel.filter((e) => e.vehicleId === vehicleId).sort(byDate), [file.fuel, vehicleId]);
  const segments = useMemo(() => fuelSegments(entries), [entries]);
  const latest = entries.at(-1);
  const color = t.series[UTILITY_SLOT.fuel];

  const newEntry = (): FuelEdit => ({
    id: newId(),
    vehicleId,
    date: today(),
    station: latest?.station,
    octane: latest?.octane,
    litres: 0,
    pricePerLitre: 0,
    total: 0,
    source: { kind: 'manual' },
  });

  const head = (
    <div className="page-head">
      <PageTitle
        icon="fuel"
        tone="fuel"
        title={tr('Καύσιμα{0}', vehicle ? ` · ${vehicle.name}` : '')}
        sub={[vehicle?.make, vehicle?.model, vehicle?.fuelType].filter(Boolean).join(' · ') || tr('Καταχώριση γεμισμάτων με το χέρι')}
      />
      <div className="toolbar">
        {entries.length > 0 && <PeriodPicker value={period} onChange={setPeriod} years={yearsOf(entries.map((e) => e.date))} />}
        <Button icon="plus" variant="primary" onClick={() => setEditing({ entry: newEntry(), isNew: true })} disabled={!vehicleId}>
          {tr('Νέο γέμισμα')}
        </Button>
      </div>
    </div>
  );
  const editor = editing && <FuelEditor {...editing} onClose={() => setEditing(null)} />;

  if (!vehicleId)
    return (
      <div className="page">
        {head}
        <Card>
          <EmptyState icon="car" title={tr('Δεν υπάρχει όχημα')}>
            {tr('Προσθέστε ένα όχημα από τη σελίδα «Ακίνητα & οχήματα».')}
          </EmptyState>
        </Card>
      </div>
    );
  if (!entries.length)
    return (
      <div className="page">
        {head}
        <Card>
          <EmptyState icon="fuel" title={tr('Δεν υπάρχουν γεμίσματα')}>
            {tr('Πατήστε «Νέο γέμισμα» και γράψτε λίτρα και τιμή από την απόδειξη.')}
          </EmptyState>
        </Card>
        {editor}
      </div>
    );

  const range = periodRange(period, monthKey(entries[0].date));
  const inRange = (d: string) => monthKey(d) >= range.from && monthKey(d) <= range.to;
  const cur = fuelPeriodStats(entries, range.from, range.to);
  const prev: FuelPeriodStats | undefined = range.previous ? fuelPeriodStats(entries, range.previous.from, range.previous.to) : undefined;
  const deltaLabel = period.startsWith('y') ? tr('από {0}', Number(period.slice(1)) - 1) : tr('από την προηγούμενη περίοδο');

  const pending = pendingKm(entries, vehicleId, '');
  const segOf = new Map<string, FuelSegment>();
  const topUps = new Set<string>();
  for (const s of segments) {
    segOf.set(s.entries[0].id, s);
    for (const e of s.entries.slice(1)) topUps.add(e.id);
  }

  const shownEntries = entries.filter((e) => period === 'all' || inRange(e.date));
  const shownSegs = segments.filter((s) => period === 'all' || inRange(s.start));
  const priceOption = lines(t, {
    categories: shownEntries.map((e) => shortDate(e.date)),
    format: (v) => tr('{0} €/λίτρο', num(v, 3)),
    axisFormat: (v) => num(v, 2),
    yMin: 'dataMin',
    series: [{ name: tr('Τιμή ανά λίτρο'), color, data: shownEntries.map((e) => e.pricePerLitre) }],
  });
  const consOption = lines(t, {
    categories: shownSegs.map((s) => shortDate(s.start)),
    format: (v) => tr('{0} λ./100 χλμ', num(v, 2)),
    axisFormat: (v) => num(v, 1),
    yMin: 'dataMin',
    refLine: cur.litresPer100 ? { value: cur.litresPer100, label: tr('μέσος όρος {0}', num(cur.litresPer100, 2)) } : undefined,
    series: [{ name: tr('Λίτρα ανά 100 χλμ'), color, data: shownSegs.map((s) => Math.round(s.litresPer100 * 100) / 100) }],
  });
  const monthly = fuelMonthly(entries, range.from, range.to);
  const monthCats = monthly.map((p) => monthLabel(p.month));
  const monthOption = columns(t, {
    categories: monthCats,
    format: (v) => eur(v),
    axisFormat: (v) => `${num(v)} €`,
    series: [{ name: tr('Κόστος'), color, data: monthly.map((p) => p.values.cost ?? 0) }],
  });
  const fillsOption = columns(t, {
    categories: monthCats,
    format: (v) => `${v} ${fillsWord(v)}`,
    axisFormat: intAxis,
    series: [{ name: tr('Γεμίσματα'), color, data: monthly.map((p) => p.values.fills ?? 0) }],
  });
  const kmMonthly = fuelKmMonthly(entries, range.from, range.to);
  const kmOption = columns(t, {
    categories: kmMonthly.map((p) => monthLabel(p.month)),
    coverage: kmMonthly.map((p) => p.coverage),
    format: (v) => tr('{0} χλμ', num(v)),
    axisFormat: (v) => num(v),
    series: [{ name: tr('Χιλιόμετρα'), color, data: kmMonthly.map((p) => Math.round(p.values.km ?? 0)) }],
  });
  const { brands, unnamed } = fuelBrands(shownEntries);
  const brandOption = hbars(t, { labels: brands.map((b) => b.name), values: brands.map((b) => b.fills), color, format: (v) => `${v} ${fillsWord(v)}` });
  const years = yearsOf(entries.map((e) => e.date)).sort();
  const yearly = years.map((y) => ({ year: y, s: fuelPeriodStats(entries, `${y}-01`, `${y}-12`) }));

  const remove = (e: FuelEntry) => {
    update((d) => {
      d.fuel = d.fuel.filter((x) => x.id !== e.id);
    });
    toast(tr('Διαγράφηκε το γέμισμα της {0}', formatDate(e.date)), { label: tr('Αναίρεση'), run: () => update((d) => void d.fuel.push(e)) });
  };

  const cols: Array<Column<FuelEntry>> = [
    { key: 'date', label: tr('Ημερομηνία'), render: (e) => formatDate(e.date), sort: (e) => e.date + e.createdAt },
    { key: 'station', label: tr('Πρατήριο'), render: (e) => <span title={e.notes}>{e.station ?? '—'}</span>, sort: (e) => e.station ?? '' },
    { key: 'litres', label: tr('Λίτρα'), num: true, render: (e) => num(e.litres, 2), sort: (e) => e.litres },
    { key: 'oct', label: tr('Οκτ.'), num: true, render: (e) => e.octane ?? '—', sort: (e) => e.octane ?? 0 },
    { key: 'price', label: tr('€/λίτρο'), num: true, render: (e) => num(e.pricePerLitre, 3), sort: (e) => e.pricePerLitre },
    {
      key: 'total',
      label: tr('Ποσό'),
      num: true,
      sort: (e) => e.total,
      render: (e) =>
        fuelMismatch(e) ? (
          <span title={tr('λίτρα × τιμή = {0}', eur(e.litres * e.pricePerLitre))} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <Badge tone="warn">{tr('έλεγχος')}</Badge>
            {eur(e.total)}
          </span>
        ) : (
          eur(e.total)
        ),
    },
    {
      key: 'km',
      label: tr('Χλμ'),
      num: true,
      sort: (e) => e.tripKm ?? 0,
      render: (e) =>
        e.tripKm ? num(e.tripKm, e.tripKm % 1 ? 1 : 0) : topUps.has(e.id) ? <Badge>{tr('συμπλήρωμα')}</Badge> : pending.some((p) => p.id === e.id) ? <Badge tone="info">{tr('σε εξέλιξη')}</Badge> : '—',
    },
    { key: 'l100', label: tr('λ./100 χλμ'), num: true, render: (e) => num(segOf.get(e.id)?.litresPer100, 2), sort: (e) => segOf.get(e.id)?.litresPer100 ?? 0 },
    { key: 'ekm', label: tr('€/χλμ'), num: true, render: (e) => num(segOf.get(e.id)?.costPerKm, 3), sort: (e) => segOf.get(e.id)?.costPerKm ?? 0 },
    {
      key: 'actions',
      label: '',
      width: 80,
      render: (e) => (
        <>
          <IconButton icon="edit" label={tr('Επεξεργασία')} onClick={() => setEditing({ entry: structuredClone(e), isNew: false })} />
          <IconButton icon="trash" label={tr('Διαγραφή')} danger onClick={() => remove(e)} />
        </>
      ),
    },
  ];

  const exportCsv = async () => {
    const csv = toCsv(
      [tr('Ημερομηνία'), tr('Πρατήριο'), tr('Λίτρα'), tr('Οκτάνια'), tr('€/λίτρο'), tr('Ποσό'), tr('Χλμ'), tr('Οδόμετρο'), tr('λ./100 χλμ'), tr('€/χλμ'), tr('Σημειώσεις')],
      entries.map((e) => [e.date, e.station, e.litres, e.octane, e.pricePerLitre, e.total, e.tripKm, e.odometerKm, segOf.get(e.id) ? Math.round(segOf.get(e.id)!.litresPer100 * 100) / 100 : undefined, segOf.get(e.id) ? Math.round(segOf.get(e.id)!.costPerKm * 1000) / 1000 : undefined, e.notes]),
    );
    if (await window.api.saveText(tr('καύσιμα-{0}.csv', vehicle?.name ?? ''), csv, 'CSV', ['csv'])) toast(tr('Εξήχθη το CSV'));
  };

  const mismatches = entries.filter(fuelMismatch);

  return (
    <div className="page">
      {head}
      {pending.length > 0 && (
        <Notice tone="info">
          {pending.length === 1
            ? tr('Το γέμισμα της {0} δεν έχει ακόμη χιλιόμετρα· συμπληρώνονται στο επόμενο γέμισμα.', formatDate(pending[0].date))
            : tr('{0} γεμίσματα (από {1}) περιμένουν χιλιόμετρα· συμπληρώνονται στο επόμενο γέμισμα.', pending.length, formatDate(pending[0].date))}
        </Notice>
      )}
      {mismatches.length > 0 && (
        <Notice tone="warn">
          {tr('Σε')} {mismatches.length === 1 ? tr('ένα γέμισμα') : tr('{0} γεμίσματα', mismatches.length)} {tr('τα λίτρα × τιμή δεν βγάζουν το ποσό (')}
          {mismatches
            .slice(0, 3)
            .map((m) => tr('{0}: {1} × {2} = {3}, γραμμένο {4}', formatDate(m.date), num(m.litres, 2), num(m.pricePerLitre, 3), eur(m.litres * m.pricePerLitre), eur(m.total)))
            .join('· ')}
          {tr('). Ελέγξτε την απόδειξη.')}
        </Notice>
      )}
      <div className="grid kpis">
        <Kpi
          label={tr('Κόστος · {0}', periodLabel(period))}
          value={eur(cur.cost, 0)}
          delta={rel(cur.cost, prev?.cost)}
          deltaLabel={deltaLabel}
          foot={<span>{cur.costPerMonth !== null ? tr('{0} τον μήνα · ', eur(cur.costPerMonth, 0)) : ''}{num(cur.litres)} {tr('λίτρα')}</span>}
        />
        <Kpi
          label={tr('Χιλιόμετρα ανά μήνα')}
          value={num(cur.kmPerMonth)}
          unit={tr('χλμ')}
          delta={rel(cur.kmPerMonth, prev?.kmPerMonth)}
          deltaLabel={deltaLabel}
          foot={<span>{num(cur.km)} {tr('χλμ στην περίοδο')}</span>}
        />
        <Kpi
          label={tr('Γεμίσματα ανά μήνα')}
          value={num(cur.fillsPerMonth, 1)}
          delta={rel(cur.fillsPerMonth, prev?.fillsPerMonth)}
          deltaLabel={deltaLabel}
          foot={
            <span>
              {cur.fills} {fillsWord(cur.fills)}
              {cur.daysBetweenFills !== null && tr(' · κάθε {0} ημέρες', num(cur.daysBetweenFills, 0))}
            </span>
          }
        />
        <Kpi
          label={tr('Κατανάλωση')}
          value={num(cur.litresPer100, 2)}
          unit={tr('λ./100 χλμ')}
          delta={rel(cur.litresPer100, prev?.litresPer100)}
          deltaLabel={deltaLabel}
          foot={cur.kmPerFill !== null ? <span>{num(cur.kmPerFill)} {tr('χλμ ανά γέμισμα')}</span> : undefined}
        />
        <Kpi
          label={tr('Κόστος ανά χλμ')}
          value={num(cur.costPerKm, 3)}
          unit={tr('€/χλμ')}
          delta={rel(cur.costPerKm, prev?.costPerKm)}
          deltaLabel={deltaLabel}
          foot={cur.costPerKm !== null ? <span>{eur(cur.costPerKm * 100)} {tr('τα 100 χλμ')}</span> : undefined}
        />
        <Kpi label={tr('Μέση τιμή')} value={num(cur.avgPrice, 3)} unit={tr('€/λίτρο')} delta={rel(cur.avgPrice, prev?.avgPrice)} deltaLabel={deltaLabel} />
      </div>
      <div className="grid two">
        <ChartCard
          title={tr('Τιμή ανά λίτρο')}
          sub={tr('Ανά γέμισμα')}
          option={priceOption}
          table={{ columns: [{ label: tr('Ημερομηνία') }, { label: tr('Πρατήριο') }, { label: tr('€/λίτρο'), num: true }], rows: shownEntries.map((e) => [formatDate(e.date), e.station ?? '', num(e.pricePerLitre, 3)]) }}
        />
        <ChartCard
          title={tr('Κατανάλωση')}
          sub={tr('Λίτρα ανά 100 χλμ, ανά γέμισμα (τα συμπληρώματα μετρούν μαζί με το προηγούμενο)')}
          option={consOption}
          table={{
            columns: [{ label: tr('Από') }, { label: tr('Χλμ'), num: true }, { label: tr('Λίτρα'), num: true }, { label: tr('λ./100'), num: true }, { label: tr('€/χλμ'), num: true }],
            rows: shownSegs.map((s) => [formatDate(s.start), num(s.km), num(s.litres, 2), num(s.litresPer100, 2), num(s.costPerKm, 3)]),
          }}
        />
      </div>
      <div className="grid two">
        <ChartCard
          title={tr('Χιλιόμετρα ανά μήνα')}
          sub={tr('Τα χλμ κάθε γεμίσματος μοιράζονται στις ημέρες ως το επόμενο· αχνές στήλες = μήνες χωρίς πλήρη στοιχεία')}
          option={kmOption}
          table={{
            columns: [{ label: tr('Μήνας') }, { label: tr('Χλμ'), num: true }, { label: tr('Χλμ/ημέρα'), num: true }],
            rows: kmMonthly.map((p) => [monthLabel(p.month), p.coverage > 0 ? num(p.values.km ?? 0) : '—', p.coverage > 0 ? num((p.values.km ?? 0) / (p.coverage * daysInMonth(p.month)), 1) : '—']),
          }}
        />
        <ChartCard
          title={tr('Κόστος ανά μήνα')}
          sub={tr('Με την ημερομηνία του γεμίσματος')}
          option={monthOption}
          table={{ columns: [{ label: tr('Μήνας') }, { label: tr('Λίτρα'), num: true }, { label: tr('Κόστος'), num: true }], rows: monthly.map((p) => [monthLabel(p.month), num(p.values.litres ?? 0, 2), eur(p.values.cost ?? 0)]) }}
        />
        <ChartCard
          title={tr('Γεμίσματα ανά μήνα')}
          sub={cur.daysBetweenFills !== null ? tr('Κατά μέσο όρο ένα γέμισμα κάθε {0} ημέρες', num(cur.daysBetweenFills, 0)) : undefined}
          option={fillsOption}
          table={{ columns: [{ label: tr('Μήνας') }, { label: tr('Γεμίσματα'), num: true }, { label: tr('Λίτρα'), num: true }], rows: monthly.map((p) => [monthLabel(p.month), num(p.values.fills ?? 0), num(p.values.litres ?? 0, 2)]) }}
        />
        {brands.length > 0 ? (
          <ChartCard
            title={tr('Πρατήρια')}
            sub={tr('Γεμίσματα ανά εταιρεία{0}', unnamed ? tr(' · {0} {1} χωρίς πρατήριο', unnamed, fillsWord(unnamed)) : '')}
            option={brandOption}
            table={{
              columns: [{ label: tr('Εταιρεία') }, { label: tr('Γεμίσματα'), num: true }, { label: tr('Λίτρα'), num: true }, { label: tr('€/λίτρο'), num: true }, { label: tr('Τελευταία φορά') }, { label: tr('Πρατήρια') }],
              rows: brands.map((b) => [b.name, num(b.fills), num(b.litres, 2), num(b.avgPrice, 3), formatDate(b.lastDate), b.stations.join(', ')]),
            }}
          />
        ) : (
          <Card title={tr('Πρατήρια')}>
            <EmptyState icon="fuel" title={tr('Δεν έχουν γραφτεί πρατήρια')}>
              {tr('Συμπληρώστε το πρατήριο στα γεμίσματα για να φαίνεται πού γεμίζετε συνήθως.')}
            </EmptyState>
          </Card>
        )}
      </div>
      <Card title={tr('Ανά έτος')} sub={tr('Χλμ μοιρασμένα στους μήνες· οι μέσοι όροι ανά μήνα μετρούν από το πρώτο γέμισμα ως σήμερα')} flush>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>{tr('Έτος')}</th>
                <th className="num">{tr('Γεμίσματα')}</th>
                <th className="num">{tr('Λίτρα')}</th>
                <th className="num">{tr('Χλμ')}</th>
                <th className="num">{tr('Κόστος')}</th>
                <th className="num">{tr('Χλμ/μήνα')}</th>
                <th className="num">{tr('Γεμ./μήνα')}</th>
                <th className="num">{tr('€/μήνα')}</th>
                <th className="num">{tr('λ./100 χλμ')}</th>
                <th className="num">{tr('€/χλμ')}</th>
                <th className="num">{tr('€/λίτρο')}</th>
              </tr>
            </thead>
            <tbody>
              {yearly.map(({ year, s }) => (
                <tr key={year}>
                  <td>{year}</td>
                  <td className="num">{s.fills}</td>
                  <td className="num">{num(s.litres)}</td>
                  <td className="num">{num(s.km)}</td>
                  <td className="num">{eur(s.cost, 0)}</td>
                  <td className="num">{num(s.kmPerMonth)}</td>
                  <td className="num">{num(s.fillsPerMonth, 1)}</td>
                  <td className="num">{s.costPerMonth !== null ? eur(s.costPerMonth, 0) : '—'}</td>
                  <td className="num">{num(s.litresPer100, 2)}</td>
                  <td className="num">{num(s.costPerKm, 3)}</td>
                  <td className="num">{num(s.avgPrice, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card
        title={tr('Γεμίσματα')}
        sub={tr('{0} γεμίσματα · {1}', shownEntries.length, periodLabel(period))}
        flush
        actions={
          <Button size="sm" icon="download" onClick={() => void exportCsv()}>
            CSV
          </Button>
        }
      >
        <DataTable rows={shownEntries} columns={cols} rowKey={(e) => e.id} initialSort={{ key: 'date', dir: 'desc' }} />
      </Card>
      {editor}
    </div>
  );
}

function FuelEditor({ entry, isNew, onClose }: { entry: FuelEdit; isNew: boolean; onClose: () => void }) {
  const { file, update } = useStore();
  const toast = useToast();
  const [value, setValue] = useState(entry);
  const [tried, setTried] = useState(false);
  const [totalAuto, setTotalAuto] = useState(isNew);
  const candidates = isNew ? pendingKm(file.fuel, value.vehicleId, value.date) : [];
  const [prevKm, setPrevKm] = useState<PrevKm>({ candidates, targetId: candidates[0]?.id });
  const pk: PrevKm = { ...prevKm, candidates, targetId: candidates.some((c) => c.id === prevKm.targetId) ? prevKm.targetId : candidates[0]?.id };
  const errors = tried ? validateFuel(value) : {};

  const save = () => {
    setTried(true);
    if (Object.keys(validateFuel(value)).length) return;
    const now = nowStamp();
    const saved: FuelEntry = { ...value, createdAt: value.createdAt ?? now, updatedAt: now };
    update((d) => {
      const i = d.fuel.findIndex((x) => x.id === saved.id);
      if (i >= 0) d.fuel[i] = saved;
      else d.fuel.push(saved);
      if (isNew && pk.km && pk.km > 0 && pk.targetId) {
        const t = d.fuel.find((x) => x.id === pk.targetId);
        if (t) {
          t.tripKm = pk.km;
          t.updatedAt = now;
        }
      }
    });
    toast(isNew ? tr('Προστέθηκε το γέμισμα') : tr('Αποθηκεύτηκαν οι αλλαγές'));
    onClose();
  };

  return (
    <Modal
      title={
        <>
          <IconTile icon="fuel" tone="fuel" size="sm" />
          {isNew ? tr('Νέο γέμισμα') : tr('Γέμισμα {0}', formatDate(entry.date))}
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
      <FuelForm value={value} onChange={setValue} errors={errors} totalAuto={totalAuto} setTotalAuto={setTotalAuto} isNew={isNew} prevKm={pk} setPrevKm={setPrevKm} />
    </Modal>
  );
}
