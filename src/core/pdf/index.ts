import { BillText } from './billtext';
import { finalize, type ParseResult, type SupplierParser } from './fields';
import { elpedison } from './parsers/elpedison';
import { eunice } from './parsers/eunice';
import { generic } from './parsers/generic';
import { nrg } from './parsers/nrg';
import { volton } from './parsers/volton';
import { zenith } from './parsers/zenith';
import type { PdfDoc } from './types';
import { tr } from '../i18n';

export type { ParseResult, ElectricityDraft, Check } from './fields';

/**
 * Supplier parsers, most specific first. To support a new supplier format, add
 * a parser here (see parsers/*.ts) and a test with a sample bill.
 */
export const PARSERS: SupplierParser[] = [volton, zenith, elpedison, eunice, nrg];

export function detectParser(t: BillText): SupplierParser {
  return PARSERS.find((p) => p.detect(t)) ?? generic;
}

export function parseElectricityBill(doc: PdfDoc): ParseResult {
  const t = new BillText(doc);
  const warnings: string[] = [];
  const textItems = doc.pages.reduce((a, p) => a + p.items.length, 0);
  if (textItems < 20) {
    return finalize(
      'none',
      { supplier: '' },
      [tr('Το PDF δεν περιέχει κείμενο (ίσως είναι σαρωμένη εικόνα). Συμπληρώστε τα στοιχεία χειροκίνητα.')],
    );
  }
  const parser = detectParser(t);
  let fields;
  try {
    fields = parser.parse(t, (m) => warnings.push(m));
  } catch (e) {
    warnings.push(tr('Σφάλμα ανάγνωσης ({0}): {1}. Δοκιμή με τον γενικό αναγνώστη.', parser.id, (e as Error).message));
    fields = generic.parse(t, (m) => warnings.push(m));
  }
  return finalize(parser.id, fields, warnings);
}
