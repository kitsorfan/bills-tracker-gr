import { useMemo, useState } from 'react';
import { addDays, addMonths, daysBetween, daysInMonth, monthKey, monthLabel, monthRange, today } from '../../../core/dates';
import { newId, nowStamp, round2 } from '../../../core/model';
import type { Subscription, TelecomBill, TelecomKind } from '../../../core/types';
import { Button, Checkbox, DateField, Field, IconTile, Modal, Notice, NumberField, SelectField, TextField, UTILITY, useToast } from '../components/ui';
import { eur } from '../format';
import { useStore } from '../store';
import { PAYMENT_OPTIONS } from './ElectricityForm';
import { tr } from '../../../core/i18n';

export type TelecomEdit = Omit<TelecomBill, 'createdAt' | 'updatedAt'> & { createdAt?: string; updatedAt?: string };

const PROVIDERS: Record<TelecomKind, string[]> = {
  internet: ['Cosmote', 'Vodafone', 'Nova', 'Inalan'],
  mobile: ['Cosmote', 'Vodafone', 'Nova'],
};

/** The same day of the month, n months later (clamped to the month's length). */
function shiftMonths(date: string, n: number, day?: number): string {
  const m = addMonths(monthKey(date), n);
  const d = Math.min(day ?? Number(date.slice(8, 10)), daysInMonth(m));
  return `${m}-${String(d).padStart(2, '0')}`;
}

export function lastBillOf(bills: TelecomBill[], subscriptionId: string): TelecomBill | undefined {
  return bills.filter((b) => b.subscriptionId === subscriptionId).sort((a, b) => (a.issueDate + a.createdAt < b.issueDate + b.createdAt ? 1 : -1))[0];
}

/** Next month's bill, prefilled from the connection and the previous bill. */
export function nextTelecomBill(sub: Subscription, last: TelecomBill | undefined): TelecomEdit {
  const issueDate = last ? shiftMonths(last.issueDate, 1, sub.billingDay) : sub.billingDay ? shiftMonths(today(), 0, sub.billingDay) : today();
  const dueDate = last?.dueDate ? addDays(issueDate, daysBetween(last.issueDate, last.dueDate)) : undefined;
  let periodStart: string | undefined;
  let periodEnd: string | undefined;
  if (last?.periodStart && last.periodEnd) {
    periodStart = addDays(last.periodEnd, 1);
    periodEnd = addDays(shiftMonths(periodStart, 1), -1);
  }
  return {
    id: newId(),
    subscriptionId: sub.id,
    issueDate,
    dueDate,
    periodStart,
    periodEnd,
    amount: sub.monthlyAmount ?? last?.amount ?? 0,
    payment: sub.autopay ? { status: 'paid', date: dueDate ?? issueDate, note: tr('αυτόματη πληρωμή') } : { status: 'unpaid' },
    source: { kind: 'manual' },
  };
}

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

export function SubscriptionEditor({ value, onClose }: { value: Subscription; onClose: () => void }) {
  const { file, update } = useStore();
  const toast = useToast();
  const [s, setS] = useState(value);
  const [tried, setTried] = useState(false);
  const meta = UTILITY[s.kind];
  const isNew = !file.subscriptions.some((x) => x.id === s.id);
  const billCount = file.telecom.filter((b) => b.subscriptionId === s.id).length;
  const set = <K extends keyof Subscription>(k: K, v: Subscription[K]) => setS({ ...s, [k]: v });
  const providers = [...new Set([...PROVIDERS[s.kind], ...file.subscriptions.map((x) => x.provider).filter(Boolean)])].sort();
  const errors = tried ? { name: s.name.trim() ? undefined : tr('Δώστε ένα όνομα.'), provider: s.provider.trim() ? undefined : tr('Συμπληρώστε τον πάροχο.') } : {};

  const save = () => {
    setTried(true);
    if (!s.name.trim() || !s.provider.trim()) return;
    update((d) => {
      const i = d.subscriptions.findIndex((x) => x.id === s.id);
      if (i >= 0) d.subscriptions[i] = s;
      else d.subscriptions.push(s);
    });
    toast(isNew ? tr('Προστέθηκε η σύνδεση') : tr('Αποθηκεύτηκαν οι αλλαγές'));
    onClose();
  };
  const remove = () => {
    update((d) => {
      d.subscriptions = d.subscriptions.filter((x) => x.id !== s.id);
    });
    toast(tr('Διαγράφηκε η σύνδεση'));
    onClose();
  };

  return (
    <Modal
      narrow
      title={
        <>
          <IconTile icon={meta.icon} tone={meta.tone} size="sm" />
          {isNew ? (s.kind === 'internet' ? tr('Νέα σύνδεση ίντερνετ') : tr('Νέα γραμμή κινητού')) : s.name}
        </>
      }
      onClose={onClose}
      footer={
        <>
          {!isNew && billCount === 0 && (
            <Button variant="ghost" icon="trash" className="spacer" onClick={remove}>
              {tr('Διαγραφή')}
            </Button>
          )}
          <Button onClick={onClose}>{tr('Άκυρο')}</Button>
          <Button variant="primary" onClick={save}>
            {tr('Αποθήκευση')}
          </Button>
        </>
      }
    >
      <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <TextField className="span2" label={tr('Όνομα')} value={s.name} onChange={(v) => set('name', v)} error={errors.name} />
        <TextField label={tr('Πάροχος')} value={s.provider} onChange={(v) => set('provider', v)} list="telecom-providers" error={errors.provider} />
        <datalist id="telecom-providers">
          {providers.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <TextField label={tr('Πρόγραμμα')} value={s.plan} onChange={(v) => set('plan', v || undefined)} placeholder={s.kind === 'internet' ? tr('π.χ. Fiber 200') : tr('π.χ. Unlimited')} />
        <NumberField label={tr('Μηνιαίο ποσό (€)')} value={s.monthlyAmount} onChange={(v) => set('monthlyAmount', v)} digits={2} hint={tr('συμπληρώνεται σε κάθε νέο λογαριασμό')} />
        <NumberField
          label={tr('Ημέρα έκδοσης')}
          value={s.billingDay}
          onChange={(v) => set('billingDay', v && v >= 1 && v <= 31 ? Math.round(v) : undefined)}
          digits={0}
          hint={tr('ημέρα του μήνα (1–31)')}
        />
        {s.kind === 'internet' && file.properties.length > 0 && (
          <SelectField
            label={tr('Ακίνητο')}
            value={s.propertyId ?? ''}
            options={[{ value: '', label: '—' }, ...file.properties.map((p) => ({ value: p.id, label: p.name }))]}
            onChange={(v) => set('propertyId', v || undefined)}
          />
        )}
        {s.kind === 'mobile' && <TextField label={tr('Αριθμός')} value={s.phoneNumber} onChange={(v) => set('phoneNumber', v || undefined)} />}
        <TextField label={tr('Αρ. λογαριασμού / σύμβασης')} value={s.accountNo} onChange={(v) => set('accountNo', v || undefined)} />
        <div className="span2">
          <Checkbox checked={!!s.autopay} onChange={(v) => set('autopay', v || undefined)} label={tr('Πληρώνεται αυτόματα (πάγια εντολή ή κάρτα): οι νέοι λογαριασμοί σημειώνονται ως πληρωμένοι')} />
        </div>
        <Field label={tr('Σημειώσεις')} className="span2">
          <textarea className="textarea" value={s.notes ?? ''} onChange={(e) => set('notes', e.target.value || undefined)} />
        </Field>
        {!isNew && (
          <div className="span2">
            <Checkbox checked={!!s.archived} onChange={(v) => set('archived', v || undefined)} label={tr('Έκλεισε (παραμένει στο ιστορικό, χωρίς υπενθυμίσεις)')} />
          </div>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Bill
// ---------------------------------------------------------------------------

export function validateTelecom(b: TelecomEdit): Record<string, string> {
  const e: Record<string, string> = {};
  if (!b.issueDate) e.issueDate = tr('Συμπληρώστε την ημερομηνία έκδοσης.');
  if (!(b.amount > 0) && b.amount !== 0) e.amount = tr('Συμπληρώστε το ποσό.');
  if ((b.periodStart && !b.periodEnd) || (!b.periodStart && b.periodEnd)) e.periodEnd = tr('Συμπληρώστε και τις δύο ημερομηνίες ή καμία.');
  if (b.periodStart && b.periodEnd && b.periodEnd < b.periodStart) e.periodEnd = tr('Η λήξη πρέπει να είναι μετά την έναρξη.');
  return e;
}

export function TelecomBillEditor({ bill, isNew, onClose }: { bill: TelecomEdit; isNew: boolean; onClose: () => void }) {
  const { file, update } = useStore();
  const toast = useToast();
  const [b, setB] = useState(bill);
  const [tried, setTried] = useState(false);
  const sub = file.subscriptions.find((s) => s.id === b.subscriptionId);
  const kind = sub?.kind ?? 'internet';
  const meta = UTILITY[kind];
  const siblings = file.subscriptions.filter((s) => s.kind === kind);
  const errors = tried ? validateTelecom(b) : {};
  const set = <K extends keyof TelecomEdit>(k: K, v: TelecomEdit[K]) => setB({ ...b, [k]: v });
  const usual = sub?.monthlyAmount;

  const save = () => {
    setTried(true);
    if (Object.keys(validateTelecom(b)).length) return;
    const now = nowStamp();
    const saved: TelecomBill = { ...b, amount: round2(b.amount), createdAt: b.createdAt ?? now, updatedAt: now };
    update((d) => {
      const i = d.telecom.findIndex((x) => x.id === saved.id);
      if (i >= 0) d.telecom[i] = saved;
      else d.telecom.push(saved);
    });
    toast(isNew ? tr('Προστέθηκε ο λογαριασμός') : tr('Αποθηκεύτηκαν οι αλλαγές'));
    onClose();
  };

  return (
    <Modal
      narrow
      title={
        <>
          <IconTile icon={meta.icon} tone={meta.tone} size="sm" />
          {isNew ? tr('Νέος λογαριασμός · {0}', sub?.name ?? meta.label) : tr('Λογαριασμός {0} · {1}', sub?.provider ?? '', monthLabel(monthKey(b.issueDate || today())))}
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
      <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        {siblings.length > 1 && (
          <SelectField className="span2" label={tr('Σύνδεση')} value={b.subscriptionId} options={siblings.map((s) => ({ value: s.id, label: `${s.name} · ${s.provider}` }))} onChange={(v) => set('subscriptionId', v)} />
        )}
        <DateField label={tr('Ημερομηνία έκδοσης')} value={b.issueDate} onChange={(v) => set('issueDate', v ?? '')} error={errors.issueDate} />
        <DateField label={tr('Λήξη προθεσμίας πληρωμής')} value={b.dueDate} onChange={(v) => set('dueDate', v)} />
        <NumberField
          label={tr('Ποσό (€)')}
          value={b.amount}
          onChange={(v) => set('amount', v ?? 0)}
          digits={2}
          error={errors.amount}
          hint={usual !== undefined && Math.abs(usual - b.amount) > 0.005 ? tr('το συνηθισμένο είναι {0}', eur(usual)) : undefined}
        />
        <div />
        <DateField label={tr('Περίοδος από')} value={b.periodStart} onChange={(v) => set('periodStart', v)} hint={tr('προαιρετικό')} />
        <DateField label={tr('Περίοδος έως (και)')} value={b.periodEnd} onChange={(v) => set('periodEnd', v)} error={errors.periodEnd} />
        <SelectField label={tr('Πληρωμή')} value={b.payment.status} options={PAYMENT_OPTIONS} onChange={(v) => set('payment', { ...b.payment, status: v })} />
        <DateField label={tr('Ημερομηνία πληρωμής')} value={b.payment.date} onChange={(v) => set('payment', { ...b.payment, date: v })} />
        <Field label={tr('Σημειώσεις')} className="span2">
          <textarea className="textarea" value={b.notes ?? ''} onChange={(e) => set('notes', e.target.value || undefined)} placeholder={tr('π.χ. χρέωση περιαγωγής, αλλαγή προγράμματος')} />
        </Field>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Fill in a range of months at once
// ---------------------------------------------------------------------------

export function FillMonthsDialog({ sub, onClose }: { sub: Subscription; onClose: () => void }) {
  const { file, update } = useStore();
  const toast = useToast();
  const meta = UTILITY[sub.kind];
  const bills = file.telecom.filter((b) => b.subscriptionId === sub.id);
  const last = lastBillOf(file.telecom, sub.id);
  const thisMonth = monthKey(today());
  const [from, setFrom] = useState(last ? addMonths(monthKey(last.issueDate), 1) : addMonths(thisMonth, -11));
  const [to, setTo] = useState(thisMonth);
  const [amount, setAmount] = useState<number | undefined>(sub.monthlyAmount ?? last?.amount);
  const [day, setDay] = useState<number | undefined>(sub.billingDay ?? (last ? Number(last.issueDate.slice(8, 10)) : 1));
  const [paid, setPaid] = useState(true);

  const have = useMemo(() => new Set(bills.map((b) => monthKey(b.issueDate))), [bills]);
  const months = from && to && from <= to ? monthRange(from, to).filter((m) => !have.has(m)) : [];
  const skipped = from && to && from <= to ? monthRange(from, to).length - months.length : 0;
  const ok = months.length > 0 && amount !== undefined && amount >= 0 && months.length <= 240;

  const commit = () => {
    if (!ok) return;
    const now = nowStamp();
    update((d) => {
      for (const m of months) {
        const issueDate = `${m}-${String(Math.min(day ?? 1, daysInMonth(m))).padStart(2, '0')}`;
        d.telecom.push({
          id: newId(),
          subscriptionId: sub.id,
          issueDate,
          amount: round2(amount!),
          payment: paid ? { status: 'paid', date: issueDate } : { status: 'unknown' },
          source: { kind: 'manual' },
          createdAt: now,
          updatedAt: now,
        });
      }
    });
    toast(tr('Προστέθηκαν {0} λογαριασμοί', months.length));
    onClose();
  };

  return (
    <Modal
      narrow
      title={
        <>
          <IconTile icon={meta.icon} tone={meta.tone} size="sm" />
          {tr('Συμπλήρωση μηνών ·')} {sub.name}
        </>
      }
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{tr('Άκυρο')}</Button>
          <Button variant="primary" disabled={!ok} onClick={commit}>
            {tr('Προσθήκη {0} λογαριασμών', months.length)}
          </Button>
        </>
      }
    >
      <p className="muted" style={{ margin: 0 }}>
        {tr('Για λογαριασμούς με σταθερό ποσό: προσθέτει έναν λογαριασμό για κάθε μήνα του διαστήματος που δεν έχει ήδη. Μπορείτε να διορθώσετε μεμονωμένους μήνες μετά.')}
      </p>
      <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Field label={tr('Από μήνα')}>
          <input className="input" type="month" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={tr('Έως μήνα')}>
          <input className="input" type="month" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <NumberField label={tr('Ποσό ανά μήνα (€)')} value={amount} onChange={setAmount} digits={2} />
        <NumberField label={tr('Ημέρα έκδοσης')} value={day} onChange={(v) => setDay(v && v >= 1 && v <= 31 ? Math.round(v) : undefined)} digits={0} />
        <div className="span2">
          <Checkbox checked={paid} onChange={setPaid} label={tr('Έχουν πληρωθεί')} />
        </div>
      </div>
      <Notice tone="info">
        {months.length
          ? tr('Θα προστεθούν {0} λογαριασμοί ({1} – {2}), σύνολο {3}.', months.length, monthLabel(months[0]), monthLabel(months.at(-1)!), eur((amount ?? 0) * months.length))
          : tr('Δεν υπάρχει μήνας χωρίς λογαριασμό στο διάστημα.')}
        {skipped > 0 && tr(' {0} μήνες έχουν ήδη λογαριασμό και παραλείπονται.', skipped)}
      </Notice>
    </Modal>
  );
}
