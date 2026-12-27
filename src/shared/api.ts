import type { Matrix, SheetKind } from '../core/import/excel';
import type { ParseResult } from '../core/pdf';
import type { DataFile } from '../core/types';
import type { Lang } from '../core/i18n';

/** The contract between the renderer and the main process (exposed as window.api). */

export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  dataFile?: string;
  recent: string[];
  backupsToKeep: number;
  theme: Theme;
  /** Interface language; empty = the system's (Greek or English). */
  language?: Lang;
}

export interface LoadedFile {
  path: string;
  file: DataFile;
  warnings: string[];
  mtimeMs: number;
}

export type SaveResult =
  | { ok: true; mtimeMs: number; backup?: string }
  | { ok: false; conflict: true; message: string }
  | { ok: false; conflict?: false; message: string };

export interface ParsedPdf {
  path: string;
  name: string;
  sha256: string;
  result?: ParseResult;
  error?: string;
}

export interface WorkbookSheet {
  name: string;
  kind?: SheetKind;
  matrix: Matrix;
}

export interface Workbook {
  path: string;
  sheets: WorkbookSheet[];
}

export interface AppInfo {
  version: string;
  platform: string;
  userDataPath: string;
  /** The example data file is there. */
  demoAvailable: boolean;
  /** Language in use. */
  language: Lang;
}

export interface Api {
  info(): Promise<AppInfo>;
  getSettings(): Promise<Settings>;
  setSettings(patch: Partial<Settings>): Promise<Settings>;

  /** Opens the file named in the settings, if there is one. */
  openCurrent(): Promise<LoadedFile | { error: string; path: string } | null>;
  openDialog(): Promise<LoadedFile | { error: string } | null>;
  openPath(path: string): Promise<LoadedFile | { error: string }>;
  create(opts: { demo: boolean }): Promise<LoadedFile | { error: string } | null>;
  reload(): Promise<LoadedFile | { error: string } | null>;
  save(file: DataFile, expectedMtimeMs: number, force?: boolean): Promise<SaveResult>;
  saveAs(file: DataFile): Promise<LoadedFile | { error: string } | null>;
  exportCopy(file: DataFile): Promise<string | null>;
  backupNow(): Promise<{ path?: string; error?: string }>;
  revealDataFile(): Promise<void>;
  openBackupsFolder(): Promise<void>;

  pickPdfs(): Promise<ParsedPdf[]>;
  parsePdfs(paths: string[]): Promise<ParsedPdf[]>;
  pickWorkbook(): Promise<Workbook | { error: string } | null>;
  saveText(defaultName: string, content: string, filterName: string, extensions: string[]): Promise<string | null>;
  openExternalPath(path: string): Promise<string>;
  /** Absolute path of a dropped File (Electron webUtils). */
  pathForFile(file: File): string;
}

declare global {
  interface Window {
    api: Api;
  }
}
