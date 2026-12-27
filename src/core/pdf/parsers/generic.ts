import { round2 } from '../../model';
import type { BillText } from '../billtext';
import { parseGreekDate } from '../text';
import { billTypeOf, residual, tariffFromText, type BillFields, type SupplierParser } from '../fields';
import { tr } from '../../i18n';

/**
 * Fallback for bills without a dedicated parser (for example the first ΔΕΗ
 * bill). It looks for the labels Greek electricity bills share by regulation
 * and leaves the rest to the review form. Results are marked low confidence
 * whenever something required is missing.
 */

const SUPPLIER_HINTS: Array<[RegExp, string]> = [
  [/(^|[^Α-ΩA-Z])ΔΕΗ([^Α-ΩA-Z]|$)|DEI\.GR|MYDEI|PPC/, 'ΔΕΗ'],
  [/PROTERGIA/, 'Protergia'],
  [/HERON/, 'Heron'],
  [/WATT\s*\+?\s*VOLT/, 'Watt+Volt'],
  [/ΦΥΣΙΚΟ ΑΕΡΙΟ ΕΛΛΗΝΙΚΗ|FYSIKOAERIO/, 'Φυσικό Αέριο ΕΕΕ'],
  [/ELIN/, 'Elin'],
  [/KORONIS/, 'Κορωνίς'],
];

function dateNear(t: BillText, label: RegExp): string | undefined {
  for (const { row, after } of t.matches(label)) {
    const m = /(\d{1,2}\/\d{1,2}\/\d{4})/.exec(row.n.slice(after));
    if (m) return parseGreekDate(m[1]);
    // value on the next row of the same page
    const idx = t.rows.indexOf(row);
    const next = t.rows[idx + 1];
    if (next && next.page === row.page) {
      const n = /^(\d{1,2}\/\d{1,2}\/\d{4})/.exec(next.n);
      if (n) return parseGreekDate(n[1]);
    }
  }
  return undefined;
}

export const generic: SupplierParser = {
  id: 'generic',
  supplier: '',
  detect: () => true,
  parse(t: BillText, warn) {
    const supplier = SUPPLIER_HINTS.find(([re]) => re.test(t.text))?.[1] ?? '';
    const f: BillFields = { supplier };
    warn(
      supplier
        ? tr('Δεν υπάρχει ακόμη ειδικός αναγνώστης για {0}: τα πεδία συμπληρώθηκαν κατά προσέγγιση, ελέγξτε τα.', supplier)
        : tr('Άγνωστος πάροχος: τα πεδία συμπληρώθηκαν κατά προσέγγιση, ελέγξτε τα.'),
    );
    f.billType = billTypeOf(t) ?? (t.has('ΕΚΚΑΘΑΡΙΣΤΙΚΟΣ') ? 'ΕΚΚΑΘΑΡΙΣΤΙΚΟΣ' : t.has(/ΕΝΑΝΤΙ ΛΟΓΑΡΙΑΣΜΟΣ/) ? 'ΕΝΑΝΤΙ' : undefined);
    const p = t.period();
    f.periodStart = p?.start;
    f.periodEnd = p?.end;
    f.issueDate = dateNear(t, /ΗΜΕΡΟΜΗΝΙΑ ΕΚΔΟΣΗΣ|ΗΜ\/ΝΙΑ ΕΚΔΟΣΗΣ|ΕΚΔΟΣΗ/);
    f.dueDate = dateNear(t, /ΛΗΞΗ ΠΡΟΘΕΣΜΙΑΣ|ΠΡΟΘΕΣΜΙΑ ΠΛΗΡΩΜΗΣ|ΕΞΟΦΛΗΣΗ ΕΩΣ|ΠΛΗΡΩΤΕΟ ΕΩΣ|ΗΜΕΡΟΜΗΝΙΑ ΛΗΞΗΣ/);
    if (!f.issueDate && f.periodEnd) {
      const after = t.dates().map((d) => d.date).filter((d) => d >= f.periodEnd!).sort();
      f.issueDate = after[0];
    }
    f.tariff = tariffFromText(t.text);

    const kwhRow = (re: RegExp) => {
      const v = t.capture(re);
      return v ? Number(v.replace(/\./g, '')) : undefined;
    };
    f.kwhDay = kwhRow(/(?:ΗΜΕΡΑΣ|ΗΜΕΡΗΣΙΑ|ΗΜΕΡΗΣΙΟ)[^\n]*?(\d[\d.]*)\s*KWH/);
    f.kwhNight = kwhRow(/(?:ΝΥΧΤΑΣ|ΝΥΧΤΕΡΙΝΗ|ΝΥΧΤΕΡΙΝΟ)[^\n]*?(\d[\d.]*)\s*KWH/);
    f.kwh =
      kwhRow(/(?:ΣΥΝΟΛΙΚΗ ΚΑΤΑΝΑΛΩΣΗ|ΣΥΝΟΛΟ ΚΑΤΑΝΑΛΩΣΗΣ|ΚΑΤΑΝΑΛΩΣΗ ΠΕΡΙΟΔΟΥ)[^\n]*?(\d[\d.]*)\s*(?:KWH)?/) ??
      (f.kwhDay !== undefined ? (f.kwhDay ?? 0) + (f.kwhNight ?? 0) : undefined);

    f.fixed = t.amount(/^ΠΑΓΙ/);
    f.energyDay = t.amount(/ΧΡΕΩΣΗ\s*(ΗΜΕΡΗΣΙΑΣ\s*)?ΕΝΕΡΓΕΙΑΣ(\s*ΗΜΕΡΑΣ)?/);
    f.energyNight = t.amount(/ΧΡΕΩΣΗ\s*(ΝΥΧΤΕΡΙΝΗΣ\s*ΕΝΕΡΓΕΙΑΣ|ΕΝΕΡΓΕΙΑΣ\s*ΝΥΧΤΑΣ)/);
    const supply = t.amount(/ΧΡΕΩΣΕΙΣ ΠΡΟΜΗΘΕΙΑΣ|ΧΡΕΩΣΗ ΠΡΟΜΗΘΕΙΑΣ|ΑΞΙΑ ΡΕΥΜΑΤΟΣ|ΑΝΤΑΓΩΝΙΣΤΙΚΕΣ ΧΡΕΩΣΕΙΣ/);
    f.regulated = t.amount(/ΡΥΘΜΙΖΟΜΕΝΕΣ ΧΡΕΩΣΕΙΣ|ΣΥΝΟΛΙΚΗ ΑΞΙΑ ΡΥΘΜΙΖΟΜΕΝΩΝ/);
    f.misc = t.amount(/ΔΙΑΦΟΡΕΣ ΧΡΕΩΣΕΙΣ|ΛΟΙΠΕΣ ΕΠΙΒΑΡΥΝΣΕΙΣ|ΕΦΚ/);
    f.vat = t.amount(/Φ\.?Π\.?Α\.?/, { pick: 'last' });
    f.municipal = t.amount(/ΔΗΜΟΣ\s*\/?\s*ΕΡΤ|ΧΡΕΩΣΕΙΣ ΔΗΜΟΥ|ΔΗΜΟΤΙΚΑ ΤΕΛΗ/);
    f.deposit = t.amount(/ΕΓΓΥΗΣΗ/) ?? 0;
    const previous = t.amount(/ΠΡΟΗΓΟΥΜΕΝ\S* ΥΠΟΛΟΙΠ|ΥΠΟΛΟΙΠΟ ΠΡΟΗΓΟΥΜ/) ?? 0;
    f.balance = previous;
    f.total = t.amount(/ΠΟΣΟ ΠΛΗΡΩΜΗΣ|ΣΥΝΟΛΟ ΠΡΟΣ ΠΛΗΡΩΜΗ|ΠΛΗΡΩΤΕΟ ΠΟΣΟ|ΣΥΝΟΛΙΚΟ ΠΟΣΟ|ΠΛΗΡΩΤΕΟ/) ?? t.amount(/ΣΥΝΟΛΟ ΛΟΓΑΡΙΑΣΜΟΥ|ΣΥΝΟΛΟ/);

    if (supply !== undefined && f.energyDay === undefined) f.energyDay = round2(supply - (f.fixed ?? 0) - (f.energyNight ?? 0));
    if (f.total !== undefined) {
      f.adjustments = residual(f.total, [f.fixed, f.energyDay, f.energyNight, f.regulated, f.misc, f.municipal, f.vat, f.deposit, f.balance]);
    }
    return f;
  },
};
