import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Me } from '@stock/shared';
import { api, supabase } from './lib/supabase';
import { AppProvider, useApp } from './lib/app';
import { Icon, type IconName } from './lib/icons';
import { Login } from './screens/Login';
import { DashboardScreen } from './screens/Dashboard';
import { StockScreen } from './screens/Stock';
import { ScanScreen } from './screens/Scan';
import { CodScreen } from './screens/Cod';
import { MoreScreen } from './screens/More';

type Tab = 'dashboard' | 'stock' | 'scan' | 'cod' | 'more';

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    setMe(null);
    setError(null);
    if (session) api.me().then(setMe).catch((e: Error) => setError(e.message));
  }, [session?.user.id]);

  if (session === undefined) return <div className="center muted">…</div>;
  if (!session) return <Login />;
  if (error)
    return (
      <div className="center col gap">
        <p className="error">{error}</p>
        <button className="btn" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    );
  if (!me) return <div className="center muted">…</div>;
  return (
    <AppProvider me={me} refreshMe={() => api.me().then(setMe)}>
      <Shell />
    </AppProvider>
  );
}

function Shell() {
  const { t } = useApp();
  const [tab, setTab] = useState<Tab>('dashboard');
  const tabs: { id: Tab; icon: IconName; label: string }[] = [
    { id: 'dashboard', icon: 'dashboard', label: t('dashboard') },
    { id: 'stock', icon: 'stock', label: t('stock') },
    { id: 'scan', icon: 'scan', label: t('scan') },
    { id: 'cod', icon: 'cod', label: t('cod') },
    { id: 'more', icon: 'more', label: t('more') },
  ];
  return (
    <div className="app">
      <main className="screen">
        {tab === 'dashboard' && <DashboardScreen />}
        {tab === 'stock' && <StockScreen />}
        {tab === 'scan' && <ScanScreen />}
        {tab === 'cod' && <CodScreen />}
        {tab === 'more' && <MoreScreen />}
      </main>
      <nav className="tabbar" aria-label="Main">
        {tabs.map((x) => (
          <button key={x.id} className={x.id === tab ? 'tab on' : 'tab'} onClick={() => setTab(x.id)} aria-current={x.id === tab ? 'page' : undefined}>
            <Icon name={x.icon} />
            <span>{x.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

/** Header with the screen title and the branch picker. */
export function Header({ title }: { title: string }) {
  const { me, t, branch, setBranch, lang, setLang } = useApp();
  return (
    <header className="header">
      <div className="col">
        <h1>{title}</h1>
        {me.role === 'super_admin' ? (
          <label className="branch-pick">
            <span className="sr-only">{t('branch')}</span>
            <select value={branch ?? ''} onChange={(e) => setBranch(e.target.value || null)}>
              <option value="">{t('allBranches')}</option>
              {me.branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </label>
        ) : (
          <span className="muted small">{me.branch_name}</span>
        )}
      </div>
      <button className="chip" onClick={() => setLang(lang === 'lo' ? 'en' : 'lo')}>{t('language')}</button>
    </header>
  );
}
