import {
  cloneElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode,
} from 'react';
import { ArrowLeft, Check, ChevronRight, CircleCheck, CircleExclamationPoint, Copy, Info, LoaderCircle, TrendingDown, TrendingUp, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { formatKip, type DeviceStatus } from '@stock/shared';
import { useApp } from '../lib/app';
import { STATUS_META, type Tone } from '../lib/status';

// ---------------------------------------------------------------- page titles
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-title">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

/** Title row with a back button, for pages opened from another page. */
export function SubHeader({ title, subtitle, onBack, actions, badge }: {
  title: string; subtitle?: string; onBack: () => void; actions?: ReactNode; badge?: ReactNode;
}) {
  const { t } = useApp();
  return (
    <header className="page-head">
      <div className="row gap-s grow">
        <button type="button" className="icon-btn back" onClick={onBack} aria-label={t('back')}><ArrowLeft size={20} /></button>
        <div className="page-title">
          <h1 className="row gap-s">{title}{badge}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function CardHead({ icon: Icon, title, subtitle, actions, tone = 'accent', className }: {
  icon?: LucideIcon; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; tone?: Tone; className?: string;
}) {
  return (
    <div className={className ? `card-head ${className}` : 'card-head'}>
      {Icon && <span className={`card-icon tone-${tone}`}><Icon size={18} aria-hidden /></span>}
      <div className="grow">
        <h2>{title}</h2>
        {subtitle && <p className="card-sub">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}

// ---------------------------------------------------------------- form fields
/** A labelled input with an optional leading icon, trailing action and hint. */
export function Field({ label, hint, error, icon: Icon, optional, trailing, children, className }: {
  label: ReactNode; hint?: ReactNode; error?: string | null; icon?: LucideIcon; optional?: string;
  trailing?: ReactNode; children: ReactElement<Record<string, unknown>>; className?: string;
}) {
  const auto = useId();
  const id = (children.props.id as string | undefined) ?? auto;
  const hintId = hint || error ? `${id}-hint` : undefined;
  const control = cloneElement(children, {
    id,
    'aria-describedby': hintId,
    'aria-invalid': error ? true : children.props['aria-invalid'],
  });
  return (
    <div className={`field${className ? ` ${className}` : ''}`}>
      <label className="field-label" htmlFor={id}>
        {label}
        {optional && <span className="opt"> · {optional}</span>}
      </label>
      <div className={`control${Icon ? ' with-icon' : ''}${trailing ? ' with-trailing' : ''}`}>
        {Icon && <Icon className="control-icon" size={18} aria-hidden />}
        {control}
        {trailing && <div className="control-trailing">{trailing}</div>}
      </div>
      {(error || hint) && <p id={hintId} className={error ? 'field-hint is-error' : 'field-hint'}>{error ?? hint}</p>}
    </div>
  );
}

export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  const id = useId();
  return (
    <div className="switch-row">
      <div className="grow">
        <label htmlFor={id} className="switch-label">{label}</label>
        {hint && <p className="field-hint" id={`${id}-hint`}>{hint}</p>}
      </div>
      <button id={id} type="button" role="switch" aria-checked={checked} aria-describedby={hint ? `${id}-hint` : undefined}
        className="switch" onClick={() => onChange(!checked)}>
        <span className="switch-thumb">{checked && <Check size={12} strokeWidth={3} />}</span>
      </button>
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label, className }: {
  options: { id: T; label: string; icon?: LucideIcon }[]; value: T; onChange: (v: T) => void; label: string; className?: string;
}) {
  return (
    <div className={`segmented${className ? ` ${className}` : ''}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={o.id} role="radio" aria-checked={o.id === value} className={o.id === value ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.icon && <o.icon size={16} aria-hidden />}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- small pieces
export function Badge({ tone = 'neutral', icon: Icon, children, title }: { tone?: Tone; icon?: LucideIcon; children: ReactNode; title?: string }) {
  return (
    <span className={`badge tone-${tone}`} title={title}>
      {Icon && <Icon size={13} aria-hidden />}
      {children}
    </span>
  );
}

export function StatusPill({ status }: { status: DeviceStatus }) {
  const { t } = useApp();
  const m = STATUS_META[status];
  return <Badge tone={m.tone} icon={m.icon}>{t(m.label)}</Badge>;
}

export function Stat({ icon: Icon, label, value, tone = 'neutral', foot, children, onClick, active }: {
  icon: LucideIcon; label: string; value: ReactNode; tone?: Tone; foot?: ReactNode; children?: ReactNode;
  onClick?: () => void; active?: boolean;
}) {
  const body = (
    <>
      <div className="stat-top">
        <span className={`stat-icon tone-${tone}`}><Icon size={18} aria-hidden /></span>
        <span className="stat-label">{label}</span>
        {onClick && active === undefined && <ChevronRight size={16} className="stat-go" aria-hidden />}
      </div>
      <div className="stat-value">{value}</div>
      {foot && <div className="stat-foot">{foot}</div>}
      {children}
    </>
  );
  return onClick ? (
    <button type="button" className={`stat is-button${active ? ' is-active' : ''}`} data-tone={tone} onClick={onClick} aria-pressed={active}>{body}</button>
  ) : (
    <div className="stat" data-tone={tone}>{body}</div>
  );
}

/** True while the screen matches a media query, e.g. a phone: (max-width: 640px). */
export function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

/** A phone held upright: short amounts (₭ 11.5M) where a row has little room. */
export const usePhone = () => useMedia('(max-width: 640px)');

/**
 * An amount in kip that fits its box: in full where there is room (₭ 37,062,487),
 * short where there is not (₭ 37.1M), as on a phone or a narrow tile. The full
 * figure is measured off-screen, so it switches back as soon as it fits again.
 */
export function Kip({ value }: { value: number }) {
  const full = formatKip(value);
  const short = formatKip(value, true);
  const probe = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const p = probe.current;
    const box = p?.parentElement?.parentElement;
    if (!p || !box) return;
    const check = () => {
      const cs = getComputedStyle(box);
      const room = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      setFits(p.offsetWidth <= room + 0.5);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(box);
    ro.observe(p);
    return () => ro.disconnect();
  }, [full]);
  if (full === short) return <span className="kip">{full}</span>;
  return (
    <span className="kip" title={fits ? undefined : full}>
      {fits ? full : short}
      <span ref={probe} className="kip-probe" aria-hidden="true">{full}</span>
    </span>
  );
}

/** Change against the previous period, with an arrow so colour is never the only cue. */
export function Delta({ now, before, label }: { now: number; before: number | null; label: string }) {
  if (!before) return null;
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  const up = pct >= 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={`delta ${up ? 'up' : 'down'}`}>
      <Icon size={14} aria-hidden />
      <b>{up ? '+' : ''}{pct}%</b>
      <span>{label}</span>
    </span>
  );
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initials = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]?.toUpperCase()).join('') || '?';
  const hue = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span className="avatar" style={{ width: size, height: size, ['--h' as string]: hue }} aria-hidden="true">{initials}</span>
  );
}

export function EmptyState({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon"><Icon size={26} aria-hidden /></span>
      <b>{title}</b>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Alert({ tone = 'danger', children }: { tone?: 'danger' | 'success' | 'info' | 'warn'; children: ReactNode }) {
  const Icon = tone === 'success' ? CircleCheck : tone === 'info' ? Info : CircleExclamationPoint;
  return (
    <div className={`alert tone-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon size={18} aria-hidden />
      <div className="grow">{children}</div>
    </div>
  );
}

export function Skeleton({ rows = 3, height = 64 }: { rows?: number; height?: number }) {
  return (
    <div className="skeleton-list" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" style={{ height }} />)}
    </div>
  );
}

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useApp();
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="icon-btn sm" aria-label={label ?? t('copy')} title={done ? t('copied') : t('copy')}
      onClick={async (e) => {
        e.stopPropagation();
        await navigator.clipboard?.writeText(text).catch(() => {});
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}>
      {done ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}

// ---------------------------------------------------------------- dialog
/** A native dialog: focus stays inside, Esc and the backdrop close it. A sheet on phones. */
export function Modal({ open, onClose, title, subtitle, icon: Icon, children, footer, size = 'md', className }: {
  open: boolean; onClose: () => void; title: string; subtitle?: string; icon?: LucideIcon; children: ReactNode;
  footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'full'; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const hid = useId();
  const { t } = useApp();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`modal ${size}${className ? ` ${className}` : ''}`} aria-labelledby={hid}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && (
        <div className="modal-inner">
          <div className="modal-head">
            {Icon && <span className="card-icon tone-accent"><Icon size={18} aria-hidden /></span>}
            <div className="grow">
              <h2 id={hid}>{title}</h2>
              {subtitle && <p className="card-sub">{subtitle}</p>}
            </div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label={t('close')}><X size={20} /></button>
          </div>
          <div className="modal-body">{children}</div>
          {footer && <div className="modal-foot">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/**
 * A warning before something that cannot simply be taken back: a big icon, what it
 * does, what it is about (children), then Cancel or the red action. Cancel has the
 * focus, so Enter never removes by mistake. An error from onConfirm shows inside.
 */
export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel, icon: Icon = TriangleAlert, tone = 'danger', children }: {
  open: boolean; onClose: () => void; onConfirm: () => Promise<void> | void;
  title: string; message: ReactNode; confirmLabel: string; icon?: LucideIcon; tone?: 'danger' | 'primary'; children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const hid = useId();
  const did = useId();
  const { t } = useApp();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { setErr(null); d.showModal(); cancel.current?.focus(); }
    if (!open && d.open) d.close();
  }, [open]);
  const close = () => { if (!busy) onClose(); };
  return (
    <dialog ref={ref} role="alertdialog" className="modal sm confirm" aria-labelledby={hid} aria-describedby={did}
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === ref.current) close(); }}>
      {open && (
        <div className="modal-inner confirm-inner">
          <span className={tone === 'primary' ? 'confirm-icon is-primary' : 'confirm-icon'} aria-hidden><Icon size={30} strokeWidth={2.2} /></span>
          <h2 id={hid}>{title}</h2>
          <div id={did} className="confirm-msg">{message}</div>
          {children && <div className="confirm-subject">{children}</div>}
          {err && <Alert>{err}</Alert>}
          <div className="confirm-actions">
            <button ref={cancel} type="button" className="btn" onClick={close} disabled={busy}>{t('cancel')}</button>
            <button type="button" className={tone === 'primary' ? 'btn primary' : 'btn danger solid'} disabled={busy} aria-busy={busy}
              onClick={async () => {
                setBusy(true); setErr(null);
                try { await onConfirm(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
              }}>
              {busy ? <LoaderCircle size={18} className="spin" aria-hidden /> : <Icon size={18} aria-hidden />} {confirmLabel}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

// ---------------------------------------------------------------- toasts
type ToastItem = { id: number; text: string; tone: 'success' | 'danger' | 'info' };
let toasts: ToastItem[] = [];
const listeners = new Set<(t: ToastItem[]) => void>();
const emit = () => listeners.forEach((l) => l(toasts));

export function toast(text: string, tone: ToastItem['tone'] = 'success') {
  const id = Date.now() + Math.random();
  toasts = [...toasts, { id, text, tone }];
  emit();
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== id);
    emit();
  }, tone === 'danger' ? 6000 : 3200);
}

export function Toaster() {
  const [list, setList] = useState(toasts);
  useEffect(() => {
    listeners.add(setList);
    return () => { listeners.delete(setList); };
  }, []);
  // An open window sits in the top layer: shown again as a popover, the toasts go above it.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !('showPopover' in el)) return;
    try {
      if (el.matches(':popover-open')) el.hidePopover();
      if (list.length) el.showPopover();
    } catch { /* not supported: it stays under the window */ }
  }, [list]);
  return (
    <div ref={ref} {...{ popover: 'manual' }} className="toaster" role="status" aria-live="polite">
      {list.map((x) => (
        <div key={x.id} className={`toast tone-${x.tone}`}>
          {x.tone === 'success' ? <CircleCheck size={18} /> : x.tone === 'danger' ? <CircleExclamationPoint size={18} /> : <Info size={18} />}
          <span>{x.text}</span>
        </div>
      ))}
    </div>
  );
}

/** A value that settles after the person stops typing. */
export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}
