import { round2 } from '../../model';
import type { BillText } from '../billtext';
import { billTypeOf, energyLines, pricesAB, residual, tariffFromText, type BillFields, type SupplierParser } from '../fields';
import { tr } from '../../i18n';

/**
 * Elpedison (2025, five pages). Page 3 has the labeled summary, page 5 the
 * supply charges with kWh and prices. Page 1 has the dates in a fixed order
 * (issue date first, then the due date) with their labels drawn as images.
 */
export const elpedison: SupplierParser = {
  id: 'elpedison-2025',
  supplier: 'Elpedison',
  detect: (t) => t.has('ELPEDISON'),
  parse(t: BillText, warn) {
    const f: BillFields = { supplier: 'Elpedison' };
    f.billType = billTypeOf(t, { page: 0 }) ?? billTypeOf(t, { page: 2 });
    const p = t.period({ page: 0 }) ?? t.period();
    f.periodStart = p?.start;
    f.periodEnd = p?.end;

    const firstPageDates = t.dates(0).sort((a, b) => a.y - b.y);
    f.issueDate = firstPageDates[0]?.date;
    f.dueDate = firstPageDates[1]?.date;
    // The summary page repeats the issue date under the invoice number.
    const summaryDate = t.dates(2)[0]?.date;
    if (summaryDate && f.issueDate !== summaryDate) {
      warn(tr('Δύο διαφορετικές ημερομηνίες έκδοσης ({0} / {1}). Κρατήθηκε αυτή της σελίδας σύνοψης.', f.issueDate, summaryDate));
      f.issueDate = summaryDate;
    }

    const planRow = t.rows.find((r) => r.page === 2 && /ELPEDISON\s+\w/.test(r.n) && !/WWW/.test(r.n));
    f.plan = planRow?.items.find((i) => /ELPEDISON/i.test(i.str))?.str.trim();
    f.tariff = tariffFromText(f.plan ?? '') ?? (t.has(/^ΣΤΑΘΕΡΟ$/m) ? 'Μπλε' : t.has(/^ΚΥΜΑΙΝΟΜΕΝΟ$/m) ? 'Κίτρινο' : undefined);

    const supplyPage = t.doc.pages.length >= 5 ? 4 : t.doc.pages.length - 1;
    const dayLines = energyLines(t, supplyPage, /^ΧΡ\.\s*ΗΜΕΡΑΣ/, /^(?!ΧΡ\.\s*ΗΜΕΡΑΣ)/);
    const nightLines = energyLines(t, supplyPage, /^ΧΡ\.\s*ΝΥΧΤΑΣ/, /^(?!ΧΡ\.\s*ΝΥΧΤΑΣ)/);
    if (dayLines.length) f.kwhDay = dayLines.reduce((a, l) => a + l.kwh, 0);
    if (nightLines.length) f.kwhNight = nightLines.reduce((a, l) => a + l.kwh, 0);
    [f.priceDayA, f.priceDayB] = pricesAB(dayLines);
    [f.priceNightA, f.priceNightB] = pricesAB(nightLines);
    const totalKwh = t.rows.find((r) => r.page === 2 && /^\d+ KWH$/.test(r.n.split(' ').slice(-2).join(' ')) && /KWH/.test(r.n));
    f.kwh = f.kwhDay !== undefined ? (f.kwhDay ?? 0) + (f.kwhNight ?? 0) : totalKwh ? Number(/(\d+) KWH/.exec(totalKwh.n)?.[1]) : undefined;

    const sp = { page: supplyPage, maxLabelX: 100 };
    f.fixed = t.sumAmounts(/^ΠΑΓΙΟ ΤΕΛΟΣ/, sp);
    f.energyDay = t.sumAmounts(/^ΧΡ\.\s*ΗΜΕΡΑΣ/, sp);
    f.energyNight = t.sumAmounts(/^ΧΡ\.\s*ΝΥΧΤΑΣ/, sp);

    const s = { page: 2 };
    const supply = t.amount(/ΧΡΕΩΣΗ ΠΡΟΜΗΘΕΙΑΣ ΡΕΥΜΑΤΟΣ/, s);
    f.regulated = t.amount(/ΡΥΘΜΙΖΟΜΕΝΕΣ ΧΡΕΩΣΕΙΣ/, s);
    const various = t.amount(/ΔΙΑΦΟΡΕΣ ΧΡΕΩΣΕΙΣ\s*\/\s*ΠΙΣΤΩΣΕΙΣ/, s);
    const dete = t.amount(/ΕΙΔ\.\s*ΤΕΛΟΣ\s*5/, s);
    f.vat = t.amount(/^ΦΠΑ|\sΦΠΑ\s*\(/, s);
    f.municipal = t.amount(/ΧΡΕΩΣΕΙΣ ΔΗΜΟΥ/, s);
    f.deposit = t.amount(/ΕΠΙΣΤΡΟΦΗ ΕΓΓΥΗΣΗΣ|ΧΡΕΩΣΗ ΕΓΓΥΗΣΗΣ/, s) ?? 0;
    const currentTotal = t.amount(/ΣΥΝΟΛΟ ΤΡΕΧΟΝΤΟΣ ΛΟΓΑΡΙΑΣΜΟΥ/, s);
    const previous = t.amount(/ΠΡΟΗΓΟΥΜΕΝ\S* ΥΠΟΛΟΙΠ|ΥΠΟΛΟΙΠΟ ΠΡΟΗΓΟΥΜ|ΑΝΕΞΟΦΛΗΤ/, s) ?? 0;

    // ΕΦΚ (excise tax) is listed separately on page 4; the rest of (Γ) is a credit or charge.
    const excise = t.amount(/ΕΙΔΙΚΟΣ ΦΟΡΟΣ ΚΑΤΑΝΑΛΩΣΗΣ/, { page: 3 }) ?? various;
    f.misc = round2((excise ?? 0) + (dete ?? 0));
    const variousRest = residual(various, [excise]) ?? 0;
    const supplyRest = residual(supply, [f.fixed, f.energyDay, f.energyNight]) ?? 0;
    f.adjustments = round2(variousRest + supplyRest);
    f.balance = previous;

    if (currentTotal !== undefined) {
      f.total = round2(currentTotal + previous);
      const parts = round2(
        (supply ?? 0) + (f.regulated ?? 0) + (various ?? 0) + (f.vat ?? 0) + (dete ?? 0) + (f.municipal ?? 0) + f.deposit,
      );
      if (Math.abs(parts - currentTotal) > 0.02) {
        warn(tr('Το άθροισμα της σύνοψης ({0}) διαφέρει από το τρέχον σύνολο ({1}).', parts.toFixed(2), currentTotal.toFixed(2)));
        f.adjustments = round2(f.adjustments + currentTotal - parts);
      }
    }
    return f;
  },
};
