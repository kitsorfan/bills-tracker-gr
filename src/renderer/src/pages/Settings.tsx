import { useState } from 'react';
import { serialiseDataFile } from '../../../core/model';
import type { LoadedFile, Theme, Workbook } from '../../../shared/api';
import { basename, dirname, LanguagePicker, PageTitle } from '../components/common';
import { Button, Card, NumberInput, Segmented, useConfirm, useToast } from '../components/ui';
import { useApp } from '../context';
import { ExcelImport } from '../import/ExcelImport';
import { useStore } from '../store';
import { tr } from '../../../core/i18n';

export function SettingsPage() {
  const store = useStore();
  const { file, path } = store;
  const { settings, setSettings } = useApp();
  const toast = useToast();
  const [confirm, confirmNode] = useConfirm();
  const [workbook, setWorkbook] = useState<Workbook | null>(null);

  const handle = (r: LoadedFile | { error: string } | null, ok: string) => {
    if (!r) return;
    if ('error' in r) toast(tr('Σφάλμα: {0}', r.error));
    else {
      store.setLoaded(r);
      toast(ok);
    }
  };

  const flushFirst = async () => void (await store.flush());

  const openOther = async () => {
    await flushFirst();
    handle(await window.api.openDialog(), tr('Άνοιξε το αρχείο'));
  };
  const createNew = async () => {
    const ok = await confirm(
      <>
        {tr('Θα δημιουργηθεί ένα νέο, άδειο αρχείο δεδομένων (μόνο με το ακίνητο και το όχημα) και η εφαρμογή θα δουλεύει πλέον σε αυτό. Το τρέχον αρχείο μένει ως έχει στον δίσκο.')}
      </>,
      { confirm: tr('Νέο αρχείο') },
    );
    if (!ok) return;
    await flushFirst();
    handle(await window.api.create({ demo: false }), tr('Δημιουργήθηκε νέο αρχείο'));
  };
  const saveAs = async () => handle(await window.api.saveAs(file), tr('Το αρχείο αποθηκεύτηκε στη νέα θέση· οι αλλαγές γράφονται πλέον εκεί'));
  const exportCopy = async () => {
    const p = await window.api.exportCopy(file);
    if (p) toast(tr('Αποθηκεύτηκε αντίγραφο: {0}', basename(p)));
  };
  const backupNow = async () => {
    await flushFirst();
    const r = await window.api.backupNow();
    toast(r.path ? tr('Αντίγραφο ασφαλείας: {0}', basename(r.path)) : tr('Σφάλμα: {0}', r.error));
  };
  const pickExcel = async () => {
    const r = await window.api.pickWorkbook();
    if (!r) return;
    if ('error' in r) toast(tr('Σφάλμα: {0}', r.error));
    else setWorkbook(r);
  };

  const sizeKb = Math.round(new Blob([serialiseDataFile(file)]).size / 1024);

  return (
    <div className="page">
      <div className="page-head">
        <PageTitle icon="settings" title={tr('Αρχείο & ρυθμίσεις')} />
      </div>

      <div className="grid two">
        <Card title={tr('Αρχείο δεδομένων')} sub={tr('Όλα τα στοιχεία βρίσκονται σε αυτό το αρχείο JSON. Αποθηκεύεται αυτόματα σε κάθε αλλαγή.')}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div>
              <div style={{ fontWeight: 600 }}>{basename(path)}</div>
              <div className="path">{dirname(path)}</div>
              <div className="small muted" style={{ marginTop: 4 }}>
                {tr('{0} λογαριασμοί ρεύματος · {1} νερού · {2} γεμίσματα · {3} ίντερνετ/κινητού · {4} KB', file.electricity.length, file.water.length, file.fuel.length, file.telecom.length, sizeKb)}
              </div>
            </div>
            <div className="toolbar">
              <Button icon="folder" onClick={() => void window.api.revealDataFile()}>
                {tr('Εμφάνιση στον φάκελο')}
              </Button>
              <Button onClick={() => void saveAs()}>{tr('Μετακίνηση / αποθήκευση ως…')}</Button>
              <Button icon="download" onClick={() => void exportCopy()}>
                {tr('Εξαγωγή αντιγράφου')}
              </Button>
            </div>
            <div className="toolbar">
              <Button variant="ghost" onClick={() => void openOther()}>
                {tr('Άνοιγμα άλλου αρχείου…')}
              </Button>
              <Button variant="ghost" onClick={() => void createNew()}>
                {tr('Νέο αρχείο…')}
              </Button>
            </div>
            <p className="small muted">
              {tr('Συμβουλή: βάλτε το αρχείο σε φάκελο που συγχρονίζεται ή παίρνει αντίγραφα ασφαλείας. Αν αλλάξει από άλλον υπολογιστή όσο η εφαρμογή είναι ανοιχτή, η αποθήκευση σταματά και σας ρωτά τι να κρατήσει.')}
            </p>
          </div>
        </Card>

        <Card title={tr('Αντίγραφα ασφαλείας')} sub={tr('Πριν από κάθε αποθήκευση κρατιέται αντίγραφο του προηγούμενου αρχείου, έως ένα την ώρα.')}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div className="path">{`${dirname(path)}${path.includes('\\') ? '\\' : '/'}${basename(path).replace(/\.json$/i, '')}-backups`}</div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <span>{tr('Να κρατιούνται τα')}</span>
              <div style={{ width: 80 }}>
                <NumberInput
                  ariaLabel={tr('Πλήθος αντιγράφων')}
                  value={settings.backupsToKeep}
                  digits={0}
                  onChange={(v) => v !== undefined && v >= 1 && v <= 1000 && setSettings({ backupsToKeep: Math.round(v) })}
                />
              </div>
              <span>{tr('πιο πρόσφατα')}</span>
            </div>
            <div className="toolbar">
              <Button onClick={() => void backupNow()}>{tr('Αντίγραφο τώρα')}</Button>
              <Button icon="folder" variant="ghost" onClick={() => void window.api.openBackupsFolder()}>
                {tr('Άνοιγμα φακέλου')}
              </Button>
            </div>
          </div>
        </Card>

        <Card title={tr('Εισαγωγή')} sub={tr('Λογαριασμοί ρεύματος από PDF (σύρετέ τα στο παράθυρο) ή γραμμές από πίνακες Excel.')}>
          <div className="toolbar">
            <Button icon="upload" onClick={() => void pickExcel()}>
              {tr('Εισαγωγή από Excel…')}
            </Button>
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>
            {tr('Αναγνωρίζονται οι πίνακες «Κατανάλωση Ρεύματος», «Κατανάλωση Νερού» και «κατανάλωση βενζίνης». Γραμμές που υπάρχουν ήδη παραλείπονται.')}
          </p>
        </Card>

        <Card title={tr('Εμφάνιση')}>
          <div style={{ marginBottom: 12 }}>
            <LanguagePicker beforeReload={flushFirst} />
          </div>
          <Segmented<Theme>
            label={tr('Θέμα')}
            value={settings.theme}
            onChange={(theme) => setSettings({ theme })}
            options={[
              { value: 'system', label: tr('Όπως το σύστημα') },
              { value: 'light', label: tr('Φωτεινό') },
              { value: 'dark', label: tr('Σκούρο') },
            ]}
          />
        </Card>
      </div>
      {workbook && <ExcelImport workbook={workbook} onClose={() => setWorkbook(null)} />}
      {confirmNode}
    </div>
  );
}
