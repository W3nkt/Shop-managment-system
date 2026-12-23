import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, Pointer, X } from 'lucide-react';
import type { Role, TextKey } from '@stock/shared';
import { useApp } from '../lib/app';
import { navigate } from '../lib/router';
import { stepsFor, type Guide, type Step, type Target } from '../lib/guides';
import { toast } from './ui';

// "Show me": walks a guide on the real screens. Each step opens its screen,
// finds what it points at by its label (so it follows the language and needs
// no hooks in the screens), dims the rest and puts a bubble with an arrow
// beside it. A "tap" step goes on when the person taps the lit control, so
// they learn by doing. Nothing is ever clicked for them.

interface Run { guide: Guide; steps: Step[]; i: number }
const Ctx = createContext<{ start: (g: Guide, role: Role) => void }>({ start: () => {} });
export const useTour = () => useContext(Ctx);

export function TourProvider({ children }: { children: ReactNode }) {
  const [run, setRun] = useState<Run | null>(null);
  const start = useCallback((guide: Guide, role: Role) => {
    const steps = stepsFor(guide, role);
    if (steps.length) setRun({ guide, steps, i: 0 });
  }, []);
  return (
    <Ctx.Provider value={{ start }}>
      {children}
      {run && <Tour key={run.guide.id} run={run} go={(i) => setRun((r) => (r ? { ...r, i } : r))} end={() => setRun(null)} />}
    </Ctx.Provider>
  );
}

/** Text with {key} as a chip of that screen label, and **bold**. */
export function GuideText({ text }: { text: string }) {
  const { t } = useApp();
  return (
    <>
      {text.split(/(\{[a-zA-Z_0-9]+\}|\*\*[^*]+\*\*)/g).map((p, i) => {
        if (p.startsWith('{') && p.endsWith('}')) return <span key={i} className="ui-chip">{t(p.slice(1, -1) as TextKey) ?? p}</span>;
        if (p.startsWith('**')) return <b key={i}>{p.slice(2, -2)}</b>;
        return p;
      })}
    </>
  );
}

// ---------------------------------------------------------------- finding

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const INTERACTIVE = 'button, a[href], [role="radio"], [role="tab"], [role="button"], summary';
const TEXTY = `${INTERACTIVE}, label, h1, h2, h3, legend, .field-label, .stat-label, .line-section-title, .model-name, b, span`;

/** The open window on top, or the page: only what is in it can be used. */
function topLayer(): HTMLElement {
  const open = document.querySelectorAll<HTMLElement>('dialog[open]');
  return open[open.length - 1] ?? document.body;
}

function shown(el: Element): boolean {
  if (el.closest('.tour')) return false;
  // Inside a folded <details> it still has a box, but cannot be seen.
  const folded = el.closest('details:not([open])');
  if (folded && !folded.querySelector(':scope > summary')?.contains(el)) return false;
  if ('checkVisibility' in el && !el.checkVisibility({ visibilityProperty: true })) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
}

function widen(el: Element, to: string | undefined): HTMLElement | null {
  if (!to) return el as HTMLElement;
  const box = el.closest<HTMLElement>(to);
  return box && shown(box) ? box : null;
}

export function findTarget(at: Target, t: (k: TextKey) => string): HTMLElement | null {
  const scope = topLayer();
  if ('sel' in at) return [...scope.querySelectorAll<HTMLElement>(at.sel)].find(shown) ?? null;
  if ('ph' in at) {
    const want = t(at.ph);
    for (const el of scope.querySelectorAll('input, textarea')) {
      if ((el.getAttribute('placeholder') === want || el.getAttribute('aria-label') === want) && shown(el)) {
        const hit = widen(el, at.in ?? '.searchbar, .toolbar-search, .control, .field');
        if (hit) return hit;
      }
    }
    return null;
  }
  const want = norm(t(at.key));
  const all = [...scope.querySelectorAll<HTMLElement>(TEXTY)].filter(shown);
  const tap = (el: HTMLElement) => el.matches(INTERACTIVE);
  const tiers: ((el: HTMLElement) => boolean)[] = [
    (el) => tap(el) && (norm(el.textContent) === want || el.getAttribute('aria-label') === want),
    (el) => tap(el) && norm(el.textContent).startsWith(want),
    (el) => !tap(el) && norm(el.textContent) === want,
    (el) => !tap(el) && norm(el.textContent).startsWith(want),
  ];
  for (const ok of tiers) {
    for (const el of all) {
      if (!ok(el)) continue;
      const hit = widen(el, at.in);
      if (hit) return hit;
    }
  }
  return null;
}

// ---------------------------------------------------------------- the bubble

type Box = { left: number; top: number; width: number; height: number };
const PAD = 6;
const GAP = 14;
const sameBox = (a: Box | null, b: Box | null) =>
  a === b || (!!a && !!b && Math.round(a.left) === Math.round(b.left) && Math.round(a.top) === Math.round(b.top)
    && Math.round(a.width) === Math.round(b.width) && Math.round(a.height) === Math.round(b.height));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function Tour({ run, go, end }: { run: Run; go: (i: number) => void; end: () => void }) {
  const { t } = useApp();
  const step = run.steps[run.i];
  const last = run.i === run.steps.length - 1;
  const [host, setHost] = useState<HTMLElement>(topLayer);
  const [box, setBox] = useState<Box | null>(null);
  const [missing, setMissing] = useState(false);
  const [bubbleH, setBubbleH] = useState(180);
  const [, setViewport] = useState(0);
  const target = useRef<HTMLElement | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);

  const next = useCallback(() => {
    if (last) { end(); toast(`${run.guide.title} ✓`); } else go(run.i + 1);
  }, [last, end, go, run.i, run.guide.title]);

  // Open the step's screen.
  useEffect(() => {
    if (step.tab) navigate(step.tab, step.param ?? null);
  }, [run.i]);

  // Keep finding the target: screens load, windows open, people scroll.
  useEffect(() => {
    const began = Date.now();
    let scrolled = false;
    target.current = null;
    setBox(null);
    setMissing(false);
    const tick = () => {
      const h = topLayer();
      setHost((o) => (o === h ? o : h));
      const el = step.at ? findTarget(step.at, t) : null;
      target.current = el;
      if (el) {
        if (!scrolled) {
          scrolled = true;
          const r = el.getBoundingClientRect();
          if (r.top < 70 || r.bottom > window.innerHeight - 90) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
        const r = el.getBoundingClientRect();
        const b = { left: r.left, top: r.top, width: r.width, height: r.height };
        setBox((o) => (sameBox(o, b) ? o : b));
        setMissing(false);
      } else {
        setBox(null);
        if (step.at && Date.now() - began > 1500) setMissing(true);
      }
    };
    tick();
    const id = window.setInterval(tick, 250);
    const soon = () => requestAnimationFrame(() => { tick(); setViewport((n) => n + 1); });
    window.addEventListener('scroll', soon, true);
    window.addEventListener('resize', soon);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('scroll', soon, true);
      window.removeEventListener('resize', soon);
    };
  }, [run.i, t]);

  // A tap on the lit control does its job, then the tour goes on.
  useEffect(() => {
    if (!step.tap) return;
    const on = (e: MouseEvent) => {
      const el = target.current;
      if (el && e.target instanceof Node && el.contains(e.target)) window.setTimeout(next, 250);
    };
    document.addEventListener('click', on, true);
    return () => document.removeEventListener('click', on, true);
  }, [run.i, next]);

  // In the top layer, above an open window (whose page behind is inert).
  useLayoutEffect(() => {
    const el = layer.current;
    if (!el || !('showPopover' in el)) return;
    try { if (!el.matches(':popover-open')) el.showPopover(); } catch { /* not supported: fixed and on top */ }
  }, [host]);

  useLayoutEffect(() => {
    const h = bubble.current?.offsetHeight;
    if (h && h !== bubbleH) setBubbleH(h);
  });

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const W = Math.min(360, vw - 24);
  let left = (vw - W) / 2;
  let top = Math.max(12, (vh - bubbleH) / 2);
  let arrow: 'up' | 'down' | null = null;
  let arrowX = 0;
  if (box) {
    const cx = box.left + box.width / 2;
    left = clamp(cx - W / 2, 12, vw - W - 12);
    arrowX = clamp(cx - left, 22, W - 22);
    const below = box.top + box.height + PAD + GAP;
    const above = box.top - PAD - GAP - bubbleH;
    if (below + bubbleH <= vh - 12) { top = below; arrow = 'up'; }
    else if (above >= 12) { top = above; arrow = 'down'; }
    else { top = vh - bubbleH - 16; left = (vw - W) / 2; } // a tall target: sit over its foot
  }
  const showTap = step.tap && box;

  return createPortal(
    <div ref={layer} className="tour" {...{ popover: 'manual' }}>
      {box ? (
        <div className={`tour-spot${showTap ? ' tap' : ''}`}
          style={{ left: box.left - PAD, top: box.top - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 }} />
      ) : <div className="tour-dim" />}
      {showTap && (
        <span className="tour-hand" style={{ left: box.left + box.width / 2, top: box.top + box.height / 2 }} aria-hidden>
          <Pointer size={30} />
        </span>
      )}
      <div ref={bubble} className="tour-bubble" style={{ left, top, width: W }} role="dialog" aria-label={run.guide.title}>
        {arrow && <span className={`tour-arrow ${arrow}`} style={{ left: arrowX }} />}
        <div className="tour-head">
          <span className="tour-count">{run.i + 1}/{run.steps.length}</span>
          <b className="grow ellipsis">{run.guide.title}</b>
          <button type="button" className="icon-btn sm" onClick={end} aria-label={t('close')}><X size={17} /></button>
        </div>
        <div className="tour-dots" aria-hidden>
          {run.steps.map((_, i) => <span key={i} className={i === run.i ? 'on' : i < run.i ? 'done' : undefined} />)}
        </div>
        <p className="tour-text"><GuideText text={step.text} /></p>
        {missing && <p className="tour-note">{t('tourMissing')}</p>}
        {showTap && <p className="tour-tap"><Pointer size={15} aria-hidden /> {t('tourTap')}</p>}
        <div className="tour-foot">
          {run.i > 0 && <button type="button" className="btn ghost sm" onClick={() => go(run.i - 1)}><ArrowLeft size={16} /> {t('back')}</button>}
          <span className="grow" />
          {showTap
            ? <button type="button" className="btn ghost sm" onClick={next}>{t('tourSkip')}</button>
            : <button type="button" className="btn primary sm" onClick={next}>
                {last ? <><Check size={16} /> {t('done')}</> : <>{t('tourNext')} <ArrowRight size={16} /></>}
              </button>}
        </div>
      </div>
    </div>,
    host,
  );
}
