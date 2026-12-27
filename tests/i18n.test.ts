import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { monthLabel } from '../src/core/dates';
import { en } from '../src/core/en';
import { pickLang, setLang, tr } from '../src/core/i18n';
import { normaliseDataFile } from '../src/core/model';
import { BILL_TYPES, TARIFFS } from '../src/core/types';

const SRC = path.join(__dirname, '../src');
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? sources(full) : /\.tsx?$/.test(e.name) ? [full] : [];
  });
/** Every literal passed to tr(), unescaped. */
const used = new Set(
  sources(SRC).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/\btr\(\s*'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1].replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'))),
);
const placeholders = (s: string) => [...new Set([...s.matchAll(/\{(\d+)/g)].map((m) => m[1]))].sort();

afterEach(() => setLang('el'));

describe('translations', () => {
  it('has English for every text used', () => {
    expect(used.size).toBeGreaterThan(400);
    expect([...used, ...BILL_TYPES, ...TARIFFS].filter((k) => !en[k])).toEqual([]);
  });
  it('keeps the placeholders', () => {
    expect(Object.entries(en).filter(([el, e]) => placeholders(el).join() !== placeholders(e).join())).toEqual([]);
  });
  it('fills in arguments and plurals', () => {
    expect(tr('{0} λογαριασμοί', 2)).toBe('2 λογαριασμοί');
    setLang('en');
    expect(tr('{0} λογαριασμοί', 1)).toBe('1 bill');
    expect(tr('{0} λογαριασμοί', 2)).toBe('2 bills');
    expect(monthLabel('2026-05')).toBe('May 26');
  });
  it('picks the first supported system language, else English', () => {
    expect(pickLang(['el-GR', 'en-US'])).toBe('el');
    expect(pickLang(['de-DE', 'el'])).toBe('el');
    expect(pickLang(['fr-FR'])).toBe('en');
  });
});

describe('example data', () => {
  it('is a valid data file whose bills add up', () => {
    const { file, warnings } = normaliseDataFile(JSON.parse(readFileSync(path.join(__dirname, '../demo/demo-data.json'), 'utf8')));
    expect(warnings).toEqual([]);
    for (const b of [...file.electricity, ...file.water]) expect(Object.values(b.charges).reduce((a, c) => a + c, 0)).toBeCloseTo(b.total, 2);
  });
});
