import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DataFile } from '../../core/types';
import type { LoadedFile } from '../../shared/api';

/**
 * Holds the open data file. Every change is written back to disk shortly
 * after it is made (debounced). If the file changed on disk in the meantime
 * (another computer, a sync tool), the save stops and the user decides.
 */

export type SaveStatus = 'saved' | 'pending' | 'saving' | 'error' | 'conflict';

interface Store {
  path: string;
  file: DataFile;
  status: SaveStatus;
  error?: string;
  /** Apply a change. The mutator gets a private copy it may modify. */
  update: (mutate: (draft: DataFile) => void) => void;
  /** Replace the whole document (undo, reload). */
  replace: (file: DataFile) => void;
  /** Overwrite the file on disk with what is shown, after a conflict. */
  forceSave: () => Promise<void>;
  /** Try a normal save again after an error. */
  retrySave: () => Promise<void>;
  /** Load what is on disk, dropping unsaved changes. */
  reloadFromDisk: () => Promise<void>;
  /** Write any pending change now and wait for it (before closing, updating, switching files). False if the file is not saved. */
  flush: () => Promise<boolean>;
  setLoaded: (l: LoadedFile) => void;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside DataProvider');
  return s;
}

export function DataProvider({ initial, children, onLoaded }: { initial: LoadedFile; children: ReactNode; onLoaded: (l: LoadedFile) => void }) {
  const [file, setFile] = useState<DataFile>(initial.file);
  const [path, setPath] = useState(initial.path);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [error, setError] = useState<string>();
  const mtime = useRef(initial.mtimeMs);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(file);
  const saving = useRef(false);
  /** A change is waiting for its debounced save. */
  const dirty = useRef(false);
  /** The last save succeeded. */
  const savedOk = useRef(true);

  const save = useCallback(async (force = false) => {
    if (saving.current) {
      // try again once the running save completes
      timer.current = setTimeout(() => void save(force), 200);
      return;
    }
    saving.current = true;
    dirty.current = false;
    setStatus('saving');
    try {
      const r = await window.api.save(latest.current, mtime.current, force);
      savedOk.current = r.ok;
      if (r.ok) {
        mtime.current = r.mtimeMs;
        setStatus('saved');
        setError(undefined);
      } else if (r.conflict) {
        setStatus('conflict');
        setError(r.message);
      } else {
        setStatus('error');
        setError(r.message);
      }
    } catch (e) {
      savedOk.current = false;
      setStatus('error');
      setError((e as Error).message);
    } finally {
      saving.current = false;
    }
  }, []);

  const schedule = useCallback(() => {
    dirty.current = true;
    setStatus('pending');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 400);
  }, [save]);

  const update = useCallback(
    (mutate: (draft: DataFile) => void) => {
      const draft = structuredClone(latest.current);
      mutate(draft);
      latest.current = draft;
      setFile(draft);
      schedule();
    },
    [schedule],
  );

  const replace = useCallback(
    (next: DataFile) => {
      latest.current = next;
      setFile(next);
      schedule();
    },
    [schedule],
  );

  const setLoaded = useCallback(
    (l: LoadedFile) => {
      if (timer.current) clearTimeout(timer.current);
      dirty.current = false;
      savedOk.current = true;
      latest.current = l.file;
      mtime.current = l.mtimeMs;
      setFile(l.file);
      setPath(l.path);
      setStatus('saved');
      setError(undefined);
      onLoaded(l);
    },
    [onLoaded],
  );

  const reloadFromDisk = useCallback(async () => {
    const r = await window.api.reload();
    if (r && !('error' in r)) setLoaded(r);
    else if (r) {
      setStatus('error');
      setError(r.error);
    }
  }, [setLoaded]);

  // Flush pending changes when the window is closing.
  useEffect(() => {
    const onUnload = () => {
      if (dirty.current) {
        if (timer.current) clearTimeout(timer.current);
        dirty.current = false;
        void window.api.save(latest.current, mtime.current);
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  const flush = useCallback(async () => {
    for (let i = 0; i < 200; i++) {
      if (saving.current) await new Promise((r) => setTimeout(r, 50));
      else if (dirty.current) {
        if (timer.current) clearTimeout(timer.current);
        await save();
      } else return savedOk.current;
    }
    return false;
  }, [save]);

  const value = useMemo<Store>(
    () => ({ path, file, status, error, update, replace, forceSave: () => save(true), retrySave: () => save(false), reloadFromDisk, setLoaded, flush }),
    [path, file, status, error, update, replace, save, reloadFromDisk, setLoaded, flush],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
