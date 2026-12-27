import { useMemo, useState } from 'react';
import { formatDate, monthKey, monthLabel, today } from '../../../core/dates';
import { newId } from '../../../core/model';
import { telecomMonthly } from '../../../core/stats';
import type { Subscription, TelecomBill, TelecomKind } from '../../../core/types';
import { columns } from '../charts';
import { PageTitle, PaymentBadge, PeriodPicker, shortPeriod, toCsv, yearsOf } from '../components/common';
import { Badge, Button, Card, EmptyState, Icon, IconButton, IconTile, Notice, UTILITY, useToast } from '../components/ui';
import { ChartCard, DataTable, Kpi, type Column } from '../components/widgets';
import { periodLabel, periodRange, useApp, type PeriodKey } from '../context';
import { FillMonthsDialog, lastBillOf, nextTelecomBill, SubscriptionEditor, TelecomBillEditor, type TelecomEdit } from '../forms/TelecomForms';
import { eur, num } from '../format';
import { useStore } from '../store';
import { UTILITY_SLOT } from '../theme';
import { tr } from '../../../core/i18n';

const TEXT: Record<TelecomKind, { sub: string; add: string; empty: string; emptyBody: string }> = {
  internet: {
    sub: tr('Σύνδεση ίντερνετ του σπιτιού'),
    add: tr('Νέα σύνδεση'),
    empty: tr('Δεν υπάρχει σύνδεση ίντερνετ'),
    emptyBody: tr('Προσθέστε τη σύνδεση (πάροχος, πρόγραμμα, μηνιαίο ποσό) και μετά καταχωρίστε τους λογαριασμούς, ή συμπληρώστε μαζικά τους προηγούμενους μήνες.'),
  },
  mobile: {
    sub: tr('Λογαριασμοί κινητού'),
    add: tr('Νέα γραμμή'),
    empty: tr('Δεν υπάρχει γραμμή κινητού'),
    emptyBody: tr('Προσθέστε τη γραμμή (πάροχος, πρόγραμμα, μηνιαίο ποσό) και μετά καταχωρίστε τους λογαριασμούς, ή συμπληρώστε μαζικά τους προηγούμενους μήνες.'),
  },
};

function newSubscription(kind: TelecomKind, propertyId: string, propertyName?: string): Subscription {
  return {
    id: newId(),
    kind,
    name: kind === 'internet' ? tr('Ίντερνετ{0}', propertyName ? ` · ${propertyName}` : '') : tr('Κινητό'),
    provider: '',
    propertyId: kind === 'internet' ? propertyId || undefined : undefined,
  };
}

/** Fixed-price bills: the fiber line of the house, or the mobile phone. */
export function Telecom({ kind }: { kind: TelecomKind }) {
  const { file, update } = useStore();
  const { theme: t, propertyId } = useApp();
  const toast = useToast();
  const meta = UTILITY[kind];
  const text = TEXT[kind];
  const [period, setPeriod] = useState<PeriodKey>('12m');
  const [editSub, setEditSub] = useState<Subscription | null>(null);
  const [editBill, setEditBill] = useState<{ bill: TelecomEdit; isNew: boolean } | null>(null);
  const [fill, setFill] = useState<Subscription | null>(null);

  const property = file.properties.find((p) => p.id === propertyId);
  const subs = useMemo(
    () => file.subscriptions.filter((s) => s.kind === kind && (kind === 'mobile' || !s.propertyId || s.propertyId === propertyId)),
    [file.subscriptions, kind, propertyId],
  );
  const active = subs.filter((s) => !s.archived);
  const subById = new Map(subs.map((s) => [s.id, s]));
  const bills = useMemo(() => file.telecom.filter((b) => subById.has(b.subscriptionId)), [file.telecom, subs]); // eslint-disable-line react-hooks/exhaustive-deps
  const color = t.series[UTILITY_SLOT[kind]];

  const addBill = (s: Subscription) => setEditBill({ bill: nextTelecomBill(s, lastBillOf(file.telecom, s.id)), isNew: true });

  const head = (
    <div className="page-head">
      <PageTitle
        icon={meta.icon}
        tone={meta.tone}
        title={meta.label}
        sub={active.length ? active.map((s) => [s.provider, s.plan, s.monthlyAmount !== undefined ? tr('{0}/μήνα', eur(s.monthlyAmount)) : ''].filter(Boolean).join(' · ')).join(' | ') : text.sub}
      />
      <div className="toolbar">
        {bills.length > 0 && <PeriodPicker value={period} onChange={setPeriod} years={yearsOf(bills.map((b) => b.issueDate))} />}
        <Button icon="plus" onClick={() => setEditSub(newSubscription(kind, propertyId, property?.name))}>
          {text.add}
        </Button>
        {active.length > 0 && (
          <Button icon="plus" variant="primary" onClick={() => addBill(active[0])}>
            {tr('Νέος λογαριασμός')}
          </Button>
        )}
      </div>
    </div>
  );
  const dialogs = (
    <>
      {editSub && <SubscriptionEditor value={editSub} onClose={() => setEditSub(null)} />}
      {editBill && <TelecomBillEditor {...editBill} onClose={() => setEditBill(null)} />}
      {fill && <FillMonthsDialog sub={fill} onClose={() => setFill(null)} />}
    </>
  );

  if (!subs.length)
    return (
      <div className="page">
        {head}
        <Card>
          <EmptyState icon={meta.icon} title={text.empty}>
            <div style={{ maxWidth: 520 }}>{text.emptyBody}</div>
            <Button variant="primary" icon="plus" onClick={() => setEditSub(newSubscription(kind, propertyId, property?.name))}>
              {text.add}
            </Button>
          </EmptyState>
        </Card>
        {dialogs}
      </div>
    );

  // ---- reminders: a connection whose bill for this month is not in yet
  const now = today();
  const thisMonth = monthKey(now);
  const reminders = active
    .map((s) => {
      const last = lastBillOf(file.telecom, s.id);
      if (!last) return { s, last, missing: 0 };
      // The latest month whose bill should be here by now.
      const expectedDay = s.billingDay ?? Number(last.issueDate.slice(8, 10));
      const dueMonth = Number(now.slice(8, 10)) >= expectedDay ? thisMonth : prevMonth(thisMonth);
      const missing = monthsBetween(monthKey(last.issueDate), dueMonth);
      return missing > 0 ? { s, last, missing } : null;
    })
    .filter(Boolean) as Array<{ s: Subscription; last?: TelecomBill; missing: number }>;

  // ---- numbers
  const firstMonth = bills.length ? monthKey([...bills].sort((a, b) => (a.issueDate < b.issueDate ? -1 : 1))[0].issueDate) : undefined;
  const range = periodRange(period, firstMonth);
  const multi = subs.length > 1;
  const monthly = telecomMonthly(bills, range.from, range.to, (b) => b.subscriptionId);
  const prev = range.previous ? telecomMonthly(bills, range.previous.from, range.previous.to) : undefined;
  const cost = monthly.reduce((a, p) => a + (p.values.cost ?? 0), 0);
  const prevCost = prev?.reduce((a, p) => a + (p.values.cost ?? 0), 0);
  const billedMonths = monthly.filter((p) => (p.values.cost ?? 0) > 0).length;
  const inRange = (b: TelecomBill) => period === 'all' || (monthKey(b.issueDate) >= range.from && monthKey(b.issueDate) <= range.to);
  const shown = bills.filter(inRange);
  const unpaid = bills.filter((b) => b.payment.status === 'unpaid');
  const latest = [...bills].sort((a, b) => (a.issueDate + a.createdAt < b.issueDate + b.createdAt ? 1 : -1))[0];
  const deltaLabel = period.startsWith('y') ? tr('από {0}', Number(period.slice(1)) - 1) : tr('από την προηγούμενη περίοδο');

  const option = columns(t, {
    categories: monthly.map((p) => monthLabel(p.month)),
    stacked: multi,
    format: (v) => eur(v),
    axisFormat: (v) => `${num(v)} €`,
    series: multi
      ? subs.map((s, i) => ({ name: s.name, color: t.series[(UTILITY_SLOT[kind] + i) % 8], data: monthly.map((p) => p.values[s.id] ?? 0) }))
      : [{ name: tr('Κόστος'), color, data: monthly.map((p) => p.values.cost ?? 0) }],
  });

  const remove = (b: TelecomBill) => {
    update((d) => {
      d.telecom = d.telecom.filter((x) => x.id !== b.id);
    });
    toast(tr('Διαγράφηκε ο λογαριασμός {0}', monthLabel(monthKey(b.issueDate))), { label: tr('Αναίρεση'), run: () => update((d) => void d.telecom.push(b)) });
  };

  const cols: Array<Column<TelecomBill>> = [
    { key: 'issue', label: tr('Έκδοση'), render: (b) => formatDate(b.issueDate), sort: (b) => b.issueDate + b.createdAt },
    ...(multi ? [{ key: 'sub', label: tr('Σύνδεση'), render: (b: TelecomBill) => subById.get(b.subscriptionId)?.name ?? '—', sort: (b: TelecomBill) => subById.get(b.subscriptionId)?.name ?? '' }] : []),
    { key: 'month', label: tr('Μήνας'), render: (b) => monthLabel(monthKey(b.issueDate)), sort: (b) => b.issueDate },
    { key: 'period', label: tr('Περίοδος'), render: (b) => (b.periodStart && b.periodEnd ? shortPeriod(b.periodStart, b.periodEnd) : '—'), sort: (b) => b.periodStart ?? '' },
    { key: 'due', label: tr('Λήξη πληρωμής'), render: (b) => (b.dueDate ? formatDate(b.dueDate) : '—'), sort: (b) => b.dueDate ?? '' },
    {
      key: 'amount',
      label: tr('Ποσό'),
      num: true,
      sort: (b) => b.amount,
      render: (b) => {
        const usual = subById.get(b.subscriptionId)?.monthlyAmount;
        const odd = usual !== undefined && Math.abs(usual - b.amount) > 0.005;
        return (
          <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }} title={odd ? tr('συνήθως {0}', eur(usual)) : undefined}>
            {odd && <Badge tone={b.amount > usual! ? 'warn' : 'info'}>{b.amount > usual! ? `+${num(b.amount - usual!, 2)}` : `−${num(usual! - b.amount, 2)}`}</Badge>}
            {eur(b.amount)}
          </span>
        );
      },
    },
    { key: 'status', label: tr('Πληρωμή'), render: (b) => <PaymentBadge payment={b.payment} due={b.dueDate} />, sort: (b) => b.payment.status },
    { key: 'notes', label: '', width: 30, render: (b) => (b.notes ? <span title={b.notes}><Icon name="info" size={14} /></span> : null) },
    {
      key: 'actions',
      label: '',
      width: 80,
      render: (b) => (
        <>
          <IconButton icon="edit" label={tr('Επεξεργασία')} onClick={() => setEditBill({ bill: structuredClone(b), isNew: false })} />
          <IconButton icon="trash" label={tr('Διαγραφή')} danger onClick={() => remove(b)} />
        </>
      ),
    },
  ];

  const exportCsv = async () => {
    const csv = toCsv(
      [tr('Σύνδεση'), tr('Πάροχος'), tr('Έκδοση'), tr('Λήξη πληρωμής'), tr('Περίοδος από'), tr('Περίοδος έως'), tr('Ποσό'), tr('Πληρωμή'), tr('Ημ. πληρωμής'), tr('Σημειώσεις')],
      [...bills]
        .sort((a, b) => (a.issueDate < b.issueDate ? -1 : 1))
        .map((b) => {
          const s = subById.get(b.subscriptionId);
          return [s?.name, s?.provider, b.issueDate, b.dueDate, b.periodStart, b.periodEnd, b.amount, b.payment.status, b.payment.date, b.notes];
        }),
    );
    if (await window.api.saveText(`${meta.label.toLowerCase()}.csv`, csv, 'CSV', ['csv'])) toast(tr('Εξήχθη το CSV'));
  };

  return (
    <div className="page">
      {head}

      {reminders.map(({ s, last, missing }) => (
        <Notice key={s.id} tone="info" icon="calendar">
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <span>
              {last
                ? missing > 1
                  ? tr('{0}: λείπουν {1} μήνες (ο τελευταίος λογαριασμός είναι του {2}).', s.name, missing, monthLabel(monthKey(last.issueDate)))
                  : tr('{0}: δεν έχει καταχωριστεί ακόμη ο λογαριασμός του {1}.', s.name, monthLabel(monthKey(nextTelecomBill(s, last).issueDate)))
                : tr('{0}: δεν υπάρχουν ακόμη λογαριασμοί.', s.name)}
            </span>
            <span className="toolbar">
              {(!last || missing > 1) && (
                <Button size="sm" icon="calendar" onClick={() => setFill(s)}>
                  {tr('Συμπλήρωση μηνών')}
                </Button>
              )}
              <Button size="sm" icon="plus" onClick={() => addBill(s)}>
                {tr('Προσθήκη λογαριασμού')}
              </Button>
            </span>
          </div>
        </Notice>
      ))}

      <div className="grid kpis">
        <Kpi label={tr('Κόστος · {0}', periodLabel(period))} value={eur(cost, 0)} delta={prevCost ? cost / prevCost - 1 : null} deltaLabel={deltaLabel} />
        <Kpi label={tr('Μέσος όρος ανά μήνα')} value={eur(billedMonths ? cost / billedMonths : null)} foot={<span>{tr('{0} μήνες με λογαριασμό', billedMonths)}</span>} />
        {latest && (
          <Kpi
            label={tr('Τελευταίος λογαριασμός')}
            value={eur(latest.amount)}
            foot={
              <span>
                {subById.get(latest.subscriptionId)?.provider} · {formatDate(latest.issueDate)}
              </span>
            }
          />
        )}
        <Kpi label={tr('Απλήρωτοι')} value={String(unpaid.length)} foot={unpaid.length ? <span>{eur(unpaid.reduce((a, b) => a + b.amount, 0))}</span> : <span>{tr('όλα πληρωμένα')}</span>} />
      </div>

      <div className="grid two">
        <Card title={kind === 'internet' ? tr('Συνδέσεις') : tr('Γραμμές')} flush>
          <div style={{ padding: '0 18px' }}>
            {subs.map((s) => {
              const n = bills.filter((b) => b.subscriptionId === s.id).length;
              return (
                <div className="list-row" key={s.id}>
                  <div className="row-with-icon">
                    <IconTile icon={meta.icon} tone={s.archived ? 'neutral' : meta.tone} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {s.name}
                        {s.autopay && <Badge tone="good">{tr('αυτόματη πληρωμή')}</Badge>}
                        {s.archived && <Badge>{tr('έκλεισε')}</Badge>}
                      </div>
                      <div className="small muted">
                        {[s.provider, s.plan, s.phoneNumber, s.monthlyAmount !== undefined && tr('{0}/μήνα', eur(s.monthlyAmount)), s.billingDay && tr('έκδοση στις {0}', s.billingDay)].filter(Boolean).join(' · ')}
                      </div>
                      <div className="small muted">{tr('{0} λογαριασμοί', n)}</div>
                    </div>
                  </div>
                  <div className="toolbar">
                    {!s.archived && (
                      <Button size="sm" icon="calendar" variant="ghost" onClick={() => setFill(s)}>
                        {tr('Μήνες')}
                      </Button>
                    )}
                    <IconButton icon="edit" label={tr('Επεξεργασία σύνδεσης')} onClick={() => setEditSub(structuredClone(s))} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
        <ChartCard
          title={tr('Κόστος ανά μήνα')}
          sub={tr('Λογαριασμοί με περίοδο μοιράζονται στους μήνες της· χωρίς περίοδο μετρούν στον μήνα έκδοσης')}
          option={option}
          table={{
            columns: [{ label: tr('Μήνας') }, ...(multi ? subs.map((s) => ({ label: s.name, num: true })) : []), { label: tr('Σύνολο'), num: true }],
            rows: monthly.map((p) => [monthLabel(p.month), ...(multi ? subs.map((s) => eur(p.values[s.id] ?? 0)) : []), eur(p.values.cost ?? 0)]),
          }}
        />
      </div>

      <Card
        title={tr('Λογαριασμοί')}
        sub={tr('{0} λογαριασμοί · {1}', shown.length, periodLabel(period))}
        flush
        actions={
          <Button size="sm" icon="download" onClick={() => void exportCsv()} disabled={!bills.length}>
            CSV
          </Button>
        }
      >
        <DataTable
          rows={shown}
          columns={cols}
          rowKey={(b) => b.id}
          initialSort={{ key: 'issue', dir: 'desc' }}
          empty={<div className="empty">{tr('Δεν υπάρχουν λογαριασμοί σε αυτή την περίοδο.')}</div>}
        />
      </Card>
      {dialogs}
    </div>
  );
}

function prevMonth(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
}

/** Months after `a` up to and including `b`. */
function monthsBetween(a: string, b: string): number {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (yb - ya) * 12 + (mb - ma);
}
