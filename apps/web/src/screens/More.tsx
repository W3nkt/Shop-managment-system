import { useState } from 'react';
import { seesMoney } from '@stock/shared';
import { supabase } from '../lib/supabase';
import { useApp } from '../lib/app';
import { Header } from '../App';
import { AddModelScreen, ModelsScreen, ReceiveScreen, SubHeader, SuppliersScreen } from './Catalog';
import { BranchScreen, BranchesScreen, PeopleCard } from './Branches';

type Page = { name: 'models' | 'addModel' | 'receive' | 'suppliers' | 'branches' | 'people' } | { name: 'branch'; id: string | null };

export function MoreScreen() {
  const { t, me, lang, setLang } = useApp();
  // A small stack, so Back returns to where you came from.
  const [stack, setStack] = useState<Page[]>([]);
  const page = stack[stack.length - 1];
  const go = (p: Page) => setStack((s) => [...s, p]);
  const back = () => setStack((s) => s.slice(0, -1));
  const admin = seesMoney(me.role);
  const role = me.role === 'super_admin' ? t('superAdmin') : me.role === 'branch_admin' ? t('branchAdmin') : t('staffRole');

  // Receive stays mounted under Add a model, so an unsaved purchase is not lost.
  const underReceive = page?.name === 'addModel' && stack[stack.length - 2]?.name === 'receive';
  if (page?.name === 'receive' || underReceive) {
    return (
      <>
        <div hidden={underReceive} style={{ display: underReceive ? 'none' : 'contents' }}>
          <ReceiveScreen active={!underReceive} onBack={back} onAddModel={() => go({ name: 'addModel' })} />
        </div>
        {underReceive && <AddModelScreen onBack={back} onDone={back} />}
      </>
    );
  }
  if (page?.name === 'models') return <ModelsScreen onBack={back} onAdd={() => go({ name: 'addModel' })} />;
  if (page?.name === 'addModel') return <AddModelScreen onBack={back} onDone={back} />;
  if (page?.name === 'suppliers') return <SuppliersScreen onBack={back} />;
  if (page?.name === 'branches') return <BranchesScreen onBack={back} onOpen={(id) => go({ name: 'branch', id })} />;
  if (page?.name === 'branch') {
    if (page.id) return <BranchScreen id={page.id} onBack={back} />;
    return <SubPeople title={t('superAdmin')} onBack={back} branchId={null} />;
  }
  if (page?.name === 'people') return <SubPeople title={t('people')} onBack={back} branchId={me.branch_id} />;

  const items: { label: string; page: Page; show: boolean }[] = [
    { label: t('models'), page: { name: 'models' }, show: true },
    { label: t('receiveStock'), page: { name: 'receive' }, show: admin },
    { label: t('suppliers'), page: { name: 'suppliers' }, show: admin },
    { label: t('branches'), page: { name: 'branches' }, show: me.role === 'super_admin' },
    { label: t('people'), page: { name: 'people' }, show: me.role === 'branch_admin' },
  ];
  return (
    <>
      <Header title={t('more')} />
      <section className="card">
        <b>{me.name ?? me.email}</b>
        <span className="muted small">{me.email}</span>
        <span className="small">{role}{me.branch_name ? ` · ${me.branch_name}` : ''}</span>
      </section>
      <nav className="card menu" aria-label={t('manage')}>
        {items.filter((i) => i.show).map((i) => (
          <button key={i.label} className="line rowbtn" onClick={() => go(i.page)}>
            <span className="grow">{i.label}</span><span className="muted">›</span>
          </button>
        ))}
      </nav>
      <section className="card">
        <div className="segmented two">
          <button className={lang === 'lo' ? 'on' : ''} onClick={() => setLang('lo')}>ລາວ</button>
          <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>English</button>
        </div>
      </section>
      <button className="btn ghost" onClick={() => supabase.auth.signOut()}>{t('signOut')}</button>
    </>
  );
}

function SubPeople({ title, onBack, branchId }: { title: string; onBack: () => void; branchId: string | null }) {
  return (
    <>
      <SubHeader title={title} onBack={onBack} />
      <PeopleCard branchId={branchId} />
    </>
  );
}
