import { useMemo, useState } from 'react';
import { importElectricitySheet, importFuelSheet, importWaterSheet, type SheetKind } from '../../../core/import/excel';
import type { DataFile, ElectricityBill, FuelEntry, WaterBill } from '../../../core/types';
import type { Workbook } from '../../../shared/api';
import { basename } from '../components/common';
import { Badge, Button, Checkbox, Modal, Notice, useToast } from '../components/ui';
import { useApp } from '../context';
import { useStore } from '../store';
import { tr } from '../../../core/i18n';

const KIND_LABEL: Record<SheetKind, string> = { electricity: tr('Ρεύμα'), water: tr('Νερό'), fuel: tr('Καύσιμα') };

type Parsed =
  | { kind: 'electricity'; records: ElectricityBill[]; fresh: ElectricityBill[]; warnings: string[] }
  | { kind: 'water'; records: WaterBill[]; fresh: WaterBill[]; warnings: string[] }
  | { kind: 'fuel'; records: FuelEntry[]; fresh: FuelEntry[]; warnings: string[] };

function parseSheet(kind: SheetKind, matrix: Parameters<typeof importElectricitySheet>[0], file: DataFile, propertyId: string, vehicleId: string, path: string): Parsed {
  if (kind === 'electricity') {
    const r = importElectricitySheet(matrix, propertyId, path);
    const key = (b: ElectricityBill) => `${b.propertyId}|${b.supplier}|${b.periodStart}|${b.billType}`;
    const have = new Set(file.electricity.map(key));
    return { kind, records: r.records, warnings: r.warnings, fresh: r.records.filter((b) => !have.has(key(b))) };
  }
  if (kind === 'water') {
    const r = importWaterSheet(matrix, propertyId, path);
    const key = (b: WaterBill) => `${b.propertyId}|${b.periodStart}`;
    const have = new Set(file.water.map(key));
    return { kind, records: r.records, warnings: r.warnings, fresh: r.records.filter((b) => !have.has(key(b))) };
  }
  const r = importFuelSheet(matrix, vehicleId, path);
  const key = (e: FuelEntry) => `${e.vehicleId}|${e.date}|${e.litres.toFixed(2)}`;
  const have = new Set(file.fuel.map(key));
  return { kind, records: r.records, warnings: r.warnings, fresh: r.records.filter((e) => !have.has(key(e))) };
}

/** Import rows from the old spreadsheets; rows already in the file are skipped. */
export function ExcelImport({ workbook, onClose }: { workbook: Workbook; onClose: () => void }) {
  const { file, update } = useStore();
  const { propertyId, vehicleId } = useApp();
  const toast = useToast();
  const parsed = useMemo(
    () =>
      workbook.sheets.map((s) => {
        if (!s.kind) return { sheet: s.name, parsed: undefined, error: undefined as string | undefined };
        try {
          return { sheet: s.name, parsed: parseSheet(s.kind, s.matrix, file, propertyId, vehicleId, workbook.path), error: undefined };
        } catch (e) {
          return { sheet: s.name, parsed: undefined, error: (e as Error).message };
        }
      }),
    [workbook, file, propertyId, vehicleId],
  );
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(parsed.filter((p) => p.parsed && p.parsed.fresh.length).map((p) => p.sheet)));
  const total = parsed.filter((p) => chosen.has(p.sheet)).reduce((a, p) => a + (p.parsed?.fresh.length ?? 0), 0);

  const commit = () => {
    update((d) => {
      for (const p of parsed) {
        if (!p.parsed || !chosen.has(p.sheet)) continue;
        if (p.parsed.kind === 'electricity') d.electricity.push(...p.parsed.fresh);
        else if (p.parsed.kind === 'water') d.water.push(...p.parsed.fresh);
        else d.fuel.push(...p.parsed.fresh);
      }
    });
    toast(tr('Εισήχθησαν {0} εγγραφές', total));
    onClose();
  };

  return (
    <Modal
      title={tr('Εισαγωγή από {0}', basename(workbook.path))}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{tr('Άκυρο')}</Button>
          <Button variant="primary" disabled={!total} onClick={commit}>
            {tr('Εισαγωγή {0} εγγραφών', total)}
          </Button>
        </>
      }
    >
      <Notice tone="info">
        {tr('Το ρεύμα και το νερό πάνε στο επιλεγμένο ακίνητο, τα καύσιμα στο επιλεγμένο όχημα. Γραμμές που υπάρχουν ήδη (ίδια περίοδος ή ίδιο γέμισμα) παραλείπονται.')}
      </Notice>
      <div>
        {parsed.map((p) => (
          <div className="sheet-row" key={p.sheet}>
            <Checkbox
              checked={chosen.has(p.sheet)}
              onChange={(v) =>
                setChosen((s) => {
                  const n = new Set(s);
                  if (v) n.add(p.sheet);
                  else n.delete(p.sheet);
                  return n;
                })
              }
              label={<b>{p.sheet}</b>}
            />
            <div className="small muted">
              {p.parsed ? (
                <>
                  {tr('{0} γραμμές', p.parsed.records.length)} · <b>{tr('{0} νέες', p.parsed.fresh.length)}</b>
                  {p.parsed.warnings.length > 0 && (
                    <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                      {p.parsed.warnings.slice(0, 6).map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                      {p.parsed.warnings.length > 6 && <li>{tr('… και {0} ακόμη', p.parsed.warnings.length - 6)}</li>}
                    </ul>
                  )}
                </>
              ) : p.error ? (
                p.error
              ) : (
                tr('Δεν αναγνωρίστηκε ως πίνακας ρεύματος, νερού ή καυσίμων')
              )}
            </div>
            {p.parsed ? <Badge tone="info">{KIND_LABEL[p.parsed.kind]}</Badge> : <Badge>—</Badge>}
          </div>
        ))}
      </div>
    </Modal>
  );
}
