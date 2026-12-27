import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DataFileError, normaliseDataFile, serialiseDataFile } from '../core/model';
import type { DataFile } from '../core/types';
import type { LoadedFile } from '../shared/api';
import { tr } from '../core/i18n';

/**
 * The data file on disk.
 *
 * Saves are atomic (write a temporary file, then rename over the old one) and
 * refuse to overwrite a file that changed since it was loaded (for example by
 * a sync tool or another copy of the app). Before overwriting, the previous
 * version is copied to "<name>-backups/" next to the file, at most once an
 * hour, keeping the newest N copies.
 */

const BACKUP_INTERVAL_MS = 60 * 60 * 1000;

export async function loadDataFile(filePath: string): Promise<LoadedFile> {
  const text = await readFile(filePath, 'utf8');
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new DataFileError(tr('Το αρχείο δεν είναι έγκυρο JSON: {0}', (e as Error).message));
  }
  const { file, warnings } = normaliseDataFile(raw);
  const s = await stat(filePath);
  return { path: filePath, file, warnings, mtimeMs: s.mtimeMs };
}

export class ConflictError extends Error {}

export function backupDir(filePath: string): string {
  const base = path.basename(filePath, path.extname(filePath));
  return path.join(path.dirname(filePath), `${base}-backups`);
}

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function listBackups(filePath: string): Promise<string[]> {
  const dir = backupDir(filePath);
  try {
    const base = path.basename(filePath, path.extname(filePath));
    return (await readdir(dir))
      .filter((n) => n.startsWith(base + '-') && n.endsWith('.json'))
      .sort()
      .map((n) => path.join(dir, n));
  } catch {
    return [];
  }
}

/** Copies the current file into the backups folder and prunes old copies. */
export async function backup(filePath: string, keep: number, force = false): Promise<string | undefined> {
  try {
    await stat(filePath);
  } catch {
    return undefined; // nothing to back up yet
  }
  const existing = await listBackups(filePath);
  if (!force && existing.length) {
    const newest = await stat(existing[existing.length - 1]);
    if (Date.now() - newest.mtimeMs < BACKUP_INTERVAL_MS) return undefined;
  }
  const dir = backupDir(filePath);
  await mkdir(dir, { recursive: true });
  const base = path.basename(filePath, path.extname(filePath));
  const target = path.join(dir, `${base}-${stamp()}.json`);
  await copyFile(filePath, target);
  const all = await listBackups(filePath);
  for (const old of all.slice(0, Math.max(0, all.length - keep))) await rm(old, { force: true });
  return target;
}

export async function saveDataFile(
  filePath: string,
  file: DataFile,
  opts: { expectedMtimeMs?: number; keepBackups: number; force?: boolean },
): Promise<{ mtimeMs: number; backup?: string }> {
  let exists = true;
  try {
    const s = await stat(filePath);
    if (!opts.force && opts.expectedMtimeMs !== undefined && Math.abs(s.mtimeMs - opts.expectedMtimeMs) > 1) {
      throw new ConflictError(tr('Το αρχείο δεδομένων άλλαξε εκτός εφαρμογής από τότε που ανοίχτηκε.'));
    }
  } catch (e) {
    if (e instanceof ConflictError) throw e;
    exists = false;
  }
  const backupPath = exists ? await backup(filePath, opts.keepBackups) : undefined;
  const toWrite: DataFile = { ...file, updatedAt: new Date().toISOString() };
  const tmp = `${filePath}.tmp-${process.pid}`;
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(tmp, serialiseDataFile(toWrite), 'utf8');
  await rename(tmp, filePath);
  const s = await stat(filePath);
  return { mtimeMs: s.mtimeMs, backup: backupPath };
}
