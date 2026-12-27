import { useMemo } from 'react';
import { formatDate } from '../../../core/dates';
import { round2 } from '../../../core/model';
import type { FuelEntry } from '../../../core/types';
import { DateField, Field, NumberField, SelectField, TextField } from '../components/ui';
import { eur, num } from '../format';
import { useStore } from '../store';
import { tr } from '../../../core/i18n';

export type FuelEdit = Omit<FuelEntry, 'createdAt' | 'updatedAt'> & { createdAt?: string; updatedAt?: string };

export interface PrevKm {
  /** Entry that receives the km (one of `candidates`). */
  targetId?: string;
  km?: number;
  candidates: FuelEntry[];
}

export function validateFuel(e: FuelEdit): Record<string, string> {
  const r: Record<string, string> = {};
  if (!e.date) r.date = tr('Συμπληρώστε την ημερομηνία.');
  if (!(e.litres > 0)) r.litres = tr('Συμπληρώστε τα λίτρα.');
  if (!(e.pricePerLitre > 0)) r.pricePerLitre = tr('Συμπληρώστε την τιμή.');
  if (!(e.total > 0)) r.total = tr('Συμπληρώστε το ποσό.');
  return r;
}

/** True when litres × price is far from the amount paid. */
export function fuelMismatch(e: Pick<FuelEntry, 'litres' | 'pricePerLitre' | 'total'>): boolean {
  return e.litres > 0 && e.pricePerLitre > 0 && Math.abs(e.litres * e.pricePerLitre - e.total) > Math.max(0.1, e.total * 0.01);
}

export function FuelForm({
  value,
  onChange,
  errors,
  totalAuto,
  setTotalAuto,
  isNew,
  prevKm,
  setPrevKm,
}: {
  value: FuelEdit;
  onChange: (v: FuelEdit) => void;
  errors: Record<string, string>;
  totalAuto: boolean;
  setTotalAuto: (v: boolean) => void;
  isNew: boolean;
  prevKm: PrevKm;
  setPrevKm: (p: PrevKm) => void;
}) {
  const { file } = useStore();
  const e = value;
  const set = <K extends keyof FuelEdit>(k: K, v: FuelEdit[K]) => onChange({ ...e, [k]: v });
  const stations = useMemo(() => [...new Set(file.fuel.map((f) => f.station).filter(Boolean) as string[])].sort(), [file.fuel]);

  const setAmount = (k: 'litres' | 'pricePerLitre', v: number | undefined) => {
    const next = { ...e, [k]: v ?? 0 };
    if (totalAuto && next.litres > 0 && next.pricePerLitre > 0) next.total = round2(next.litres * next.pricePerLitre);
    onChange(next);
  };
  const setTotal = (v: number | undefined) => {
    setTotalAuto(false);
    const next = { ...e, total: v ?? 0 };
    if (!(next.pricePerLitre > 0) && next.litres > 0 && next.total > 0) next.pricePerLitre = Math.round((next.total / next.litres) * 1000) / 1000;
    onChange(next);
  };
  const target = prevKm.candidates.find((c) => c.id === prevKm.targetId);

  return (
    <>
      <div className="form-section">
        <h4>{tr('Γέμισμα')}</h4>
        <div className="form-grid">
          {file.vehicles.length > 1 && (
            <SelectField label={tr('Όχημα')} value={e.vehicleId} options={file.vehicles.map((v) => ({ value: v.id, label: v.name }))} onChange={(v) => set('vehicleId', v)} />
          )}
          <DateField label={tr('Ημερομηνία')} value={e.date} onChange={(v) => set('date', v ?? '')} error={errors.date} />
          <TextField label={tr('Πρατήριο')} value={e.station} onChange={(v) => set('station', v || undefined)} list="fuel-stations" />
          <datalist id="fuel-stations">
            {stations.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <NumberField label={tr('Οκτάνια')} value={e.octane} onChange={(v) => set('octane', v)} digits={0} />
          <div />
          <NumberField label={tr('Λίτρα')} value={e.litres || undefined} onChange={(v) => setAmount('litres', v)} digits={2} error={errors.litres} />
          <NumberField label={tr('Τιμή (€/λίτρο)')} value={e.pricePerLitre || undefined} onChange={(v) => setAmount('pricePerLitre', v)} digits={3} error={errors.pricePerLitre} />
          <NumberField
            label={tr('Ποσό (€)')}
            value={e.total || undefined}
            onChange={setTotal}
            digits={2}
            error={errors.total}
            hint={totalAuto ? tr('υπολογίζεται από λίτρα × τιμή') : fuelMismatch(e) ? tr('λίτρα × τιμή = {0}', eur(e.litres * e.pricePerLitre)) : undefined}
          />
        </div>
      </div>

      <div className="form-section">
        <h4>{tr('Χιλιόμετρα')}</h4>
        <div className="form-grid">
          {prevKm.candidates.length > 0 && (
            <>
              <NumberField
                label={tr('Χλμ από το προηγούμενο γέμισμα')}
                value={prevKm.km}
                onChange={(km) => setPrevKm({ ...prevKm, km })}
                digits={1}
                hint={target ? tr('η ένδειξη του trip· γράφεται στο γέμισμα της {0}', formatDate(target.date)) : undefined}
              />
              {prevKm.candidates.length > 1 ? (
                <SelectField
                  className="span2"
                  label={tr('Τα χλμ ανήκουν στο γέμισμα')}
                  value={prevKm.targetId ?? ''}
                  options={prevKm.candidates.map((c) => ({ value: c.id, label: tr('{0} · {1} λ.{2}', formatDate(c.date), num(c.litres, 2), c.station ? ` · ${c.station}` : '') }))}
                  onChange={(targetId) => setPrevKm({ ...prevKm, targetId })}
                  hint={tr('Αν σε κάποιο γέμισμα δεν μηδενίσατε το trip (συμπλήρωμα), τα χλμ ανήκουν στο προηγούμενό του.')}
                />
              ) : (
                <div className="span2" />
              )}
              <div />
            </>
          )}
          {!isNew && (
            <NumberField
              label={tr('Χλμ με αυτό το γέμισμα')}
              value={e.tripKm}
              onChange={(v) => set('tripKm', v)}
              digits={1}
              hint={tr('από αυτό το γέμισμα ως το επόμενο· κενό αν ήταν συμπλήρωμα')}
            />
          )}
          <NumberField label={tr('Χιλιόμετρα οδόμετρου')} value={e.odometerKm} onChange={(v) => set('odometerKm', v)} digits={0} hint={tr('προαιρετικό')} />
          <Field label={tr('Σημειώσεις')} className={isNew ? 'span4' : 'span2'}>
            <input className="input" value={e.notes ?? ''} onChange={(ev) => set('notes', ev.target.value || undefined)} />
          </Field>
        </div>
        {isNew && <p className="small muted">{tr('Τα χιλιόμετρα αυτού του γεμίσματος συμπληρώνονται στο επόμενο γέμισμα, από την ένδειξη του trip.')}</p>}
      </div>
    </>
  );
}
