import { useMemo, useState } from 'react';
import { daysBetween } from '../../../core/dates';
import { electricityCost, electricityExpectedTotal, round2 } from '../../../core/model';
import type { Check } from '../../../core/pdf';
import { BILL_TYPES, TARIFFS, type ElectricityBill, type PaymentStatus } from '../../../core/types';
import { Badge, Button, Checkbox, DateField, Field, Icon, Notice, NumberField, SelectField, TextField } from '../components/ui';
import { eur, num } from '../format';
import { useStore } from '../store';
import { tr } from '../../../core/i18n';

export type ElectricityEdit = Omit<ElectricityBill, 'createdAt' | 'updatedAt'> & { createdAt?: string; updatedAt?: string };

export const PAYMENT_OPTIONS: Array<{ value: PaymentStatus; label: string }> = [
  { value: 'unpaid', label: tr('Απλήρωτος') },
  { value: 'paid', label: tr('Πληρώθηκε') },
  { value: 'offset', label: tr('Συμψηφίστηκε') },
  { value: 'unknown', label: tr('Άγνωστο') },
];

export function validateElectricity(b: ElectricityEdit): Record<string, string> {
  const e: Record<string, string> = {};
  if (!b.supplier.trim()) e.supplier = tr('Συμπληρώστε τον πάροχο.');
  if (!b.issueDate) e.issueDate = tr('Συμπληρώστε την ημερομηνία έκδοσης.');
  if (!b.periodStart) e.periodStart = tr('Συμπληρώστε την έναρξη.');
  if (!b.periodEnd) e.periodEnd = tr('Συμπληρώστε τη λήξη.');
  if (b.periodStart && b.periodEnd && daysBetween(b.periodStart, b.periodEnd) <= 0) e.periodEnd = tr('Η λήξη πρέπει να είναι μετά την έναρξη.');
  if (!(b.kwh >= 0)) e.kwh = tr('Μη έγκυρη κατανάλωση.');
  if (!b.propertyId) e.propertyId = tr('Επιλέξτε ακίνητο.');
  return e;
}

/**
 * The fields of an electricity bill. Used for manual entry, editing and the
 * review step of a PDF import (with the parser's checks shown on top).
 */
export function ElectricityForm({
  value,
  onChange,
  errors,
  checks,
}: {
  value: ElectricityEdit;
  onChange: (v: ElectricityEdit) => void;
  errors: Record<string, string>;
  checks?: Check[];
}) {
  const { file } = useStore();
  const b = value;
  const set = <K extends keyof ElectricityEdit>(k: K, v: ElectricityEdit[K]) => onChange({ ...b, [k]: v });
  const setCharge = (k: keyof ElectricityBill['charges'], v: number | undefined) => onChange({ ...b, charges: { ...b.charges, [k]: v ?? 0 } });
  const suppliers = useMemo(() => [...new Set(file.electricity.map((x) => x.supplier).concat(['ΔΕΗ']))].sort(), [file.electricity]);
  const expected = electricityExpectedTotal(b);
  const cost = electricityCost(b);
  const days = b.periodStart && b.periodEnd ? daysBetween(b.periodStart, b.periodEnd) : undefined;
  const mismatch = Math.abs(expected - b.total) > 0.011;

  const setKwhPart = (k: 'kwhDay' | 'kwhNight', v: number | undefined) => {
    const next = { ...b, [k]: v };
    if (next.kwhDay !== undefined || next.kwhNight !== undefined) next.kwh = (next.kwhDay ?? 0) + (next.kwhNight ?? 0);
    onChange(next);
  };

  return (
    <>
      {checks && checks.length > 0 && (
        <div className="checks">
          {checks.map((c) => (
            <div key={c.label} className={c.ok ? 'ok' : 'fail'}>
              <Icon name={c.ok ? 'check' : 'alert'} size={13} /> {c.label}
              {c.detail && <span className="muted"> — {c.detail}</span>}
            </div>
          ))}
        </div>
      )}

      <div className="form-section">
        <h4>{tr('Λογαριασμός')}</h4>
        <div className="form-grid">
          {file.properties.length > 1 && (
            <SelectField
              label={tr('Ακίνητο')}
              value={b.propertyId}
              options={file.properties.map((p) => ({ value: p.id, label: p.name }))}
              onChange={(v) => set('propertyId', v)}
            />
          )}
          <TextField label={tr('Πάροχος')} value={b.supplier} onChange={(v) => set('supplier', v)} list="suppliers-list" error={errors.supplier} />
          <datalist id="suppliers-list">
            {suppliers.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <SelectField label={tr('Τιμολόγιο')} value={b.tariff} options={TARIFFS.map((x) => ({ value: x, label: tr(x) }))} onChange={(v) => set('tariff', v)} />
          <TextField label={tr('Πρόγραμμα')} value={b.plan} onChange={(v) => set('plan', v || undefined)} placeholder={tr('π.χ. Yellow Flat N')} />
          <SelectField label={tr('Είδος')} value={b.billType} options={BILL_TYPES.map((x) => ({ value: x, label: tr(x) }))} onChange={(v) => set('billType', v)} />
          <DateField label={tr('Ημερομηνία έκδοσης')} value={b.issueDate} onChange={(v) => set('issueDate', v ?? '')} error={errors.issueDate} />
          <DateField label={tr('Λήξη προθεσμίας πληρωμής')} value={b.dueDate} onChange={(v) => set('dueDate', v)} />
          <DateField label={tr('Έναρξη περιόδου')} value={b.periodStart} onChange={(v) => set('periodStart', v ?? '')} error={errors.periodStart} />
          <DateField
            label={tr('Λήξη περιόδου')}
            value={b.periodEnd}
            onChange={(v) => set('periodEnd', v ?? '')}
            error={errors.periodEnd}
            hint={days !== undefined && days > 0 ? tr('{0} ημέρες · η επόμενη περίοδος ξεκινά αυτή την ημέρα', days) : tr('η ημέρα που ξεκινά η επόμενη περίοδος')}
          />
        </div>
      </div>

      <div className="form-section">
        <h4>{tr('Κατανάλωση και τιμές')}</h4>
        <div className="form-grid">
          <NumberField label={tr('Ημέρα (kWh)')} value={b.kwhDay} onChange={(v) => setKwhPart('kwhDay', v)} digits={0} />
          <NumberField label={tr('Νύχτα (kWh)')} value={b.kwhNight} onChange={(v) => setKwhPart('kwhNight', v)} digits={0} />
          <NumberField
            label={tr('Σύνολο (kWh)')}
            value={b.kwh}
            onChange={(v) => set('kwh', v ?? 0)}
            digits={0}
            error={errors.kwh}
            hint={days ? tr('{0} kWh/ημέρα', num(b.kwh / days, 1)) : undefined}
          />
          <div />
          <NumberField label={tr('€/kWh ημέρας')} value={b.priceDayA} onChange={(v) => set('priceDayA', v)} />
          <NumberField label={tr('€/kWh νύχτας')} value={b.priceNightA} onChange={(v) => set('priceNightA', v)} />
          <NumberField label={tr('€/kWh ημέρας (Β)')} value={b.priceDayB} onChange={(v) => set('priceDayB', v)} hint={tr('αν η τιμή άλλαξε μέσα στην περίοδο')} />
          <NumberField label={tr('€/kWh νύχτας (Β)')} value={b.priceNightB} onChange={(v) => set('priceNightB', v)} />
        </div>
      </div>

      <div className="form-section">
        <h4>{tr('Χρεώσεις (€)')}</h4>
        <div className="form-grid">
          <NumberField label={tr('Ενέργεια ημέρας')} value={b.charges.energyDay} onChange={(v) => setCharge('energyDay', v)} digits={2} />
          <NumberField label={tr('Ενέργεια νύχτας')} value={b.charges.energyNight} onChange={(v) => setCharge('energyNight', v)} digits={2} />
          <NumberField label={tr('Πάγιο')} value={b.charges.fixed} onChange={(v) => setCharge('fixed', v)} digits={2} />
          <NumberField label={tr('Ρυθμιζόμενες')} value={b.charges.regulated} onChange={(v) => setCharge('regulated', v)} digits={2} hint={tr('δίκτυα, ΥΚΩ, ΕΤΜΕΑΡ')} />
          <NumberField label={tr('Διάφορες (ΕΦΚ, ΔΕΤΕ)')} value={b.charges.misc} onChange={(v) => setCharge('misc', v)} digits={2} />
          <NumberField label={tr('Δήμος & ΕΡΤ')} value={b.charges.municipal} onChange={(v) => setCharge('municipal', v)} digits={2} />
          <NumberField label={tr('Εκπτώσεις & λοιπά')} value={b.charges.adjustments} onChange={(v) => setCharge('adjustments', v)} digits={2} hint={tr('π.χ. έκπτωση συνέπειας (αρνητικό)')} />
          <NumberField label={tr('ΦΠΑ')} value={b.charges.vat} onChange={(v) => setCharge('vat', v)} digits={2} />
          <NumberField label={tr('Εγγύηση')} value={b.deposit} onChange={(v) => set('deposit', v ?? 0)} digits={2} hint={tr('χρέωση + / επιστροφή −· δεν μετρά ως κόστος')} />
          <NumberField label={tr('Υπόλοιπα & συμψηφισμοί')} value={b.balance} onChange={(v) => set('balance', v ?? 0)} digits={2} hint={tr('προηγ. υπόλοιπο, πίστωση έναντι· δεν μετρά ως κόστος')} />
          <NumberField label={tr('Ποσό πληρωμής')} value={b.total} onChange={(v) => set('total', v ?? 0)} digits={2} error={mismatch ? ' ' : undefined} />
          <Field label={tr('Κόστος ρεύματος')}>
            <div style={{ height: 34, display: 'flex', alignItems: 'center', fontWeight: 600 }}>
              {eur(cost)}
              {b.kwh > 0 && <span className="muted small" style={{ marginLeft: 8, fontWeight: 400 }}>{num(cost / b.kwh, 3)} €/kWh</span>}
            </div>
          </Field>
        </div>
        {mismatch && (
          <Notice tone="warn">
            {tr('Οι χρεώσεις, η εγγύηση και τα υπόλοιπα αθροίζουν σε')} <b>{eur(expected)}</b>{tr(', όχι')} {eur(b.total)} {tr('(διαφορά')} {eur(round2(b.total - expected))}).{' '}
            <Button size="sm" onClick={() => set('total', expected)}>
              {tr('Χρήση αθροίσματος')}
            </Button>{' '}
            <Button size="sm" onClick={() => setCharge('adjustments', round2(b.charges.adjustments + b.total - expected))}>
              {tr('Η διαφορά στα «λοιπά»')}
            </Button>
          </Notice>
        )}
      </div>

      <div className="form-section">
        <h4>{tr('Πληρωμή και σημειώσεις')}</h4>
        <div className="form-grid">
          <SelectField label={tr('Κατάσταση')} value={b.payment.status} options={PAYMENT_OPTIONS} onChange={(v) => set('payment', { ...b.payment, status: v })} />
          <DateField label={tr('Ημερομηνία πληρωμής')} value={b.payment.date} onChange={(v) => set('payment', { ...b.payment, date: v })} />
          <TextField className="span2" label={tr('Σημείωση πληρωμής')} value={b.payment.note} onChange={(v) => set('payment', { ...b.payment, note: v || undefined })} />
          <Field label={tr('Σημειώσεις')} className="span4">
            <textarea className="textarea" value={b.notes ?? ''} onChange={(e) => set('notes', e.target.value || undefined)} />
          </Field>
          <div className="span4" style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
            <Checkbox checked={!!b.excludeFromStats} onChange={(v) => set('excludeFromStats', v || undefined)} label={tr('Να μη μετρά στα στατιστικά (π.χ. λανθασμένος λογαριασμός)')} />
            {b.billType === 'ΕΝΑΝΤΙ' && <Badge tone="warn">{tr('Οι λογαριασμοί ΕΝΑΝΤΙ είναι εκτιμήσεις και δεν μετρούν στα στατιστικά')}</Badge>}
          </div>
        </div>
      </div>
    </>
  );
}
