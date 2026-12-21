import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { DayRange, Period, TextKey } from '@stock/shared';
import { shortDate, useApp, weekdayDate } from '../lib/app';
import { addDays, addMonths, dayOf, monthOf, monthRange, monthShort, monthTitle } from './RangePicker';

/** Each period's step for the ‹ › arrows; a custom period has none (its days are picked above). */
export type Step = 'day' | 'week' | 'month' | 'year';
export const STEP: Partial<Record<Period, Step>> = { today: 'day', '7d': 'week', month: 'month', year: 'year' };

/** The days shown `back` steps before the period (back 0 = the period itself). */
export function stepRange(step: Step, back: number): DayRange {
  const today = dayOf(new Date());
  if (step === 'day') { const day = addDays(today, -back); return { from: day, to: day }; }
  if (step === 'week') { const to = addDays(today, -7 * back); return { from: addDays(to, -6), to }; }
  if (step === 'month') return monthRange(addMonths(monthOf(today), -back));
  const y = Number(today.slice(0, 4)) - back;
  return { from: `${y}-01-01`, to: back ? `${y}-12-31` : today };
}

type Lang = Parameters<typeof shortDate>[1];

/** Today, Yesterday, Mon 15 Dec, 9 Dec – 15 Dec, December 2026 or 2026. */
export function stepTitle(step: Step, back: number, range: DayRange, t: (k: TextKey) => string, lang: Lang) {
  return step === 'day' ? (back === 0 ? t('today') : back === 1 ? t('yesterday') : weekdayDate(range.from, lang))
    : step === 'week' ? `${shortDate(range.from, lang)} – ${shortDate(range.to, lang)}`
    : step === 'month' ? monthTitle(monthOf(range.from), lang)
    : range.from.slice(0, 4);
}

/** A chart's point: "18" on the axis and "18 Dec" in the tooltip, or a month's short and full name. */
export function pointLabel(day: string, lang: Lang) {
  return day.length === 7
    ? { key: day, label: monthShort(day, lang), tip: monthTitle(day, lang) }
    : { key: day, label: String(Number(day.slice(8, 10))), tip: shortDate(day, lang) };
}

/** ‹ title ›: steps back from the period, and forward again up to it. */
export function StepNav({ title, back, onBack }: { title: string; back: number; onBack: (back: number) => void }) {
  const { t } = useApp();
  return (
    <div className="step-nav">
      <button type="button" className="icon-btn sm" onClick={() => onBack(back + 1)} aria-label={t('earlier')} title={t('earlier')}>
        <ChevronLeft size={18} />
      </button>
      <b aria-live="polite">{title}</b>
      <button type="button" className="icon-btn sm" onClick={() => onBack(Math.max(0, back - 1))} disabled={back === 0}
        aria-label={t('later')} title={t('later')}>
        <ChevronRight size={18} />
      </button>
    </div>
  );
}
