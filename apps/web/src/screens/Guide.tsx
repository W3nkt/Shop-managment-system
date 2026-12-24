import { useRef, useState } from 'react';
import {
  BookOpenText, Boxes, ChevronDown, CirclePlay, LayoutDashboard, LifeBuoy, Printer, Rocket, ScanBarcode, Search, Settings,
  ShoppingBag, Truck, X, type LucideIcon,
} from 'lucide-react';
import type { Role, TextKey } from '@stock/shared';
import { useApp } from '../lib/app';
import type { Tab } from '../lib/router';
import type { Tone } from '../lib/status';
import { printElement } from '../lib/print';
import { inApp } from '../lib/nativeapp';
import { CHAPTERS, FIXES, GUIDES, stepsFor, type ChapterId, type Fix, type Guide } from '../lib/guides';
import { Alert, CardHead, EmptyState, Segmented, SubHeader } from '../components/ui';
import { GuideText, useTour } from '../components/Tour';

const CHAPTER_LOOK: Record<ChapterId, [LucideIcon, Tone]> = {
  start: [Rocket, 'accent'],
  overview: [LayoutDashboard, 'info'],
  stock: [Boxes, 'violet'],
  sell: [ShoppingBag, 'success'],
  cod: [Truck, 'warn'],
  manage: [Settings, 'cyan'],
};
const TAB_ICON: Record<Tab, LucideIcon> = { dashboard: LayoutDashboard, stock: Boxes, scan: ScanBarcode, cod: Truck, settings: Settings };
const ROLES: Role[] = ['staff', 'branch_admin', 'super_admin'];
const today = () => new Date().toLocaleDateString('en-GB'); // 22/12/2026

/** Settings → Handbook: the guides for one role, to read, to walk on the real screens, or to print. */
export function GuideScreen({ onBack }: { onBack: () => void }) {
  const { t, me, lang } = useApp();
  const { start } = useTour();
  // The owner can read every role's handbook, to train people.
  const [role, setRole] = useState<Role>(me.role);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const paper = useRef<HTMLDivElement>(null);
  const roleName = (r: Role) => t(r === 'super_admin' ? 'superAdmin' : r === 'branch_admin' ? 'branchAdmin' : 'staffRole');

  const plain = (s: string) => s.replace(/\{([a-zA-Z_0-9]+)\}/g, (_, k: string) => t(k as TextKey) ?? k).replace(/\*\*/g, '');
  const q = query.trim().toLowerCase();
  const guides = GUIDES.filter((g) => g.roles.includes(role));
  const fixes = FIXES.filter((f) => f.roles.includes(role));
  const shownGuides = guides.filter((g) => !q || plain([g.title, g.intro ?? '', ...stepsFor(g, role).map((s) => s.text)].join(' ')).toLowerCase().includes(q));
  const shownFixes = fixes.filter((f) => !q || [f.problem, ...f.fix].join(' ').toLowerCase().includes(q));

  const print = () => {
    if (paper.current) printElement(paper.current, 210, 297, `Touvang Shop - ${t('guide')} - ${roleName(role)}`, 14);
  };

  return (
    <>
      <SubHeader title={t('guide')} subtitle={`${t('guideFor')} ${roleName(role)}`} onBack={onBack}
        actions={inApp() ? undefined : <button type="button" className="btn" onClick={print}><Printer size={18} aria-hidden /> {t('guidePdf')}</button>} />
      <div className="guide">
        {me.role === 'super_admin' && (
          <Segmented label={t('guideFor')} value={role} onChange={(r) => { setRole(r); setOpen(null); }} className="block"
            options={ROLES.map((r) => ({ id: r, label: roleName(r) }))} />
        )}
        <section className="card guide-hero">
          <span className="card-icon tone-accent"><BookOpenText size={20} aria-hidden /></span>
          <p>{t('guideHow')}</p>
        </section>
        {lang === 'en' && <Alert tone="info">{t('guideLaoOnly')}</Alert>}
        <div className="control searchbar with-icon with-trailing">
          <Search className="control-icon" size={20} aria-hidden />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('guideSearch')} aria-label={t('guideSearch')} autoComplete="off" />
          {query && <div className="control-trailing"><button type="button" className="icon-btn sm" onClick={() => setQuery('')} aria-label={t('clearSearch')}><X size={18} /></button></div>}
        </div>

        {CHAPTERS.map((c) => {
          const list = shownGuides.filter((g) => g.chapter === c.id);
          if (!list.length) return null;
          const [Icon, tone] = CHAPTER_LOOK[c.id];
          return (
            <section key={c.id} className="card flush">
              <CardHead icon={Icon} tone={tone} title={c.title} />
              {list.map((g) => (
                <GuideItem key={g.id} guide={g} role={role} open={open === g.id || !!q}
                  onToggle={() => setOpen((o) => (o === g.id ? null : g.id))} onShow={() => start(g, role)} />
              ))}
            </section>
          );
        })}

        {shownFixes.length > 0 && (
          <section className="card flush">
            <CardHead icon={LifeBuoy} tone="danger" title={t('guideFixes')} />
            {shownFixes.map((f) => <FixItem key={f.problem + f.roles.join()} fix={f} open={!!q} />)}
          </section>
        )}
        {q && !shownGuides.length && !shownFixes.length && <div className="card"><EmptyState icon={Search} title={t('guideNoMatch')} text={`“${query.trim()}”`} /></div>}
      </div>

      {/* The copy that is printed or saved as a PDF. */}
      <div style={{ display: 'none' }}>
        <div ref={paper} className="guide-paper">
          <header className="gp-head">
            <div className="gp-brand">Touvang <span>Shop</span></div>
            <h1>{t('guide')}</h1>
            <p>{t('guideFor')} {roleName(role)} · touvangshop.com · {today()}</p>
          </header>
          {CHAPTERS.map((c) => {
            const list = guides.filter((g) => g.chapter === c.id);
            if (!list.length) return null;
            return (
              <section key={c.id} className="gp-chapter">
                <h2>{c.title}</h2>
                {list.map((g) => (
                  <article key={g.id} className="gp-guide">
                    <h3>{g.title}</h3>
                    {g.intro && <p className="gp-intro">{g.intro}</p>}
                    <Steps guide={g} role={role} />
                  </article>
                ))}
              </section>
            );
          })}
          <section className="gp-chapter">
            <h2>{t('guideFixes')}</h2>
            {fixes.map((f) => (
              <article key={f.problem + f.roles.join()} className="gp-guide">
                <h3>{f.problem}</h3>
                <ul>{f.fix.map((x) => <li key={x}>{x}</li>)}</ul>
              </article>
            ))}
          </section>
        </div>
      </div>
    </>
  );
}

function GuideItem({ guide, role, open, onToggle, onShow }: {
  guide: Guide; role: Role; open: boolean; onToggle: () => void; onShow: () => void;
}) {
  const { t } = useApp();
  const steps = stepsFor(guide, role);
  const canShow = steps.some((s) => s.at);
  return (
    <div className={`guide-item${open ? ' open' : ''}`}>
      <button type="button" className="guide-row" aria-expanded={open} onClick={onToggle}>
        <span className="grow">
          <b>{guide.title}</b>
          <span className="sub">{steps.length} {t('guideSteps')}</span>
        </span>
        <ChevronDown size={18} className="chev" aria-hidden />
      </button>
      {open && (
        <div className="guide-body">
          {guide.intro && <p className="guide-intro">{guide.intro}</p>}
          <Steps guide={guide} role={role} />
          {canShow && (
            <button type="button" className="btn primary" onClick={onShow}><CirclePlay size={18} aria-hidden /> {t('guideShowMe')}</button>
          )}
        </div>
      )}
    </div>
  );
}

function Steps({ guide, role }: { guide: Guide; role: Role }) {
  const { t } = useApp();
  return (
    <ol className="guide-steps">
      {stepsFor(guide, role).map((s, i) => {
        const Where = s.tab ? TAB_ICON[s.tab] : null;
        return (
          <li key={i}>
            <span className="guide-num">{i + 1}</span>
            <span className="grow">
              {Where && s.tab && <span className="guide-where"><Where size={13} aria-hidden /> {t(s.tab)}</span>}
              <GuideText text={s.text} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function FixItem({ fix, open }: { fix: Fix; open: boolean }) {
  return (
    <details className="guide-fix" open={open || undefined}>
      <summary><span className="grow">{fix.problem}</span><ChevronDown size={18} className="chev" aria-hidden /></summary>
      <ul>{fix.fix.map((x) => <li key={x}>{x}</li>)}</ul>
    </details>
  );
}
