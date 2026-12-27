import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, shell } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { detectSheetKind } from '../core/import/excel';
import { appName, getLang, LANGUAGES, setLang, tr } from '../core/i18n';
import { DataFileError, newDataFile, normaliseDataFile } from '../core/model';
import { parseElectricityBill } from '../core/pdf';
import type { DataFile } from '../core/types';
import type { LoadedFile, ParsedPdf, SaveResult, Settings, Workbook } from '../shared/api';
import { readWorkbook } from './excelRead';
import { extractPdf } from './pdfExtract';
import { getSettings, startLanguage, updateSettings } from './settings';
import { backup, backupDir, ConflictError, loadDataFile, saveDataFile } from './storage';

// A separate settings folder for testing, so a test run never touches the real settings.
if (process.env.BILLS_TRACKER_USER_DATA) app.setPath('userData', process.env.BILLS_TRACKER_USER_DATA);
setLang(startLanguage());
// Date fields read dd/mm/yyyy in both languages.
app.commandLine.appendSwitch('lang', getLang() === 'el' ? 'el' : 'en-GB');

let win: BrowserWindow | null = null;
/** Path and modification time of the open data file. */
let current: { path: string; mtimeMs: number } | null = null;
/** Saves still being written; quitting waits for them. */
const inflightSaves = new Set<Promise<unknown>>();

const jsonFilter = () => [{ name: tr('Δεδομένα λογαριασμών (JSON)'), extensions: ['json'] }];

function demoPath(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath ?? '', 'demo', 'demo-data.json'),
    path.join(app.getAppPath(), 'demo', 'demo-data.json'),
  ];
  return candidates.find((p) => existsSync(p));
}

function errorMessage(e: unknown): string {
  if (e instanceof DataFileError) return e.message;
  const err = e as NodeJS.ErrnoException;
  if (err?.code === 'ENOENT') return tr('Το αρχείο δεν βρέθηκε.');
  if (err?.code === 'EACCES' || err?.code === 'EPERM') return tr('Δεν υπάρχει δικαίωμα πρόσβασης στο αρχείο.');
  return err?.message ?? String(e);
}

async function open(filePath: string): Promise<LoadedFile> {
  const loaded = await loadDataFile(filePath);
  current = { path: filePath, mtimeMs: loaded.mtimeMs };
  await updateSettings({ dataFile: filePath });
  win?.setTitle(`${appName()} — ${path.basename(filePath)}`);
  return loaded;
}

async function writeNew(filePath: string, file: DataFile): Promise<LoadedFile> {
  const settings = await getSettings();
  await saveDataFile(filePath, file, { keepBackups: settings.backupsToKeep, force: true });
  return open(filePath);
}

/** The example data, with its few names in the interface language. */
async function demoData(source: string): Promise<DataFile> {
  const { file } = normaliseDataFile(JSON.parse(await readFile(source, 'utf8')));
  for (const x of [...file.properties, ...file.vehicles, ...file.subscriptions]) x.name = tr(x.name);
  for (const v of file.vehicles) if (v.fuelType) v.fuelType = tr(v.fuelType);
  return file;
}

function starterData(): DataFile {
  const file = newDataFile();
  for (const x of [...file.properties, ...file.vehicles]) x.name = tr(x.name);
  for (const v of file.vehicles) if (v.fuelType) v.fuelType = tr(v.fuelType);
  return file;
}

function defaultDataPath(): string {
  return path.join(app.getPath('documents'), appName(), 'bills-data.json');
}

async function parsePaths(paths: string[]): Promise<ParsedPdf[]> {
  const out: ParsedPdf[] = [];
  for (const p of paths) {
    const name = path.basename(p);
    try {
      const bytes = await readFile(p);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const doc = await extractPdf(p);
      out.push({ path: p, name, sha256, result: parseElectricityBill(doc) });
    } catch (e) {
      out.push({ path: p, name, sha256: '', error: errorMessage(e) });
    }
  }
  return out;
}

function registerIpc(): void {
  ipcMain.handle('info', async () => ({
    version: app.getVersion(),
    platform: process.platform,
    userDataPath: app.getPath('userData'),
    demoAvailable: !!demoPath(),
    language: getLang(),
  }));
  ipcMain.handle('settings:get', () => getSettings());
  ipcMain.handle('settings:set', async (_e, patch: Partial<Settings>) => {
    const s = await updateSettings(patch);
    if (patch.theme) nativeTheme.themeSource = patch.theme;
    if (patch.language && LANGUAGES.includes(patch.language)) {
      setLang(patch.language);
      if (current) win?.setTitle(`${appName()} — ${path.basename(current.path)}`);
      else win?.setTitle(appName());
    }
    return s;
  });

  ipcMain.handle('data:open-current', async () => {
    const s = await getSettings();
    if (!s.dataFile) return null;
    try {
      return await open(s.dataFile);
    } catch (e) {
      return { error: errorMessage(e), path: s.dataFile };
    }
  });

  ipcMain.handle('data:open-dialog', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: tr('Άνοιγμα αρχείου δεδομένων'),
      properties: ['openFile'],
      filters: jsonFilter(),
    });
    if (r.canceled || !r.filePaths[0]) return null;
    try {
      return await open(r.filePaths[0]);
    } catch (e) {
      return { error: errorMessage(e) };
    }
  });

  ipcMain.handle('data:open-path', async (_e, p: string) => {
    try {
      return await open(p);
    } catch (e) {
      return { error: errorMessage(e) };
    }
  });

  ipcMain.handle('data:create', async (_e, opts: { demo: boolean }) => {
    const r = await dialog.showSaveDialog(win!, {
      title: tr('Πού να αποθηκεύονται τα δεδομένα;'),
      defaultPath: opts.demo ? path.join(path.dirname(defaultDataPath()), 'demo-data.json') : defaultDataPath(),
      filters: jsonFilter(),
    });
    if (r.canceled || !r.filePath) return null;
    try {
      const demo = opts.demo ? demoPath() : undefined;
      return await writeNew(r.filePath, demo ? await demoData(demo) : starterData());
    } catch (e) {
      return { error: errorMessage(e) };
    }
  });

  ipcMain.handle('data:reload', async () => {
    if (!current) return null;
    try {
      return await open(current.path);
    } catch (e) {
      return { error: errorMessage(e) };
    }
  });

  ipcMain.handle('data:save', async (_e, file: DataFile, expectedMtimeMs: number, force?: boolean): Promise<SaveResult> => {
    if (!current) return { ok: false, message: tr('Δεν υπάρχει ανοιχτό αρχείο δεδομένων.') };
    try {
      const s = await getSettings();
      const writing = saveDataFile(current.path, file, { expectedMtimeMs, keepBackups: s.backupsToKeep, force });
      inflightSaves.add(writing);
      const r = await writing.finally(() => inflightSaves.delete(writing));
      current.mtimeMs = r.mtimeMs;
      return { ok: true, mtimeMs: r.mtimeMs, backup: r.backup };
    } catch (e) {
      if (e instanceof ConflictError) return { ok: false, conflict: true, message: e.message };
      return { ok: false, message: errorMessage(e) };
    }
  });

  ipcMain.handle('data:save-as', async (_e, file: DataFile) => {
    const r = await dialog.showSaveDialog(win!, {
      title: tr('Μεταφορά δεδομένων σε νέα θέση'),
      defaultPath: current?.path ?? defaultDataPath(),
      filters: jsonFilter(),
    });
    if (r.canceled || !r.filePath) return null;
    try {
      return await writeNew(r.filePath, file);
    } catch (e) {
      return { error: errorMessage(e) };
    }
  });

  ipcMain.handle('data:export-copy', async (_e, file: DataFile) => {
    const d = new Date();
    const name = `bills-data-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    const r = await dialog.showSaveDialog(win!, { title: tr('Εξαγωγή αντιγράφου'), defaultPath: name, filters: jsonFilter() });
    if (r.canceled || !r.filePath) return null;
    const { serialiseDataFile } = await import('../core/model');
    await writeFile(r.filePath, serialiseDataFile(file), 'utf8');
    return r.filePath;
  });

  ipcMain.handle('data:backup-now', async () => {
    if (!current) return { error: tr('Δεν υπάρχει ανοιχτό αρχείο.') };
    try {
      const s = await getSettings();
      return { path: await backup(current.path, s.backupsToKeep, true) };
    } catch (e) {
      return { error: errorMessage(e) };
    }
  });

  ipcMain.handle('data:reveal', () => {
    if (current) shell.showItemInFolder(current.path);
  });
  ipcMain.handle('data:open-backups', async () => {
    if (!current) return;
    const dir = backupDir(current.path);
    if (existsSync(dir)) await shell.openPath(dir);
    else shell.showItemInFolder(current.path);
  });

  ipcMain.handle('pdf:pick', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: tr('Επιλογή λογαριασμών ρεύματος (PDF)'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (r.canceled) return [];
    return parsePaths(r.filePaths);
  });
  ipcMain.handle('pdf:parse', (_e, paths: string[]) => parsePaths(paths.filter((p) => p.toLowerCase().endsWith('.pdf'))));

  ipcMain.handle('excel:pick', async (): Promise<Workbook | { error: string } | null> => {
    const r = await dialog.showOpenDialog(win!, {
      title: tr('Εισαγωγή από Excel'),
      properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    try {
      const sheets = await readWorkbook(r.filePaths[0]);
      return { path: r.filePaths[0], sheets: sheets.map((s) => ({ ...s, kind: detectSheetKind(s.matrix) })) };
    } catch (e) {
      return { error: errorMessage(e) };
    }
  });

  ipcMain.handle('text:save', async (_e, defaultName: string, content: string, filterName: string, extensions: string[]) => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: defaultName, filters: [{ name: filterName, extensions }] });
    if (r.canceled || !r.filePath) return null;
    // BOM so Excel opens Greek CSV correctly
    await writeFile(r.filePath, extensions.includes('csv') ? '\uFEFF' + content : content, 'utf8');
    return r.filePath;
  });

  ipcMain.handle('shell:open-path', (_e, p: string) => shell.openPath(p));
}

async function createWindow(): Promise<void> {
  const settings = await getSettings();
  nativeTheme.themeSource = settings.theme;
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1080,
    minHeight: 680,
    title: appName(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0b0b' : '#f9f9f9',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // Links open in the system browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://localhost') && !url.startsWith('file://')) e.preventDefault();
  });
  if (process.env.ELECTRON_RENDERER_URL) await win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else await win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(
    app.isPackaged
      ? null
      : Menu.buildFromTemplate([
          { label: 'Dev', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }] },
        ]),
  );
  registerIpc();
  await createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Before the process ends: let pending saves finish.
app.on('will-quit', (e) => {
  if (!inflightSaves.size) return;
  e.preventDefault();
  // Quit again on a later tick: a quit() during this event would be ignored.
  void Promise.allSettled([...inflightSaves]).then(() => setImmediate(() => app.quit()));
});
