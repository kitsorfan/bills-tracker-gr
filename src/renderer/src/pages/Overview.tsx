import { useMemo, useState, type ReactNode } from 'react';
import { addDays, formatDate, monthKey, monthLabel, today } from '../../../core/dates';
import { nowStamp } from '../../../core/model';
import { overviewMonthly, type OverviewMode } from '../../../core/stats';
import type { Payment } from '../../../core/types';
import { columns } from '../charts';
import { PageTitle, PaymentBadge, PeriodPicker, shortPeriod, yearsOf } from '../components/common';
import { Button, Card, EmptyState, IconTile, Segmented, UTILITY, useToast } from '../components/ui';
import { ChartCard, Kpi } from '../components/widgets';
import { periodLabel, periodRange, useApp, type PageKey, type PeriodKey } from '../context';
import { eur, num } from '../format';
import { useStore } from '../store';
import { UTILITY_SLOT, UTILITY_STACK } from '../theme';
import { tr } from '../../../core/i18n';

const ORDER = UTILITY_STACK;
type Key = (typeof ORDER)[number];
type Row = ReturnType<typeof overviewMonthly>[number];

interface Unpaid {
  kind: Key;
  id: string;
  label: string;
  period: string;
  total: number;
  due?: string;
  payment: Payment;
}

export function Overview() {
  const { file, update } = useStore();
  const { theme: t, navigate, propertyId, vehicleId } = useApp();
  const toast = useToast();
  const [period, setPeriod] = useState<PeriodKey>('12m');
  const [mode, setMode] = useState<OverviewMode>('usage');

  const subs = useMemo(() => new Map(file.subscriptions.map((s) => [s.id, s])), [file.subscriptions]);
  const data = useMemo(() => {
    const internetSubs = new Set(file.subscriptions.filter((s) => s.kind === 'internet' && (!s.propertyId || s.propertyId === propertyId)).map((s) => s.id));
    const mobileSubs = new Set(file.subscriptions.filter((s) => s.kind === 'mobile').map((s) => s.id));
    return {
      electricity: file.electricity.filter((b) => b.propertyId === propertyId),
      water: file.water.filter((b) => b.propertyId === propertyId),
      fuel: file.fuel.filter((e) => e.vehicleId === vehicleId),
      internet: file.telecom.filter((b) => internetSubs.has(b.subscriptionId)),
      mobile: file.telecom.filter((b) => mobileSubs.has(b.subscriptionId)),
    };
  }, [file, propertyId, vehicleId]);

  // Only utilities with any data are shown; each keeps its own colour.
  const present = ORDER.filter((k) => data[k].length > 0);
  const datesOf: Record<Key, string[]> = {
    electricity: data.electricity.map((b) => b.periodStart),
    water: data.water.map((b) => b.periodStart),
    fuel: data.fuel.map((e) => e.date),
    internet: data.internet.map((b) => b.periodStart ?? b.issueDate),
    mobile: data.mobile.map((b) => b.periodStart ?? b.issueDate),
  };
  const allDates = ORDER.flatMap((k) => datesOf[k]).sort();
  const years = yearsOf(allDates);
  const range = periodRange(period, allDates[0] ? monthKey(allDates[0]) : undefined);
  const months = overviewMonthly(data, mode, range.from, range.to);
  const prevMonths = range.previous ? overviewMonthly(data, mode, range.previous.from, range.previous.to) : undefined;

  const total = (rows: Row[], key?: Key) => rows.reduce((a, r) => a + (key ? r[key] : ORDER.reduce((s, k) => s + r[k], 0)), 0);
  const rel = (cur: number, prev: number | undefined) => (prev && prev > 0 ? cur / prev - 1 : null);
  const deltaLabel = period.startsWith('y') ? tr('από {0}', Number(period.slice(1)) - 1) : tr('από την προηγούμενη περίοδο');
  const sum = total(months);
  // A utility is compared with the previous period only if its history covers all of it; otherwise
  // a newly tracked bill (say, the phone) would show up as a rise in spending.
  const firstMonthOf = (k: Key) => datesOf[k].reduce((a, d) => (monthKey(d) < a ? monthKey(d) : a), '9999-12');
  const comparable = present.filter((k) => range.previous && firstMonthOf(k) <= range.previous.from);
  const sumOf = (rows: Row[], keys: readonly Key[]) => keys.reduce((a, k) => a + total(rows, k), 0);
  const left = present.filter((k) => !comparable.includes(k));
  const totalDelta = prevMonths && comparable.length ? rel(sumOf(months, comparable), sumOf(prevMonths, comparable)) : null;
  const totalDeltaLabel = left.length && totalDelta !== null ? tr('{0}, χωρίς {1}', deltaLabel, left.map((k) => UTILITY[k].label).join(', ')) : deltaLabel;

  const option = columns(t, {
    categories: months.map((m) => monthLabel(m.month)),
    stacked: true,
    format: (v) => eur(v),
    axisFormat: (v) => `${num(v)} €`,
    series: present.map((k) => ({ name: UTILITY[k].label, color: t.series[UTILITY_SLOT[k]], data: months.map((m) => m[k]) })),
  });

  // Yearly totals (usage view), all years.
  const yearly = years.map((y) => {
    const rows = overviewMonthly(data, 'usage', `${y}-01`, `${y}-12`);
    return { year: y, values: present.map((k) => total(rows, k)), all: total(rows) };
  });

  const unpaid: Unpaid[] = [
    ...data.electricity
      .filter((b) => b.payment.status === 'unpaid')
      .map((b) => ({ kind: 'electricity' as const, id: b.id, label: tr('Ρεύμα · {0}', b.supplier), period: shortPeriod(b.periodStart, b.periodEnd), total: b.total, due: b.dueDate, payment: b.payment })),
    ...data.water
      .filter((b) => b.payment.status === 'unpaid')
      .map((b) => ({ kind: 'water' as const, id: b.id, label: tr('Νερό · {0}', b.supplier), period: shortPeriod(b.periodStart, b.periodEnd), total: b.total, due: b.dueDate, payment: b.payment })),
    ...(['internet', 'mobile'] as const).flatMap((k) =>
      data[k]
        .filter((b) => b.payment.status === 'unpaid')
        .map((b) => ({ kind: k, id: b.id, label: `${UTILITY[k].label} · ${subs.get(b.subscriptionId)?.provider ?? ''}`, period: monthLabel(monthKey(b.issueDate)), total: b.amount, due: b.dueDate, payment: b.payment })),
    ),
  ].sort((a, b) => ((a.due ?? '9') < (b.due ?? '9') ? -1 : 1));

  const markPaid = (kind: Key, id: string) => {
    update((d) => {
      const list = kind === 'electricity' ? d.electricity : kind === 'water' ? d.water : d.telecom;
      const b = (list as Array<{ id: string; payment: Payment; updatedAt: string }>).find((x) => x.id === id);
      if (b) {
        b.payment = { ...b.payment, status: 'paid', date: today() };
        b.updatedAt = nowStamp();
      }
    });
    toast(tr('Σημειώθηκε ως πληρωμένος'));
  };

  const latestBy = <T,>(items: T[], key: (x: T) => string) => [...items].sort((a, b) => (key(a) < key(b) ? 1 : -1))[0];
  const lastElec = latestBy(data.electricity, (b) => b.periodStart);
  const lastWater = latestBy(data.water, (b) => b.periodStart);
  const lastFuel = latestBy(data.fuel, (e) => e.date + e.createdAt);
  const lastNet = latestBy(data.internet, (b) => b.issueDate + b.createdAt);
  const lastMob = latestBy(data.mobile, (b) => b.issueDate + b.createdAt);

  const go = (page: PageKey, label: string) => (
    <button className="link" onClick={() => navigate(page)}>
      {label}
    </button>
  );

  if (!allDates.length)
    return (
      <div className="page">
        <div className="page-head">
          <PageTitle icon="overview" title={tr('Επισκόπηση')} />
        </div>
        <Card>
          <EmptyState icon="overview" title={tr('Δεν υπάρχουν ακόμη στοιχεία')}>
            {tr('Ξεκινήστε από το')} {go('electricity', tr('Ρεύμα'))} {tr('(εισαγωγή PDF), το')} {go('water', tr('Νερό'))}{tr(', τα')} {go('fuel', tr('Καύσιμα'))}{tr(', το')} {go('internet', tr('Ίντερνετ'))} {tr('ή το')}{' '}
            {go('mobile', tr('Κινητό'))}.
          </EmptyState>
        </Card>
      </div>
    );

  return (
    <div className="page">
      <div className="page-head">
        <PageTitle
          icon="overview"
          title={tr('Επισκόπηση')}
          sub={`${file.properties.find((p) => p.id === propertyId)?.name ?? ''} · ${file.vehicles.find((v) => v.id === vehicleId)?.name ?? ''}`}
        />
        <div className="toolbar">
          <Segmented
            label={tr('Τρόπος μέτρησης')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'usage', label: tr('Κατανάλωση') },
              { value: 'payments', label: tr('Πληρωμές') },
            ]}
          />
          <PeriodPicker value={period} onChange={setPeriod} years={years} />
        </div>
      </div>

      <div className="grid kpis">
        <Kpi
          icon={<IconTile icon="overview" size="sm" />}
          label={tr('Σύνολο · {0}', periodLabel(period))}
          value={eur(sum, 0)}
          delta={totalDelta}
          deltaLabel={totalDeltaLabel}
          foot={<span>{eur(sum / range.months, 0)} {tr('τον μήνα')}</span>}
        />
        {present.map((k) => {
          const v = total(months, k);
          return (
            <Kpi
              key={k}
              icon={<IconTile icon={UTILITY[k].icon} tone={UTILITY[k].tone} size="sm" />}
              label={UTILITY[k].label}
              value={eur(v, 0)}
              delta={prevMonths && comparable.includes(k) ? rel(v, total(prevMonths, k)) : null}
              deltaLabel={deltaLabel}
              foot={sum > 0 ? <span>{Math.round((v / sum) * 100)}{tr('% του συνόλου')}</span> : undefined}
            />
          );
        })}
      </div>

      <ChartCard
        tall
        title={tr('Έξοδα ανά μήνα')}
        sub={
          mode === 'usage'
            ? tr('Οι λογαριασμοί μοιράζονται στους μήνες που καλύπτουν· οι πιο πρόσφατοι μήνες μπορεί να μην έχουν ακόμη λογαριασμό')
            : tr('Το ποσό κάθε λογαριασμού στον μήνα έκδοσης, με εγγυήσεις και υπόλοιπα')
        }
        option={option}
        table={{
          columns: [{ label: tr('Μήνας') }, ...present.map((k) => ({ label: UTILITY[k].label, num: true })), { label: tr('Σύνολο'), num: true }],
          rows: months.map((m) => [monthLabel(m.month), ...present.map((k) => eur(m[k])), eur(ORDER.reduce((s, k) => s + m[k], 0))]),
        }}
      />

      <div className="grid two">
        <Card title={tr('Απλήρωτοι λογαριασμοί')} sub={unpaid.length ? `${unpaid.length} · ${eur(unpaid.reduce((a, u) => a + u.total, 0))}` : undefined}>
          {unpaid.length === 0 ? (
            <div className="muted">{tr('Όλοι οι λογαριασμοί είναι πληρωμένοι.')}</div>
          ) : (
            unpaid.map((u) => (
              <div className="list-row" key={u.id}>
                <div className="row-with-icon">
                  <IconTile icon={UTILITY[u.kind].icon} tone={UTILITY[u.kind].tone} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>
                      {u.label} · {eur(u.total)}
                    </div>
                    <div className="small muted" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      {u.period}
                      {u.due && <span>{tr('· λήξη')} {formatDate(u.due)}</span>}
                      <PaymentBadge payment={u.payment} due={u.due} />
                    </div>
                  </div>
                </div>
                <Button size="sm" icon="check" onClick={() => markPaid(u.kind, u.id)}>
                  {tr('Πληρώθηκε')}
                </Button>
              </div>
            ))
          )}
        </Card>

        <Card title={tr('Τελευταίες καταχωρίσεις')}>
          {lastElec && (
            <Latest kind="electricity" title={go('electricity', tr('Ρεύμα · {0}', lastElec.supplier))} detail={tr('{0} · επόμενη περίοδος από {1}', shortPeriod(lastElec.periodStart, lastElec.periodEnd), formatDate(lastElec.periodEnd))} value={eur(lastElec.total)} />
          )}
          {lastWater && (
            <Latest kind="water" title={go('water', tr('Νερό · {0}', lastWater.supplier))} detail={tr('{0} · επόμενη περίοδος από {1}', shortPeriod(lastWater.periodStart, lastWater.periodEnd), formatDate(addDays(lastWater.periodEnd, 1)))} value={eur(lastWater.total)} />
          )}
          {lastFuel && <Latest kind="fuel" title={go('fuel', tr('Γέμισμα · {0}', lastFuel.station ?? ''))} detail={tr('{0} · {1} λίτρα', formatDate(lastFuel.date), num(lastFuel.litres, 2))} value={eur(lastFuel.total)} />}
          {lastNet && (
            <Latest kind="internet" title={go('internet', tr('Ίντερνετ · {0}', subs.get(lastNet.subscriptionId)?.provider ?? ''))} detail={tr('{0} · έκδοση {1}', monthLabel(monthKey(lastNet.issueDate)), formatDate(lastNet.issueDate))} value={eur(lastNet.amount)} />
          )}
          {lastMob && (
            <Latest kind="mobile" title={go('mobile', tr('Κινητό · {0}', subs.get(lastMob.subscriptionId)?.provider ?? ''))} detail={tr('{0} · έκδοση {1}', monthLabel(monthKey(lastMob.issueDate)), formatDate(lastMob.issueDate))} value={eur(lastMob.amount)} />
          )}
        </Card>
      </div>

      <Card title={tr('Ανά έτος')} sub={tr('Λογαριασμοί μοιρασμένοι στους μήνες που καλύπτουν')} flush>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>{tr('Έτος')}</th>
                {present.map((k) => (
                  <th key={k} className="num">
                    {UTILITY[k].label}
                  </th>
                ))}
                <th className="num">{tr('Σύνολο')}</th>
              </tr>
            </thead>
            <tbody>
              {yearly.map((y) => (
                <tr key={y.year}>
                  <td>{y.year}</td>
                  {y.values.map((v, i) => (
                    <td key={present[i]} className="num">
                      {eur(v, 0)}
                    </td>
                  ))}
                  <td className="num" style={{ fontWeight: 600 }}>
                    {eur(y.all, 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function Latest({ kind, title, detail, value }: { kind: Key; title: ReactNode; detail: string; value: string }) {
  return (
    <div className="list-row">
      <div className="row-with-icon">
        <IconTile icon={UTILITY[kind].icon} tone={UTILITY[kind].tone} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{title}</div>
          <div className="small muted">{detail}</div>
        </div>
      </div>
      <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{value}</span>
    </div>
  );
}
