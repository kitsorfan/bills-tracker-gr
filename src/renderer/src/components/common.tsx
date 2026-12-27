import { formatDate } from '../../../core/dates';
import { getLang, type Lang, tr } from '../../../core/i18n';
import type { Payment } from '../../../core/types';
import { periodOptions, type PeriodKey } from '../context';
import type { ReactNode } from 'react';
import { Badge, IconTile, Segmented, type Tone } from './ui';

/** Page heading with its icon tile. */
export function PageTitle({ icon, tone, title, sub }: { icon: string; tone?: Tone; title: ReactNode; sub?: ReactNode }) {
  return (
    <div className="page-title-row">
      <IconTile icon={icon} tone={tone} size="lg" />
      <div style={{ minWidth: 0 }}>
        <h1 className="page-title">{title}</h1>
        {sub && <div className="page-sub">{sub}</div>}
      </div>
    </div>
  );
}

export function basename(p: string): string {
  return p.split(/[\\/]/).pop() ?? p;
}

export function dirname(p: string): string {
  const parts = p.split(/[\\/]/);
  parts.pop();
  return parts.join(p.includes('\\') ? '\\' : '/');
}

/** Period selector shown in page headers. Long lists of years fall back to a <select>. */
export function PeriodPicker({ value, onChange, years }: { value: PeriodKey; onChange: (v: PeriodKey) => void; years: number[] }) {
  const options = periodOptions(years);
  if (options.length > 7)
    return (
      <select className="select" style={{ width: 150 }} value={value} onChange={(e) => onChange(e.target.value)} aria-label={tr('Περίοδος')}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  return (
    <div className="seg" role="radiogroup" aria-label={tr('Περίοδος')}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function PaymentBadge({ payment, due }: { payment: Payment; due?: string }) {
  const title = [payment.date && tr('Πληρωμή {0}', formatDate(payment.date)), payment.note].filter(Boolean).join(' · ') || undefined;
  switch (payment.status) {
    case 'paid':
      return (
        <Badge tone="good" title={title}>
          {tr('Πληρώθηκε')}
        </Badge>
      );
    case 'offset':
      return (
        <Badge tone="info" title={title}>
          {tr('Συμψηφίστηκε')}
        </Badge>
      );
    case 'unknown':
      return <Badge title={title}>{tr('Άγνωστο')}</Badge>;
    default: {
      const overdue = due && due < new Date().toISOString().slice(0, 10);
      return (
        <Badge tone={overdue ? 'bad' : 'warn'} title={due ? tr('Λήξη {0}', formatDate(due)) : title}>
          {overdue ? tr('Ληξιπρόθεσμος') : tr('Απλήρωτος')}
        </Badge>
      );
    }
  }
}

/** dd/mm/yy – dd/mm/yy */
export function shortPeriod(start: string, end: string): string {
  const f = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : '?');
  return `${f(start)} – ${f(end)}`;
}

/** CSV as Excel expects it: ; and decimal commas in Greek, commas and decimal points in English. */
export function toCsv(header: string[], rows: Array<Array<string | number | undefined | null>>): string {
  const greek = getLang() === 'el';
  const sep = greek ? ';' : ',';
  const cell = (v: string | number | undefined | null) => {
    if (v === undefined || v === null) return '';
    if (typeof v === 'number') return greek ? String(v).replace('.', ',') : String(v);
    return /[;,"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return [header, ...rows].map((r) => r.map(cell).join(sep)).join('\r\n');
}

export function yearsOf(dates: string[]): number[] {
  return [...new Set(dates.filter(Boolean).map((d) => Number(d.slice(0, 4))))].sort((a, b) => a - b);
}

/** Interface language. Changing it saves what is pending and reloads the window. */
export function LanguagePicker({ beforeReload }: { beforeReload?: () => Promise<void> }) {
  const change = async (language: Lang) => {
    if (language === getLang()) return;
    await beforeReload?.();
    await window.api.setSettings({ language });
    window.location.reload();
  };
  return (
    <Segmented<Lang>
      label={tr('Γλώσσα')}
      value={getLang()}
      onChange={(l) => void change(l)}
      options={[
        { value: 'el', label: 'Ελληνικά' },
        { value: 'en', label: 'English' },
      ]}
    />
  );
}
