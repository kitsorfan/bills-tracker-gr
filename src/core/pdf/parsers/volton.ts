import { round2 } from '../../model';
import type { BillText } from '../billtext';
import { billTypeOf, energyLines, pricesAB, residual, tariffFromText, type BillFields, type SupplierParser } from '../fields';
import { tr } from '../../i18n';

/**
 * Volton (2024–2025 layout).
 *
 * Page 2 has every charge with its label in a left column (labels at x≈31).
 * Page 1 repeats the summary in an unlabeled column (x≈270) in a fixed order:
 * supply, regulated, misc, municipal, other/deposit, consistency, VAT,
 * current total, previous balance, amount to pay. The parser takes the parts
 * from page 2 and VAT and the totals from page 1.
 */
export const volton: SupplierParser = {
  id: 'volton-2024',
  supplier: 'Volton',
  detect: (t) => t.has('VOLTON'),
  parse(t: BillText, warn) {
    const f: BillFields = { supplier: 'Volton' };
    f.billType = billTypeOf(t, { page: 0, maxY: 200 });

    const p = t.period({ page: 0 }) ?? t.period();
    f.periodStart = p?.start;
    f.periodEnd = p?.end;

    // Right-hand info column on page 1, anchored on the account number (1-23456789-01).
    const acct = t.items(0, /^\d-\d{8}-\d{2}$/)[0];
    if (acct) {
      const col = t.doc.pages[0].items
        .filter((i) => Math.abs(i.x - acct.x) < 6 && i.y > acct.y)
        .sort((a, b) => a.y - b.y);
      const plan = col.find((i) => /[A-Za-z]{3,}/.test(i.str));
      f.plan = plan?.str.trim();
      const issue = col.find((i) => /^\d{2}\/\d{2}\/\d{4}$/.test(i.str.trim()));
      if (issue) f.issueDate = t.dates(0).find((d) => d.y === issue.y && d.x === issue.x)?.date;
    }
    f.dueDate = t
      .dates(0)
      .filter((d) => d.x < 300)
      .sort((a, b) => a.y - b.y)[0]?.date;
    f.tariff = tariffFromText(f.plan ?? '') ?? (t.has('ΚΥΜΑΙΝΟΜΕΝΟ ΤΙΜΟΛΟΓΙΟ') ? 'Κίτρινο' : undefined);

    const dayLines = energyLines(t, 1, /^ΧΡΕΩΣΗ ΗΜΕΡΗΣΙΑΣ ΕΝΕΡΓΕΙΑΣ/, /^ΧΡΕΩΣΗ (ΝΥΧΤΕΡΙΝΗΣ|ΠΡΟΜΗΘΕΙΑΣ)/);
    const nightLines = energyLines(t, 1, /^ΧΡΕΩΣΗ ΝΥΧΤΕΡΙΝΗΣ ΕΝΕΡΓΕΙΑΣ/, /^ΧΡΕΩΣΗ (ΗΜΕΡΗΣΙΑΣ|ΠΡΟΜΗΘΕΙΑΣ)|^ΕΘΝΙΚΟ/);
    if (dayLines.length) f.kwhDay = dayLines.reduce((a, l) => a + l.kwh, 0);
    if (nightLines.length) f.kwhNight = nightLines.reduce((a, l) => a + l.kwh, 0);
    if (f.kwhDay !== undefined || f.kwhNight !== undefined) f.kwh = (f.kwhDay ?? 0) + (f.kwhNight ?? 0);
    [f.priceDayA, f.priceDayB] = pricesAB(dayLines);
    [f.priceNightA, f.priceNightB] = pricesAB(nightLines);

    const left = { page: 1, maxLabelX: 60 };
    f.fixed = t.sumAmounts(/^ΠΑΓΙΑ ΧΡΕΩΣΗ/, left);
    f.energyDay = t.sumAmounts(/^ΧΡΕΩΣΗ ΗΜΕΡΗΣΙΑΣ ΕΝΕΡΓΕΙΑΣ/, left);
    f.energyNight = t.sumAmounts(/^ΧΡΕΩΣΗ ΝΥΧΤΕΡΙΝΗΣ ΕΝΕΡΓΕΙΑΣ/, left);
    const supply = t.amount(/^ΧΡΕΩΣΗ ΠΡΟΜΗΘΕΙΑΣ( ΗΛΕΚΤΡΙΚΗΣ)? ΕΝΕΡΓΕΙΑΣ/, left);
    f.regulated = t.amount(/^ΡΥΘΜΙΖΟΜΕΝΕΣ ΧΡΕΩΣΕΙΣ/, left);
    f.misc = t.amount(/^ΔΙΑΦΟΡΕΣ ΧΡΕΩΣΕΙΣ/, left);
    f.municipal = t.amount(/^ΔΗΜΟ[ΣΙ]?\s*\/\s*ΕΡΤ/, left);
    f.deposit = t.amount(/^ΕΓΓΥΗΣΗ/, left) ?? 0;
    const estimatedCredit = t.amount(/^ΕΝΑΝΤΙ ΛΟΓΑΡΙΑΣΜΟΙ/, left) ?? 0;
    const consistency = t.amount(/^ΣΥΝΕΠΕΙΑ ΕΞΟΦΛΗΣΗΣ/, left) ?? 0;

    // Unlabeled summary column on page 1.
    const col = t.column(0, 240, 310);
    let currentTotal: number | undefined;
    let previous = 0;
    if (col.length >= 10) {
      f.vat = col[6];
      currentTotal = col[7];
      previous = col[8];
      f.total = col[9];
      if (supply !== undefined && Math.abs(col[0] - supply) > 0.01)
        warn(tr('Η χρέωση προμήθειας στη σελίδα 1 ({0}) διαφέρει από τη σελίδα 2 ({1}).', col[0], supply));
    } else {
      warn(tr('Δεν βρέθηκε η στήλη συνόλων της σελίδας 1· ελέγξτε ΦΠΑ και σύνολο.'));
    }

    f.balance = round2(estimatedCredit + previous);
    f.adjustments = residual(currentTotal, [
      f.fixed,
      f.energyDay,
      f.energyNight,
      f.regulated,
      f.misc,
      f.municipal,
      f.vat,
      f.deposit,
      estimatedCredit,
    ]);
    if (f.adjustments !== undefined && Math.abs(f.adjustments - consistency) > 0.01) {
      warn(
        tr('Λοιπές χρεώσεις/πιστώσεις {0} € (η "Συνέπεια Εξόφλησης" γράφει {1} €).', f.adjustments.toFixed(2), consistency.toFixed(2)),
      );
    }
    return f;
  },
};
