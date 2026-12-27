import { app } from 'electron';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { LANGUAGES, pickLang, type Lang } from '../core/i18n';
import type { Settings } from '../shared/api';

/** App settings (where the data file is, theme…), kept in the per-user app folder. */

const DEFAULTS: Settings = { recent: [], backupsToKeep: 30, theme: 'system' };

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

/** The language to start in, read synchronously because Chromium needs it before the app is ready. */
export function startLanguage(): Lang {
  try {
    const { language } = JSON.parse(readFileSync(settingsPath(), 'utf8')) as Partial<Settings>;
    if (language && LANGUAGES.includes(language)) return language;
  } catch {
    /* first run */
  }
  return pickLang(app.getPreferredSystemLanguages());
}

let cache: Settings | null = null;

export async function getSettings(): Promise<Settings> {
  if (cache) return cache;
  try {
    const raw = JSON.parse(await readFile(settingsPath(), 'utf8')) as Partial<Settings>;
    cache = { ...DEFAULTS, ...raw, recent: Array.isArray(raw.recent) ? raw.recent.slice(0, 8) : [] };
  } catch {
    cache = { ...DEFAULTS };
  }
  return cache;
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  if (patch.dataFile) next.recent = [patch.dataFile, ...next.recent.filter((p) => p !== patch.dataFile)].slice(0, 8);
  cache = next;
  const p = settingsPath();
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p + '.tmp', JSON.stringify(next, null, 2), 'utf8');
  await rename(p + '.tmp', p);
  return next;
}
