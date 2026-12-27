import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { appName, tr } from '../../core/i18n';
import type { AppInfo, LoadedFile, ParsedPdf, Settings } from '../../shared/api';
import { basename } from './components/common';
import { Button, Icon, IconTile, Notice, ToastProvider, UTILITY, useToast, type Tone } from './components/ui';
import { AppContext, type AppCtx, type PageKey } from './context';
import { PdfImport } from './import/PdfImport';
import { Assets } from './pages/Assets';
import { Electricity } from './pages/Electricity';
import { Fuel } from './pages/Fuel';
import { Overview } from './pages/Overview';
import { SettingsPage } from './pages/Settings';
import { Telecom } from './pages/Telecom';
import { Water } from './pages/Water';
import { Welcome } from './pages/Welcome';
import { DataProvider, useStore, type SaveStatus } from './store';
import { chartTheme, useResolvedTheme } from './theme';

type Boot = { state: 'loading' } | { state: 'welcome'; error?: string } | { state: 'ready'; loaded: LoadedFile };

export function App() {
  const [info, setInfo] = useState<AppInfo>();
  const [settings, setSettingsState] = useState<Settings>();
  const [boot, setBoot] = useState<Boot>({ state: 'loading' });
  const mode = useResolvedTheme(settings?.theme ?? 'system');

  useEffect(() => {
    void (async () => {
      const [i, s] = await Promise.all([window.api.info(), window.api.getSettings()]);
      setInfo(i);
      setSettingsState(s);
      const r = await window.api.openCurrent();
      if (!r) setBoot({ state: 'welcome' });
      else if ('error' in r) setBoot({ state: 'welcome', error: tr('Δεν ήταν δυνατό να ανοίξει το {0}: {1}', r.path, r.error) });
      else setBoot({ state: 'ready', loaded: r });
    })();
  }, []);

  const setSettings = useCallback((patch: Partial<Settings>) => {
    void window.api.setSettings(patch).then(setSettingsState);
  }, []);

  const onLoaded = useCallback((l: LoadedFile) => {
    void window.api.getSettings().then(setSettingsState);
    setBoot((b) => (b.state === 'ready' ? { state: 'ready', loaded: l } : b));
  }, []);

  if (!info || !settings || boot.state === 'loading') return <div className="loading">{tr('Φόρτωση…')}</div>;

  return (
    <ToastProvider>
      {boot.state === 'welcome' ? (
        <Welcome
          info={info}
          settings={settings}
          error={boot.error}
          onOpened={(l) => {
            void window.api.getSettings().then(setSettingsState);
            setBoot({ state: 'ready', loaded: l });
          }}
        />
      ) : (
        <DataProvider initial={boot.loaded} onLoaded={onLoaded}>
          <Shell info={info} settings={settings} setSettings={setSettings} mode={mode} warnings={boot.loaded.warnings} />
        </DataProvider>
      )}
    </ToastProvider>
  );
}

const NAV: Array<{ key: PageKey; label: string; icon: string; tone?: Tone } | 'sep'> = [
  { key: 'overview', label: tr('Επισκόπηση'), icon: 'overview' },
  'sep',
  ...(['electricity', 'water', 'fuel', 'internet', 'mobile'] as const).map((k) => ({ key: k, ...UTILITY[k] })),
  'sep',
  { key: 'assets', label: tr('Ακίνητα & οχήματα'), icon: 'home', tone: 'home' },
  { key: 'settings', label: tr('Αρχείο & ρυθμίσεις'), icon: 'settings' },
];

const STATUS_TEXT: Record<SaveStatus, string> = {
  saved: tr('Αποθηκεύτηκε'),
  pending: tr('Αλλαγές προς αποθήκευση…'),
  saving: tr('Αποθήκευση…'),
  error: tr('Σφάλμα αποθήκευσης'),
  conflict: tr('Το αρχείο άλλαξε στον δίσκο'),
};

function Shell({ info, settings, setSettings, mode, warnings }: { info: AppInfo; settings: Settings; setSettings: (p: Partial<Settings>) => void; mode: 'light' | 'dark'; warnings: string[] }) {
  const store = useStore();
  const { file, path, status, error } = store;
  const toast = useToast();
  const [page, setPage] = useState<PageKey>('overview');
  const [propertyId, setPropertyId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [parsed, setParsed] = useState<ParsedPdf[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [shownWarnings, setShownWarnings] = useState(warnings);
  const mainRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [page]);
  useEffect(() => setShownWarnings(warnings), [warnings]);

  // Keep the selected property and vehicle valid when the lists change.
  const properties = file.properties.filter((p) => !p.archived);
  const vehicles = file.vehicles.filter((v) => !v.archived);
  const pid = file.properties.some((p) => p.id === propertyId) ? propertyId : (properties[0]?.id ?? file.properties[0]?.id ?? '');
  const vid = file.vehicles.some((v) => v.id === vehicleId) ? vehicleId : (vehicles[0]?.id ?? file.vehicles[0]?.id ?? '');

  const importPdfs = useCallback(
    async (paths?: string[]) => {
      setBusy(true);
      try {
        const r = paths ? await window.api.parsePdfs(paths) : await window.api.pickPdfs();
        if (r.length) {
          setPage('electricity');
          setParsed(r);
        }
      } catch (e) {
        toast(tr('Η ανάγνωση απέτυχε: {0}', (e as Error).message));
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );

  const ctx = useMemo<AppCtx>(
    () => ({
      theme: chartTheme(mode),
      info,
      settings,
      setSettings,
      propertyId: pid,
      setPropertyId,
      vehicleId: vid,
      setVehicleId,
      navigate: setPage,
      importPdfs: (p) => void importPdfs(p),
    }),
    [mode, info, settings, setSettings, pid, vid, importPdfs],
  );

  // Drag & drop PDFs anywhere in the window.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const files = [...(e.dataTransfer?.files ?? [])];
      const pdfs = files.filter((f) => f.name.toLowerCase().endsWith('.pdf')).map((f) => window.api.pathForFile(f));
      if (pdfs.length) void importPdfs(pdfs);
      else if (files.length) toast(tr('Σύρετε αρχεία PDF λογαριασμών ρεύματος. Τα Excel εισάγονται από τις ρυθμίσεις.'));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [importPdfs, toast]);

  let content: ReactNode;
  switch (page) {
    case 'overview':
      content = <Overview />;
      break;
    case 'electricity':
      content = <Electricity />;
      break;
    case 'water':
      content = <Water />;
      break;
    case 'fuel':
      content = <Fuel />;
      break;
    case 'internet':
    case 'mobile':
      content = <Telecom key={page} kind={page} />;
      break;
    case 'assets':
      content = <Assets />;
      break;
    case 'settings':
      content = <SettingsPage />;
      break;
  }

  const dot = status === 'saved' ? 'ok' : status === 'error' || status === 'conflict' ? 'err' : 'busy';

  return (
    <AppContext.Provider value={ctx}>
      <div className="app">
        <nav className="sidebar" aria-label={tr('Κύριο μενού')}>
          <div className="brand">
            <div className="brand-mark">
              <Icon name="file" />
            </div>
            <div>
              <div className="brand-name">{appName()}</div>
              <div className="brand-sub">{tr('ρεύμα · νερό · καύσιμα')}</div>
            </div>
          </div>
          {NAV.map((n, i) =>
            n === 'sep' ? (
              <div key={i} className="nav-sep" />
            ) : (
              <button key={n.key} className={`nav-item${page === n.key ? ' active' : ''}`} onClick={() => setPage(n.key)} aria-current={page === n.key ? 'page' : undefined}>
                <IconTile icon={n.icon} tone={n.tone} size="sm" />
                {n.label}
              </button>
            ),
          )}
          {(properties.length > 1 || vehicles.length > 1) && <div className="nav-sep" />}
          {properties.length > 1 && (
            <div className="side-select">
              <label htmlFor="side-prop">{tr('Ακίνητο')}</label>
              <select id="side-prop" className="select" value={pid} onChange={(e) => setPropertyId(e.target.value)}>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {vehicles.length > 1 && (
            <div className="side-select">
              <label htmlFor="side-veh">{tr('Όχημα')}</label>
              <select id="side-veh" className="select" value={vid} onChange={(e) => setVehicleId(e.target.value)}>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="sidebar-foot">
            <button className="file-chip link" style={{ color: 'var(--text-2)', textDecoration: 'none' }} title={tr('{0}\n(άνοιγμα φακέλου)', path)} onClick={() => void window.api.revealDataFile()}>
              <Icon name="folder" size={14} />
              <span>{basename(path)}</span>
            </button>
            <div className="save-state" title={error}>
              <span className={`dot ${dot}`} />
              {STATUS_TEXT[status]}
            </div>
          </div>
        </nav>
        <div className="main" ref={mainRef}>
          {status === 'conflict' && (
            <div className="banner bad" role="alert">
              <Icon name="alert" />
              <span className="grow">
                {tr('Το αρχείο δεδομένων άλλαξε στον δίσκο από άλλο πρόγραμμα ή υπολογιστή, οπότε η αυτόματη αποθήκευση σταμάτησε για να μη χαθεί τίποτα.')}
              </span>
              <Button size="sm" onClick={() => void store.reloadFromDisk()}>
                {tr('Φόρτωση από τον δίσκο')}
              </Button>
              <Button size="sm" variant="danger" onClick={() => void store.forceSave()}>
                {tr('Αντικατάσταση με αυτά που βλέπω')}
              </Button>
            </div>
          )}
          {status === 'error' && (
            <div className="banner bad" role="alert">
              <Icon name="alert" />
              <span className="grow">{tr('Η αποθήκευση απέτυχε:')} {error}</span>
              <Button size="sm" onClick={() => void store.retrySave()}>
                {tr('Δοκιμή ξανά')}
              </Button>
            </div>
          )}
          {shownWarnings.length > 0 && (
            <div style={{ padding: '16px 28px 0' }}>
              <Notice tone="warn">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <div>
                    {tr('Κατά το άνοιγμα του αρχείου διορθώθηκαν τα εξής:')}
                    <ul>
                      {shownWarnings.slice(0, 8).map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setShownWarnings([])}>
                    {tr('Εντάξει')}
                  </Button>
                </div>
              </Notice>
            </div>
          )}
          {content}
        </div>
      </div>
      {busy && (
        <div className="drop-hint" style={{ pointerEvents: 'auto', borderStyle: 'solid' }}>
          {tr('Ανάγνωση PDF…')}
        </div>
      )}
      {dragging && !busy && <div className="drop-hint">{tr('Αφήστε τα PDF εδώ για εισαγωγή λογαριασμών ρεύματος')}</div>}
      {parsed && <PdfImport parsed={parsed} onClose={() => setParsed(null)} />}
    </AppContext.Provider>
  );
}
