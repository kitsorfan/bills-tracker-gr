/**
 * Regression test for the PDF parsers against your own bills. Bills are personal,
 * so none are in the repository: point these at yours, or the test is skipped.
 *
 *   BILLS_PDF_DIR    folder with bill PDFs (searched recursively)
 *   BILLS_DATA_FILE  optional: a data file of the app whose bills were imported from
 *                    those PDFs and checked; every PDF must still parse to those values
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { electricityCost } from '../src/core/model';
import { parseElectricityBill } from '../src/core/pdf';
import type { DataFile } from '../src/core/types';
import { extractPdfFromBytes } from '../src/main/pdfExtract';

const DIR = process.env.BILLS_PDF_DIR ?? '';
const known: DataFile | undefined = process.env.BILLS_DATA_FILE ? JSON.parse(readFileSync(process.env.BILLS_DATA_FILE, 'utf8')) : undefined;

function listPdfs(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return listPdfs(full);
    return e.name.toLowerCase().endsWith('.pdf') ? [full] : [];
  });
}

const files = DIR && existsSync(DIR) ? listPdfs(DIR).sort() : [];

describe.skipIf(!files.length)('bill PDFs', () => {
  it.each(files.map((f) => [path.relative(DIR, f), f]))(
    '%s',
    async (_name, file) => {
      const bytes = readFileSync(file);
      const sha = createHash('sha256').update(bytes).digest('hex');
      const r = parseElectricityBill(await extractPdfFromBytes(new Uint8Array(bytes)));
      expect(r.supplier).toBeTruthy();
      const stored = known?.electricity.find((b) => b.source?.sha256 === sha);
      if (!stored) return;
      const d = r.draft;
      expect(r.missing).toEqual([]);
      expect(r.checks.filter((c) => !c.ok)).toEqual([]);
      expect(d.supplier).toBe(stored.supplier);
      expect(d.periodStart).toBe(stored.periodStart);
      expect(d.periodEnd).toBe(stored.periodEnd);
      expect(d.issueDate).toBe(stored.issueDate);
      expect(d.kwh).toBe(stored.kwh);
      // A bill settled against another one may have been given a different balance by hand.
      if (stored.payment.status !== 'offset') expect(d.total).toBeCloseTo(stored.total, 2);
      expect(electricityCost(d)).toBeCloseTo(electricityCost(stored), 1);
    },
    30_000,
  );
});
