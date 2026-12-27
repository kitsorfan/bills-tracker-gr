import { round2 } from '../../model';
import type { BillText } from '../billtext';
import { parseGreekDate } from '../text';
import { billTypeOf, residual, tariffFromText, type BillFields, type SupplierParser } from '../fields';
import { tr } from '../../i18n';

/**
 * ZeniΘ (2025 layout). Everything is labeled: a summary on page 1 and the
 * detailed charges on page 2. The header row of page 1 lists meter, account,
 * invoice number, issue date, due date, period and days, in that order.
 */
export const zenith: SupplierParser = {
  id: 'zenith-2025',
  supplier: 'Ζενίθ',
  detect: (t) => t.has(/[ZΖ]ENI[ΘT]/),
  parse(t: BillText, warn) {
    const f: BillFields = { supplier: 'Ζενίθ' };
    f.billType = billTypeOf(t, { page: 0, maxY: 150 });

    const header = t.rows.find((r) => r.page === 0 && /\d{2}\/\d{2}\/\d{4}\s*-\s*\d{2}\/\d{2}\/\d{4}/.test(r.n));
    if (header) {
      // Header columns: … issue date (x≈259), due date (x≈325), period (x≥400), days.
      // Estimated (ΕΝΑΝΤΙ) bills leave the due date out, so go by position.
      const dated = header.items
        .filter((i) => /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(i.str.trim()))
        .map((i) => ({ x: i.x, date: parseGreekDate(i.str)! }));
      const range = t.period({ page: 0 });
      const before = dated.filter((d) => d.x < 390).sort((a, b) => a.x - b.x);
      f.issueDate = before[0]?.date;
      f.dueDate = before[1]?.date;
      f.periodStart = range?.start;
      f.periodEnd = range?.end;
    }
    if (!f.periodStart) {
      const p = t.period();
      f.periodStart = p?.start;
      f.periodEnd = p?.end;
    }
    const planRow = t.rows.find((r) => r.page === 0 && /^POWER\b|^ZENITH\b|^HOME\b/.test(r.n));
    f.plan = planRow?.text;
    f.tariff = tariffFromText(f.plan ?? '') ?? (t.has('ΚΥΜΑΙΝΟΜΕΝΟ ΤΙΜΟΛΟΓΙΟ') ? 'Κίτρινο' : t.has('ΣΤΑΘΕΡΟ ΤΙΜΟΛΟΓΙΟ') ? 'Μπλε' : undefined);

    // Meter rows on page 2: "ΗΜΕΡΑΣ Τ0000000 1500 1300 1 200"
    const meter = (label: string) => {
      const row = t.rows.find((r) => r.page === 1 && new RegExp(`^${label}\\s+\\S+\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)`).test(r.n));
      const m = row && new RegExp(`^${label}\\s+\\S+\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)`).exec(row.n);
      return m ? Number(m[4]) : undefined;
    };
    f.kwhDay = meter('ΗΜΕΡΑΣ');
    f.kwhNight = meter('ΝΥΧΤΑΣ');
    const total = t.capture(/ΣΥΝΟΛΟ ΚΑΤΑΝΑΛΩΣΗΣ ΠΕΡΙΟΔΟΥ \(KWH\):?\s*(\d+)/);
    f.kwh = total ? Number(total) : f.kwhDay !== undefined ? (f.kwhDay ?? 0) + (f.kwhNight ?? 0) : undefined;

    const prices = (label: string) =>
      [...new Set(t.captureAll(new RegExp(`${label} [^\\n]*?\\d+ KWH X\\s*(\\d+,\\d+) €\\/KWH`)).map((g) => Number(g[0].replace(',', '.'))))];
    [f.priceDayA, f.priceDayB] = prices('ΗΜΕΡΗΣΙΑ ΚΑΤΑΝΑΛΩΣΗ');
    [f.priceNightA, f.priceNightB] = prices('ΝΥΧΤΕΡΙΝΗ ΚΑΤΑΝΑΛΩΣΗ');

    const p2 = { page: 1, maxLabelX: 120 };
    f.energyDay = t.sumAmounts(/^ΗΜΕΡΗΣΙΑ ΚΑΤΑΝΑΛΩΣΗ/, p2);
    f.energyNight = t.sumAmounts(/^ΝΥΧΤΕΡΙΝΗ ΚΑΤΑΝΑΛΩΣΗ/, p2);
    // The first-month fixed-charge discount is netted into the fixed charge.
    f.fixed = round2((t.sumAmounts(/^ΠΑΓΙΟ ΤΕΛΟΣ/, p2) ?? 0) + (t.sumAmounts(/^ΕΚΠΤΩΣΗ ΠΑΓΙΟΥ/, p2) ?? 0));
    const supply = t.amount(/ΠΡΟΜΗΘΕΙΑ ΡΕΥΜΑΤΟΣ/, { page: 0 });

    f.regulated = t.amount(/ΡΥΘΜΙΖΟΜΕΝΕΣ ΧΡΕΩΣΕΙΣ/, { page: 0 });
    f.misc = t.amount(/ΕΦΚ & ΕΙΔ/, { page: 0 });
    f.vat = t.amount(/ΑΞΙΑ Φ\.?Π\.?Α\.?/, { page: 0 });
    f.municipal = t.amount(/ΧΡΕΩΣΕΙΣ ΔΗΜΟΥ/, { page: 0 });
    const currentTotal = t.amount(/ΣΥΝΟΛΟ ΤΡΕΧΟΝΤΟΣ ΛΟΓΑΡΙΑΣΜΟΥ/, { page: 0 });
    f.deposit = t.amount(/^ΧΡΕΩΣΗ ΕΓΓΥΗΣΗΣ|^ΕΠΙΣΤΡΟΦΗ ΕΓΓΥΗΣΗΣ|^ΕΓΓΥΗΣΗ/, { page: 0 }) ?? 0;
    const estimated = t.amount(/ΑΦΑΙΡΕΣΗ ΕΝΑΝΤΙ|ΕΝΑΝΤΙ ΛΟΓΑΡΙΑΣΜ|ΠΙΣΤΩΣΗ ΕΝΑΝΤΙ/, { page: 0 }) ?? 0;
    const previous = t.amount(/ΠΡΟΗΓΟΥΜΕΝ\S* ΥΠΟΛΟΙΠ|ΥΠΟΛΟΙΠΟ ΠΡΟΗΓΟΥΜ/, { page: 0 }) ?? 0;
    f.balance = round2(estimated + previous);

    if (supply !== undefined) {
      f.adjustments = residual(supply, [f.energyDay, f.energyNight, f.fixed]);
    }
    if (currentTotal !== undefined) {
      const parts = round2(
        (supply ?? 0) + (f.regulated ?? 0) + (f.misc ?? 0) + (f.vat ?? 0) + (f.municipal ?? 0),
      );
      if (Math.abs(parts - currentTotal) > 0.02) {
        warn(tr('Το άθροισμα της σύνοψης ({0}) διαφέρει από το τρέχον σύνολο ({1}).', parts.toFixed(2), currentTotal.toFixed(2)));
        f.adjustments = round2((f.adjustments ?? 0) + currentTotal - parts);
      }
      f.total = round2(currentTotal + f.deposit + f.balance);
    }
    // The amount to pay is printed bottom-left of page 1 with a € sign; use it to confirm.
    const payable = t.column(0, 150, 260, { minY: 560 })[0];
    if (payable !== undefined && f.total !== undefined && Math.abs(payable - f.total) > 0.01) {
      warn(tr('Το ποσό πληρωμής ({0}) διαφέρει από τρέχον σύνολο + εγγύηση + υπόλοιπα ({1}).', payable.toFixed(2), f.total.toFixed(2)));
      f.balance = round2(f.balance + payable - f.total);
      f.total = payable;
    }
    return f;
  },
};
