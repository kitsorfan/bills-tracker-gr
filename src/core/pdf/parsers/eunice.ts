import { round2 } from '../../model';
import type { BillText } from '../billtext';
import { parseGreekNumber } from '../text';
import { billTypeOf, residual, tariffFromText, type BillFields, type SupplierParser } from '../fields';
import { tr } from '../../i18n';

/**
 * Eunice (2025–2026). The labels of page 1 are part of the background image
 * and the order of its summary column changed between template versions, so
 * the charges are read from the labeled detail on page 2:
 *   supply: ΠΑΓΙΟ ΕΝΕΡΓΕΙΑΣ, ΕΝΕΡΓΕΙΑ ΗΜΕΡΑΣ/ΝΥΧΤΑΣ, ΕΚΠΤΩΣΗ ΣΥΝΕΠΕΙΑΣ…
 *   regulated: μεταφορά, διανομή, ΥΚΩ, ΕΤΜΕΑΡ, λοιπές
 *   misc: ΕΦΚ, ΕΙΔ. ΤΕΛΟΣ 5‰;  VAT: ΦΠΑ;  municipal: ΔΤ, ΔΦ, ΤΑΠ, ΕΡΤ
 *   the last line of page 2 is the bill's total.
 * Page 1 gives dates, bill type, plan and the amount to pay (payment slip, x≈95).
 */
export const eunice: SupplierParser = {
  id: 'eunice-2025',
  supplier: 'Eunice',
  detect: (t) => t.has('EUNICE'),
  parse(t: BillText, warn) {
    const f: BillFields = { supplier: 'Eunice' };
    f.billType = billTypeOf(t, { page: 0 });

    const p = t.period({ page: 0 });
    f.periodStart = p?.start;
    f.periodEnd = p?.end;
    const periodRow = t.rows.find((r) => r.page === 0 && /\d{2}\/\d{2}\/\d{4}\s*-\s*\d{2}\/\d{2}\/\d{4}/.test(r.n));
    const periodX = periodRow?.items[0]?.x ?? 0;
    // Issue date, period and due date share the period's column.
    const colDates = t
      .dates(0)
      .filter((d) => Math.abs(d.x - periodX) < 12 && d.y > 200 && d.y < 600)
      .sort((a, b) => a.y - b.y);
    f.issueDate = colDates.find((d) => periodRow && d.y < periodRow.y)?.date;
    f.dueDate = colDates.find((d) => periodRow && d.y > periodRow.y)?.date;

    const plan = t.items(0, /^EUNICE\s+/i)[0];
    f.plan = plan?.str.trim();
    const tariffItem = t.items(0, /^(Σταθερό|Κυμαινόμενο|Δυναμικό)/)[0];
    f.tariff = tariffFromText(f.plan ?? '') ?? tariffFromText(tariffItem?.str ?? '') ?? (tariffItem ? 'Κίτρινο' : undefined);

    const kwhOf = (label: string) => {
      const v = t.capture(new RegExp(`${label}:[^\\n]*?(\\d+) KWH`));
      return v ? Number(v) : undefined;
    };
    f.kwhDay = kwhOf('ΗΜΕΡΑ');
    f.kwhNight = kwhOf('ΝΥΧΤΑ');
    if (f.kwhDay !== undefined || f.kwhNight !== undefined) f.kwh = (f.kwhDay ?? 0) + (f.kwhNight ?? 0);

    const price = (label: string) => {
      const v = t.capture(new RegExp(`${label}\\s+\\d+ KWH X\\s*(\\d+,\\d+) €\\/KWH`));
      return v ? Number(v.replace(',', '.')) : undefined;
    };
    f.priceDayA = price('ΕΝΕΡΓΕΙΑ ΗΜΕΡΑΣ');
    f.priceNightA = price('ΕΝΕΡΓΕΙΑ ΝΥΧΤΑΣ');

    const L = { page: 1, pick: 'last' as const };
    const sumOf = (labels: RegExp[]) => {
      const values = labels.map((l) => t.sumAmounts(l, L));
      return values.some((v) => v !== undefined) ? round2(values.reduce<number>((a, b) => a + (b ?? 0), 0)) : undefined;
    };
    f.fixed = t.sumAmounts(/ΠΑΓΙΟ ΕΝΕΡΓΕΙΑΣ/, L);
    f.energyDay = t.sumAmounts(/ΕΝΕΡΓΕΙΑ ΗΜΕΡΑΣ/, L);
    f.energyNight = t.sumAmounts(/ΕΝΕΡΓΕΙΑ ΝΥΧΤΑΣ/, L);
    const discounts = t.sumAmounts(/ΕΚΠΤΩΣΗ/, L) ?? 0;
    f.regulated = sumOf([
      /ΕΘΝΙΚΟ ΣΥΣΤΗΜΑ ΜΕΤΑΦΟΡΑΣ/,
      /ΕΘΝΙΚΟ ΔΙΚΤΥΟ ΔΙΑΝΟΜΗΣ/,
      /ΛΟΙΠΕΣ ΧΡΕΩΣΕΙΣ\s*:/,
      /ΥΠΗΡΕΣΙΕΣ ΚΟΙΝΗΣ ΩΦΕΛΕΙΑΣ/,
      /ΥΚΩ ΝΥΧΤΑΣ/,
      /Ε\.?Τ\.?Μ\.?Ε\.?Α\.?Ρ/,
    ]);
    f.misc = sumOf([/(^|\s)ΕΦΚ/, /ΕΙΔ\.\s*ΤΕΛΟΣ/]);
    f.vat = t.amount(/(^|\s)ΦΠΑ\s*:/, L);
    f.municipal = sumOf([/(^|\s)ΔΤ\s*:/, /(^|\s)ΔΦ\s*:/, /(^|\s)ΤΑΠ\s*:/, /(^|\s)ΕΡΤ\s*:/]);

    // The bill's total: the last row of page 2 that is nothing but an amount.
    const totals = t.rows.filter((r) => r.page === 1 && /^-?\d{1,3}(\.\d{3})*,\d{2} €$/.test(r.n));
    const currentTotal = totals.length ? parseGreekNumber(totals[totals.length - 1].n) : undefined;
    // Amount to pay: on the payment slip of page 1 (left edge, x≈95).
    const payable = t.column(0, 80, 120)[0];
    f.total = payable ?? currentTotal;
    if (payable !== undefined && currentTotal !== undefined) f.balance = round2(payable - currentTotal);

    f.adjustments = residual(currentTotal, [f.fixed, f.energyDay, f.energyNight, f.regulated, f.misc, f.municipal, f.vat]);
    if (f.adjustments !== undefined && Math.abs(f.adjustments - discounts) > 0.01) {
      warn(tr('Λοιπές χρεώσεις/πιστώσεις {0} € (οι εκπτώσεις της σελίδας 2 είναι {1} €).', f.adjustments.toFixed(2), discounts.toFixed(2)));
    }
    return f;
  },
};
