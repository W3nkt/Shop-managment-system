import {
  Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject,
} from 'react';
import { Check, ChevronDown, Plus, Search, X, type LucideIcon } from 'lucide-react';
import { useApp } from '../lib/app';

// A dropdown that matches the rest of the app, in place of the browser's own
// <select> list. It follows the "select-only combobox" pattern: focus stays on
// the button, arrow keys move through the list, Enter picks, Esc closes, and
// typing jumps to a match. The list opens in the browser's top layer, so a card,
// a dialog or the blurred top bar cannot clip it; on a phone it is a bottom sheet.

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  /** Muted text after the label. */
  hint?: string;
  icon?: LucideIcon;
  /** A colour dot. */
  swatch?: string;
  /** A small picture, e.g. a drawn phone. */
  art?: ReactNode;
  /** Options sharing a group get one header above them. */
  group?: string;
  /** Extra words the search box matches. */
  keywords?: string;
}

type Item<T extends string> = SelectOption<T> & { create?: string };

const canPopover = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';
const isSheet = () => window.innerWidth <= 640;
const coarse = () => window.matchMedia('(pointer: coarse)').matches;

/**
 * Shows `pop` in the browser's top layer, under (or above) the trigger's field,
 * or as a bottom sheet on a phone. A tap or click anywhere else (the sheet's
 * dimmed backdrop too) calls onAway. `need` is the height it wants below the
 * field before it flips above; `width` fixes its width instead of matching the field.
 */
export function useAnchored(
  open: boolean, trigger: RefObject<HTMLElement>, pop: RefObject<HTMLElement>, onAway: () => void,
  { need = 260, cap = 400, width: fixed }: { need?: number; cap?: number; width?: number } = {},
) {
  const [pos, setPos] = useState<CSSProperties>({});
  const [sheet, setSheet] = useState(isSheet);

  useLayoutEffect(() => {
    if (!open) return;
    const el = pop.current;
    if (!el) return;
    if (canPopover) {
      el.setAttribute('popover', 'manual');
      try { el.showPopover(); } catch { /* already open */ }
    }
    const place = () => {
      if (isSheet()) { setSheet(true); return; }
      setSheet(false);
      const anchor = (trigger.current?.closest('.control') as HTMLElement | null) ?? trigger.current;
      if (!anchor) return;
      const r = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const below = vh - r.bottom - 12;
      const above = r.top - 12;
      const up = below < need && above > below;
      const width = Math.min(fixed ?? Math.max(r.width, 240), vw - 16);
      setPos({
        left: Math.min(Math.max(8, r.left), vw - width - 8), width, maxHeight: Math.min(cap, up ? above : below),
        ...(up ? { bottom: vh - r.top + 6 } : { top: r.bottom + 6 }),
      });
    };
    place();
    const onScroll = (e: Event) => { if (!pop.current?.contains(e.target as Node)) place(); };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
      try { if (canPopover) el.hidePopover(); } catch { /* removed with the list */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const target = e.target as Node;
      if (target === pop.current || (!pop.current?.contains(target) && !trigger.current?.contains(target))) onAway();
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return { pos, sheet };
}

export function Select<T extends string>({
  value, onChange, options, placeholder = '–', id, required, disabled, searchable, searchPlaceholder, onCreate, box,
  icon: Icon, label, className, 'aria-describedby': describedBy, 'aria-invalid': invalid, 'aria-label': ariaLabel,
}: {
  value: T | '';
  onChange: (v: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  /** Searchable lists: offer the typed text as a value of its own. */
  onCreate?: (text: string) => void;
  /** Standalone, outside a Field: a bordered button with its own icon. */
  box?: boolean;
  icon?: LucideIcon;
  /** Names the list (and titles the bottom sheet on a phone). */
  label?: string;
  className?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  'aria-label'?: string;
}) {
  const { t } = useApp();
  const auto = useId();
  const listId = `${auto}-list`;
  const optId = (i: number) => `${auto}-o${i}`;
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);

  const selected = options.find((o) => o.value === value);
  const shown: Item<T>[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const words = q.split(/\s+/);
    const hits = options.filter((o) => {
      const hay = `${o.label} ${o.hint ?? ''} ${o.keywords ?? ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    const exact = options.some((o) => o.label.toLowerCase() === q);
    return onCreate && !exact ? [...hits, { value: '' as T, label: query.trim(), create: query.trim() }] : hits;
  }, [options, query, onCreate]);

  const openList = (fromEnd = false) => {
    if (disabled) return;
    setQuery('');
    const i = options.findIndex((o) => o.value === value);
    setActive(i >= 0 ? i : fromEnd ? options.length - 1 : 0);
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const choose = (item: Item<T>) => {
    if (item.create) onCreate?.(item.create);
    else onChange(item.value);
    close();
  };

  const { pos, sheet } = useAnchored(open, trigger, pop, () => close(false));

  // Searchable: type straight away with a keyboard; on touch, wait for a tap so
  // the on-screen keyboard does not cover the list.
  useEffect(() => {
    if (open && searchable && !coarse()) search.current?.focus();
  }, [open, searchable]);

  useEffect(() => {
    if (open && active >= 0) document.getElementById(optId(active))?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const typeAhead = (ch: string) => {
    const now = Date.now();
    const tb = typed.current;
    tb.text = now - tb.at > 700 ? ch : tb.text + ch;
    tb.at = now;
    const s = tb.text.toLowerCase();
    const n = options.length;
    const start = open ? active : options.findIndex((o) => o.value === value);
    const from = tb.text.length === 1 ? start + 1 : Math.max(0, start);
    for (let k = 0; k < n; k++) {
      const i = (((from + k) % n) + n) % n;
      if (options[i].label.toLowerCase().startsWith(s)) {
        if (open) setActive(i);
        else onChange(options[i].value);
        return;
      }
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (disabled) return;
    const n = shown.length;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) openList(); else setActive((a) => Math.min(n - 1, a + 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!open) openList(true); else setActive((a) => Math.max(0, a - 1));
        break;
      case 'Home':
      case 'End':
        if (open && !searchable) { e.preventDefault(); setActive(e.key === 'Home' ? 0 : n - 1); }
        break;
      case 'Enter':
        e.preventDefault();
        if (!open) openList(); else if (shown[active]) choose(shown[active]);
        break;
      case ' ':
        if (open && searchable) break; // a space in the search box
        e.preventDefault();
        if (!open) openList(); else if (shown[active]) choose(shown[active]);
        break;
      case 'Escape':
        if (open) { e.preventDefault(); e.stopPropagation(); close(); }
        break;
      case 'Tab':
        if (open) close(false);
        break;
      default:
        if (!searchable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeAhead(e.key);
    }
  };

  const shownValue: Item<T> | undefined = selected ?? (value ? { value, label: value } : undefined);

  return (
    <>
      <button ref={trigger} id={id} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open ? listId : undefined} aria-activedescendant={open && !searchable && active >= 0 ? optId(active) : undefined}
        aria-describedby={describedBy} aria-invalid={invalid || undefined} aria-required={required || undefined}
        aria-label={ariaLabel} disabled={disabled}
        className={`select-trigger${box ? ' select-box' : ''}${className ? ` ${className}` : ''}`}
        onClick={() => (open ? close() : openList())} onKeyDown={onKey}>
        {Icon && <Icon className="select-icon" size={16} aria-hidden />}
        {shownValue ? <OptionBody o={{ ...shownValue, hint: undefined, icon: Icon ? undefined : shownValue.icon }} /> : <span className="select-value placeholder">{placeholder}</span>}
        <ChevronDown className="select-chevron" size={16} aria-hidden />
      </button>
      {/* Lets the form's own "required" check stop a submit with nothing picked. */}
      {required && (
        <input className="select-proxy" tabIndex={-1} aria-hidden="true" required value={value} onChange={() => undefined} />
      )}
      {open && (
        <div ref={pop} className={`select-pop${sheet ? ' sheet' : ''}`} style={sheet ? undefined : pos}
          onMouseDown={(e) => { if (e.target !== search.current) e.preventDefault(); }}>
          <div className="select-panel">
            {sheet && (
              <div className="select-sheet-head">
                <b>{label ?? ariaLabel ?? placeholder}</b>
                <button type="button" className="icon-btn sm" onClick={() => close()} aria-label={t('close')}><X size={18} /></button>
              </div>
            )}
            {searchable && (
              <div className="select-search">
                <Search size={17} aria-hidden />
                <input ref={search} type="text" role="combobox" aria-expanded aria-controls={listId} aria-autocomplete="list"
                  aria-activedescendant={active >= 0 ? optId(active) : undefined} aria-label={searchPlaceholder ?? t('search')}
                  placeholder={searchPlaceholder} value={query} autoComplete="off" enterKeyHint="done"
                  onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKey} />
              </div>
            )}
            <div id={listId} role="listbox" aria-label={label ?? ariaLabel} className="select-list">
              {shown.map((o, i) => (
                <Fragment key={o.create ? '__create' : o.value || `__empty${i}`}>
                  {o.group && !query && o.group !== shown[i - 1]?.group && <div className="select-group" role="presentation">{o.group}</div>}
                  <div id={optId(i)} role="option" aria-selected={!o.create && o.value === value}
                    className={`select-opt${i === active ? ' active' : ''}${o.create ? ' create' : ''}`}
                    onPointerMove={() => active !== i && setActive(i)} onClick={() => choose(o)}>
                    {o.create ? (
                      <><Plus size={16} aria-hidden /><span className="select-value">{t('useCustom')} “{o.create}”</span></>
                    ) : <OptionBody o={o} />}
                    {!o.create && o.value === value && <Check className="select-check" size={16} strokeWidth={2.5} aria-hidden />}
                  </div>
                </Fragment>
              ))}
              {!shown.length && <div className="select-empty">{t('noOptions')}</div>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function OptionBody<T extends string>({ o }: { o: SelectOption<T> }) {
  return (
    <>
      {o.art && <span className="select-art">{o.art}</span>}
      {o.swatch && <span className="colour-dot" style={{ background: o.swatch }} aria-hidden />}
      {o.icon && <o.icon className="select-opt-icon" size={16} aria-hidden />}
      <span className="select-value">{o.label}{o.hint && <small>{o.hint}</small>}</span>
    </>
  );
}
