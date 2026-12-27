/**
 * Developer tool: parses every bill PDF in a folder and compares the result
 * with the electricity spreadsheet, field by field.
 *
 *   npx tsx scripts/check-parsers.ts <bills folder> <electricity .xlsx>
 */
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { extractPdf } from '../src/main/pdfExtract';
import { readWorkbook } from '../src/main/excelRead';
import { importElectricitySheet } from '../src/core/import/excel';
import { parseElectricityBill } from '../src/core/pdf';
import { electricityCost, round2 } from '../src/core/model';
import { daysBetween } from '../src/core/dates';

async function listPdfs(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listPdfs(full)));
    else if (e.name.toLowerCase().endsWith('.pdf')) out.push(full);
  }
  return out.sort();
}

async function main() {
  const [billsDir, xlsx] = process.argv.slice(2);
  const sheets = await readWorkbook(xlsx);
  const truth = importElectricitySheet(sheets[0].matrix, 'p').records;
  const verbose = process.argv.includes('-v');
  let ok = 0, bad = 0, unmatched = 0;
  for (const file of await listPdfs(billsDir)) {
    const rel = path.relative(billsDir, file);
    const r = parseElectricityBill(await extractPdf(file));
    const d = r.draft;
    const near = (a: string, b: string) => Math.abs(daysBetween(a, b)) <= 1;
    const t = truth.find((b) => b.periodStart === d.periodStart && b.periodEnd === d.periodEnd && b.issueDate === d.issueDate)
      ?? truth.find((b) => b.periodStart === d.periodStart && b.periodEnd === d.periodEnd)
      ?? truth.find((b) => d.periodStart && near(b.periodStart, d.periodStart) && near(b.periodEnd, d.periodEnd) && b.supplier === d.supplier);
    const head = `${rel.padEnd(58)} ${r.parser.padEnd(15)} ${r.confidence.padEnd(6)} ${d.billType.padEnd(15)} ${d.issueDate} ${d.periodStart}→${d.periodEnd} ${String(d.kwh).padStart(4)}kWh ${d.total.toFixed(2).padStart(8)}€`;
    const failed = r.checks.filter((c) => !c.ok).map((c) => `✗ ${c.label}: ${c.detail}`);
    if (!t) {
      unmatched++;
      console.log(`?? ${head}  [no Excel row]`);
    } else {
      const diffs: string[] = [];
      const cmp = (name: string, a: unknown, b: unknown, tol = 0.011) => {
        if (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) > tol : a !== b) diffs.push(`${name}: pdf=${a} xls=${b}`);
      };
      cmp('issue', d.issueDate, t.issueDate);
      cmp('type', d.billType, t.billType);
      cmp('kwh', d.kwh, t.kwh);
      // The spreadsheet keeps deposits, balances and other credits together in one column (T).
      cmp('core', round2(electricityCost(d) - d.charges.adjustments), round2(electricityCost(t) - t.charges.adjustments), 0.03);
      cmp('T', round2(d.charges.adjustments + d.deposit + d.balance), t.charges.adjustments, 0.03);
      for (const k of ['energyDay', 'energyNight', 'fixed', 'regulated', 'misc', 'municipal', 'vat'] as const) cmp(k, d.charges[k], t.charges[k]);
      cmp('total', d.total, t.total);
      const key = diffs.filter((x) => /^(issue|kwh|core|total|type|T):/.test(x));
      if (key.length) bad++; else ok++;
      console.log(`${key.length ? 'XX' : 'ok'} ${head}  xlsRow=${t.source?.row}${diffs.length ? '\n      ' + diffs.join(' | ') : ''}`);
    }
    if (verbose || failed.length) for (const f of failed) console.log('      ' + f);
    if (verbose) for (const w of r.warnings) console.log('      ! ' + w);
    if (r.missing.length) console.log('      missing: ' + r.missing.join(', '));
  }
  console.log(`\nmatched ok: ${ok}, key diffs: ${bad}, no Excel row: ${unmatched}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
