import { useState } from 'react';
import { appName, tr } from '../../../core/i18n';
import type { AppInfo, LoadedFile, Settings } from '../../../shared/api';
import { basename, dirname, LanguagePicker } from '../components/common';
import { Icon, Notice } from '../components/ui';

/** First screen: create a data file or open one. */
export function Welcome({ info, settings, error, onOpened }: { info: AppInfo; settings: Settings; error?: string; onOpened: (l: LoadedFile) => void }) {
  const [err, setErr] = useState(error);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<LoadedFile | { error: string } | null>) => {
    setBusy(true);
    try {
      const r = await fn();
      if (!r) return;
      if ('error' in r) setErr(r.error);
      else onOpened(r);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="welcome">
      <div className="card welcome-card">
        <LanguagePicker />
        <div>
          <h1>{appName()}</h1>
          <p className="muted" style={{ marginTop: 6 }}>
            {tr('Ρεύμα και νερό για το σπίτι, καύσιμα για το αυτοκίνητο. Όλα μένουν σε ένα αρχείο JSON, στον φάκελο που διαλέγετε εσείς, ώστε να μπαίνει στα αντίγραφα ασφαλείας σας.')}
          </p>
        </div>
        {err && <Notice tone="bad">{err}</Notice>}

        <button className="choice" disabled={busy} onClick={() => void run(() => window.api.create({ demo: false }))}>
          <Icon name="plus" size={20} />
          <span className="t">{tr('Νέο αρχείο δεδομένων')}</span>
          <span className="d">{tr('Διαλέγετε πού θα αποθηκευτεί. Ξεκινά με ένα ακίνητο και ένα όχημα, που τα ονομάζετε από τη σελίδα «Ακίνητα & οχήματα».')}</span>
        </button>
        {info.demoAvailable && (
          <button className="choice" disabled={busy} onClick={() => void run(() => window.api.create({ demo: true }))}>
            <Icon name="overview" size={20} />
            <span className="t">{tr('Δοκιμή με παραδείγματα')}</span>
            <span className="d">{tr('Ένα ξεχωριστό αρχείο με φανταστικούς λογαριασμούς, για να δείτε πώς δουλεύει η εφαρμογή.')}</span>
          </button>
        )}

        <button className="choice" disabled={busy} onClick={() => void run(() => window.api.openDialog())}>
          <Icon name="folder" size={20} />
          <span className="t">{tr('Άνοιγμα υπάρχοντος αρχείου')}</span>
          <span className="d">{tr('Ένα αρχείο .json που φτιάχτηκε από την εφαρμογή, π.χ. από άλλον υπολογιστή ή από αντίγραφο ασφαλείας.')}</span>
        </button>

        {settings.recent.length > 0 && (
          <div>
            <div className="kpi-label" style={{ marginBottom: 6 }}>
              {tr('Πρόσφατα')}
            </div>
            {settings.recent.map((p) => (
              <div className="list-row" key={p}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{basename(p)}</div>
                  <div className="path">{dirname(p)}</div>
                </div>
                <button className="btn sm" disabled={busy} onClick={() => void run(() => window.api.openPath(p))}>
                  {tr('Άνοιγμα')}
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="small muted">
          {tr('Το αρχείο αποθηκεύεται αυτόματα σε κάθε αλλαγή. Αντίγραφα ασφαλείας (έως ένα την ώρα) μπαίνουν στον φάκελο «όνομα-backups» δίπλα του.')}
        </p>
      </div>
    </div>
  );
}
