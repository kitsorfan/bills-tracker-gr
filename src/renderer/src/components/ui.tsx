import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { formatNumberInput, parseNumberInput } from '../format';
import { tr } from '../../../core/i18n';

// ---------------------------------------------------------------------------
// Icons (inline, 16px, stroke = currentColor)
// ---------------------------------------------------------------------------

const PATHS: Record<string, string> = {
  overview: 'M3 13h4v8H3zM10 3h4v18h-4zM17 8h4v13h-4z',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  drop: 'M12 2.7c3 3.8 6 7.4 6 11a6 6 0 0 1-12 0c0-3.6 3-7.2 6-11z',
  fuel: 'M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M3 21h13M4 10h11M15 8h2a2 2 0 0 1 2 2v7a1.5 1.5 0 0 0 3 0V9l-3-3',
  home: 'M3 11 12 4l9 7M5 10v10h14V10',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  plus: 'M12 5v14M5 12h14',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'M5 12l5 5L20 7',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  info: 'M12 16v-4M12 8h.01M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
  folder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  car: 'M5 17H3v-5l2-5h14l2 5v5h-2M5 17a2 2 0 1 0 4 0M15 17a2 2 0 1 0 4 0M9 17h6M3 12h18',
  table: 'M3 5h18v14H3zM3 10h18M9 5v14',
  chart: 'M4 20V10M10 20V4M16 20v-7M2 20h20',
  download: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  arrowUp: 'M12 19V5M6 11l6-6 6 6',
  arrowDown: 'M12 5v14M6 13l6 6 6-6',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  refresh: 'M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4',
  wifi: 'M12 20h.01M2 8.8a15 15 0 0 1 20 0M5 12.9a10 10 0 0 1 14 0M8.5 16.4a5 5 0 0 1 7 0',
  phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  calendar: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 2v4M16 2v4',
};

export function Icon({ name, size = 16 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? PATHS.info} />
    </svg>
  );
}

export type Tone = 'electricity' | 'water' | 'fuel' | 'internet' | 'mobile' | 'home' | 'neutral';

/** The icon and colour of each utility, used wherever one is named. */
export const UTILITY: Record<'electricity' | 'water' | 'fuel' | 'internet' | 'mobile', { icon: string; tone: Tone; label: string }> = {
  electricity: { icon: 'bolt', tone: 'electricity', label: tr('Ρεύμα') },
  water: { icon: 'drop', tone: 'water', label: tr('Νερό') },
  fuel: { icon: 'fuel', tone: 'fuel', label: tr('Καύσιμα') },
  internet: { icon: 'wifi', tone: 'internet', label: tr('Ίντερνετ') },
  mobile: { icon: 'phone', tone: 'mobile', label: tr('Κινητό') },
};

/** An icon on a soft tile of its utility colour. Decorative: the text next to it names the thing. */
export function IconTile({ icon, tone = 'neutral', size }: { icon: string; tone?: Tone; size?: 'sm' | 'lg' }) {
  return (
    <span className={['icon-tile', tone, size].filter(Boolean).join(' ')} aria-hidden="true">
      <Icon name={icon} size={size === 'sm' ? 15 : size === 'lg' ? 22 : 18} />
    </span>
  );
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'danger' | 'ghost';
  size?: 'sm';
  icon?: string;
};

export function Button({ variant, size, icon, children, className, ...rest }: BtnProps) {
  return (
    <button type="button" className={['btn', variant, size, className].filter(Boolean).join(' ')} {...rest}>
      {icon && <Icon name={icon} size={size === 'sm' ? 14 : 16} />}
      {children}
    </button>
  );
}

export function IconButton({ icon, label, danger, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string; danger?: boolean }) {
  return (
    <button type="button" className={`icon-btn${danger ? ' danger' : ''}`} aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Form fields
// ---------------------------------------------------------------------------

export function Field({ label, hint, error, children, className, htmlFor }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={['field', className].filter(Boolean).join(' ')}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? <div className="err">{error}</div> : hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}

/** Text field for numbers that accepts both "12,5" and "12.5". */
export function NumberInput({
  value,
  onChange,
  id,
  placeholder,
  readOnly,
  digits = 5,
  invalid,
  ariaLabel,
}: {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  id?: string;
  placeholder?: string;
  readOnly?: boolean;
  digits?: number;
  invalid?: boolean;
  ariaLabel?: string;
}) {
  const [text, setText] = useState(formatNumberInput(value, digits));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(formatNumberInput(value, digits));
  }, [value, digits]);
  const bad = text.trim() !== '' && parseNumberInput(text) === undefined;
  return (
    <input
      id={id}
      className={`input num-input${bad || invalid ? ' invalid' : ''}`}
      inputMode="decimal"
      value={text}
      placeholder={placeholder}
      readOnly={readOnly}
      aria-label={ariaLabel}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        setText(formatNumberInput(parseNumberInput(text), digits));
      }}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseNumberInput(e.target.value);
        if (e.target.value.trim() === '') onChange(undefined);
        else if (n !== undefined) onChange(n);
      }}
    />
  );
}

export function NumberField(props: { label: string; value: number | undefined; onChange: (v: number | undefined) => void; hint?: ReactNode; className?: string; readOnly?: boolean; digits?: number; placeholder?: string; error?: string }) {
  const id = useId();
  return (
    <Field label={props.label} hint={props.hint} className={props.className} htmlFor={id} error={props.error}>
      <NumberInput id={id} value={props.value} onChange={props.onChange} readOnly={props.readOnly} digits={props.digits} placeholder={props.placeholder} invalid={!!props.error} />
    </Field>
  );
}

export function TextField(props: { label: string; value: string | undefined; onChange: (v: string) => void; hint?: ReactNode; className?: string; list?: string; placeholder?: string; error?: string }) {
  const id = useId();
  return (
    <Field label={props.label} hint={props.hint} className={props.className} htmlFor={id} error={props.error}>
      <input id={id} className={`input${props.error ? ' invalid' : ''}`} value={props.value ?? ''} list={props.list} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} />
    </Field>
  );
}

export function DateField(props: { label: string; value: string | undefined; onChange: (v: string | undefined) => void; hint?: ReactNode; className?: string; error?: string }) {
  const id = useId();
  return (
    <Field label={props.label} hint={props.hint} className={props.className} htmlFor={id} error={props.error}>
      <input id={id} type="date" className={`input${props.error ? ' invalid' : ''}`} value={props.value ?? ''} onChange={(e) => props.onChange(e.target.value || undefined)} />
    </Field>
  );
}

export function SelectField<T extends string>(props: { label: string; value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; hint?: ReactNode; className?: string }) {
  const id = useId();
  return (
    <Field label={props.label} hint={props.hint} className={props.className} htmlFor={id}>
      <select id={id} className="select" value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Badge({ tone, children, title }: { tone?: 'good' | 'warn' | 'bad' | 'info'; children: ReactNode; title?: string }) {
  return (
    <span className={`badge ${tone ?? ''}`} title={title}>
      {children}
    </span>
  );
}

export function Notice({ tone, children, icon }: { tone?: 'warn' | 'bad' | 'good' | 'info'; children: ReactNode; icon?: string }) {
  return (
    <div className={`notice ${tone ?? ''}`} role={tone === 'bad' ? 'alert' : undefined}>
      <Icon name={icon ?? (tone === 'good' ? 'check' : tone === 'info' ? 'info' : 'alert')} />
      <div>{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export function Modal({ title, onClose, children, footer, narrow, wide, dismissable }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; narrow?: boolean; wide?: boolean; /** Close on a click outside (only for dialogs without input). */ dismissable?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && dismissable && onClose()}>
      <div className={`modal${narrow ? ' narrow' : ''}${wide ? ' wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2 className="modal-title">{title}</h2>
          <IconButton icon="close" label={tr('Κλείσιμο')} onClick={onClose} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Promise-based confirm dialog. */
export function useConfirm(): [(message: ReactNode, opts?: { confirm?: string; danger?: boolean }) => Promise<boolean>, ReactNode] {
  const [state, setState] = useState<{ message: ReactNode; confirm: string; danger?: boolean; resolve: (v: boolean) => void } | null>(null);
  const ask = useCallback(
    (message: ReactNode, opts?: { confirm?: string; danger?: boolean }) =>
      new Promise<boolean>((resolve) => setState({ message, confirm: opts?.confirm ?? tr('Συνέχεια'), danger: opts?.danger, resolve })),
    [],
  );
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  const node = state ? (
    <Modal
      narrow
      dismissable
      title={tr('Επιβεβαίωση')}
      onClose={() => close(false)}
      footer={
        <>
          <Button onClick={() => close(false)}>{tr('Άκυρο')}</Button>
          <Button variant={state.danger ? 'danger' : 'primary'} onClick={() => close(true)}>
            {state.confirm}
          </Button>
        </>
      }
    >
      <div>{state.message}</div>
    </Modal>
  ) : null;
  return [ask, node];
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}

const ToastCtx = createContext<(text: string, action?: Toast['action']) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, action?: Toast['action']) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 9000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast" key={t.id}>
            <span>{t.text}</span>
            {t.action && (
              <button
                onClick={() => {
                  t.action!.run();
                  setToasts((all) => all.filter((x) => x.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

export function Card({ title, sub, actions, children, flush, className }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean; className?: string }) {
  return (
    <section className={['card', className].filter(Boolean).join(' ')}>
      {(title || actions) && (
        <div className="card-head">
          <div>
            {title && <h3 className="card-title">{title}</h3>}
            {sub && <div className="card-sub">{sub}</div>}
          </div>
          {actions && <div className="toolbar">{actions}</div>}
        </div>
      )}
      <div className={`card-body${flush ? ' flush' : ''}`}>{children}</div>
    </section>
  );
}

export function EmptyState({ icon, title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon ?? 'info'} size={28} />
      <div style={{ fontWeight: 600, color: 'var(--text)' }}>{title}</div>
      {children}
    </div>
  );
}
