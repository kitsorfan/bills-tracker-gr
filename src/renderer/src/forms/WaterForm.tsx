import { useMemo } from 'react';
import { daysBetween } from '../../../core/dates';
import { round2, waterCost } from '../../../core/model';
import type { WaterBill } from '../../../core/types';
import { Button, Checkbox, DateField, Field, Notice, NumberField, SelectField, TextField } from '../components/ui';
import { eur, num } from '../format';
import { useStore } from '../store';
import { PAYMENT_OPTIONS } from './ElectricityForm';
import { tr } from '../../../core/i18n';

export type WaterEdit = Omit<WaterBill, 'createdAt' | 'updatedAt'> & { createdAt?: string; updatedAt?: string };

export function validateWater(b: WaterEdit): Record<string, string> {
  const e: Record<string, string> = {};
  if (!b.issueDate) e.issueDate = tr('Συμπληρώστε την ημερομηνία έκδοσης.');
  if (!b.periodStart) e.periodStart = tr('Συμπληρώστε την έναρξη.');
  if (!b.periodEnd) e.periodEnd = tr('Συμπληρώστε τη λήξη.');
  if (b.periodStart && b.periodEnd && daysBetween(b.periodStart, b.periodEnd) < 0) e.periodEnd = tr('Η λήξη πρέπει να είναι μετά την έναρξη.');
  if (!(b.m3 >= 0)) e.m3 = tr('Μη έγκυρη κατανάλωση.');
  return e;
}

export function WaterForm({ value, onChange, errors }: { value: WaterEdit; onChange: (v: WaterEdit) => void; errors: Record<string, string> }) {
  const { file } = useStore();
  const b = value;
  const set = <K extends keyof WaterEdit>(k: K, v: WaterEdit[K]) => onChange({ ...b, [k]: v });
  const setCharge = (k: keyof WaterBill['charges'], v: number | undefined) => onChange({ ...b, charges: { ...b.charges, [k]: v ?? 0 } });
  const suppliers = useMemo(() => [...new Set(file.water.map((x) => x.supplier).concat(['ΕΥΔΑΠ']))].sort(), [file.water]);
  const days = b.periodStart && b.periodEnd ? daysBetween(b.periodStart, b.periodEnd) + 1 : undefined;
  const cost = waterCost(b);
  const mismatch = Math.abs(cost - b.total) > 0.011 && cost > 0;

  return (
    <>
      <div className="form-section">
        <h4>{tr('Λογαριασμός')}</h4>
        <div className="form-grid">
          {file.properties.length > 1 && (
            <SelectField label={tr('Ακίνητο')} value={b.propertyId} options={file.properties.map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => set('propertyId', v)} />
          )}
          <TextField label={tr('Πάροχος')} value={b.supplier} onChange={(v) => set('supplier', v)} list="water-suppliers" />
          <datalist id="water-suppliers">
            {suppliers.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <DateField label={tr('Ημερομηνία έκδοσης')} value={b.issueDate} onChange={(v) => set('issueDate', v ?? '')} error={errors.issueDate} />
          <DateField label={tr('Λήξη προθεσμίας πληρωμής')} value={b.dueDate} onChange={(v) => set('dueDate', v)} />
          <div />
          <DateField label={tr('Από')} value={b.periodStart} onChange={(v) => set('periodStart', v ?? '')} error={errors.periodStart} />
          <DateField
            label={tr('Έως (και)')}
            value={b.periodEnd}
            onChange={(v) => set('periodEnd', v ?? '')}
            error={errors.periodEnd}
            hint={days !== undefined && days > 0 ? tr('{0} ημέρες', days) : tr('η τελευταία ημέρα της περιόδου')}
          />
          <NumberField
            label={tr('Κατανάλωση (m³)')}
            value={b.m3}
            onChange={(v) => set('m3', v ?? 0)}
            error={errors.m3}
            hint={days && b.m3 > 0 ? tr('{0} λίτρα/ημέρα', num((b.m3 * 1000) / days)) : tr('1 m³ = 1.000 λίτρα')}
          />
        </div>
      </div>

      <div className="form-section">
        <h4>{tr('Χρεώσεις (€)')}</h4>
        <div className="form-grid">
          <NumberField label={tr('Νερό · 1η κλίμακα')} value={b.charges.tierA} onChange={(v) => setCharge('tierA', v)} digits={2} />
          <NumberField label={tr('Νερό · ανώτερες κλίμακες')} value={b.charges.tierB} onChange={(v) => setCharge('tierB', v)} digits={2} />
          <NumberField label={tr('Πάγιο')} value={b.charges.fixed} onChange={(v) => setCharge('fixed', v)} digits={2} />
          <NumberField label={tr('Αποχέτευση')} value={b.charges.sewage} onChange={(v) => setCharge('sewage', v)} digits={2} />
          <NumberField label={tr('Λοιπά')} value={b.charges.other} onChange={(v) => setCharge('other', v)} digits={2} />
          <NumberField label={tr('ΦΠΑ μειωμένος')} value={b.charges.vatReduced} onChange={(v) => setCharge('vatReduced', v)} digits={2} />
          <NumberField label={tr('ΦΠΑ κανονικός')} value={b.charges.vatStandard} onChange={(v) => setCharge('vatStandard', v)} digits={2} />
          <NumberField label={tr('Προμήθειες πληρωμής')} value={b.charges.fees} onChange={(v) => setCharge('fees', v)} digits={2} />
          <NumberField label={tr('Ποσό πληρωμής')} value={b.total} onChange={(v) => set('total', v ?? 0)} digits={2} error={mismatch ? ' ' : undefined} />
          <Field label={tr('Άθροισμα χρεώσεων')}>
            <div style={{ height: 34, display: 'flex', alignItems: 'center', fontWeight: 600 }}>
              {eur(cost)}
              {b.m3 > 0 && <span className="muted small" style={{ marginLeft: 8, fontWeight: 400 }}>{num(cost / b.m3, 2)} €/m³</span>}
            </div>
          </Field>
        </div>
        {mismatch && (
          <Notice tone="warn">
            {tr('Οι χρεώσεις αθροίζουν σε')} <b>{eur(cost)}</b>{tr(', όχι')} {eur(b.total)}.{' '}
            <Button size="sm" onClick={() => set('total', round2(cost))}>
              {tr('Χρήση αθροίσματος')}
            </Button>{' '}
            <Button size="sm" onClick={() => setCharge('other', round2(b.charges.other + b.total - cost))}>
              {tr('Η διαφορά στα «λοιπά»')}
            </Button>
          </Notice>
        )}
        {cost === 0 && <p className="small muted">{tr('Αν δεν θέλετε ανάλυση, συμπληρώστε μόνο το ποσό πληρωμής: θα μετρήσει ως «λοιπά».')}</p>}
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
          <div className="span4">
            <Checkbox checked={!!b.excludeFromStats} onChange={(v) => set('excludeFromStats', v || undefined)} label={tr('Να μη μετρά στα στατιστικά')} />
          </div>
        </div>
      </div>
    </>
  );
}

/** A bill with only a total gets it as "other", so the cost statistics still see it. */
export function finaliseWater(b: WaterEdit): WaterEdit {
  if (waterCost(b) === 0 && b.total > 0) return { ...b, charges: { ...b.charges, other: b.total } };
  return b;
}
