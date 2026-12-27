import { useMemo, useState } from 'react';
import { daysBetween, formatDate } from '../../../core/dates';
import { newId, nowStamp } from '../../../core/model';
import type { ElectricityBill } from '../../../core/types';
import type { ParsedPdf } from '../../../shared/api';
import { shortPeriod } from '../components/common';
import { Badge, Button, Icon, IconTile, Modal, Notice, useToast } from '../components/ui';
import { useApp } from '../context';
import { ElectricityForm, validateElectricity, type ElectricityEdit } from '../forms/ElectricityForm';
import { eur, num } from '../format';
import { useStore } from '../store';
import { tr } from '../../../core/i18n';

type Action = 'add' | 'skip' | 'replace';

interface Item {
  pdf: ParsedPdf;
  bill?: ElectricityEdit;
  action: Action;
  /** Existing bill this one duplicates. */
  duplicateOf?: ElectricityBill;
  /** The same file (by content) was imported before. */
  sameFile?: boolean;
}

const CONFIDENCE: Record<string, { tone: 'good' | 'warn' | 'bad'; label: string }> = {
  high: { tone: 'good', label: tr('όλοι οι έλεγχοι εντάξει') },
  medium: { tone: 'warn', label: tr('θέλει έλεγχο') },
  low: { tone: 'bad', label: tr('λείπουν στοιχεία') },
};

/**
 * Review step of a PDF import. Every parsed bill is shown in the full form
 * with the parser's consistency checks; nothing is saved until "Προσθήκη".
 */
export function PdfImport({ parsed, onClose }: { parsed: ParsedPdf[]; onClose: () => void }) {
  const { file, update } = useStore();
  const { propertyId } = useApp();
  const toast = useToast();

  const initial = useMemo<Item[]>(() => {
    const seen = new Set<string>();
    return parsed
      .map((pdf): Item => {
        if (!pdf.result) return { pdf, action: 'skip' };
        const d = pdf.result.draft;
        const sameSupplier = file.electricity.filter((b) => b.supplier === d.supplier).sort((a, b) => (a.periodStart < b.periodStart ? 1 : -1));
        const prev = sameSupplier[0];
        const bill: ElectricityEdit = {
          ...structuredClone(d),
          id: newId(),
          propertyId,
          // carry forward what the bill does not print clearly
          tariff: d.tariff === 'Άλλο' && prev ? prev.tariff : d.tariff,
          plan: d.plan ?? prev?.plan,
          source: { kind: 'pdf', file: pdf.path, sha256: pdf.sha256, parser: pdf.result.parser, importedAt: nowStamp() },
        };
        const sameFile = file.electricity.find((b) => b.source?.sha256 === pdf.sha256);
        const samePeriod = file.electricity.find(
          (b) => b.propertyId === propertyId && b.supplier === d.supplier && b.periodStart === d.periodStart && b.billType === d.billType && Math.abs(daysBetween(b.periodEnd, d.periodEnd || b.periodEnd)) <= 1,
        );
        const dupInBatch = seen.has(pdf.sha256);
        seen.add(pdf.sha256);
        const duplicateOf = sameFile ?? samePeriod;
        // Without a period it is usually a credit note or a letter, not a consumption bill.
        const noPeriod = !d.periodStart || !d.periodEnd;
        return { pdf, bill, duplicateOf, sameFile: !!sameFile || dupInBatch, action: duplicateOf || dupInBatch || noPeriod ? 'skip' : 'add' };
      })
      .sort((a, b) => ((a.bill?.periodStart || '~') < (b.bill?.periodStart || '~') ? -1 : 1));
  }, [parsed, file.electricity, propertyId]);

  const [items, setItems] = useState(initial);
  // Start on the first bill that will be added.
  const [sel, setSel] = useState(() => Math.max(0, initial.findIndex((it) => it.action === 'add')));
  const [tried, setTried] = useState(false);
  const cur = items[sel];
  const setCur = (patch: Partial<Item>) => setItems((all) => all.map((it, i) => (i === sel ? { ...it, ...patch } : it)));

  const invalid = items.filter((it) => it.action !== 'skip' && it.bill && Object.keys(validateElectricity(it.bill)).length > 0);
  const toAdd = items.filter((it) => it.action !== 'skip' && it.bill);

  const commit = () => {
    setTried(true);
    if (invalid.length) {
      setSel(items.indexOf(invalid[0]));
      return;
    }
    const now = nowStamp();
    update((d) => {
      for (const it of toAdd) {
        const bill: ElectricityBill = { ...it.bill!, createdAt: now, updatedAt: now };
        if (it.action === 'replace' && it.duplicateOf) {
          const i = d.electricity.findIndex((x) => x.id === it.duplicateOf!.id);
          if (i >= 0) {
            d.electricity[i] = { ...bill, id: it.duplicateOf.id, createdAt: it.duplicateOf.createdAt, payment: it.duplicateOf.payment.status !== 'unpaid' ? it.duplicateOf.payment : bill.payment };
            continue;
          }
        }
        d.electricity.push(bill);
      }
    });
    const n = toAdd.length;
    toast(n === 1 ? tr('Προστέθηκε 1 λογαριασμός') : tr('Προστέθηκαν {0} λογαριασμοί', n));
    onClose();
  };

  const errors = tried && cur?.bill && cur.action !== 'skip' ? validateElectricity(cur.bill) : {};
  const r = cur?.pdf.result;

  return (
    <Modal
      wide
      title={
        <>
          <IconTile icon="bolt" tone="electricity" size="sm" />
          {tr('Εισαγωγή λογαριασμών ρεύματος από PDF ({0})', items.length)}
        </>
      }
      onClose={onClose}
      footer={
        <>
          <span className="spacer small muted">
            {tr('{0} προς προσθήκη · {1} παραλείπονται', toAdd.length, items.length - toAdd.length)}
          </span>
          <Button onClick={onClose}>{tr('Άκυρο')}</Button>
          <Button variant="primary" disabled={!toAdd.length} onClick={commit}>
            {toAdd.length === 1 ? tr('Προσθήκη 1 λογαριασμού') : tr('Προσθήκη {0} λογαριασμών', toAdd.length)}
          </Button>
        </>
      }
    >
      <div className="import-layout">
        <div className="import-list">
          {items.map((it, i) => {
            const conf = it.pdf.result ? CONFIDENCE[it.pdf.result.confidence] : undefined;
            return (
              <button key={it.pdf.path + i} className={`import-item${i === sel ? ' active' : ''}${it.action === 'skip' ? ' skipped' : ''}`} onClick={() => setSel(i)}>
                <span className="n" title={it.pdf.path}>
                  {it.bill ? `${it.bill.supplier || '?'} · ${shortPeriod(it.bill.periodStart, it.bill.periodEnd)}` : it.pdf.name}
                </span>
                <span className="s">
                  {it.bill && <span>{eur(it.bill.total)}</span>}
                  {it.pdf.error ? <Badge tone="bad">{tr('σφάλμα')}</Badge> : conf && <Badge tone={conf.tone}>{conf.label}</Badge>}
                  {it.duplicateOf && <Badge tone="info">{tr('υπάρχει ήδη')}</Badge>}
                  {it.action === 'skip' && <Badge>{tr('παράλειψη')}</Badge>}
                  {it.action === 'replace' && <Badge tone="warn">{tr('αντικατάσταση')}</Badge>}
                </span>
              </button>
            );
          })}
        </div>

        <div style={{ display: 'grid', gap: 14, alignContent: 'start', minWidth: 0 }}>
          {cur && (
            <>
              <div className="toolbar" style={{ justifyContent: 'space-between' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{cur.pdf.name}</div>
                  <div className="small muted">
                    {r ? tr('Ανάγνωση: {0}', r.parser) : ''}
                    {cur.bill && cur.bill.kwh > 0 && cur.bill.periodStart && cur.bill.periodEnd
                      ? tr(' · {0} kWh σε {1} ημέρες', num(cur.bill.kwh), daysBetween(cur.bill.periodStart, cur.bill.periodEnd))
                      : ''}
                  </div>
                </div>
                <div className="toolbar">
                  <Button size="sm" icon="file" onClick={() => void window.api.openExternalPath(cur.pdf.path)}>
                    {tr('Άνοιγμα PDF')}
                  </Button>
                  {cur.bill && (
                    <div className="seg" role="radiogroup" aria-label={tr('Ενέργεια')}>
                      <button role="radio" aria-checked={cur.action === 'add'} className={cur.action === 'add' ? 'on' : ''} onClick={() => setCur({ action: 'add' })}>
                        {tr('Προσθήκη')}
                      </button>
                      {cur.duplicateOf && !cur.sameFile && (
                        <button role="radio" aria-checked={cur.action === 'replace'} className={cur.action === 'replace' ? 'on' : ''} onClick={() => setCur({ action: 'replace' })}>
                          {tr('Αντικατάσταση')}
                        </button>
                      )}
                      <button role="radio" aria-checked={cur.action === 'skip'} className={cur.action === 'skip' ? 'on' : ''} onClick={() => setCur({ action: 'skip' })}>
                        {tr('Παράλειψη')}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {cur.pdf.error && <Notice tone="bad">{cur.pdf.error}</Notice>}
              {cur.duplicateOf && (
                <Notice tone="info">
                  {cur.sameFile ? tr('Αυτό το αρχείο έχει ήδη εισαχθεί') : tr('Υπάρχει ήδη λογαριασμός για την ίδια περίοδο')}: {cur.duplicateOf.supplier} {shortPeriod(cur.duplicateOf.periodStart, cur.duplicateOf.periodEnd)}{tr(', έκδοση')}{' '}
                  {formatDate(cur.duplicateOf.issueDate)}, {eur(cur.duplicateOf.total)}.
                </Notice>
              )}
              {r && r.missing.length > 0 && (
                <Notice tone="warn">
                  {tr('Δεν βρέθηκαν:')} <b>{r.missing.join(', ')}</b>{tr('. Συμπληρώστε τα από το PDF.')}
                </Notice>
              )}
              {r && r.warnings.length > 0 && (
                <Notice tone="warn">
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {r.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </Notice>
              )}
              {cur.bill && cur.action !== 'skip' ? (
                <ElectricityForm value={cur.bill} onChange={(bill) => setCur({ bill })} errors={errors} checks={r?.checks} />
              ) : cur.bill ? (
                <div className="empty">
                  <Icon name="info" size={24} />
                  {tr('Ο λογαριασμός θα παραλειφθεί. Επιλέξτε «Προσθήκη» για να τον δείτε και να τον προσθέσετε.')}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
