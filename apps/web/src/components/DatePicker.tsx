import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { fullDate, useApp } from '../lib/app';
import { useAnchored } from './Select';
import { Month, addDays, addMonths, dayOf, monthOf } from './RangePicker';

const STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/**
 * A date field in the app's own language, in place of the browser's date
 * picker (which follows the phone or computer's language, not the app's).
 * The value is a YYYY-MM-DD day, or '' for none. Use it inside a Field.
 */
export function DatePicker({
  value, onChange, id, required, min, max, label,
  'aria-describedby': describedBy, 'aria-invalid': invalid,
}: {
  value: string;
  onChange: (day: string) => void;
  id?: string;
  required?: boolean;
  /** Earliest and latest days that can be picked. */
  min?: string;
  max?: string;
  /** Titles the bottom sheet on a phone. */
  label?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}) {
  const { t, lang } = useApp();
  const today = dayOf(new Date());
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => monthOf(value || today));
  const [focusDay, setFocusDay] = useState<string | null>(null);

  const out = (day: string) => (!!min && day < min) || (!!max && day > max);
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const openCalendar = () => {
    const start = value || (min && today < min ? min : max && today > max ? max : today);
    setView(monthOf(start));
    setFocusDay(start);
    setOpen(true);
  };
  const pick = (day: string) => { onChange(day); close(); };

  const { pos, sheet } = useAnchored(open, trigger, pop, () => close(false), { need: 390, cap: 460, width: 312 });

  // Keyboard: the picked day (or today) has focus when it opens; arrows move by day and week.
  useEffect(() => {
    if (open && focusDay) pop.current?.querySelector<HTMLButtonElement>(`[data-day="${focusDay}"]`)?.focus();
  }, [open, focusDay]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    const day = (e.target as HTMLElement).dataset.day;
    const step = STEP[e.key];
    if (!day || !step) return;
    e.preventDefault();
    const next = addDays(day, step);
    if (out(next)) return;
    setView(monthOf(next));
    setFocusDay(next);
  };

  return (
    <>
      <button ref={trigger} id={id} type="button" aria-haspopup="dialog" aria-expanded={open}
        aria-describedby={describedBy} aria-invalid={invalid || undefined} aria-required={required || undefined}
        className="select-trigger" onClick={() => (open ? close() : openCalendar())}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); openCalendar(); } }}>
        {value ? <span className="select-value">{fullDate(value, lang)}</span> : <span className="select-value placeholder">{t('pickDate')}</span>}
        <ChevronDown className="select-chevron" size={16} aria-hidden />
      </button>
      {/* Lets the form's own "required" check stop a submit with no day picked. */}
      {required && (
        <input className="select-proxy" tabIndex={-1} aria-hidden="true" required value={value} onChange={() => undefined} />
      )}
      {open && (
        <div ref={pop} className={`select-pop date-pop${sheet ? ' sheet' : ''}`} style={sheet ? undefined : pos}
          role="dialog" aria-label={label ?? t('pickDate')} onKeyDown={onKey}
          onBlur={(e) => {
            const to = e.relatedTarget as Node | null;
            if (to && !pop.current?.contains(to) && !trigger.current?.contains(to)) close(false);
          }}>
          <div className="select-panel">
            {sheet && (
              <div className="select-sheet-head">
                <b>{label ?? t('pickDate')}</b>
                <button type="button" className="icon-btn sm" onClick={() => close()} aria-label={t('close')}><X size={18} /></button>
              </div>
            )}
            <div className="date-body">
              <div className="cal-months">
                <button type="button" className="icon-btn sm cal-nav prev" onClick={() => setView((v) => addMonths(v, -1))}
                  disabled={!!min && view <= monthOf(min)} aria-label={t('prevMonth')}>
                  <ChevronLeft size={18} />
                </button>
                <button type="button" className="icon-btn sm cal-nav next" onClick={() => setView((v) => addMonths(v, 1))}
                  disabled={!!max && view >= monthOf(max)} aria-label={t('nextMonth')}>
                  <ChevronRight size={18} />
                </button>
                <Month month={view} lang={lang} range={{ from: value, to: value }} today={today} disabled={out} onPick={pick} />
              </div>
              <div className="date-foot">
                {!required && value && <button type="button" className="btn ghost sm" onClick={() => pick('')}>{t('clearDate')}</button>}
                <button type="button" className="btn ghost sm" disabled={out(today)} onClick={() => pick(today)}>{t('today')}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
