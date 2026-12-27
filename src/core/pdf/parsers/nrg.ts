import { round2 } from '../../model';
import type { BillText } from '../billtext';
import { billTypeOf, residual, tariffFromText, type BillFields, type SupplierParser } from '../fields';
import { tr } from '../../i18n';

/**
 * nrg (2026, SAP layout). Fully labeled, but words are separate text items,
 * so labels are matched with flexible spacing. Page 1: summary; page 2:
 * detail (energy split by calendar month, regulated charges, other levies).
 */
export const nrg: SupplierParser = {
  id: 'nrg-2026',
  supplier: 'NRG',
  detect: (t) => t.has(/\bNRG\b/),
  parse(t: BillText, warn) {
    const f: BillFields = { supplier: 'NRG' };
    f.billType = billTypeOf(t, { page: 0 });
    const p = t.period({ page: 0 });
    f.periodStart = p?.start;
    f.periodEnd = p?.end;

    const periodRow = t.rows.find((r) => r.page === 0 && /\d{2}\/\d{2}\/\d{4}\s*-\s*\d{2}\/\d{2}\/\d{4}/.test(r.n));
    const left = t
      .dates(0)
      .filter((d) => d.x < 220)
      .sort((a, b) => a.y - b.y);
    f.issueDate = left.find((d) => !periodRow || d.y < periodRow.y)?.date;
    // nrg prints the last day of the period and the day count right below it.
    if (periodRow) {
      const daysItem = t.doc.pages[0].items.find(
        (i) => /^\d{1,3}$/.test(i.str.trim()) && i.y > periodRow.y && i.y - periodRow.y < 20 && i.x < 220,
      );
      if (daysItem) f.printedDays = Number(daysItem.str.trim());
    }
    f.dueDate = left.find((d) => periodRow && d.y > periodRow.y)?.date;

    const planRow = t.rows.find((r) => r.page === 0 && /^NRG\s+\w/.test(r.n) && !/WWW|NRG\.GR/.test(r.n));
    f.plan = planRow?.text.trim();
    f.tariff = tariffFromText(f.plan ?? '');

    const energy = (label: RegExp) => {
      const lines = t.rows
        .filter((r) => r.page === 1 && label.test(r.n))
        .map((r) => /:\s*(\d+(?:,\d+)?)\s*KWH\s*[XΧ]\s*(\d+,\d+)/.exec(r.n))
        .filter((m): m is RegExpExecArray => !!m)
        .map((m) => ({ kwh: Number(m[1].replace(',', '.')), price: Number(m[2].replace(',', '.')) }));
      return lines;
    };
    const DAY = /^ΧΡΕΩΣΗ\s*ΗΜΕΡΗΣΙΑΣ\s*ΕΝΕΡΓΕΙΑΣ/;
    const NIGHT = /^ΧΡΕΩΣΗ\s*ΝΥΧΤΕΡΙΝΗΣ\s*ΕΝΕΡΓΕΙΑΣ/;
    const day = energy(DAY);
    const night = energy(NIGHT);
    if (day.length) f.kwhDay = day.reduce((a, l) => a + l.kwh, 0);
    if (night.length) f.kwhNight = night.reduce((a, l) => a + l.kwh, 0);
    if (day.length || night.length) f.kwh = (f.kwhDay ?? 0) + (f.kwhNight ?? 0);
    const dp = [...new Set(day.map((l) => l.price))];
    const np = [...new Set(night.map((l) => l.price))];
    [f.priceDayA, f.priceDayB] = dp;
    [f.priceNightA, f.priceNightB] = np;

    const p2 = { page: 1, maxLabelX: 60 };
    f.energyDay = t.sumAmounts(DAY, p2);
    f.energyNight = t.sumAmounts(NIGHT, p2);
    f.fixed = t.sumAmounts(/^ΠΑΓΙΑ\s*ΧΡΕΩΣΗ/, p2);
    f.regulated = t.amount(/ΣΥΝΟΛΙΚΗ\s*ΑΞΙΑ\s*ΡΥΘΜΙΖΟΜΕΝΩΝ/, { page: 1 });
    const levies = t.amount(/ΣΥΝΟΛΙΚΗ\s*ΑΞΙΑ\s*ΛΟΙΠΩΝ\s*ΕΠΙΒΑΡΥΝΣΕΩΝ/, { page: 1 });
    const marketAdj = t.sumAmounts(/^ΔΙΑΚΥΜΑΝΣΗ/, p2) ?? 0;

    const s = { page: 0 };
    f.vat = t.amount(/ΦΠΑ\s*\(\s*\d+\s*%\s*\)/, s);
    const dete = t.amount(/ΕΙΔΙΚΟ\s*ΤΕΛΟΣ\s*5/, s) ?? 0;
    const ert = t.amount(/ΤΕΛΟΣ\s*ΥΠΕΡ\s*ΕΡΤ/, s) ?? 0;
    const municipal = t.amount(/ΔΗΜΟΤΙΚΑ\s*ΤΕΛΗ/, s) ?? 0;
    const currentTotal = t.amount(/ΣΥΝΟΛΟ\s*ΛΟΓΑΡΙΑΣΜΟΥ/, s);
    const previous = t.amount(/ΠΡΟΗΓΟΥΜΕΝΟ\s*ΥΠΟΛΟΙΠΟ/, s) ?? 0;
    f.total = t.amount(/ΣΥΝΟΛΙΚΟ\s*ΠΟΣΟ\s*ΠΛΗΡΩΜΗΣ/, s) ?? (currentTotal !== undefined ? round2(currentTotal + previous) : undefined);
    f.deposit = t.amount(/ΕΓΓΥΗΣΗ/, s) ?? 0;

    f.misc = round2((levies ?? 0) + dete);
    f.municipal = round2(municipal + ert);
    f.balance = previous;
    f.adjustments = residual(currentTotal, [
      f.fixed,
      f.energyDay,
      f.energyNight,
      f.regulated,
      f.misc,
      f.municipal,
      f.vat,
      f.deposit,
    ]);
    if (f.adjustments !== undefined && Math.abs(f.adjustments - marketAdj) > 0.01) {
      warn(
        tr('Λοιπές χρεώσεις/πιστώσεις {0} € (η "Διακύμανση Κόστους Αγοράς" γράφει {1} €).', f.adjustments.toFixed(2), marketAdj.toFixed(2)),
      );
    }
    return f;
  },
};
