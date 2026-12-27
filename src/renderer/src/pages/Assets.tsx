import { useState } from 'react';
import { newId } from '../../../core/model';
import type { Property, Vehicle } from '../../../core/types';
import { PageTitle } from '../components/common';
import { Badge, Button, Card, Checkbox, Field, IconButton, IconTile, Modal, Notice, NumberField, TextField, useConfirm, useToast } from '../components/ui';
import { useApp } from '../context';
import { num } from '../format';
import { useStore } from '../store';
import { tr } from '../../../core/i18n';

export function Assets() {
  const { file, update } = useStore();
  const { setPropertyId, setVehicleId } = useApp();
  const toast = useToast();
  const [confirm, confirmNode] = useConfirm();
  const [prop, setProp] = useState<Property | null>(null);
  const [veh, setVeh] = useState<Vehicle | null>(null);

  const removeProperty = async (p: Property) => {
    const n = file.electricity.filter((b) => b.propertyId === p.id).length + file.water.filter((b) => b.propertyId === p.id).length;
    if (n) {
      toast(tr('Το «{0}» έχει {1} λογαριασμούς. Αρχειοθετήστε το αντί να το διαγράψετε.', p.name, n));
      return;
    }
    if (await confirm(tr('Διαγραφή του ακινήτου «{0}»;', p.name), { confirm: tr('Διαγραφή'), danger: true }))
      update((d) => {
        d.properties = d.properties.filter((x) => x.id !== p.id);
      });
  };
  const removeVehicle = async (v: Vehicle) => {
    const n = file.fuel.filter((e) => e.vehicleId === v.id).length;
    if (n) {
      toast(tr('Το «{0}» έχει {1} γεμίσματα. Αρχειοθετήστε το αντί να το διαγράψετε.', v.name, n));
      return;
    }
    if (await confirm(tr('Διαγραφή του οχήματος «{0}»;', v.name), { confirm: tr('Διαγραφή'), danger: true }))
      update((d) => {
        d.vehicles = d.vehicles.filter((x) => x.id !== v.id);
      });
  };

  return (
    <div className="page">
      <div className="page-head">
        <PageTitle icon="home" tone="home" title={tr('Ακίνητα & οχήματα')} sub={tr('Το ρεύμα, το νερό και το ίντερνετ ανήκουν σε ακίνητο, τα καύσιμα σε όχημα.')} />
      </div>

      <div className="grid two">
        <Card
          title={tr('Ακίνητα')}
          actions={
            <Button size="sm" icon="plus" onClick={() => setProp({ id: newId(), name: '' })}>
              {tr('Προσθήκη')}
            </Button>
          }
        >
          {file.properties.map((p) => (
            <div className="list-row" key={p.id}>
              <div className="row-with-icon">
                <IconTile icon="home" tone={p.archived ? 'neutral' : 'home'} />
                <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, display: 'flex', gap: 8, alignItems: 'center' }}>
                  {p.name} {p.archived && <Badge>{tr('αρχειοθετημένο')}</Badge>}
                </div>
                <div className="small muted">
                  {[p.address, [p.postalCode, p.city].filter(Boolean).join(' '), p.areaM2 && `${num(p.areaM2)} m²`].filter(Boolean).join(' · ')}
                </div>
                <div className="small muted">
                  {tr('{0} λογαριασμοί ρεύματος · {1} νερού', file.electricity.filter((b) => b.propertyId === p.id).length, file.water.filter((b) => b.propertyId === p.id).length)}
                  {p.electricitySupplyNo && tr(' · παροχή {0}', p.electricitySupplyNo)}
                </div>
                </div>
              </div>
              <div className="toolbar">
                {!p.archived && file.properties.filter((x) => !x.archived).length > 1 && (
                  <Button size="sm" variant="ghost" onClick={() => setPropertyId(p.id)}>
                    {tr('Επιλογή')}
                  </Button>
                )}
                <Button size="sm" icon="edit" onClick={() => setProp(structuredClone(p))}>
                  {tr('Επεξεργασία')}
                </Button>
                <IconButton icon="trash" label={tr('Διαγραφή')} danger onClick={() => void removeProperty(p)} />
              </div>
            </div>
          ))}
        </Card>

        <Card
          title={tr('Οχήματα')}
          actions={
            <Button size="sm" icon="plus" onClick={() => setVeh({ id: newId(), name: '', fuelType: tr('Βενζίνη') })}>
              {tr('Προσθήκη')}
            </Button>
          }
        >
          {file.vehicles.map((v) => (
            <div className="list-row" key={v.id}>
              <div className="row-with-icon">
                <IconTile icon="car" tone={v.archived ? 'neutral' : 'fuel'} />
                <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, display: 'flex', gap: 8, alignItems: 'center' }}>
                  {v.name} {v.archived && <Badge>{tr('αρχειοθετημένο')}</Badge>}
                </div>
                <div className="small muted">{[v.make, v.model, v.plate, v.fuelType].filter(Boolean).join(' · ')}</div>
                <div className="small muted">{tr('{0} γεμίσματα', file.fuel.filter((e) => e.vehicleId === v.id).length)}</div>
                </div>
              </div>
              <div className="toolbar">
                {!v.archived && file.vehicles.filter((x) => !x.archived).length > 1 && (
                  <Button size="sm" variant="ghost" onClick={() => setVehicleId(v.id)}>
                    {tr('Επιλογή')}
                  </Button>
                )}
                <Button size="sm" icon="edit" onClick={() => setVeh(structuredClone(v))}>
                  {tr('Επεξεργασία')}
                </Button>
                <IconButton icon="trash" label={tr('Διαγραφή')} danger onClick={() => void removeVehicle(v)} />
              </div>
            </div>
          ))}
        </Card>
      </div>

      {prop && <PropertyEditor value={prop} onClose={() => setProp(null)} />}
      {veh && <VehicleEditor value={veh} onClose={() => setVeh(null)} />}
      {confirmNode}
    </div>
  );
}

function PropertyEditor({ value, onClose }: { value: Property; onClose: () => void }) {
  const { file, update } = useStore();
  const [p, setP] = useState(value);
  const [tried, setTried] = useState(false);
  const isNew = !file.properties.some((x) => x.id === p.id);
  const set = <K extends keyof Property>(k: K, v: Property[K]) => setP({ ...p, [k]: v });
  const save = () => {
    setTried(true);
    if (!p.name.trim()) return;
    update((d) => {
      const i = d.properties.findIndex((x) => x.id === p.id);
      if (i >= 0) d.properties[i] = p;
      else d.properties.push(p);
    });
    onClose();
  };
  return (
    <Modal
      narrow
      title={isNew ? tr('Νέο ακίνητο') : p.name || tr('Ακίνητο')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{tr('Άκυρο')}</Button>
          <Button variant="primary" onClick={save}>
            {tr('Αποθήκευση')}
          </Button>
        </>
      }
    >
      <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <TextField className="span2" label={tr('Όνομα')} value={p.name} onChange={(v) => set('name', v)} error={tried && !p.name.trim() ? tr('Δώστε ένα όνομα.') : undefined} />
        <TextField className="span2" label={tr('Διεύθυνση')} value={p.address} onChange={(v) => set('address', v || undefined)} />
        <TextField label={tr('Τ.Κ.')} value={p.postalCode} onChange={(v) => set('postalCode', v || undefined)} />
        <TextField label={tr('Περιοχή')} value={p.city} onChange={(v) => set('city', v || undefined)} />
        <NumberField label={tr('Εμβαδόν (m²)')} value={p.areaM2} onChange={(v) => set('areaM2', v)} digits={1} />
        <TextField label={tr('Αρ. παροχής ρεύματος')} value={p.electricitySupplyNo} onChange={(v) => set('electricitySupplyNo', v || undefined)} />
        <TextField label={tr('Αρ. μετρητή ρεύματος')} value={p.electricityMeterNo} onChange={(v) => set('electricityMeterNo', v || undefined)} />
        <TextField label={tr('Αρ. μετρητή νερού')} value={p.waterMeterNo} onChange={(v) => set('waterMeterNo', v || undefined)} />
        <Field label={tr('Σημειώσεις')} className="span2">
          <textarea className="textarea" value={p.notes ?? ''} onChange={(e) => set('notes', e.target.value || undefined)} />
        </Field>
        <div className="span2">
          <Checkbox checked={!!p.archived} onChange={(v) => set('archived', v || undefined)} label={tr('Αρχειοθετημένο (δεν εμφανίζεται για επιλογή)')} />
        </div>
      </div>
    </Modal>
  );
}

function VehicleEditor({ value, onClose }: { value: Vehicle; onClose: () => void }) {
  const { file, update } = useStore();
  const [v, setV] = useState(value);
  const [tried, setTried] = useState(false);
  const isNew = !file.vehicles.some((x) => x.id === v.id);
  const set = <K extends keyof Vehicle>(k: K, val: Vehicle[K]) => setV({ ...v, [k]: val });
  const save = () => {
    setTried(true);
    if (!v.name.trim()) return;
    update((d) => {
      const i = d.vehicles.findIndex((x) => x.id === v.id);
      if (i >= 0) d.vehicles[i] = v;
      else d.vehicles.push(v);
    });
    onClose();
  };
  return (
    <Modal
      narrow
      title={isNew ? tr('Νέο όχημα') : v.name || tr('Όχημα')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{tr('Άκυρο')}</Button>
          <Button variant="primary" onClick={save}>
            {tr('Αποθήκευση')}
          </Button>
        </>
      }
    >
      {isNew && file.vehicles.length > 0 && <Notice tone="info">{tr('Με δεύτερο όχημα εμφανίζεται επιλογή οχήματος στο πλάι.')}</Notice>}
      <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <TextField className="span2" label={tr('Όνομα')} value={v.name} onChange={(x) => set('name', x)} error={tried && !v.name.trim() ? tr('Δώστε ένα όνομα.') : undefined} />
        <TextField label={tr('Μάρκα')} value={v.make} onChange={(x) => set('make', x || undefined)} />
        <TextField label={tr('Μοντέλο')} value={v.model} onChange={(x) => set('model', x || undefined)} />
        <TextField label={tr('Πινακίδα')} value={v.plate} onChange={(x) => set('plate', x || undefined)} />
        <TextField label={tr('Καύσιμο')} value={v.fuelType} onChange={(x) => set('fuelType', x || undefined)} />
        <NumberField label={tr('Ρεζερβουάρ (λίτρα)')} value={v.tankLitres} onChange={(x) => set('tankLitres', x)} digits={0} />
        <div />
        <Field label={tr('Σημειώσεις')} className="span2">
          <textarea className="textarea" value={v.notes ?? ''} onChange={(e) => set('notes', e.target.value || undefined)} />
        </Field>
        <div className="span2">
          <Checkbox checked={!!v.archived} onChange={(x) => set('archived', x || undefined)} label={tr('Αρχειοθετημένο (π.χ. πουλήθηκε)')} />
        </div>
      </div>
    </Modal>
  );
}
