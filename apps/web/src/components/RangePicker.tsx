import { useEffect, useRef, useState } from 'react';
import { CalendarRange, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import type { DayRange, Lang } from '@stock/shared';
import { fullDate, monthName, useApp, weekdayName } from '../lib/app';

const MAX_DAYS = 731; // the server takes 2 years at most

/** YYYY-MM-DD of a local date (or of the first day of its month). */
export function dayOf(d: Date, start?: 'month') {
  const x = new Date(d.getFullYear(), d.getMonth(), start ? 1 : d.getDate());
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

/** The day n days after (or before, n < 0) a YYYY-MM-DD day. */
export function addDays(day: string, n: number) {
  const [y, m, d] = day.split('-').map(Number);
  return dayOf(new Date(y, m - 1, d + n));
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
/** "YYYY-MM" of a day, and moving it by months. */
export const monthOf = (day: string) => day.slice(0, 7);
export function addMonths(month: string, n: number) {
  const [y, m] = month.split('-').map(Number);
  return dayOf(new Date(y, m - 1 + n, 1)).slice(0, 7);
}
/** "December 2026" (or in Lao) for "2026-12". */
export function monthTitle(month: string, lang: Lang) {
  const [y, m] = month.split('-').map(Number);
  return `${monthName(m, lang)} ${y}`;
}

/** "Dec" for "2026-12". */
export function monthShort(month: string, lang: Lang) {
  return monthName(Number(month.slice(5, 7)), lang, true);
}

/** The days of a month to ask for: all of it, or up to today for this month. */
export function monthRange(month: string): DayRange {
  const [y, m] = month.split('-').map(Number);
  const last = dayOf(new Date(y, m, 0));
  const today = dayOf(new Date());
  return { from: `${month}-01`, to: last > today ? today : last };
}

/**
 * The days of a custom period, picked on a calendar: tap the first day, then
 * the last. Two months side by side on a computer, one in a sheet on a phone.
 */
export function RangePicker({ value, onChange }: { value: DayRange; onChange: (r: DayRange) => void }) {
  const { t, lang } = useApp();
  const today = dayOf(new Date());
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState<string | null>(null); // first day tapped, waiting for the last
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState(() => monthOf(value.to)); // the right-hand month
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const close = (refocus = true) => {
    setOpen(false);
    setStart(null);
    setHover(null);
    if (refocus) trigger.current?.focus();
  };
  const openCalendar = () => {
    setView(monthOf(value.to));
    setStart(null);
    setHover(null);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) close(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = (day: string) => {
    if (!start) { setStart(day); return; }
    onChange(day < start ? { from: day, to: start } : { from: start, to: day });
    close();
  };
  const choose = (r: DayRange) => { onChange(r); close(); };

  // What to highlight: the days being picked, or the period chosen.
  const shown: DayRange = start
    ? (hover ?? start) < start ? { from: hover ?? start, to: start } : { from: start, to: hover ?? start }
    : value;
  const disabled = (day: string) => day > today || (!!start && Math.abs(daysBetween(start, day)) > MAX_DAYS);

  const [y, m] = monthOf(today).split('-').map(Number);
  const presets: [string, DayRange][] = [
    [t('rangeLast30'), { from: addDays(today, -29), to: today }],
    [t('rangeLastMonth'), { from: dayOf(new Date(y, m - 2, 1)), to: dayOf(new Date(y, m - 1, 0)) }],
    [t('rangeLast90'), { from: addDays(today, -89), to: today }],
    [t('rangeLastYear'), { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` }],
  ];
  const days = daysBetween(value.from, value.to) + 1;

  return (
    <div className="range-bar" ref={box}>
      <button ref={trigger} type="button" className="range-trigger" onClick={() => (open ? close() : openCalendar())}
        aria-haspopup="dialog" aria-expanded={open} aria-label={`${t('customPeriod')}: ${fullDate(value.from, lang)} – ${fullDate(value.to, lang)}`}>
        <CalendarRange size={18} aria-hidden />
        <span className="range-dates">{fullDate(value.from, lang)} <span aria-hidden>–</span> {fullDate(value.to, lang)}</span>
        <span className="range-count">{days} {t('days')}</span>
        <ChevronDown size={16} className="range-chevron" aria-hidden />
      </button>

      {open && (
        <>
          <div className="cal-backdrop" onClick={() => close()} aria-hidden />
          <div className="cal-pop" role="dialog" aria-label={t('customPeriod')}>
            <p className="cal-hint" aria-live="polite">{start ? t('rangePickLast') : t('rangePickFirst')}</p>
            <div className="cal-months">
              <button type="button" className="icon-btn sm cal-nav prev" onClick={() => setView((v) => addMonths(v, -1))} aria-label={t('prevMonth')}>
                <ChevronLeft size={18} />
              </button>
              <button type="button" className="icon-btn sm cal-nav next" onClick={() => setView((v) => addMonths(v, 1))}
                disabled={view >= monthOf(today)} aria-label={t('nextMonth')}>
                <ChevronRight size={18} />
              </button>
              {[addMonths(view, -1), view].map((month) => (
                <Month key={month} month={month} lang={lang} range={shown} today={today} disabled={disabled}
                  onPick={pick} onHover={start ? setHover : undefined} />
              ))}
            </div>
            <div className="cal-presets">
              {presets.map(([label, r]) => (
                <button key={label} type="button" className="chip" onClick={() => choose(r)}>{label}</button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function Month({ month, lang, range, today, disabled, onPick, onHover }: {
  month: string; lang: Lang; range: DayRange; today: string; disabled: (day: string) => boolean;
  onPick: (day: string) => void; onHover?: (day: string) => void;
}) {
  const [y, m] = month.split('-').map(Number);
  const weekStart = lang === 'lo' ? 0 : 1; // Lao calendars start on Sunday
  const lead = (new Date(y, m - 1, 1).getDay() - weekStart + 7) % 7;
  const count = new Date(y, m, 0).getDate();
  const names = Array.from({ length: 7 }, (_, i) => weekdayName((weekStart + i) % 7, lang, lang === 'lo'));
  const title = monthTitle(month, lang);

  return (
    <div className="cal-month">
      <div className="cal-title">{title}</div>
      <div className="cal-grid" role="group" aria-label={title}>
        {names.map((n, i) => <span key={i} className="cal-wd" aria-hidden>{n}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}
        {Array.from({ length: count }, (_, i) => {
          const day = `${month}-${String(i + 1).padStart(2, '0')}`;
          const inside = day >= range.from && day <= range.to;
          const edge = day === range.from || day === range.to;
          const cls = ['cal-day', inside && 'in', day === range.from && 'from', day === range.to && 'to', day === today && 'today'].filter(Boolean).join(' ');
          return (
            <button key={day} type="button" className={cls} data-day={day} disabled={disabled(day)} aria-pressed={edge}
              aria-label={fullDate(day, lang)} onClick={() => onPick(day)}
              onMouseEnter={onHover ? () => onHover(day) : undefined} onFocus={onHover ? () => onHover(day) : undefined}>
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}
