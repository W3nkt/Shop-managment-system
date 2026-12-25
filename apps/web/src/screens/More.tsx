import { useEffect, useState } from 'react';
import { BookOpenText, ChevronRight, Factory, Languages, LogOut, Monitor, Moon, Palette, Printer, ScrollText, Store, Sun, Users, type LucideIcon } from 'lucide-react';
import { seesMoney } from '@stock/shared';
import { supabase } from '../lib/supabase';
import { useApp } from '../lib/app';
import { useTheme } from '../lib/theme';
import { Avatar, Badge, CardHead, PageHeader, Segmented, SubHeader } from '../components/ui';
import { ThbRateCard } from '../components/Baht';
import { FloorMarginCard } from '../components/PriceRules';
import { PushCard } from '../components/Push';
import { IosAppCard } from '../components/IosApp';
import { SuppliersScreen } from './Catalog';
import { BranchScreen, BranchesScreen, PeopleCard } from './Branches';
import { ActivityScreen } from './Activity';
import { DevelopedBy } from '../components/Logo';
import { navigate } from '../lib/router';
import { GuideScreen } from './Guide';
import { ReceiptPrinterScreen } from './ReceiptPrinter';

type Page = { name: 'suppliers' | 'branches' | 'people' | 'activity' | 'guide' | 'printer' } | { name: 'branch'; id: string | null };

// #/settings/guide opens the handbook, so a guided tour can leave it and come back.
const initial = (param: string | null): Page[] => (param === 'guide' ? [{ name: 'guide' }] : []);

/** Settings: your account, suppliers, branches and people, look and language. */
export function SettingsScreen({ param = null }: { param?: string | null }) {
  const { t, me, lang, setLang } = useApp();
  const { mode, setMode } = useTheme();
  // A small stack, so Back returns to where you came from.
  const [stack, setStack] = useState<Page[]>(() => initial(param));
  useEffect(() => { setStack(initial(param)); }, [param]);
  const page = stack[stack.length - 1];
  const go = (p: Page) => { setStack((s) => [...s, p]); window.scrollTo({ top: 0 }); };
  const back = () => setStack((s) => s.slice(0, -1));
  const admin = seesMoney(me.role);
  const role = me.role === 'super_admin' ? t('superAdmin') : me.role === 'branch_admin' ? t('branchAdmin') : t('staffRole');

  if (page?.name === 'suppliers') return <SuppliersScreen onBack={back} />;
  if (page?.name === 'branches') return <BranchesScreen onBack={back} onOpen={(id) => go({ name: 'branch', id })} />;
  if (page?.name === 'branch') {
    if (page.id) return <BranchScreen id={page.id} onBack={back} />;
    return <SubPeople title={t('superAdmin')} onBack={back} branchId={null} />;
  }
  if (page?.name === 'people') return <SubPeople title={t('people')} onBack={back} branchId={me.branch_id} />;
  if (page?.name === 'activity') return <ActivityScreen onBack={back} />;
  if (page?.name === 'printer') return <ReceiptPrinterScreen onBack={back} />;
  if (page?.name === 'guide') return <GuideScreen onBack={() => navigate('settings')} />;

  const items: { label: string; hint: string; icon: LucideIcon; tone: string; page: Page; show: boolean }[] = [
    { label: t('guide'), hint: t('guideHint'), icon: BookOpenText, tone: 'tone-success', page: { name: 'guide' }, show: true },
    { label: t('receiptPrinter'), hint: t('receiptPrinterHint'), icon: Printer, tone: 'tone-info', page: { name: 'printer' }, show: true },
    { label: t('activity'), hint: t('activityHint'), icon: ScrollText, tone: 'tone-accent', page: { name: 'activity' }, show: me.role === 'super_admin' },
    { label: t('suppliers'), hint: t('suppliersHint'), icon: Factory, tone: 'tone-info', page: { name: 'suppliers' }, show: admin },
    { label: t('branches'), hint: t('branchesHint'), icon: Store, tone: 'tone-violet', page: { name: 'branches' }, show: me.role === 'super_admin' },
    { label: t('people'), hint: t('peopleHint'), icon: Users, tone: 'tone-cyan', page: { name: 'people' }, show: me.role === 'branch_admin' },
  ];
  return (
    <>
      <PageHeader title={t('settings')} subtitle={t('settingsSubtitle')} />
      <div className="grid-main">
        <div className="stack">
          <section className="card">
            <div className="profile">
              <Avatar name={me.name ?? me.email} size={52} />
              <div className="grow" style={{ minWidth: 0 }}>
                <b className="ellipsis" style={{ display: 'block', fontSize: 17 }}>{me.name ?? me.email}</b>
                <span className="muted small ellipsis" style={{ display: 'block' }}>{me.email}</span>
              </div>
              <Badge tone="accent">{role}</Badge>
            </div>
            {me.branch_name && <div className="addr"><Store size={15} /> {me.branch_name}</div>}
          </section>
          {items.some((i) => i.show) && (
          <nav className="card flush menu" aria-label={t('manage')}>
            {items.filter((i) => i.show).map((i) => (
              <button key={i.label} type="button" className="menu-item" onClick={() => (i.page.name === 'guide' ? navigate('settings', 'guide') : go(i.page))}>
                <span className={`card-icon ${i.tone}`}><i.icon size={19} aria-hidden /></span>
                <span className="grow"><b>{i.label}</b><span className="sub">{i.hint}</span></span>
                <ChevronRight size={18} aria-hidden />
              </button>
            ))}
          </nav>
          )}
          {me.role === 'super_admin' && <FloorMarginCard />}
          {me.role === 'super_admin' && <ThbRateCard />}
        </div>
        <div className="stack">
          <section className="card">
            <CardHead icon={Palette} tone="violet" title={t('preferences')} />
            <div className="field">
              <span className="field-label">{t('appearance')}</span>
              <Segmented label={t('appearance')} value={mode} onChange={setMode} className="block"
                options={[
                  { id: 'light', label: t('themeLight'), icon: Sun },
                  { id: 'dark', label: t('themeDark'), icon: Moon },
                  { id: 'system', label: t('themeSystem'), icon: Monitor },
                ]} />
            </div>
            <div className="field">
              <span className="field-label"><Languages size={15} /> {t('languageLabel')}</span>
              <Segmented label={t('languageLabel')} value={lang} onChange={setLang} className="block"
                options={[{ id: 'lo', label: 'ລາວ' }, { id: 'en', label: 'English' }]} />
            </div>
          </section>
          {me.role === 'super_admin' && <IosAppCard />}
          <PushCard />
          <button className="btn danger lg" onClick={() => supabase.auth.signOut()}><LogOut size={18} /> {t('signOut')}</button>
          <DevelopedBy className="settings-credit" label={t('developedBy')} />
        </div>
      </div>
    </>
  );
}

function SubPeople({ title, onBack, branchId }: { title: string; onBack: () => void; branchId: string | null }) {
  return (
    <>
      <SubHeader title={title} onBack={onBack} />
      <div style={{ maxWidth: 760 }}><PeopleCard branchId={branchId} /></div>
    </>
  );
}
